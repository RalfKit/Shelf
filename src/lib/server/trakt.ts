const TRAKT_BASE = 'https://api.trakt.tv';

export type TraktTokens = {
	access_token: string;
	refresh_token: string;
	expires_in: number;
	created_at?: number;
};

export type TraktHistoryMovie = {
	watched_at?: string | null;
	movie?: { title?: string; ids?: { tmdb?: number | null } };
};

export type TraktHistoryEpisode = {
	watched_at?: string | null;
	show?: { title?: string; ids?: { tmdb?: number | null } };
	episode?: { season?: number; number?: number };
};

export type TraktWatchlistMovie = {
	movie?: { title?: string; ids?: { tmdb?: number | null } };
};

export type TraktWatchlistShow = {
	show?: { title?: string; ids?: { tmdb?: number | null } };
};

export type TraktRatingMovie = {
	rating?: number;
	movie?: { title?: string; ids?: { tmdb?: number | null } };
};

export type TraktRatingShow = {
	rating?: number;
	show?: { title?: string; ids?: { tmdb?: number | null } };
};

function traktHeaders(clientId: string, accessToken?: string) {
	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		'trakt-api-version': '2',
		'trakt-api-key': clientId,
		'User-Agent': 'Shelf/1.0'
	};
	if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
	return headers;
}

function causeChain(error: unknown) {
	const parts: string[] = [];
	const seen = new Set<unknown>();
	let current: unknown = error;
	while (current && typeof current === 'object' && !seen.has(current)) {
		seen.add(current);
		const entry = current as { code?: string; message?: string; cause?: unknown };
		const bits = [entry.code, entry.message]
			.filter((value) => value !== undefined && value !== '')
			.map(String);
		if (bits.length > 0) parts.push(bits.join(' '));
		current = entry.cause;
	}
	return parts;
}

export function traktErrorMessage(error: unknown) {
	if (error instanceof Error && error.message.startsWith('Trakt-Anfrage fehlgeschlagen:')) {
		return error.message;
	}
	console.error('[trakt]', error);
	const chain = causeChain(error);
	const detail = chain.find((part) => part !== 'fetch failed') ?? chain[0] ?? 'Unbekannter Fehler';
	return `Trakt-Anfrage fehlgeschlagen: ${detail}.`;
}

function sleep(ms: number) {
	return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function traktFetch(
	path: string,
	clientId: string,
	options?: {
		method?: 'GET' | 'POST';
		accessToken?: string;
		body?: unknown;
		search?: Record<string, string>;
	}
) {
	const url = new URL(`${TRAKT_BASE}${path}`);
	for (const [key, value] of Object.entries(options?.search ?? {}))
		url.searchParams.set(key, value);
	for (let attempt = 0; attempt < 4; attempt += 1) {
		try {
			const response = await fetch(url, {
				method: options?.method ?? 'GET',
				headers: traktHeaders(clientId, options?.accessToken),
				body: options?.body === undefined ? undefined : JSON.stringify(options.body),
				signal: AbortSignal.timeout(20000)
			});
			if (response.status === 429) {
				const retry = Number(response.headers.get('retry-after') ?? '2');
				await sleep(Math.max(1, Number.isFinite(retry) ? retry : 2) * 1000);
				continue;
			}
			return response;
		} catch (error) {
			if (attempt === 3) throw new Error(traktErrorMessage(error), { cause: error });
			await sleep(500 * (attempt + 1));
		}
	}
	throw new Error('Trakt-Anfrage fehlgeschlagen: Zu viele Anfragen.');
}

function readTokens(tokens: Partial<TraktTokens>): TraktTokens {
	if (!tokens.access_token || !tokens.refresh_token) {
		throw new Error('Trakt hat keine gültigen Token geliefert.');
	}
	return {
		access_token: tokens.access_token,
		refresh_token: tokens.refresh_token,
		expires_in: tokens.expires_in ?? 7776000,
		created_at: tokens.created_at
	};
}

export async function exchangeTraktCode(input: {
	clientId: string;
	code: string;
	redirectUri: string;
	codeVerifier: string;
}): Promise<TraktTokens> {
	const response = await traktFetch('/oauth/token', input.clientId, {
		method: 'POST',
		body: {
			code: input.code,
			client_id: input.clientId,
			redirect_uri: input.redirectUri,
			grant_type: 'authorization_code',
			code_verifier: input.codeVerifier
		}
	});
	if (!response.ok) throw new Error(`Trakt antwortete mit ${response.status}`);
	return readTokens((await response.json()) as Partial<TraktTokens>);
}

export async function refreshTraktToken(
	clientId: string,
	refreshToken: string,
	redirectUri: string
): Promise<TraktTokens> {
	const response = await traktFetch('/oauth/token', clientId, {
		method: 'POST',
		body: {
			refresh_token: refreshToken,
			client_id: clientId,
			redirect_uri: redirectUri,
			grant_type: 'refresh_token'
		}
	});
	if (!response.ok) throw new Error(`Trakt antwortete mit ${response.status}`);
	return readTokens((await response.json()) as Partial<TraktTokens>);
}

export async function getTraktProfile(clientId: string, accessToken: string) {
	const response = await traktFetch('/users/settings', clientId, { accessToken });
	if (!response.ok) throw new Error(`Trakt antwortete mit ${response.status}`);
	const body = (await response.json()) as { user?: { username?: string; name?: string } };
	return {
		username: body.user?.username?.trim() || body.user?.name?.trim() || null
	};
}

export async function fetchTraktPages<T>(
	path: string,
	clientId: string,
	accessToken: string,
	onPage?: (page: number, pageCount: number) => void
) {
	const items: T[] = [];
	let page = 1;
	let pageCount = 1;
	while (page <= pageCount) {
		const response = await traktFetch(path, clientId, {
			accessToken,
			search: { page: String(page), limit: '100' }
		});
		if (!response.ok) throw new Error(`Trakt antwortete mit ${response.status}`);
		const rows = (await response.json()) as T[];
		if (Array.isArray(rows)) items.push(...rows);
		const headerCount = Number(response.headers.get('x-pagination-page-count') ?? '1');
		pageCount = Number.isFinite(headerCount) && headerCount > 0 ? headerCount : 1;
		onPage?.(page, pageCount);
		page += 1;
		if (page <= pageCount) await sleep(250);
	}
	return items;
}
