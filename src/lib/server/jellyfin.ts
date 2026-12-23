import https from 'node:https';

export type JellyfinConnection = {
	url: string;
	apiKey: string;
	allowInsecureTls?: boolean;
	timeoutMs?: number;
};

export type JellyfinServerInfo = {
	id: string;
	name: string;
	version: string;
};

export type JellyfinUser = {
	id: string;
	name: string;
};

export type JellyfinLibraryItem = {
	mediaType: 'movie' | 'tv';
	tmdbId: number;
	jellyfinItemId: string;
};

export type JellyfinPlayedItem = {
	mediaType: 'movie' | 'tv';
	tmdbId: number;
	seasonNumber: number | null;
	episodeNumber: number | null;
	lastPlayedAt: string | null;
};

type JellyfinItem = {
	Id?: string;
	Name?: string;
	Type?: string;
	SeriesId?: string;
	ParentIndexNumber?: number;
	IndexNumber?: number;
	IndexNumberEnd?: number;
	ProviderIds?: Record<string, string>;
	UserData?: { LastPlayedDate?: string | null; Played?: boolean };
};

function normalizeUrl(url: string) {
	return url.trim().replace(/\/+$/, '');
}

const unknownPlayedBefore = Date.parse('1970-01-02T00:00:00Z');

export function jellyfinPlayedAt(value: string | null | undefined) {
	if (!value) return null;
	const trimmed = value.trim();
	if (!trimmed) return null;
	const numeric = /^[0-9]+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
	const time = Number.isFinite(numeric)
		? numeric < 1e12
			? numeric * 1000
			: numeric
		: new Date(trimmed).getTime();
	if (Number.isNaN(time) || time <= unknownPlayedBefore) return null;
	return trimmed;
}

function tmdbIdFrom(item: JellyfinItem) {
	const raw = item.ProviderIds?.Tmdb ?? item.ProviderIds?.tmdb;
	if (!raw || !/^[1-9]\d{0,9}$/.test(raw)) return null;
	return Number(raw);
}

const jellyfinHeaders = (apiKey: string) => ({
	Authorization: `MediaBrowser Token="${apiKey}", Client="Shelf", Device="Shelf Server", DeviceId="shelf-server", Version="1.0.0"`
});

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

export function jellyfinErrorMessage(error: unknown) {
	if (error instanceof Error && error.message.startsWith('Jellyfin-Anfrage fehlgeschlagen:')) {
		return error.message;
	}
	console.error('[jellyfin]', error);
	const chain = causeChain(error);
	const detail = chain.find((part) => part !== 'fetch failed') ?? chain[0] ?? 'Unbekannter Fehler';
	const tls = /CERT|TLS|SSL|UNABLE_TO_VERIFY|SELF_SIGNED|ALTNAME/i.test(chain.join(' '));
	const hint = tls
		? ' Lokale/selbstsignierte Zertifikate erlauben, oder NODE_OPTIONS=--use-system-ca bzw. NODE_EXTRA_CA_CERTS setzen.'
		: '';
	return `Jellyfin-Anfrage fehlgeschlagen: ${detail}.${hint}`;
}

function requestTimeout(config: JellyfinConnection) {
	return config.timeoutMs && config.timeoutMs > 0 ? config.timeoutMs : 20000;
}

function insecureGet(
	url: URL,
	apiKey: string,
	timeoutMs: number,
	redirects = 0
): Promise<{ status: number; body: string }> {
	return new Promise((resolve, reject) => {
		const request = https.request(
			url,
			{
				method: 'GET',
				headers: jellyfinHeaders(apiKey),
				rejectUnauthorized: false,
				timeout: timeoutMs
			},
			(response) => {
				const status = response.statusCode ?? 0;
				const location = response.headers.location;
				if (location && status >= 300 && status < 400 && redirects < 5) {
					response.resume();
					const next = new URL(location, url);
					if (next.protocol !== 'https:') {
						reject(new Error('Jellyfin hat auf eine Nicht-HTTPS-Adresse umgeleitet.'));
						return;
					}
					resolve(insecureGet(next, apiKey, timeoutMs, redirects + 1));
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
			reject(new Error('Zeitüberschreitung bei der Jellyfin-Anfrage.'));
		});
		request.on('error', reject);
		request.end();
	});
}

async function jellyfinGet<T>(
	config: JellyfinConnection,
	path: string,
	params?: Record<string, string>
) {
	const url = new URL(`${normalizeUrl(config.url)}${path}`);
	for (const [key, value] of Object.entries(params ?? {})) url.searchParams.set(key, value);
	try {
		let status = 0;
		let body = '';
		const timeoutMs = requestTimeout(config);
		if (config.allowInsecureTls && url.protocol === 'https:') {
			const response = await insecureGet(url, config.apiKey, timeoutMs);
			status = response.status;
			body = response.body;
		} else {
			const response = await fetch(url, {
				headers: jellyfinHeaders(config.apiKey),
				signal: AbortSignal.timeout(timeoutMs)
			});
			status = response.status;
			body = await response.text();
		}
		if (status < 200 || status >= 300) throw new Error(`Jellyfin antwortete mit ${status}.`);
		return JSON.parse(body) as T;
	} catch (error) {
		if (error instanceof Error && error.message.startsWith('Jellyfin antwortete')) throw error;
		throw new Error(jellyfinErrorMessage(error), { cause: error });
	}
}

async function jellyfinItems(
	config: JellyfinConnection,
	path: string,
	params: Record<string, string>
) {
	const items: JellyfinItem[] = [];
	let start = 0;
	const limit = 200;
	while (true) {
		const page = await jellyfinGet<{ Items?: JellyfinItem[]; TotalRecordCount?: number }>(
			config,
			path,
			{
				...params,
				StartIndex: String(start),
				Limit: String(limit)
			}
		);
		const batch = page.Items ?? [];
		items.push(...batch);
		start += batch.length;
		if (
			batch.length < limit ||
			(page.TotalRecordCount !== undefined && start >= page.TotalRecordCount)
		)
			break;
	}
	return items;
}

export async function testJellyfinConnection(
	config: JellyfinConnection
): Promise<JellyfinServerInfo> {
	const info = await jellyfinGet<{ Id?: string; ServerName?: string; Version?: string }>(
		config,
		'/System/Info'
	);
	if (!info.Id || !info.ServerName) throw new Error('Jellyfin hat keine Serverdaten geliefert.');
	return { id: info.Id, name: info.ServerName, version: info.Version ?? '' };
}

export async function getJellyfinUsers(config: JellyfinConnection): Promise<JellyfinUser[]> {
	const users = await jellyfinGet<{ Id?: string; Name?: string }[]>(config, '/Users');
	return users.flatMap((entry) =>
		entry.Id && entry.Name ? [{ id: entry.Id, name: entry.Name }] : []
	);
}

export async function getJellyfinLibraryItems(
	config: JellyfinConnection,
	jellyfinUserId?: string
): Promise<JellyfinLibraryItem[]> {
	const path = jellyfinUserId ? `/Users/${jellyfinUserId}/Items` : '/Items';
	const items = await jellyfinItems(config, path, {
		Recursive: 'true',
		IncludeItemTypes: 'Movie,Series',
		Fields: 'ProviderIds'
	});
	const library: JellyfinLibraryItem[] = [];
	for (const item of items) {
		const tmdbId = tmdbIdFrom(item);
		if (!item.Id || !tmdbId) continue;
		if (item.Type === 'Movie')
			library.push({ mediaType: 'movie', tmdbId, jellyfinItemId: item.Id });
		if (item.Type === 'Series') library.push({ mediaType: 'tv', tmdbId, jellyfinItemId: item.Id });
	}
	return library;
}

export async function getJellyfinPlayedItems(
	config: JellyfinConnection,
	jellyfinUserId: string
): Promise<JellyfinPlayedItem[]> {
	const series = await jellyfinItems(config, `/Users/${jellyfinUserId}/Items`, {
		Recursive: 'true',
		IncludeItemTypes: 'Series',
		Fields: 'ProviderIds'
	});
	const seriesTmdb = new Map<string, number>();
	for (const item of series) {
		const tmdbId = tmdbIdFrom(item);
		if (item.Id && tmdbId) seriesTmdb.set(item.Id, tmdbId);
	}

	const movies = await jellyfinItems(config, `/Users/${jellyfinUserId}/Items`, {
		Recursive: 'true',
		IncludeItemTypes: 'Movie',
		Filters: 'IsPlayed',
		Fields: 'ProviderIds,UserData'
	});
	const episodes = await jellyfinItems(config, `/Users/${jellyfinUserId}/Items`, {
		Recursive: 'true',
		IncludeItemTypes: 'Episode',
		Filters: 'IsPlayed',
		Fields: 'ProviderIds,UserData'
	});

	const played: JellyfinPlayedItem[] = [];
	for (const movie of movies) {
		const tmdbId = tmdbIdFrom(movie);
		if (!tmdbId) continue;
		played.push({
			mediaType: 'movie',
			tmdbId,
			seasonNumber: null,
			episodeNumber: null,
			lastPlayedAt: jellyfinPlayedAt(movie.UserData?.LastPlayedDate)
		});
	}

	for (const episode of episodes) {
		const tmdbId = episode.SeriesId ? seriesTmdb.get(episode.SeriesId) : undefined;
		const seasonNumber = episode.ParentIndexNumber;
		const start = episode.IndexNumber;
		if (!tmdbId || seasonNumber === undefined || start === undefined) continue;
		const end =
			episode.IndexNumberEnd && episode.IndexNumberEnd >= start ? episode.IndexNumberEnd : start;
		for (let episodeNumber = start; episodeNumber <= end; episodeNumber += 1) {
			played.push({
				mediaType: 'tv',
				tmdbId,
				seasonNumber,
				episodeNumber,
				lastPlayedAt: jellyfinPlayedAt(episode.UserData?.LastPlayedDate)
			});
		}
	}

	return played;
}
