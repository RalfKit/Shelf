import { error, json } from '@sveltejs/kit';
import { sofaImportView } from '#lib/server/sofa-import.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Anmeldung erforderlich.');
	return json(await sofaImportView(locals.user.id));
};
