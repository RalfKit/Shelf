import { and, count, desc, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import { isHistorySource, type HistorySource } from '#lib/media.js';
import { listPageSize } from '#lib/list-page.js';
import { titles, watchHistory } from './db/schema.js';

export type HistoryCursor = {
	watchedAt: string | null;
	seasonNumber: number | null;
	episodeNumber: number | null;
	id: number;
};

export type HistoryTab = 'dated' | 'undated';

export type HistoryDatabase = NodeSQLiteDatabase;

const historySeasonOrder = sql`coalesce(${watchHistory.seasonNumber}, -1)`;
const historyEpisodeOrder = sql`coalesce(${watchHistory.episodeNumber}, -1)`;

export function historyQueryFilter(query?: string) {
	const trimmed = query?.trim();
	return trimmed ? sql`lower(${titles.title}) LIKE ${`%${trimmed.toLowerCase()}%`}` : null;
}

export function parseHistoryTab(value: string | null): HistoryTab {
	return value === 'undated' ? 'undated' : 'dated';
}

export function parseHistorySource(value: string | null): HistorySource | null {
	return value && isHistorySource(value) ? value : null;
}

function historyCursorSeason(cursor: HistoryCursor) {
	return cursor.seasonNumber ?? -1;
}

function historyCursorEpisode(cursor: HistoryCursor) {
	return cursor.episodeNumber ?? -1;
}

function historyAfter(cursor: HistoryCursor, tab: HistoryTab) {
	if (tab === 'undated') return lt(watchHistory.id, cursor.id);
	if (!cursor.watchedAt) return lt(watchHistory.id, cursor.id);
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

function historyFilters(
	userId: string,
	options: { tab: HistoryTab; query?: string; source?: HistorySource | null }
) {
	const filters = [
		eq(watchHistory.userId, userId),
		options.tab === 'undated' ? isNull(watchHistory.watchedAt) : isNotNull(watchHistory.watchedAt)
	];
	const search = historyQueryFilter(options.query);
	if (search) filters.push(search);
	if (options.source) filters.push(eq(watchHistory.source, options.source));
	return { filters, search };
}

export async function listWatchHistoryPage(
	database: HistoryDatabase,
	userId: string,
	options?: {
		cursor?: HistoryCursor | null;
		limit?: number;
		query?: string;
		tab?: HistoryTab;
		source?: HistorySource | null;
	}
) {
	const tab = options?.tab ?? 'dated';
	const limit = options?.limit ?? listPageSize;
	const { filters, search } = historyFilters(userId, {
		tab,
		query: options?.query,
		source: options?.source
	});
	if (options?.cursor) filters.push(historyAfter(options.cursor, tab));

	const order =
		tab === 'undated'
			? [desc(watchHistory.id)]
			: [
					desc(watchHistory.watchedAt),
					desc(historySeasonOrder),
					desc(historyEpisodeOrder),
					desc(watchHistory.id)
				];

	const rows = await database
		.select(historySelect)
		.from(watchHistory)
		.innerJoin(titles, eq(titles.id, watchHistory.titleId))
		.where(and(...filters))
		.orderBy(...order)
		.limit(limit + 1);

	const countFilters = [
		eq(watchHistory.userId, userId),
		tab === 'undated' ? isNull(watchHistory.watchedAt) : isNotNull(watchHistory.watchedAt)
	];
	if (search) countFilters.push(search);
	if (options?.source) countFilters.push(eq(watchHistory.source, options.source));

	const countQuery = database.select({ totalCount: count() }).from(watchHistory);
	const [{ totalCount }] = search
		? await countQuery
				.innerJoin(titles, eq(titles.id, watchHistory.titleId))
				.where(and(...countFilters))
		: await countQuery.where(and(...countFilters));

	const hasMore = rows.length > limit;
	return {
		items: hasMore ? rows.slice(0, limit) : rows,
		hasMore,
		totalCount
	};
}

export async function listWatchHistoryTabCounts(
	database: HistoryDatabase,
	userId: string,
	options?: { query?: string; source?: HistorySource | null }
) {
	const search = historyQueryFilter(options?.query);
	const filters = [eq(watchHistory.userId, userId)];
	if (search) filters.push(search);
	if (options?.source) filters.push(eq(watchHistory.source, options.source));

	const query = database
		.select({
			datedCount: sql<number>`sum(case when ${watchHistory.watchedAt} is not null then 1 else 0 end)`,
			undatedCount: sql<number>`sum(case when ${watchHistory.watchedAt} is null then 1 else 0 end)`
		})
		.from(watchHistory);
	const [row] = search
		? await query.innerJoin(titles, eq(titles.id, watchHistory.titleId)).where(and(...filters))
		: await query.where(and(...filters));

	return {
		datedCount: Number(row?.datedCount ?? 0),
		undatedCount: Number(row?.undatedCount ?? 0)
	};
}

export async function listWatchHistorySources(
	database: HistoryDatabase,
	userId: string,
	tab: HistoryTab
) {
	const rows = await database
		.selectDistinct({ source: watchHistory.source })
		.from(watchHistory)
		.where(
			and(
				eq(watchHistory.userId, userId),
				tab === 'undated' ? isNull(watchHistory.watchedAt) : isNotNull(watchHistory.watchedAt)
			)
		);
	return rows
		.map((row) => row.source)
		.filter((source): source is HistorySource => isHistorySource(source))
		.sort((left, right) => left.localeCompare(right));
}
