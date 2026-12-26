import { and, count, desc, eq, isNotNull, lt, sql } from 'drizzle-orm';
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import { titles, watchHistory } from './db/schema.js';

export type HistoryCursor = {
	watchedAt: string | null;
	seasonNumber: number | null;
	episodeNumber: number | null;
	id: number;
};

export type HistoryDatabase = NodeSQLiteDatabase;

const historyPageSize = 50;
const historySeasonOrder = sql`coalesce(${watchHistory.seasonNumber}, -1)`;
const historyEpisodeOrder = sql`coalesce(${watchHistory.episodeNumber}, -1)`;

export function historyQueryFilter(query?: string) {
	const trimmed = query?.trim();
	return trimmed ? sql`lower(${titles.title}) LIKE ${`%${trimmed.toLowerCase()}%`}` : null;
}

function historyCursorSeason(cursor: HistoryCursor) {
	return cursor.seasonNumber ?? -1;
}

function historyCursorEpisode(cursor: HistoryCursor) {
	return cursor.episodeNumber ?? -1;
}

function historyAfter(cursor: HistoryCursor) {
	if (!cursor.watchedAt) {
		return and(isNotNull(watchHistory.watchedAt), lt(watchHistory.id, cursor.id))!;
	}
	const season = historyCursorSeason(cursor);
	const episode = historyCursorEpisode(cursor);
	return and(
		isNotNull(watchHistory.watchedAt),
		sql`(
			${watchHistory.watchedAt} < ${cursor.watchedAt}
			OR (
				${watchHistory.watchedAt} = ${cursor.watchedAt}
				AND ${historySeasonOrder} < ${season}
			)
			OR (
				${watchHistory.watchedAt} = ${cursor.watchedAt}
				AND ${historySeasonOrder} = ${season}
				AND ${historyEpisodeOrder} < ${episode}
			)
			OR (
				${watchHistory.watchedAt} = ${cursor.watchedAt}
				AND ${historySeasonOrder} = ${season}
				AND ${historyEpisodeOrder} = ${episode}
				AND ${watchHistory.id} < ${cursor.id}
			)
		)`
	)!;
}

export const historySelect = {
	id: watchHistory.id,
	kind: titles.kind,
	tmdbId: titles.tmdbId,
	title: titles.title,
	posterPath: titles.posterPath,
	seasonNumber: watchHistory.seasonNumber,
	episodeNumber: watchHistory.episodeNumber,
	watchedAt: watchHistory.watchedAt,
	source: watchHistory.source
};

export async function listWatchHistoryPage(
	database: HistoryDatabase,
	userId: string,
	options?: { cursor?: HistoryCursor | null; limit?: number; query?: string }
) {
	const limit = options?.limit ?? historyPageSize;
	const filters = [eq(watchHistory.userId, userId), isNotNull(watchHistory.watchedAt)];
	const search = historyQueryFilter(options?.query);
	if (search) filters.push(search);
	if (options?.cursor) filters.push(historyAfter(options.cursor));

	const rows = await database
		.select(historySelect)
		.from(watchHistory)
		.innerJoin(titles, eq(titles.id, watchHistory.titleId))
		.where(and(...filters))
		.orderBy(
			desc(watchHistory.watchedAt),
			desc(historySeasonOrder),
			desc(historyEpisodeOrder),
			desc(watchHistory.id)
		)
		.limit(limit + 1);

	const countFilters = [eq(watchHistory.userId, userId)];
	if (search) countFilters.push(search);
	const [{ totalCount }] = await database
		.select({ totalCount: count() })
		.from(watchHistory)
		.innerJoin(titles, eq(titles.id, watchHistory.titleId))
		.where(and(...countFilters));

	const hasMore = rows.length > limit;
	return {
		items: hasMore ? rows.slice(0, limit) : rows,
		hasMore,
		totalCount
	};
}
