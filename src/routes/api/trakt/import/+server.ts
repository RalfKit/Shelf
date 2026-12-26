import { error, json } from '@sveltejs/kit';
import { traktUserAuthRow } from '#lib/server/trakt-config.js';
import {
	triggerTraktImportInBackground,
	type TraktImportOptions
} from '#lib/server/trakt-import.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Anmeldung erforderlich.');
	const auth = await traktUserAuthRow(locals.user.id);
	if (!auth) error(400, 'Trakt ist nicht verbunden.');
	let body: Record<string, unknown> = {};
	try {
		const parsed = await request.json();
		if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>;
	} catch {
		body = {};
	}
	const options: TraktImportOptions = {
		importHistory: body.importHistory !== false,
		importWatchlist: body.importWatchlist !== false,
		importRatings: body.importRatings !== false,
		replaceUndated: body.replaceUndated === true
	};
	const started = triggerTraktImportInBackground(locals.user.id, options);
	return json({
		started,
		message: started ? 'Trakt-Import im Hintergrund gestartet.' : 'Trakt-Import läuft bereits.'
	});
};
