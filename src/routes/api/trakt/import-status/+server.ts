import { error, json } from '@sveltejs/kit';
import { traktSettingsView } from '#lib/server/trakt-config.js';
import { traktImportProgress } from '#lib/server/trakt-import.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Anmeldung erforderlich.');
	const trakt = await traktSettingsView(locals.user.id);
	return json({
		...traktImportProgress(locals.user.id),
		lastImportAt: trakt.lastImportAt,
		lastImportStatus: trakt.lastImportStatus,
		lastImportSummary: trakt.lastImportSummary,
		lastImportError: trakt.lastImportError
	});
};
