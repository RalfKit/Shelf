import { query, getRequestEvent } from '$app/server';
import { isWatchStatus, mediaTypeFor, yearFrom, type WatchStatus } from '#lib/media.js';
import { listWatchlistPage } from '#lib/server/catalog.js';
import { redirect } from '@sveltejs/kit';

type WatchlistPageInput = {
	status?: WatchStatus | 'all';
	offset?: number;
};

const watchlistPageInput = {
	'~standard': {
		version: 1 as const,
		vendor: 'shelf',
		types: undefined as unknown as { input: WatchlistPageInput; output: WatchlistPageInput },
		validate(
			value: unknown
		): { value: WatchlistPageInput; issues?: undefined } | { issues: { message: string }[] } {
			if (value == null) return { value: {} };
			if (typeof value !== 'object')
				return { issues: [{ message: 'Die Watchlist ist ungültig.' }] };
			const statusRaw =
				'status' in value && typeof value.status === 'string' ? value.status : 'all';
			const status = statusRaw === 'all' || isWatchStatus(statusRaw) ? statusRaw : null;
			const offset =
				'offset' in value && typeof value.offset === 'number' && Number.isInteger(value.offset)
					? value.offset
					: 0;
			if (!status || offset < 0) return { issues: [{ message: 'Die Watchlist ist ungültig.' }] };
			return { value: { status, offset } };
		}
	}
};

export const loadMoreWatchlist = query(watchlistPageInput, async ({ status, offset }) => {
	const { locals } = getRequestEvent();
	if (!locals.user) redirect(303, '/login');
	const page = await listWatchlistPage(locals.user.id, { status, offset });
	return {
		hasMore: page.hasMore,
		total: page.total,
		items: page.items.map((row) => ({
			titleId: row.titleId,
			tmdbId: row.tmdbId,
			mediaType: mediaTypeFor(row.kind),
			title: row.title,
			year: yearFrom(row.releaseDate),
			posterPath: row.posterPath,
			status: row.status
		}))
	};
});
