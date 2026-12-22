import { redirect } from '@sveltejs/kit';
import { effectiveTraktApp, saveTraktUserAuth } from '#lib/server/trakt-config.js';
import { traktTokenExpiry } from '#lib/server/trakt-import.js';
import { decodePkceState, traktPkceCookie } from '#lib/server/trakt-pkce.js';
import { exchangeTraktCode, getTraktProfile, traktErrorMessage } from '#lib/server/trakt.js';
import type { RequestHandler } from './$types';

function failRedirect(reason: string): never {
	redirect(303, `/settings?trakt=error&reason=${encodeURIComponent(reason)}`);
}

export const GET: RequestHandler = async ({ locals, url, cookies }) => {
	if (!locals.user) redirect(303, '/login');

	const errorParam = url.searchParams.get('error');
	if (errorParam) {
		cookies.delete(traktPkceCookie, { path: '/api/trakt/callback' });
		failRedirect(errorParam === 'access_denied' ? 'abgelehnt' : errorParam);
	}

	const pending = decodePkceState(cookies.get(traktPkceCookie));
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	if (!pending || pending.userId !== locals.user.id) failRedirect('ungueltig');
	if (new Date(pending.expiresAt).getTime() <= Date.now()) failRedirect('abgelaufen');
	if (!code || !state || state !== pending.state) failRedirect('ungueltig');

	const app = await effectiveTraktApp();
	if (!app) failRedirect('nicht-eingerichtet');

	try {
		const tokens = await exchangeTraktCode({
			clientId: app.clientId,
			code,
			redirectUri: pending.redirectUri,
			codeVerifier: pending.codeVerifier
		});
		const profile = await getTraktProfile(app.clientId, tokens.access_token);
		await saveTraktUserAuth({
			userId: locals.user.id,
			accessToken: tokens.access_token,
			refreshToken: tokens.refresh_token,
			expiresAt: traktTokenExpiry(tokens.expires_in, tokens.created_at),
			traktUsername: profile.username,
			redirectUri: pending.redirectUri
		});
		cookies.delete(traktPkceCookie, { path: '/api/trakt/callback' });
		redirect(303, '/settings?trakt=connected');
	} catch (cause) {
		if (cause && typeof cause === 'object' && 'status' in cause) throw cause;
		cookies.delete(traktPkceCookie, { path: '/api/trakt/callback' });
		failRedirect(traktErrorMessage(cause));
	}
};
