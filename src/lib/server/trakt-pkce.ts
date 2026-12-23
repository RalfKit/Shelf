import { createHash, randomBytes } from 'node:crypto';

export const traktPkceCookie = 'trakt_pkce';

export type TraktPkceState = {
	state: string;
	codeVerifier: string;
	redirectUri: string;
	userId: string;
	expiresAt: string;
};

function base64Url(buffer: Buffer) {
	return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function createPkcePair() {
	const codeVerifier = base64Url(randomBytes(32));
	const codeChallenge = base64Url(createHash('sha256').update(codeVerifier).digest());
	const state = base64Url(randomBytes(24));
	return { codeVerifier, codeChallenge, state };
}

export function traktRedirectUri(origin: string) {
	return `${origin.replace(/\/+$/, '')}/api/trakt/callback`;
}

export function encodePkceState(value: TraktPkceState) {
	return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export function decodePkceState(raw: string | undefined): TraktPkceState | null {
	if (!raw) return null;
	try {
		const parsed = JSON.parse(
			Buffer.from(raw, 'base64url').toString('utf8')
		) as Partial<TraktPkceState>;
		if (
			!parsed.state ||
			!parsed.codeVerifier ||
			!parsed.redirectUri ||
			!parsed.userId ||
			!parsed.expiresAt
		) {
			return null;
		}
		return {
			state: parsed.state,
			codeVerifier: parsed.codeVerifier,
			redirectUri: parsed.redirectUri,
			userId: parsed.userId,
			expiresAt: parsed.expiresAt
		};
	} catch {
		return null;
	}
}
