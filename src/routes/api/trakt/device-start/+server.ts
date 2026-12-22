import { error, json } from '@sveltejs/kit';
import { effectiveTraktApp, saveTraktDevicePending } from '#lib/server/trakt-config.js';
import { requestDeviceCode, traktErrorMessage } from '#lib/server/trakt.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Anmeldung erforderlich.');
	const app = await effectiveTraktApp();
	if (!app) error(400, 'Trakt ist nicht eingerichtet.');
	try {
		const device = await requestDeviceCode(app.clientId);
		await saveTraktDevicePending({
			userId: locals.user.id,
			deviceCode: device.device_code,
			expiresAt: new Date(Date.now() + device.expires_in * 1000).toISOString(),
			intervalSeconds: device.interval
		});
		return json({
			userCode: device.user_code,
			verificationUrl: device.verification_url,
			expiresIn: device.expires_in,
			interval: device.interval
		});
	} catch (cause) {
		error(400, traktErrorMessage(cause));
	}
};
