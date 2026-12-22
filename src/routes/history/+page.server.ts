import { listUndatedWatchHistory, listWatchHistoryPage } from '#lib/server/catalog.js';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) redirect(303, '/login');
	const query = url.searchParams.get('q')?.trim() ?? '';
	const [page, undated] = await Promise.all([
		listWatchHistoryPage(locals.user.id, { query }),
		listUndatedWatchHistory(locals.user.id, query)
	]);
	return {
		...page,
		undated,
		query
	};
};
