import https from 'node:https';
import {
	normalizeRequestError,
	requestTimeoutMs,
	serviceErrorMessage,
	timeoutError
} from './http-error.js';
import { logRequestFailure } from './log.js';

export type RadarrConnection = {
	url: string;
	apiKey: string;
	allowInsecureTls?: boolean;
	timeoutMs?: number;
};

export type RadarrStatus = {
	appName: string;
	version: string;
};

export type RadarrRootFolder = {
	id: number;
	path: string;
	freeSpace: number | null;
};

export type RadarrQualityProfile = {
	id: number;
	name: string;
};

export type RadarrMovie = {
	id: number;
	title: string;
	titleSlug: string;
	tmdbId: number;
	monitored: boolean;
	hasFile: boolean;
	status: string | null;
	path: string | null;
};

export type RadarrLookupMovie = Record<string, unknown> & {
	title?: string;
	tmdbId?: number;
};

export type RadarrAvailability = 'announced' | 'inCinemas' | 'released';

export type RadarrAddOptions = {
	rootFolderPath: string;
	qualityProfileId: number;
	minimumAvailability: RadarrAvailability;
	searchForMovie: boolean;
	monitored?: boolean;
};

function normalizeUrl(url: string) {
	return url.trim().replace(/\/+$/, '');
}

function radarrHeaders(apiKey: string) {
	return {
		'X-Api-Key': apiKey,
		Accept: 'application/json',
		'Content-Type': 'application/json'
	};
}

export function radarrErrorMessage(error: unknown) {
	return serviceErrorMessage('Radarr', error);
}

function requestTimeout(config: RadarrConnection, fallback = 20000) {
	return requestTimeoutMs(config.timeoutMs, fallback);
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
				headers: radarrHeaders(apiKey),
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
						reject(new Error('Radarr hat auf eine Nicht-HTTPS-Adresse umgeleitet.'));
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
			reject(timeoutError(timeoutMs));
		});
		request.on('error', reject);
		if (body) request.write(body);
		request.end();
	});
}

async function radarrRequest<T>(
	config: RadarrConnection,
	path: string,
	options?: {
		method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
		params?: Record<string, string>;
		body?: unknown;
		timeoutMs?: number;
	}
) {
	const url = new URL(`${normalizeUrl(config.url)}${path}`);
	for (const [key, value] of Object.entries(options?.params ?? {}))
		url.searchParams.set(key, value);
	const method = options?.method ?? 'GET';
	const payload = options?.body === undefined ? undefined : JSON.stringify(options.body);
	const timeoutMs = options?.timeoutMs ?? requestTimeout(config);
	try {
		let status = 0;
		let body = '';
		if (config.allowInsecureTls && url.protocol === 'https:') {
			const response = await insecureRequest(url, config.apiKey, timeoutMs, method, payload);
			status = response.status;
			body = response.body;
		} else {
			const response = await fetch(url, {
				method,
				headers: radarrHeaders(config.apiKey),
				body: payload,
				signal: AbortSignal.timeout(timeoutMs)
			});
			status = response.status;
			body = await response.text();
		}
		if (status < 200 || status >= 300) {
			const error = new Error(`Radarr antwortete mit ${status}.`) as Error & {
				status: number;
				body: string;
			};
			error.status = status;
			error.body = body;
			throw error;
		}
		return (body ? JSON.parse(body) : null) as T;
	} catch (error) {
		const normalized = normalizeRequestError(error, timeoutMs);
		if (!(normalized instanceof Error && 'status' in normalized && normalized.status === 404)) {
			logRequestFailure('radarr', normalized, { timeoutMs, fallbackAction: 'Anfrage' });
		}
		if (normalized instanceof Error && normalized.message.startsWith('Radarr antwortete')) {
			throw normalized;
		}
		throw new Error(radarrErrorMessage(normalized), { cause: error });
	}
}

function positiveId(value: unknown) {
	return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

function mapMovie(entry: {
	id?: number;
	title?: string;
	titleSlug?: string;
	tmdbId?: number;
	monitored?: boolean;
	hasFile?: boolean;
	status?: string;
	path?: string;
}): RadarrMovie | null {
	const id = positiveId(entry.id);
	const tmdbId = positiveId(entry.tmdbId);
	if (!id || !tmdbId || !entry.title) return null;
	return {
		id,
		title: entry.title,
		titleSlug: entry.titleSlug || String(tmdbId),
		tmdbId,
		monitored: entry.monitored === true,
		hasFile: entry.hasFile === true,
		status: entry.status ?? null,
		path: entry.path ?? null
	};
}

export async function testRadarrConnection(config: RadarrConnection): Promise<RadarrStatus> {
	const info = await radarrRequest<{ appName?: string; version?: string }>(
		config,
		'/api/v3/system/status'
	);
	return { appName: info.appName || 'Radarr', version: info.version ?? '' };
}

export async function getRadarrRootFolders(config: RadarrConnection): Promise<RadarrRootFolder[]> {
	const rows = await radarrRequest<{ id?: number; path?: string; freeSpace?: number }[]>(
		config,
		'/api/v3/rootfolder'
	);
	return rows.flatMap((row) => {
		const id = positiveId(row.id);
		return id && row.path ? [{ id, path: row.path, freeSpace: row.freeSpace ?? null }] : [];
	});
}

export async function getRadarrQualityProfiles(
	config: RadarrConnection
): Promise<RadarrQualityProfile[]> {
	const rows = await radarrRequest<{ id?: number; name?: string }[]>(
		config,
		'/api/v3/qualityprofile'
	);
	return rows.flatMap((row) => {
		const id = positiveId(row.id);
		return id && row.name ? [{ id, name: row.name }] : [];
	});
}

export async function getRadarrMovies(config: RadarrConnection): Promise<RadarrMovie[]> {
	const rows = await radarrRequest<Parameters<typeof mapMovie>[0][]>(config, '/api/v3/movie', {
		timeoutMs: requestTimeout(config, 60000)
	});
	return rows.flatMap((row) => {
		const mapped = mapMovie(row);
		return mapped ? [mapped] : [];
	});
}

export async function lookupRadarrMovieByTmdb(config: RadarrConnection, tmdbId: number) {
	const result = await radarrRequest<RadarrLookupMovie | RadarrLookupMovie[] | null>(
		config,
		'/api/v3/movie/lookup/tmdb',
		{ params: { tmdbId: String(tmdbId) } }
	);
	if (!result) return null;
	if (Array.isArray(result)) return result[0] ?? null;
	return result;
}

export async function addRadarrMovie(
	config: RadarrConnection,
	lookupMovie: RadarrLookupMovie,
	options: RadarrAddOptions
) {
	const created = await radarrRequest<Parameters<typeof mapMovie>[0]>(config, '/api/v3/movie', {
		method: 'POST',
		body: {
			...lookupMovie,
			rootFolderPath: options.rootFolderPath,
			qualityProfileId: options.qualityProfileId,
			minimumAvailability: options.minimumAvailability,
			monitored: options.monitored !== false,
			addOptions: {
				searchForMovie: options.searchForMovie
			}
		}
	});
	const mapped = mapMovie(created);
	if (!mapped) throw new Error('Radarr hat den Film nicht angelegt.');
	return mapped;
}

export async function getRadarrMovie(config: RadarrConnection, movieId: number) {
	try {
		const row = await radarrRequest<Parameters<typeof mapMovie>[0]>(
			config,
			`/api/v3/movie/${movieId}`
		);
		return mapMovie(row);
	} catch (error) {
		if (error && typeof error === 'object' && 'status' in error && error.status === 404)
			return null;
		throw error;
	}
}

export async function unmonitorRadarrMovie(config: RadarrConnection, movieId: number) {
	try {
		const current = await radarrRequest<Record<string, unknown> | null>(
			config,
			`/api/v3/movie/${movieId}`
		);
		if (!current) return null;
		const updated = await radarrRequest<Parameters<typeof mapMovie>[0]>(
			config,
			`/api/v3/movie/${movieId}`,
			{
				method: 'PUT',
				body: { ...current, id: movieId, monitored: false }
			}
		);
		return mapMovie(updated);
	} catch (error) {
		if (error && typeof error === 'object' && 'status' in error && error.status === 404)
			return null;
		throw error;
	}
}

export async function setRadarrMoviesMonitored(
	config: RadarrConnection,
	movieIds: number[],
	monitored: boolean
) {
	const ids = [...new Set(movieIds.filter((id) => Number.isInteger(id) && id > 0))];
	if (ids.length === 0) return;
	await radarrRequest(config, '/api/v3/movie/editor', {
		method: 'PUT',
		body: { movieIds: ids, monitored }
	});
}

export async function unmonitorRadarrMovies(config: RadarrConnection, movieIds: number[]) {
	await setRadarrMoviesMonitored(config, movieIds, false);
}

export async function monitorRadarrMovies(config: RadarrConnection, movieIds: number[]) {
	await setRadarrMoviesMonitored(config, movieIds, true);
}

export async function searchRadarrMovie(config: RadarrConnection, movieId: number) {
	await radarrRequest(config, '/api/v3/command', {
		method: 'POST',
		body: { name: 'MoviesSearch', movieIds: [movieId] }
	});
}

export async function deleteRadarrMovie(config: RadarrConnection, movieId: number) {
	try {
		await radarrRequest(config, `/api/v3/movie/${movieId}`, {
			method: 'DELETE',
			params: { deleteFiles: 'false' }
		});
	} catch (error) {
		if (error && typeof error === 'object' && 'status' in error && error.status === 404) return;
		throw error;
	}
}
