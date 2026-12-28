import https from 'node:https';

export type SonarrConnection = {
	url: string;
	apiKey: string;
	allowInsecureTls?: boolean;
	timeoutMs?: number;
};

export type SonarrStatus = {
	appName: string;
	version: string;
};

export type SonarrRootFolder = {
	id: number;
	path: string;
	freeSpace: number | null;
};

export type SonarrQualityProfile = {
	id: number;
	name: string;
};

export type SonarrSeries = {
	id: number;
	title: string;
	titleSlug: string;
	tvdbId: number;
	tmdbId: number | null;
	monitored: boolean;
	status: string | null;
	path: string | null;
	episodeFileCount: number;
	episodeCount: number;
};

export type SonarrLookupSeries = Record<string, unknown> & {
	title?: string;
	tvdbId?: number;
	tmdbId?: number;
};

export type SonarrEpisode = {
	id: number;
	seriesId: number;
	seasonNumber: number;
	episodeNumber: number;
	monitored: boolean;
};

export type SonarrAddOptions = {
	rootFolderPath: string;
	qualityProfileId: number;
	monitor: string;
	searchForMissingEpisodes: boolean;
};

function normalizeUrl(url: string) {
	return url.trim().replace(/\/+$/, '');
}

function sonarrHeaders(apiKey: string) {
	return {
		'X-Api-Key': apiKey,
		Accept: 'application/json',
		'Content-Type': 'application/json'
	};
}

function causeChain(error: unknown) {
	const parts: string[] = [];
	const seen = new Set<unknown>();
	let current: unknown = error;
	while (current && typeof current === 'object' && !seen.has(current)) {
		seen.add(current);
		const entry = current as {
			code?: string;
			message?: string;
			errno?: number;
			hostname?: string;
			port?: number;
			cause?: unknown;
		};
		const bits = [entry.code, entry.message, entry.errno, entry.hostname, entry.port]
			.filter((value) => value !== undefined && value !== '')
			.map(String);
		if (bits.length > 0) parts.push(bits.join(' '));
		current = entry.cause;
	}
	return parts;
}

export function sonarrErrorMessage(error: unknown) {
	if (error instanceof Error && error.message.startsWith('Sonarr-Anfrage fehlgeschlagen:')) {
		return error.message;
	}
	console.error('[sonarr]', error);
	const chain = causeChain(error);
	const detail = chain.find((part) => part !== 'fetch failed') ?? chain[0] ?? 'Unbekannter Fehler';
	const tls = /CERT|TLS|SSL|UNABLE_TO_VERIFY|SELF_SIGNED|ALTNAME/i.test(chain.join(' '));
	const hint = tls
		? ' Lokale/selbstsignierte Zertifikate erlauben, oder NODE_OPTIONS=--use-system-ca bzw. NODE_EXTRA_CA_CERTS setzen.'
		: '';
	return `Sonarr-Anfrage fehlgeschlagen: ${detail}.${hint}`;
}

function requestTimeout(config: SonarrConnection) {
	return config.timeoutMs && config.timeoutMs > 0 ? config.timeoutMs : 20000;
}

function insecureRequest(
	url: URL,
	apiKey: string,
	timeoutMs: number,
	method: 'GET' | 'POST' | 'PUT' | 'DELETE',
	body?: string,
	redirects = 0
): Promise<{ status: number; body: string }> {
	return new Promise((resolve, reject) => {
		const request = https.request(
			url,
			{
				method,
				headers: sonarrHeaders(apiKey),
				rejectUnauthorized: false,
				timeout: timeoutMs
			},
			(response) => {
				const status = response.statusCode ?? 0;
				const location = response.headers.location;
				if (location && status >= 300 && status < 400 && redirects < 5 && method === 'GET') {
					response.resume();
					const next = new URL(location, url);
					if (next.protocol !== 'https:') {
						reject(new Error('Sonarr hat auf eine Nicht-HTTPS-Adresse umgeleitet.'));
						return;
					}
					resolve(insecureRequest(next, apiKey, timeoutMs, method, body, redirects + 1));
					return;
				}
				const chunks: Buffer[] = [];
				response.on('data', (chunk) => chunks.push(chunk as Buffer));
				response.on('end', () => {
					resolve({ status, body: Buffer.concat(chunks).toString('utf8') });
				});
			}
		);
		request.on('timeout', () => {
			request.destroy();
			reject(new Error('Zeitüberschreitung bei der Sonarr-Anfrage.'));
		});
		request.on('error', reject);
		if (body) request.write(body);
		request.end();
	});
}

async function sonarrRequest<T>(
	config: SonarrConnection,
	path: string,
	options?: {
		method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
		params?: Record<string, string>;
		body?: unknown;
	}
) {
	const url = new URL(`${normalizeUrl(config.url)}${path}`);
	for (const [key, value] of Object.entries(options?.params ?? {}))
		url.searchParams.set(key, value);
	const method = options?.method ?? 'GET';
	const payload = options?.body === undefined ? undefined : JSON.stringify(options.body);
	try {
		let status = 0;
		let body = '';
		const timeoutMs = requestTimeout(config);
		if (config.allowInsecureTls && url.protocol === 'https:') {
			const response = await insecureRequest(url, config.apiKey, timeoutMs, method, payload);
			status = response.status;
			body = response.body;
		} else {
			const response = await fetch(url, {
				method,
				headers: sonarrHeaders(config.apiKey),
				body: payload,
				signal: AbortSignal.timeout(timeoutMs)
			});
			status = response.status;
			body = await response.text();
		}
		if (status < 200 || status >= 300) {
			const error = new Error(`Sonarr antwortete mit ${status}.`) as Error & {
				status: number;
				body: string;
			};
			error.status = status;
			error.body = body;
			throw error;
		}
		return (body ? JSON.parse(body) : null) as T;
	} catch (error) {
		if (error instanceof Error && error.message.startsWith('Sonarr antwortete')) throw error;
		throw new Error(sonarrErrorMessage(error), { cause: error });
	}
}

function positiveId(value: unknown) {
	return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

function mapSeries(entry: {
	id?: number;
	title?: string;
	titleSlug?: string;
	tvdbId?: number;
	tmdbId?: number;
	monitored?: boolean;
	status?: string;
	path?: string;
	statistics?: { episodeFileCount?: number; episodeCount?: number };
}): SonarrSeries | null {
	const id = positiveId(entry.id);
	const tvdbId = positiveId(entry.tvdbId);
	if (!id || !tvdbId || !entry.title || !entry.titleSlug) return null;
	return {
		id,
		title: entry.title,
		titleSlug: entry.titleSlug,
		tvdbId,
		tmdbId: positiveId(entry.tmdbId),
		monitored: entry.monitored === true,
		status: entry.status ?? null,
		path: entry.path ?? null,
		episodeFileCount: entry.statistics?.episodeFileCount ?? 0,
		episodeCount: entry.statistics?.episodeCount ?? 0
	};
}

export async function testSonarrConnection(config: SonarrConnection): Promise<SonarrStatus> {
	const info = await sonarrRequest<{ appName?: string; version?: string }>(
		config,
		'/api/v3/system/status'
	);
	return { appName: info.appName || 'Sonarr', version: info.version ?? '' };
}

export async function getSonarrRootFolders(config: SonarrConnection): Promise<SonarrRootFolder[]> {
	const rows = await sonarrRequest<{ id?: number; path?: string; freeSpace?: number }[]>(
		config,
		'/api/v3/rootfolder'
	);
	return rows.flatMap((row) => {
		const id = positiveId(row.id);
		return id && row.path ? [{ id, path: row.path, freeSpace: row.freeSpace ?? null }] : [];
	});
}

export async function getSonarrQualityProfiles(
	config: SonarrConnection
): Promise<SonarrQualityProfile[]> {
	const rows = await sonarrRequest<{ id?: number; name?: string }[]>(
		config,
		'/api/v3/qualityprofile'
	);
	return rows.flatMap((row) => {
		const id = positiveId(row.id);
		return id && row.name ? [{ id, name: row.name }] : [];
	});
}

export async function getSonarrSeries(config: SonarrConnection): Promise<SonarrSeries[]> {
	const rows = await sonarrRequest<Parameters<typeof mapSeries>[0][]>(config, '/api/v3/series');
	return rows.flatMap((row) => {
		const mapped = mapSeries(row);
		return mapped ? [mapped] : [];
	});
}

export async function lookupSonarrSeriesByTvdb(config: SonarrConnection, tvdbId: number) {
	const rows = await sonarrRequest<SonarrLookupSeries[]>(config, '/api/v3/series/lookup', {
		params: { term: `tvdb:${tvdbId}` }
	});
	return rows[0] ?? null;
}

export async function addSonarrSeries(
	config: SonarrConnection,
	lookupSeries: SonarrLookupSeries,
	options: SonarrAddOptions
) {
	const created = await sonarrRequest<Parameters<typeof mapSeries>[0]>(config, '/api/v3/series', {
		method: 'POST',
		body: {
			...lookupSeries,
			rootFolderPath: options.rootFolderPath,
			qualityProfileId: options.qualityProfileId,
			monitored: true,
			seasonFolder: true,
			addOptions: {
				monitor: options.monitor,
				searchForMissingEpisodes: options.searchForMissingEpisodes
			}
		}
	});
	const mapped = mapSeries(created);
	if (!mapped) throw new Error('Sonarr hat die Serie nicht angelegt.');
	return mapped;
}

export async function getSonarrSeriesById(config: SonarrConnection, seriesId: number) {
	try {
		const row = await sonarrRequest<Parameters<typeof mapSeries>[0]>(
			config,
			`/api/v3/series/${seriesId}`
		);
		return mapSeries(row);
	} catch (error) {
		if (error && typeof error === 'object' && 'status' in error && error.status === 404)
			return null;
		throw error;
	}
}

async function setSonarrSeriesMonitored(
	config: SonarrConnection,
	seriesId: number,
	monitored: boolean
) {
	try {
		const current = await sonarrRequest<Record<string, unknown> | null>(
			config,
			`/api/v3/series/${seriesId}`
		);
		if (!current) return null;
		const updated = await sonarrRequest<Parameters<typeof mapSeries>[0]>(
			config,
			`/api/v3/series/${seriesId}`,
			{
				method: 'PUT',
				body: { ...current, id: seriesId, monitored }
			}
		);
		return mapSeries(updated);
	} catch (error) {
		if (error && typeof error === 'object' && 'status' in error && error.status === 404)
			return null;
		throw error;
	}
}

export async function unmonitorSonarrSeries(config: SonarrConnection, seriesId: number) {
	return setSonarrSeriesMonitored(config, seriesId, false);
}

export async function monitorSonarrSeries(config: SonarrConnection, seriesId: number) {
	return setSonarrSeriesMonitored(config, seriesId, true);
}

function seasonNumberOf(value: unknown) {
	return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

export async function setSonarrSeriesMonitoring(
	config: SonarrConnection,
	seriesId: number,
	options: {
		monitored: boolean;
		seasonMonitored?: (seasonNumber: number) => boolean;
	}
) {
	try {
		const current = await sonarrRequest<Record<string, unknown> | null>(
			config,
			`/api/v3/series/${seriesId}`
		);
		if (!current) return null;
		const seasons = Array.isArray(current.seasons)
			? current.seasons.map((season) => {
					if (!season || typeof season !== 'object') return season;
					const entry = season as Record<string, unknown>;
					const seasonNumber = seasonNumberOf(entry.seasonNumber);
					if (seasonNumber == null || !options.seasonMonitored) return entry;
					return { ...entry, monitored: options.seasonMonitored(seasonNumber) };
				})
			: current.seasons;
		const updated = await sonarrRequest<Parameters<typeof mapSeries>[0]>(
			config,
			`/api/v3/series/${seriesId}`,
			{
				method: 'PUT',
				body: { ...current, id: seriesId, monitored: options.monitored, seasons }
			}
		);
		return mapSeries(updated);
	} catch (error) {
		if (error && typeof error === 'object' && 'status' in error && error.status === 404)
			return null;
		throw error;
	}
}

function mapEpisode(entry: {
	id?: number;
	seriesId?: number;
	seasonNumber?: number;
	episodeNumber?: number;
	monitored?: boolean;
}): SonarrEpisode | null {
	const id = positiveId(entry.id);
	const seriesId = positiveId(entry.seriesId);
	if (
		!id ||
		!seriesId ||
		typeof entry.seasonNumber !== 'number' ||
		!Number.isInteger(entry.seasonNumber) ||
		entry.seasonNumber < 0 ||
		typeof entry.episodeNumber !== 'number' ||
		!Number.isInteger(entry.episodeNumber) ||
		entry.episodeNumber < 0
	) {
		return null;
	}
	return {
		id,
		seriesId,
		seasonNumber: entry.seasonNumber,
		episodeNumber: entry.episodeNumber,
		monitored: entry.monitored === true
	};
}

export async function getSonarrEpisodes(
	config: SonarrConnection,
	seriesId: number
): Promise<SonarrEpisode[]> {
	const rows = await sonarrRequest<Parameters<typeof mapEpisode>[0][]>(config, '/api/v3/episode', {
		params: { seriesId: String(seriesId) }
	});
	return rows.flatMap((row) => {
		const mapped = mapEpisode(row);
		return mapped ? [mapped] : [];
	});
}

export async function setSonarrEpisodesMonitored(
	config: SonarrConnection,
	episodeIds: number[],
	monitored: boolean
) {
	const ids = [...new Set(episodeIds.filter((id) => Number.isInteger(id) && id > 0))];
	if (ids.length === 0) return;
	await sonarrRequest(config, '/api/v3/episode/monitor', {
		method: 'PUT',
		body: { episodeIds: ids, monitored }
	});
}

export async function unmonitorSonarrEpisodes(config: SonarrConnection, episodeIds: number[]) {
	await setSonarrEpisodesMonitored(config, episodeIds, false);
}

export async function monitorSonarrEpisodes(config: SonarrConnection, episodeIds: number[]) {
	await setSonarrEpisodesMonitored(config, episodeIds, true);
}

export async function searchSonarrSeries(config: SonarrConnection, seriesId: number) {
	await sonarrRequest(config, '/api/v3/command', {
		method: 'POST',
		body: { name: 'SeriesSearch', seriesId }
	});
}

export async function deleteSonarrSeries(config: SonarrConnection, seriesId: number) {
	try {
		await sonarrRequest(config, `/api/v3/series/${seriesId}`, {
			method: 'DELETE',
			params: { deleteFiles: 'false' }
		});
	} catch (error) {
		if (error && typeof error === 'object' && 'status' in error && error.status === 404) return;
		throw error;
	}
}
