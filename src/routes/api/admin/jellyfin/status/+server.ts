import { error, json } from '@sveltejs/kit';
import { jellyfinAdminView } from '#lib/server/jellyfin-config.js';
import { jellyfinSyncProgress } from '#lib/server/jellyfin-sync.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Anmeldung erforderlich.');
	if (locals.user.role !== 'admin') error(403, 'Nur Administratoren dürfen den Sync-Status lesen.');
	const jellyfin = await jellyfinAdminView();
	return json({
		...jellyfinSyncProgress(),
		lastSyncAt: jellyfin.lastSyncAt,
		lastSyncStatus: jellyfin.lastSyncStatus,
		lastSyncSummary: jellyfin.lastSyncSummary,
		lastSyncError: jellyfin.lastSyncError
	});
};
