import { error, json } from '@sveltejs/kit';
import { netflixImportProgress } from '#lib/server/netflix-import.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Anmeldung erforderlich.');
	return json(netflixImportProgress(locals.user.id));
};
