import {
	listWatchHistoryPage,
	listWatchHistorySources,
	listWatchHistoryTabCounts
} from '#lib/server/catalog.js';
import { parseHistorySource, parseHistoryTab } from '#lib/server/history-page.js';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) redirect(303, '/login');
	const query = url.searchParams.get('q')?.trim() ?? '';
	const tab = parseHistoryTab(url.searchParams.get('tab'));
	const source = parseHistorySource(url.searchParams.get('source'));
	const [page, counts, sources] = await Promise.all([
		listWatchHistoryPage(locals.user.id, { query, tab, source }),
		listWatchHistoryTabCounts(locals.user.id, { query, source }),
		listWatchHistorySources(locals.user.id, tab)
	]);
	return {
		...page,
		query,
		tab,
		source,
		sources,
		datedCount: counts.datedCount,
		undatedCount: counts.undatedCount
	};
};
