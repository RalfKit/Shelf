import {
	addUtcMonths,
	formatMonthLabel,
	monthKey,
	monthKeysBetween,
	statsPeriodLabel,
	yearKeysBetween,
	type StatsSelection
} from '#lib/stats.js';
import { and, eq, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import { episodes, seasons, titles, watchHistory } from './db/schema.js';

export type StatsDatabase = NodeSQLiteDatabase;

export type GenreStat = {
	name: string;
	watchCount: number;
	minutes: number;
};

export type TimelineBucket = {
	key: string;
	label: string;
	watchCount: number;
	minutes: number;
};

export type WatchStats = {
	selection: StatsSelection;
	periodLabel: string;
	availableYears: number[];
	hasHistory: boolean;
	totals: {
		watchCount: number;
		movieWatchCount: number;
		episodeWatchCount: number;
		uniqueTitles: number;
		rewatchCount: number;
		watchedMinutes: number;
		movieMinutes: number;
		episodeMinutes: number;
		missingRuntimeCount: number;
		undatedCount: number;
		timelineExcludedCount: number;
	};
	genres: GenreStat[];
	timeline: TimelineBucket[];
	timelineGrain: 'month' | 'year';
};

const runtimeMinutesSql = sql<number | null>`
	CASE
		WHEN ${titles.kind} = 'movie' THEN
			CASE WHEN ${titles.runtimeMinutes} > 0 THEN ${titles.runtimeMinutes} ELSE NULL END
		WHEN ${episodes.runtimeMinutes} > 0 THEN ${episodes.runtimeMinutes}
		WHEN ${titles.runtimeMinutes} > 0 THEN ${titles.runtimeMinutes}
		ELSE NULL
	END
`;

function asInt(value: unknown) {
	const number = typeof value === 'number' ? value : Number(value ?? 0);
	return Number.isFinite(number) ? number : 0;
}

function monthKeySql(column: SQL | SQLWrapper) {
	return sql<string | null>`CASE
		WHEN ${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]*' THEN substr(${column}, 1, 7)
		WHEN ${column} NOT GLOB '*[^0-9]*'
			AND length(${column}) IN (10, 13)
			AND CAST(${column} AS INTEGER) > 86400
		THEN strftime(
			'%Y-%m',
			datetime(
				CASE
					WHEN length(${column}) = 13 THEN CAST(${column} AS INTEGER) / 1000
					ELSE CAST(${column} AS INTEGER)
				END,
				'unixepoch'
			)
		)
		ELSE NULL
	END`;
}

function yearKeySql(column: SQL | SQLWrapper) {
	return sql<string | null>`CASE
		WHEN ${monthKeySql(column)} IS NOT NULL THEN substr(${monthKeySql(column)}, 1, 4)
		ELSE NULL
	END`;
}

function joinedWatches(database: StatsDatabase, userId: string) {
	return database
		.select({
			id: watchHistory.id,
			titleId: watchHistory.titleId,
			kind: titles.kind,
			seasonNumber: watchHistory.seasonNumber,
			episodeNumber: watchHistory.episodeNumber,
			watchedAt: watchHistory.watchedAt,
			runtimeMinutes: runtimeMinutesSql.as('runtime_minutes')
		})
		.from(watchHistory)
		.innerJoin(titles, eq(titles.id, watchHistory.titleId))
		.leftJoin(
			seasons,
			and(eq(seasons.titleId, titles.id), eq(seasons.seasonNumber, watchHistory.seasonNumber))
		)
		.leftJoin(
			episodes,
			and(eq(episodes.seasonId, seasons.id), eq(episodes.episodeNumber, watchHistory.episodeNumber))
		)
		.where(eq(watchHistory.userId, userId))
		.as('watches');
}

function rangeFilters(watchedAt: SQL | SQLWrapper, range: { from: string; to: string } | null) {
	if (!range) return [];
	const month = monthKeySql(watchedAt);
	return [sql`${month} IS NOT NULL`, sql`${month} >= ${range.from}`, sql`${month} <= ${range.to}`];
}

async function loadTotals(
	database: StatsDatabase,
	userId: string,
	range: { from: string; to: string } | null
) {
	const watches = joinedWatches(database, userId);
	const month = monthKeySql(watches.watchedAt);
	const [row] = await database
		.select({
			watchCount: sql<number>`count(*)`,
			movieWatchCount: sql<number>`coalesce(sum(case when ${watches.kind} = 'movie' then 1 else 0 end), 0)`,
			episodeWatchCount: sql<number>`coalesce(sum(case when ${watches.kind} = 'series' then 1 else 0 end), 0)`,
			uniqueTitles: sql<number>`count(distinct ${watches.titleId})`,
			uniqueItems: sql<number>`count(distinct ${watches.titleId} || ':' || coalesce(${watches.seasonNumber}, -1) || ':' || coalesce(${watches.episodeNumber}, -1))`,
			watchedMinutes: sql<number>`coalesce(sum(${watches.runtimeMinutes}), 0)`,
			movieMinutes: sql<number>`coalesce(sum(case when ${watches.kind} = 'movie' then ${watches.runtimeMinutes} else 0 end), 0)`,
			episodeMinutes: sql<number>`coalesce(sum(case when ${watches.kind} = 'series' then ${watches.runtimeMinutes} else 0 end), 0)`,
			missingRuntimeCount: sql<number>`coalesce(sum(case when ${watches.runtimeMinutes} is null then 1 else 0 end), 0)`,
			undatedCount: sql<number>`coalesce(sum(case when ${watches.watchedAt} is null then 1 else 0 end), 0)`,
			timelineExcludedCount: sql<number>`coalesce(sum(case when ${month} is null then 1 else 0 end), 0)`
		})
		.from(watches)
		.where(range ? and(...rangeFilters(watches.watchedAt, range)) : undefined);

	const watchCount = asInt(row?.watchCount);
	const uniqueItems = asInt(row?.uniqueItems);
	return {
		watchCount,
		movieWatchCount: asInt(row?.movieWatchCount),
		episodeWatchCount: asInt(row?.episodeWatchCount),
		uniqueTitles: asInt(row?.uniqueTitles),
		rewatchCount: Math.max(0, watchCount - uniqueItems),
		watchedMinutes: asInt(row?.watchedMinutes),
		movieMinutes: asInt(row?.movieMinutes),
		episodeMinutes: asInt(row?.episodeMinutes),
		missingRuntimeCount: asInt(row?.missingRuntimeCount),
		undatedCount: asInt(row?.undatedCount),
		timelineExcludedCount: asInt(row?.timelineExcludedCount)
	};
}

async function loadGenres(
	database: StatsDatabase,
	userId: string,
	range: { from: string; to: string } | null
) {
	const month = monthKeySql(sql`watch_history.watched_at`);
	const rangeSql = range
		? sql`AND ${month} IS NOT NULL AND ${month} >= ${range.from} AND ${month} <= ${range.to}`
		: sql``;

	const rows = (await database.all(sql`
		SELECT
			trim(genre.value) AS name,
			count(*) AS watch_count,
			coalesce(sum(
				CASE
					WHEN titles.kind = 'movie' THEN
						CASE WHEN titles.runtime_minutes > 0 THEN titles.runtime_minutes ELSE NULL END
					WHEN episodes.runtime_minutes > 0 THEN episodes.runtime_minutes
					WHEN titles.runtime_minutes > 0 THEN titles.runtime_minutes
					ELSE NULL
				END
			), 0) AS minutes
		FROM watch_history
		INNER JOIN titles ON titles.id = watch_history.title_id
		LEFT JOIN seasons
			ON seasons.title_id = titles.id
			AND seasons.season_number = watch_history.season_number
		LEFT JOIN episodes
			ON episodes.season_id = seasons.id
			AND episodes.episode_number = watch_history.episode_number
		INNER JOIN json_each(
			CASE WHEN json_valid(titles.genres) THEN titles.genres ELSE '[]' END
		) AS genre
		WHERE watch_history.user_id = ${userId}
			AND typeof(genre.value) = 'text'
			AND trim(genre.value) != ''
			${rangeSql}
		GROUP BY trim(genre.value)
		ORDER BY watch_count DESC, minutes DESC, name ASC
		LIMIT 10
	`)) as { name: string; watch_count: number; minutes: number }[];

	return rows.map((row) => ({
		name: row.name,
		watchCount: asInt(row.watch_count),
		minutes: asInt(row.minutes)
	}));
}

async function loadTimelineRows(
	database: StatsDatabase,
	userId: string,
	grain: 'month' | 'year',
	range: { from: string; to: string } | null
) {
	const watches = joinedWatches(database, userId);
	const key = grain === 'month' ? monthKeySql(watches.watchedAt) : yearKeySql(watches.watchedAt);
	const filters = [
		sql`${monthKeySql(watches.watchedAt)} IS NOT NULL`,
		...rangeFilters(watches.watchedAt, range)
	];

	return database
		.select({
			key: sql<string>`${key}`,
			watchCount: sql<number>`count(*)`,
			minutes: sql<number>`coalesce(sum(${watches.runtimeMinutes}), 0)`
		})
		.from(watches)
		.where(and(...filters))
		.groupBy(key)
		.orderBy(key);
}

async function loadAvailableYears(database: StatsDatabase, userId: string) {
	const year = yearKeySql(watchHistory.watchedAt);
	const rows = await database
		.select({ year: sql<string>`${year}` })
		.from(watchHistory)
		.where(and(eq(watchHistory.userId, userId), sql`${year} IS NOT NULL`))
		.groupBy(year)
		.orderBy(year);
	return rows.map((row) => Number(row.year)).filter((value) => Number.isInteger(value));
}

function fillTimeline(
	keys: string[],
	rows: { key: string; watchCount: number; minutes: number }[],
	grain: 'month' | 'year'
): TimelineBucket[] {
	const byKey = new Map(rows.map((row) => [row.key, row]));
	return keys.map((key) => {
		const row = byKey.get(key);
		return {
			key,
			label: grain === 'year' ? key : formatMonthLabel(key),
			watchCount: asInt(row?.watchCount),
			minutes: asInt(row?.minutes)
		};
	});
}

function selectedRange(selection: StatsSelection, now: Date): { from: string; to: string } | null {
	if (selection.view === 'years') return null;
	if (selection.year === '12m') {
		const start = addUtcMonths(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), -11);
		return { from: monthKey(start), to: monthKey(now) };
	}
	return { from: `${selection.year}-01`, to: `${selection.year}-12` };
}

export async function loadWatchStats(
	database: StatsDatabase,
	userId: string,
	selection: StatsSelection,
	now = new Date()
): Promise<WatchStats> {
	const availableYears = await loadAvailableYears(database, userId);
	const resolved: StatsSelection =
		selection.view === 'months' &&
		selection.year !== '12m' &&
		availableYears.length > 0 &&
		!availableYears.includes(selection.year)
			? { view: 'months', year: availableYears.at(-1) ?? '12m' }
			: selection;

	const range = selectedRange(resolved, now);
	const historyTotals = await loadTotals(database, userId, null);
	const totals = range ? await loadTotals(database, userId, range) : historyTotals;
	const genres = totals.watchCount === 0 ? [] : await loadGenres(database, userId, range);

	const timelineGrain = resolved.view === 'years' ? 'year' : 'month';
	let keys: string[] = [];
	if (timelineGrain === 'year') {
		if (availableYears.length > 0) {
			const startYear = availableYears[0] ?? now.getUTCFullYear();
			const endYear = Math.max(availableYears.at(-1) ?? startYear, now.getUTCFullYear());
			keys = yearKeysBetween(startYear, endYear);
		}
	} else if (range) {
		keys = monthKeysBetween(range.from, range.to);
	}

	const timelineRows =
		keys.length === 0 ? [] : await loadTimelineRows(database, userId, timelineGrain, range);

	return {
		selection: resolved,
		periodLabel: statsPeriodLabel(resolved),
		availableYears,
		hasHistory: historyTotals.watchCount > 0,
		totals: {
			...totals,
			undatedCount: historyTotals.undatedCount,
			timelineExcludedCount: historyTotals.timelineExcludedCount
		},
		genres,
		timeline: fillTimeline(keys, timelineRows, timelineGrain),
		timelineGrain
	};
}
