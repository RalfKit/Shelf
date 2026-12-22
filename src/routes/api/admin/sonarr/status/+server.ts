import { error, json } from '@sveltejs/kit';
import { sonarrAdminView } from '#lib/server/sonarr-config.js';
import { sonarrSyncProgress } from '#lib/server/sonarr-sync.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Anmeldung erforderlich.');
	if (locals.user.role !== 'admin') error(403, 'Nur Administratoren dürfen den Sync-Status lesen.');
	const sonarr = await sonarrAdminView();
	return json({
		...sonarrSyncProgress(),
		lastSyncAt: sonarr.lastSyncAt,
		lastSyncStatus: sonarr.lastSyncStatus,
		lastSyncSummary: sonarr.lastSyncSummary,
		lastSyncError: sonarr.lastSyncError
	});
};
