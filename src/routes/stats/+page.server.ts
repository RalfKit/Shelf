import { db } from '#lib/server/db/index.js';
import { loadWatchStats } from '#lib/server/stats.js';
import { parseStatsSelection, statsHref } from '#lib/stats.js';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) redirect(303, '/login');
	const requested = parseStatsSelection(url.searchParams);
	const stats = await loadWatchStats(db, locals.user.id, requested);
	const canonical = statsHref(stats.selection);
	const current = `${url.pathname}${url.search}`;
	if (current !== canonical) redirect(303, canonical);
	return { stats };
};
