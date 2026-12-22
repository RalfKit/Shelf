import { error, json } from '@sveltejs/kit';
import { radarrAdminView } from '#lib/server/radarr-config.js';
import { radarrSyncProgress } from '#lib/server/radarr-sync.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Anmeldung erforderlich.');
	if (locals.user.role !== 'admin') error(403, 'Nur Administratoren dürfen den Sync-Status lesen.');
	const radarr = await radarrAdminView();
	return json({
		...radarrSyncProgress(),
		lastSyncAt: radarr.lastSyncAt,
		lastSyncStatus: radarr.lastSyncStatus,
		lastSyncSummary: radarr.lastSyncSummary,
		lastSyncError: radarr.lastSyncError
	});
};
