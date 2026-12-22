import { listWatchHistory } from '#lib/server/catalog.js';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(303, '/login');
	const rows = await listWatchHistory(locals.user.id);
	return {
		dated: rows.filter((row) => row.watchedAt),
		undated: rows.filter((row) => !row.watchedAt)
	};
};
