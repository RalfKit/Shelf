const TRAKT_BASE = 'https://api.trakt.tv';

export type TraktDeviceCode = {
	device_code: string;
	user_code: string;
	verification_url: string;
	expires_in: number;
	interval: number;
};

export type TraktTokens = {
	access_token: string;
	refresh_token: string;
	expires_in: number;
	created_at?: number;
};

export type TraktPollResult =
	| { status: 'approved'; tokens: TraktTokens }
	| { status: 'pending' | 'expired' | 'denied' | 'slow_down' };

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
		const bits = [entry.code, entry.message].filter((value) => value !== undefined && value !== '').map(String);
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
	for (const [key, value] of Object.entries(options?.search ?? {})) url.searchParams.set(key, value);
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

export async function requestDeviceCode(clientId: string): Promise<TraktDeviceCode> {
	const response = await traktFetch('/oauth/device/code', clientId, {
		method: 'POST',
		body: { client_id: clientId }
	});
	if (!response.ok) throw new Error(`Trakt antwortete mit ${response.status}`);
	const body = (await response.json()) as Partial<TraktDeviceCode>;
	if (!body.device_code || !body.user_code || !body.verification_url) {
		throw new Error('Trakt hat keinen Gerätecode geliefert.');
	}
	return {
		device_code: body.device_code,
		user_code: body.user_code,
		verification_url: body.verification_url,
		expires_in: body.expires_in ?? 600,
		interval: body.interval ?? 5
	};
}

export async function pollDeviceToken(
	clientId: string,
	clientSecret: string,
	deviceCode: string
): Promise<TraktPollResult> {
	const response = await traktFetch('/oauth/device/token', clientId, {
		method: 'POST',
		body: { code: deviceCode, client_id: clientId, client_secret: clientSecret }
	});
	if (response.status === 200) {
		const tokens = (await response.json()) as Partial<TraktTokens>;
		if (!tokens.access_token || !tokens.refresh_token) {
			throw new Error('Trakt hat keine gültigen Token geliefert.');
		}
		return {
			status: 'approved',
			tokens: {
				access_token: tokens.access_token,
				refresh_token: tokens.refresh_token,
				expires_in: tokens.expires_in ?? 7776000,
				created_at: tokens.created_at
			}
		};
	}
	if (response.status === 400) return { status: 'pending' };
	if (response.status === 429) return { status: 'slow_down' };
	if (response.status === 418 || response.status === 409) return { status: 'denied' };
	if (response.status === 404 || response.status === 410) return { status: 'expired' };
	throw new Error(`Trakt antwortete mit ${response.status}`);
}

export async function refreshTraktToken(
	clientId: string,
	clientSecret: string,
	refreshToken: string
): Promise<TraktTokens> {
	const response = await traktFetch('/oauth/token', clientId, {
		method: 'POST',
		body: {
			refresh_token: refreshToken,
			client_id: clientId,
			client_secret: clientSecret,
			redirect_uri: 'urn:ietf:wg:oauth:2.0:oob',
			grant_type: 'refresh_token'
		}
	});
	if (!response.ok) throw new Error(`Trakt antwortete mit ${response.status}`);
	const tokens = (await response.json()) as Partial<TraktTokens>;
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
