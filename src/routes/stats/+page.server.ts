import { db } from '#lib/server/db/index.js';
import { loadWatchStats } from '#lib/server/stats.js';
import { parseStatsPeriod } from '#lib/stats.js';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) redirect(303, '/login');
	const period = parseStatsPeriod(url.searchParams.get('period'));
	const stats = await loadWatchStats(db, locals.user.id, period);
	return { stats };
};
