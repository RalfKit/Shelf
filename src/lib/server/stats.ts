import {
	addUtcMonths,
	formatMonthLabel,
	formatMonthYearLabel,
	monthKey,
	monthKeysBetween,
	yearKeysBetween,
	type StatsPeriod
} from '#lib/stats.js';
import { and, eq, sql } from 'drizzle-orm';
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
	period: StatsPeriod;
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

const datedWatchSql = sql`${watchHistory.watchedAt} IS NOT NULL AND ${watchHistory.watchedAt} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]*'`;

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

async function loadTotals(database: StatsDatabase, userId: string) {
	const watches = joinedWatches(database, userId);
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
			timelineExcludedCount: sql<number>`coalesce(sum(case when ${watches.watchedAt} is null or ${watches.watchedAt} not glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]*' then 1 else 0 end), 0)`
		})
		.from(watches);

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

async function loadGenres(database: StatsDatabase, userId: string) {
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
	fromKey: string | null
) {
	const watches = joinedWatches(database, userId);
	const filters = [
		sql`${watches.watchedAt} IS NOT NULL`,
		sql`${watches.watchedAt} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]*'`
	];
	if (fromKey) {
		filters.push(
			grain === 'month'
				? sql`substr(${watches.watchedAt}, 1, 7) >= ${fromKey}`
				: sql`substr(${watches.watchedAt}, 1, 4) >= ${fromKey}`
		);
	}

	return database
		.select({
			key:
				grain === 'month'
					? sql<string>`substr(${watches.watchedAt}, 1, 7)`
					: sql<string>`substr(${watches.watchedAt}, 1, 4)`,
			watchCount: sql<number>`count(*)`,
			minutes: sql<number>`coalesce(sum(${watches.runtimeMinutes}), 0)`
		})
		.from(watches)
		.where(and(...filters))
		.groupBy(
			grain === 'month'
				? sql`substr(${watches.watchedAt}, 1, 7)`
				: sql`substr(${watches.watchedAt}, 1, 4)`
		)
		.orderBy(
			grain === 'month'
				? sql`substr(${watches.watchedAt}, 1, 7)`
				: sql`substr(${watches.watchedAt}, 1, 4)`
		);
}

async function earliestDatedKey(database: StatsDatabase, userId: string, grain: 'month' | 'year') {
	const [row] = await database
		.select({
			key:
				grain === 'month'
					? sql<string | null>`min(substr(${watchHistory.watchedAt}, 1, 7))`
					: sql<string | null>`min(substr(${watchHistory.watchedAt}, 1, 4))`
		})
		.from(watchHistory)
		.where(and(eq(watchHistory.userId, userId), datedWatchSql));
	return row?.key ?? null;
}

function fillTimeline(
	keys: string[],
	rows: { key: string; watchCount: number; minutes: number }[],
	grain: 'month' | 'year',
	compactMonths: boolean
): TimelineBucket[] {
	const byKey = new Map(rows.map((row) => [row.key, row]));
	return keys.map((key) => {
		const row = byKey.get(key);
		return {
			key,
			label:
				grain === 'year' ? key : compactMonths ? formatMonthLabel(key) : formatMonthYearLabel(key),
			watchCount: asInt(row?.watchCount),
			minutes: asInt(row?.minutes)
		};
	});
}

export async function loadWatchStats(
	database: StatsDatabase,
	userId: string,
	period: StatsPeriod,
	now = new Date()
): Promise<WatchStats> {
	const totals = await loadTotals(database, userId);
	const genres = totals.watchCount === 0 ? [] : await loadGenres(database, userId);

	let timelineGrain: 'month' | 'year' = period === 'years' ? 'year' : 'month';
	let keys: string[] = [];
	let fromKey: string | null = null;

	if (period === '12m') {
		const start = addUtcMonths(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), -11);
		fromKey = monthKey(start);
		keys = monthKeysBetween(fromKey, monthKey(now));
	} else if (period === 'years') {
		const startYear = Number(
			(await earliestDatedKey(database, userId, 'year')) ?? now.getUTCFullYear()
		);
		keys = yearKeysBetween(startYear, now.getUTCFullYear());
	} else {
		const startMonth = await earliestDatedKey(database, userId, 'month');
		if (startMonth) {
			const span = monthKeysBetween(startMonth, monthKey(now));
			if (span.length > 12) {
				timelineGrain = 'year';
				keys = yearKeysBetween(Number(startMonth.slice(0, 4)), now.getUTCFullYear());
			} else {
				keys = span;
			}
		}
	}

	const timelineRows =
		keys.length === 0
			? []
			: await loadTimelineRows(database, userId, timelineGrain, period === '12m' ? fromKey : null);

	return {
		period,
		hasHistory: totals.watchCount > 0,
		totals,
		genres,
		timeline: fillTimeline(keys, timelineRows, timelineGrain, timelineGrain === 'month'),
		timelineGrain
	};
}
