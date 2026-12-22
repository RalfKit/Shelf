import { error, json } from '@sveltejs/kit';
import {
	clearTraktDevicePending,
	effectiveTraktApp,
	saveTraktUserAuth,
	traktDevicePendingRow
} from '#lib/server/trakt-config.js';
import { traktTokenExpiry } from '#lib/server/trakt-import.js';
import { getTraktProfile, pollDeviceToken, traktErrorMessage } from '#lib/server/trakt.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Anmeldung erforderlich.');
	const app = await effectiveTraktApp();
	if (!app) error(400, 'Trakt ist nicht eingerichtet.');
	const pending = await traktDevicePendingRow(locals.user.id);
	if (!pending) return json({ status: 'expired' });
	if (new Date(pending.expiresAt).getTime() <= Date.now()) {
		await clearTraktDevicePending(locals.user.id);
		return json({ status: 'expired' });
	}
	try {
		const result = await pollDeviceToken(app.clientId, app.clientSecret, pending.deviceCode);
		if (result.status !== 'approved') {
			if (result.status === 'expired' || result.status === 'denied') {
				await clearTraktDevicePending(locals.user.id);
			}
			return json({ status: result.status });
		}
		const profile = await getTraktProfile(app.clientId, result.tokens.access_token);
		await saveTraktUserAuth({
			userId: locals.user.id,
			accessToken: result.tokens.access_token,
			refreshToken: result.tokens.refresh_token,
			expiresAt: traktTokenExpiry(result.tokens.expires_in, result.tokens.created_at),
			traktUsername: profile.username
		});
		await clearTraktDevicePending(locals.user.id);
		return json({ status: 'connected', username: profile.username });
	} catch (cause) {
		error(400, traktErrorMessage(cause));
	}
};
