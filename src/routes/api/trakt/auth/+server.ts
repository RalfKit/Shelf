import { redirect } from '@sveltejs/kit';
import { effectiveTraktApp } from '#lib/server/trakt-config.js';
import {
	createPkcePair,
	encodePkceState,
	traktPkceCookie,
	traktRedirectUri
} from '#lib/server/trakt-pkce.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url, cookies }) => {
	if (!locals.user) redirect(303, '/login');
	const app = await effectiveTraktApp();
	if (!app) redirect(303, '/settings?trakt=error&reason=nicht-eingerichtet');

	const { codeVerifier, codeChallenge, state } = createPkcePair();
	const redirectUri = traktRedirectUri(url.origin);
	cookies.set(
		traktPkceCookie,
		encodePkceState({
			state,
			codeVerifier,
			redirectUri,
			userId: locals.user.id,
			expiresAt: new Date(Date.now() + 10 * 60_000).toISOString()
		}),
		{
			path: '/api/trakt/callback',
			httpOnly: true,
			sameSite: 'lax',
			secure: url.protocol === 'https:',
			maxAge: 600
		}
	);

	const authorize = new URL('https://auth.trakt.tv/oauth/authorize');
	authorize.searchParams.set('response_type', 'code');
	authorize.searchParams.set('client_id', app.clientId);
	authorize.searchParams.set('redirect_uri', redirectUri);
	authorize.searchParams.set('state', state);
	authorize.searchParams.set('code_challenge', codeChallenge);
	authorize.searchParams.set('code_challenge_method', 'S256');
	redirect(302, authorize.toString(), { external: true });
};
