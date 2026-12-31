import { listPageSize } from '#lib/list-page.js';
import {
	isManualStatus,
	isWatchStatus,
	kindFor,
	mediaTypeFor,
	yearFrom,
	type DateChoice,
	type HistorySource,
	type ManualStatus,
	type MediaType,
	type TitleInfo,
	type TitleKind,
	type WatchStatus
} from '#lib/media.js';
import { and, desc, eq, gte, inArray, isNotNull, isNull, max, ne, or } from 'drizzle-orm';
import { db } from './db/index.js';
import { ratings, titles, user, watchHistory, watchlist } from './db/schema.js';
import {
	listWatchHistoryPage as listHistoryPage,
	listWatchHistorySources as listHistorySources,
	listWatchHistoryTabCounts as listHistoryTabCounts,
	type HistoryCursor,
	type HistoryTab
} from './history-page.js';
import { computeEffectiveStatus, countWatchProgress } from './status.js';
import { seriesProgressForTitles } from './series-episodes.js';
import { timestampsForChoice } from './watch-dates.js';
import { shouldSkipWatchInsert } from './watch-insert.js';
import { rememberJellyfinHandledPlay } from './jellyfin-handled.js';
import {
	remonitorAfterHistoryDelete,
	syncArrForWatchStatusChange,
	unmonitorWatchedTitles
} from './arr-unmonitor.js';

export type { HistoryCursor };

export { shouldSkipWatchInsert };

export type MetadataLanguage = 'de' | 'en';

function stamp() {
	return new Date().toISOString();
}

/** Shelf stores ratings as integers 1–10 (half-stars). High ratings start at 7. */
export const highRatingMinScore = 7;

function asGenres(value: unknown) {
	if (!Array.isArray(value)) return [];
	return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

export async function hideTrackedRecommendationsFor(userId: string) {
	const [row] = await db
		.select({ hideTrackedRecommendations: user.hideTrackedRecommendations })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	return row?.hideTrackedRecommendations ?? true;
}

export async function trackedTitleKeys(userId: string) {
	const keys = new Set<string>();
	const listed = await db
		.select({ kind: titles.kind, tmdbId: titles.tmdbId })
		.from(watchlist)
		.innerJoin(titles, eq(titles.id, watchlist.titleId))
		.where(eq(watchlist.userId, userId));
	const watched = await db
		.select({ kind: titles.kind, tmdbId: titles.tmdbId })
		.from(watchHistory)
		.innerJoin(titles, eq(titles.id, watchHistory.titleId))
		.where(eq(watchHistory.userId, userId));
	for (const row of [...listed, ...watched]) {
		keys.add(`${mediaTypeFor(row.kind)}-${row.tmdbId}`);
	}
	return keys;
}

export async function pauseAfterDaysFor(userId: string) {
	const [row] = await db
		.select({ pauseAfterDays: user.pauseAfterDays })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	return row?.pauseAfterDays ?? 14;
}

export async function themeFor(userId: string) {
	const [row] = await db
		.select({ theme: user.theme })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	return row?.theme ?? null;
}

export async function metadataLanguageFor(userId: string): Promise<MetadataLanguage | null> {
	const [row] = await db
		.select({ metadataLanguage: user.metadataLanguage })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	if (!row) return null;
	return row.metadataLanguage === 'en' ? 'en' : 'de';
}

export async function cacheTitleTvdbId(tmdbId: number, tvdbId: number) {
	await db
		.update(titles)
		.set({ tvdbId })
		.where(and(eq(titles.kind, 'series'), eq(titles.tmdbId, tmdbId)));
}

export async function findSeriesByTvdbId(tvdbId: number) {
	const [row] = await db
		.select()
		.from(titles)
		.where(and(eq(titles.kind, 'series'), eq(titles.tvdbId, tvdbId)))
		.limit(1);
	return row ?? null;
}

export async function findTitleById(titleId: number) {
	const [row] = await db.select().from(titles).where(eq(titles.id, titleId)).limit(1);
	return row ?? null;
}

export async function findTitle(kind: TitleKind, tmdbId: number) {
	const [row] = await db
		.select()
		.from(titles)
		.where(and(eq(titles.kind, kind), eq(titles.tmdbId, tmdbId)))
		.limit(1);
	return row ?? null;
}

export function titleFromRow(row: typeof titles.$inferSelect): TitleInfo {
	const mediaType = mediaTypeFor(row.kind);
	return {
		mediaType,
		tmdbId: row.tmdbId,
		title: row.title,
		originalTitle: row.originalTitle,
		overview: row.overview,
		releaseDate: row.releaseDate,
		year: yearFrom(row.releaseDate),
		runtimeMinutes: row.runtimeMinutes,
		tmdbStatus: row.tmdbStatus,
		posterPath: row.posterPath,
		backdropPath: row.backdropPath,
		genres: asGenres(row.genres),
		seasonCount: null,
		episodeCount: row.episodeCount,
		seasons: [],
		cast: [],
		videos: [],
		collection: null,
		similar: []
	};
}

function sameTitleMetadata(
	stored: typeof titles.$inferSelect,
	title: TitleInfo,
	language: MetadataLanguage
) {
	return (
		stored.title === title.title &&
		stored.originalTitle === title.originalTitle &&
		stored.overview === title.overview &&
		stored.releaseDate === title.releaseDate &&
		stored.runtimeMinutes === title.runtimeMinutes &&
		stored.tmdbStatus === title.tmdbStatus &&
		stored.episodeCount === title.episodeCount &&
		stored.posterPath === title.posterPath &&
		stored.backdropPath === title.backdropPath &&
		stored.metadataLanguage === language &&
		JSON.stringify(asGenres(stored.genres)) === JSON.stringify(title.genres)
	);
}

export async function upsertTitle(title: TitleInfo, language: MetadataLanguage) {
	const now = stamp();
	const kind = kindFor(title.mediaType);
	const existing = await findTitle(kind, title.tmdbId);
	if (existing && sameTitleMetadata(existing, title, language)) {
		await db.update(titles).set({ metadataRefreshedAt: now }).where(eq(titles.id, existing.id));
		return existing.id;
	}

	const values = {
		kind,
		tmdbId: title.tmdbId,
		title: title.title,
		originalTitle: title.originalTitle,
		overview: title.overview,
		releaseDate: title.releaseDate,
		runtimeMinutes: title.runtimeMinutes,
		tmdbStatus: title.tmdbStatus,
		episodeCount: title.episodeCount,
		posterPath: title.posterPath,
		backdropPath: title.backdropPath,
		genres: title.genres,
		metadataLanguage: language,
		metadataRefreshedAt: now,
		updatedAt: now
	};
	await db
		.insert(titles)
		.values(values)
		.onConflictDoUpdate({
			target: [titles.kind, titles.tmdbId],
			set: {
				title: values.title,
				originalTitle: values.originalTitle,
				overview: values.overview,
				releaseDate: values.releaseDate,
				runtimeMinutes: values.runtimeMinutes,
				tmdbStatus: values.tmdbStatus,
				episodeCount: values.episodeCount,
				posterPath: values.posterPath,
				backdropPath: values.backdropPath,
				genres: values.genres,
				metadataLanguage: values.metadataLanguage,
				metadataRefreshedAt: values.metadataRefreshedAt,
				updatedAt: values.updatedAt
			}
		});

	const stored = await findTitle(values.kind, values.tmdbId);
	if (!stored) throw new Error('Titel konnte nicht gespeichert werden.');
	return stored.id;
}

async function historyStatsFor(userId: string, titleIds: number[]) {
	const stats = new Map<
		number,
		{
			movieWatchCount: number;
			distinctRegularEpisodes: number;
			latestDatedWatchedAt: string | null;
			episodeCount: number | null;
		}
	>();
	if (titleIds.length === 0) return stats;

	const rows = await db
		.select({
			titleId: watchHistory.titleId,
			seasonNumber: watchHistory.seasonNumber,
			episodeNumber: watchHistory.episodeNumber,
			watchedAt: watchHistory.watchedAt
		})
		.from(watchHistory)
		.where(and(eq(watchHistory.userId, userId), inArray(watchHistory.titleId, titleIds)));

	const grouped = new Map<number, typeof rows>();
	for (const row of rows) {
		const list = grouped.get(row.titleId) ?? [];
		list.push(row);
		grouped.set(row.titleId, list);
	}

	const titleRows = await db
		.select({
			id: titles.id,
			kind: titles.kind,
			episodeCount: titles.episodeCount
		})
		.from(titles)
		.where(inArray(titles.id, titleIds));
	const seriesIds = titleRows.filter((row) => row.kind === 'series').map((row) => row.id);
	const fallbackCounts = new Map(titleRows.map((row) => [row.id, row.episodeCount]));
	const seriesStats = await seriesProgressForTitles(seriesIds, rows, fallbackCounts);

	for (const titleId of titleIds) {
		const titleRowsForId = grouped.get(titleId) ?? [];
		const series = seriesStats.get(titleId);
		if (series) {
			stats.set(titleId, series);
			continue;
		}
		stats.set(titleId, {
			...countWatchProgress(titleRowsForId),
			episodeCount: fallbackCounts.get(titleId) ?? null
		});
	}
	return stats;
}

export async function effectiveStatusForTitle(userId: string, titleId: number) {
	const [title] = await db.select().from(titles).where(eq(titles.id, titleId)).limit(1);
	if (!title)
		return { watchStatus: null, listed: false, manualStatus: null as ManualStatus | null };

	const [listed] = await db
		.select({ status: watchlist.status, manualStatus: watchlist.manualStatus })
		.from(watchlist)
		.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)))
		.limit(1);
	const stats = (await historyStatsFor(userId, [titleId])).get(titleId);
	const manualStatus =
		listed?.manualStatus && isManualStatus(listed.manualStatus) ? listed.manualStatus : null;
	const watchStatus = computeEffectiveStatus({
		kind: title.kind,
		onWatchlist: Boolean(listed),
		manualStatus,
		episodeCount: stats?.episodeCount ?? title.episodeCount,
		movieWatchCount: stats?.movieWatchCount ?? 0,
		distinctRegularEpisodes: stats?.distinctRegularEpisodes ?? 0,
		latestDatedWatchedAt: stats?.latestDatedWatchedAt ?? null,
		pauseAfterDays: await pauseAfterDaysFor(userId)
	});
	return { watchStatus, listed: Boolean(listed), manualStatus };
}

export async function titleState(userId: string, kind: TitleKind, tmdbId: number) {
	const [row] = await db
		.select({ id: titles.id, score: ratings.score })
		.from(titles)
		.leftJoin(ratings, and(eq(ratings.titleId, titles.id), eq(ratings.userId, userId)))
		.where(and(eq(titles.kind, kind), eq(titles.tmdbId, tmdbId)))
		.limit(1);

	if (!row) return { watchStatus: null, listed: false, manualStatus: null, rating: null };
	const status = await effectiveStatusForTitle(userId, row.id);
	return { ...status, rating: row.score ?? null };
}

export async function saveWatchStatus(
	userId: string,
	title: TitleInfo,
	language: MetadataLanguage,
	status: WatchStatus
) {
	const titleId = await upsertTitle(title, language);
	const [previous] = await db
		.select({ status: watchlist.status })
		.from(watchlist)
		.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)))
		.limit(1);
	const updatedAt = stamp();
	await db
		.insert(watchlist)
		.values({ userId, titleId, status, addedAt: updatedAt, updatedAt })
		.onConflictDoUpdate({
			target: [watchlist.userId, watchlist.titleId],
			set: { status, updatedAt }
		});
	await syncArrForWatchStatusChange({
		userId,
		titleId,
		previousStatus: previous?.status ?? null,
		nextStatus: status
	});
}

export async function listedWatchStatus(userId: string, kind: TitleKind, tmdbId: number) {
	const stored = await findTitle(kind, tmdbId);
	if (!stored) return null;
	const [row] = await db
		.select({ status: watchlist.status, titleId: watchlist.titleId })
		.from(watchlist)
		.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, stored.id)))
		.limit(1);
	if (!row) return null;
	return { titleId: stored.id, status: row.status, kind, tmdbId };
}

export async function listedWatchStatusByTitleId(userId: string, titleId: number) {
	const [title] = await db.select().from(titles).where(eq(titles.id, titleId)).limit(1);
	if (!title) return null;
	const [row] = await db
		.select({ status: watchlist.status })
		.from(watchlist)
		.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)))
		.limit(1);
	if (!row) return null;
	return {
		titleId,
		status: row.status,
		kind: title.kind,
		tmdbId: title.tmdbId
	};
}

export async function otherUsersHavePlannedTitle(titleId: number, exceptUserId: string) {
	const [row] = await db
		.select({ userId: watchlist.userId })
		.from(watchlist)
		.where(
			and(
				eq(watchlist.titleId, titleId),
				inArray(watchlist.status, ['planned', 'watching']),
				ne(watchlist.userId, exceptUserId)
			)
		)
		.limit(1);
	return Boolean(row);
}

export async function clearWatchStatus(userId: string, kind: TitleKind, tmdbId: number) {
	const stored = await findTitle(kind, tmdbId);
	if (!stored) return;
	await db
		.delete(watchlist)
		.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, stored.id)));
}

export async function titleHasWatchHistory(userId: string, kind: TitleKind, tmdbId: number) {
	const stored = await findTitle(kind, tmdbId);
	if (!stored) return false;
	const [row] = await db
		.select({ id: watchHistory.id })
		.from(watchHistory)
		.where(and(eq(watchHistory.userId, userId), eq(watchHistory.titleId, stored.id)))
		.limit(1);
	return Boolean(row);
}

export async function deleteTitleWatchHistory(userId: string, titleId: number) {
	const jellyfinRows = await db
		.select({
			seasonNumber: watchHistory.seasonNumber,
			episodeNumber: watchHistory.episodeNumber,
			watchedAt: watchHistory.watchedAt
		})
		.from(watchHistory)
		.where(
			and(
				eq(watchHistory.userId, userId),
				eq(watchHistory.titleId, titleId),
				eq(watchHistory.source, 'jellyfin')
			)
		);
	await db
		.delete(watchHistory)
		.where(and(eq(watchHistory.userId, userId), eq(watchHistory.titleId, titleId)));
	for (const row of jellyfinRows) {
		await rememberJellyfinHandledPlay(userId, {
			titleId,
			seasonNumber: row.seasonNumber,
			episodeNumber: row.episodeNumber,
			lastPlayedAt: row.watchedAt
		});
	}
}

export async function saveRating(
	userId: string,
	title: TitleInfo,
	language: MetadataLanguage,
	score: number
) {
	const titleId = await upsertTitle(title, language);
	const updatedAt = stamp();
	await db
		.insert(ratings)
		.values({ userId, titleId, score, updatedAt })
		.onConflictDoUpdate({
			target: [ratings.userId, ratings.titleId],
			set: { score, updatedAt }
		});
}

export async function clearRating(userId: string, kind: TitleKind, tmdbId: number) {
	const stored = await findTitle(kind, tmdbId);
	if (!stored) return;
	await db.delete(ratings).where(and(eq(ratings.userId, userId), eq(ratings.titleId, stored.id)));
}

export async function storedTitleCards(hits: { mediaType: MediaType; id: number }[]) {
	const movieIds = hits.filter((hit) => hit.mediaType === 'movie').map((hit) => hit.id);
	const seriesIds = hits.filter((hit) => hit.mediaType === 'tv').map((hit) => hit.id);
	const filters = [];
	if (movieIds.length > 0)
		filters.push(and(eq(titles.kind, 'movie'), inArray(titles.tmdbId, movieIds)));
	if (seriesIds.length > 0)
		filters.push(and(eq(titles.kind, 'series'), inArray(titles.tmdbId, seriesIds)));

	const stored = new Map<string, { title: string; posterPath: string | null }>();
	if (filters.length === 0) return stored;

	const kindFilter = filters.length === 1 ? filters[0] : or(...filters);
	const rows = await db
		.select({
			kind: titles.kind,
			tmdbId: titles.tmdbId,
			title: titles.title,
			posterPath: titles.posterPath
		})
		.from(titles)
		.where(kindFilter);
	for (const row of rows) {
		stored.set(`${mediaTypeFor(row.kind)}-${row.tmdbId}`, {
			title: row.title,
			posterPath: row.posterPath
		});
	}
	return stored;
}

export async function watchStatusesFor(
	userId: string,
	hits: { mediaType: MediaType; id: number }[]
) {
	const movieIds = hits.filter((hit) => hit.mediaType === 'movie').map((hit) => hit.id);
	const seriesIds = hits.filter((hit) => hit.mediaType === 'tv').map((hit) => hit.id);
	const filters = [];
	if (movieIds.length > 0)
		filters.push(and(eq(titles.kind, 'movie'), inArray(titles.tmdbId, movieIds)));
	if (seriesIds.length > 0)
		filters.push(and(eq(titles.kind, 'series'), inArray(titles.tmdbId, seriesIds)));

	const statuses = new Map<string, WatchStatus>();
	if (filters.length === 0) return statuses;

	const kindFilter = filters.length === 1 ? filters[0] : or(...filters);
	const rows = await db
		.select({
			titleId: titles.id,
			kind: titles.kind,
			tmdbId: titles.tmdbId,
			episodeCount: titles.episodeCount,
			manualStatus: watchlist.manualStatus
		})
		.from(watchlist)
		.innerJoin(titles, eq(titles.id, watchlist.titleId))
		.where(and(eq(watchlist.userId, userId), kindFilter));

	const stats = await historyStatsFor(
		userId,
		rows.map((row) => row.titleId)
	);
	const pauseAfterDays = await pauseAfterDaysFor(userId);
	for (const row of rows) {
		const status = computeEffectiveStatus({
			kind: row.kind,
			onWatchlist: true,
			manualStatus: row.manualStatus && isManualStatus(row.manualStatus) ? row.manualStatus : null,
			episodeCount: stats.get(row.titleId)?.episodeCount ?? row.episodeCount,
			movieWatchCount: stats.get(row.titleId)?.movieWatchCount ?? 0,
			distinctRegularEpisodes: stats.get(row.titleId)?.distinctRegularEpisodes ?? 0,
			latestDatedWatchedAt: stats.get(row.titleId)?.latestDatedWatchedAt ?? null,
			pauseAfterDays
		});
		if (!status) continue;
		statuses.set(`${mediaTypeFor(row.kind)}-${row.tmdbId}`, status);
	}
	return statuses;
}

export async function listHighRatings(userId: string) {
	return db
		.select({
			kind: titles.kind,
			tmdbId: titles.tmdbId,
			title: titles.title,
			score: ratings.score,
			updatedAt: ratings.updatedAt
		})
		.from(ratings)
		.innerJoin(titles, eq(titles.id, ratings.titleId))
		.where(and(eq(ratings.userId, userId), gte(ratings.score, highRatingMinScore)))
		.orderBy(desc(ratings.score), desc(ratings.updatedAt));
}

export async function listRecentlyWatchedTitles(userId: string) {
	const lastWatchedAt = max(watchHistory.watchedAt);
	return db
		.select({
			kind: titles.kind,
			tmdbId: titles.tmdbId,
			title: titles.title,
			lastWatchedAt
		})
		.from(watchHistory)
		.innerJoin(titles, eq(titles.id, watchHistory.titleId))
		.where(
			and(
				eq(watchHistory.userId, userId),
				isNotNull(watchHistory.watchedAt),
				ne(watchHistory.watchedAt, '')
			)
		)
		.groupBy(titles.id, titles.kind, titles.tmdbId, titles.title)
		.orderBy(desc(lastWatchedAt));
}

export async function listWatchlist(userId: string) {
	const rows = await db
		.select({
			titleId: titles.id,
			kind: titles.kind,
			tmdbId: titles.tmdbId,
			title: titles.title,
			releaseDate: titles.releaseDate,
			posterPath: titles.posterPath,
			episodeCount: titles.episodeCount,
			manualStatus: watchlist.manualStatus,
			addedAt: watchlist.addedAt,
			updatedAt: watchlist.updatedAt
		})
		.from(watchlist)
		.innerJoin(titles, eq(titles.id, watchlist.titleId))
		.where(eq(watchlist.userId, userId))
		.orderBy(desc(watchlist.updatedAt));

	const stats = await historyStatsFor(
		userId,
		rows.map((row) => row.titleId)
	);
	const pauseAfterDays = await pauseAfterDaysFor(userId);
	return rows.flatMap((row) => {
		const status = computeEffectiveStatus({
			kind: row.kind,
			onWatchlist: true,
			manualStatus: row.manualStatus && isManualStatus(row.manualStatus) ? row.manualStatus : null,
			episodeCount: stats.get(row.titleId)?.episodeCount ?? row.episodeCount,
			movieWatchCount: stats.get(row.titleId)?.movieWatchCount ?? 0,
			distinctRegularEpisodes: stats.get(row.titleId)?.distinctRegularEpisodes ?? 0,
			latestDatedWatchedAt: stats.get(row.titleId)?.latestDatedWatchedAt ?? null,
			pauseAfterDays
		});
		if (!status) return [];
		return [{ ...row, status }];
	});
}

export async function listWatchlistPage(
	userId: string,
	options?: { status?: WatchStatus | 'all'; offset?: number; limit?: number }
) {
	const status = options?.status && options.status !== 'all' ? options.status : 'all';
	const offset = Math.max(0, options?.offset ?? 0);
	const limit = options?.limit ?? listPageSize;
	const rows = await listWatchlist(userId);
	const counts = {
		all: 0,
		planned: 0,
		watching: 0,
		watched: 0,
		paused: 0,
		dropped: 0
	};
	const items = [];
	for (const row of rows) {
		if (!isWatchStatus(row.status)) continue;
		counts.all += 1;
		counts[row.status] += 1;
		if (status !== 'all' && row.status !== status) continue;
		items.push(row);
	}
	return {
		status,
		counts,
		items: items.slice(offset, offset + limit),
		hasMore: items.length > offset + limit,
		total: items.length
	};
}

export async function updateWatchItem(userId: string, titleId: number, status: WatchStatus) {
	const updated = await db
		.update(watchlist)
		.set({ status, updatedAt: stamp() })
		.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)))
		.returning({ titleId: watchlist.titleId });
	return updated.length > 0;
}

export async function removeWatchItem(userId: string, titleId: number) {
	await db
		.delete(watchlist)
		.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)));
}

export async function movieWatchSummary(userId: string, tmdbId: number) {
	const stored = await findTitle('movie', tmdbId);
	if (!stored) return { count: 0, lastWatchedAt: null as string | null };

	const rows = await db
		.select({ watchedAt: watchHistory.watchedAt })
		.from(watchHistory)
		.where(and(eq(watchHistory.userId, userId), eq(watchHistory.titleId, stored.id)))
		.orderBy(desc(watchHistory.watchedAt), desc(watchHistory.id));

	return {
		count: rows.length,
		lastWatchedAt: rows.find((row) => row.watchedAt)?.watchedAt ?? null
	};
}

export async function trackAfterWatch(userId: string, titleId: number) {
	const updatedAt = stamp();
	const [existing] = await db
		.select({ manualStatus: watchlist.manualStatus })
		.from(watchlist)
		.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)))
		.limit(1);

	if (!existing) {
		await db.insert(watchlist).values({
			userId,
			titleId,
			status: 'watching',
			manualStatus: null,
			addedAt: updatedAt,
			updatedAt
		});
	} else if (existing.manualStatus === 'paused') {
		await db
			.update(watchlist)
			.set({ manualStatus: null, updatedAt })
			.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)));
	}

	const status = await effectiveStatusForTitle(userId, titleId);
	if (status.watchStatus) {
		await db
			.update(watchlist)
			.set({ status: status.watchStatus, updatedAt })
			.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)));
	}
	return status;
}

export async function setManualStatus(
	userId: string,
	title: TitleInfo,
	language: MetadataLanguage,
	manualStatus: ManualStatus | null
) {
	const titleId = await upsertTitle(title, language);
	const [previous] = await db
		.select({ status: watchlist.status })
		.from(watchlist)
		.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)))
		.limit(1);
	const updatedAt = stamp();
	await db
		.insert(watchlist)
		.values({
			userId,
			titleId,
			status: manualStatus ?? 'planned',
			manualStatus,
			addedAt: updatedAt,
			updatedAt
		})
		.onConflictDoUpdate({
			target: [watchlist.userId, watchlist.titleId],
			set: { manualStatus, updatedAt }
		});
	const status = await effectiveStatusForTitle(userId, titleId);
	if (status.watchStatus) {
		await db
			.update(watchlist)
			.set({ status: status.watchStatus, updatedAt })
			.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)));
	}
	await syncArrForWatchStatusChange({
		userId,
		titleId,
		previousStatus: previous?.status ?? null,
		nextStatus: status.watchStatus
	});
	return status;
}

function sameEpisode(
	seasonNumber: number | null | undefined,
	episodeNumber: number | null | undefined
) {
	return and(
		seasonNumber == null
			? isNull(watchHistory.seasonNumber)
			: eq(watchHistory.seasonNumber, seasonNumber),
		episodeNumber == null
			? isNull(watchHistory.episodeNumber)
			: eq(watchHistory.episodeNumber, episodeNumber)
	);
}

async function existingWatchRows(
	userId: string,
	titleId: number,
	seasonNumber: number | null,
	episodeNumber: number | null
) {
	return db
		.select({ watchedAt: watchHistory.watchedAt })
		.from(watchHistory)
		.where(
			and(
				eq(watchHistory.userId, userId),
				eq(watchHistory.titleId, titleId),
				sameEpisode(seasonNumber, episodeNumber)
			)
		);
}

export async function recordMovieWatch(
	userId: string,
	title: TitleInfo,
	language: MetadataLanguage,
	choice: DateChoice = { mode: 'now' }
) {
	const titleId = await upsertTitle(title, language);
	const [watchedAt] = await timestampsForChoice(userId, choice, {
		count: 1,
		runtimes: [title.runtimeMinutes ?? 120],
		releaseDates: [title.releaseDate]
	});
	const existing = await existingWatchRows(userId, titleId, null, null);
	if (!shouldSkipWatchInsert(existing, watchedAt ?? null)) {
		const createdAt = stamp();
		await db.insert(watchHistory).values({
			userId,
			titleId,
			seasonNumber: null,
			episodeNumber: null,
			watchedAt,
			source: 'manual',
			createdAt
		});
	}
	await trackAfterWatch(userId, titleId);
	await unmonitorWatchedTitles(
		userId,
		[{ titleId, seasonNumber: null, episodeNumber: null }],
		'mark-watched'
	);
	const summary = await movieWatchSummary(userId, title.tmdbId);
	const status = await effectiveStatusForTitle(userId, titleId);
	return { ...summary, ...status };
}

export async function listWatchHistoryPage(
	userId: string,
	options?: {
		cursor?: HistoryCursor | null;
		limit?: number;
		query?: string;
		tab?: HistoryTab;
		source?: HistorySource | null;
	}
) {
	return listHistoryPage(db, userId, options);
}

export async function listWatchHistoryTabCounts(
	userId: string,
	options?: { query?: string; source?: HistorySource | null }
) {
	return listHistoryTabCounts(db, userId, options);
}

export async function listWatchHistorySources(userId: string, tab: HistoryTab) {
	return listHistorySources(db, userId, tab);
}

export async function listWatchHistory(userId: string) {
	const page = await listWatchHistoryPage(userId, { limit: 10_000 });
	return page.items;
}

export async function episodeWatchCounts(userId: string, titleId: number) {
	return db
		.select({
			seasonNumber: watchHistory.seasonNumber,
			episodeNumber: watchHistory.episodeNumber,
			watchedAt: watchHistory.watchedAt
		})
		.from(watchHistory)
		.where(
			and(
				eq(watchHistory.userId, userId),
				eq(watchHistory.titleId, titleId),
				isNotNull(watchHistory.seasonNumber),
				isNotNull(watchHistory.episodeNumber)
			)
		);
}

export async function insertEpisodeWatches(
	userId: string,
	titleId: number,
	entries: { seasonNumber: number; episodeNumber: number; watchedAt: string | null }[]
) {
	if (entries.length === 0) return;
	const existing = await db
		.select({
			seasonNumber: watchHistory.seasonNumber,
			episodeNumber: watchHistory.episodeNumber,
			watchedAt: watchHistory.watchedAt
		})
		.from(watchHistory)
		.where(and(eq(watchHistory.userId, userId), eq(watchHistory.titleId, titleId)));
	const byEpisode = new Map<string, { watchedAt: string | null }[]>();
	for (const row of existing) {
		const key = `${row.seasonNumber ?? ''}:${row.episodeNumber ?? ''}`;
		const list = byEpisode.get(key) ?? [];
		list.push({ watchedAt: row.watchedAt });
		byEpisode.set(key, list);
	}
	const createdAt = stamp();
	const inserts: {
		userId: string;
		titleId: number;
		seasonNumber: number;
		episodeNumber: number;
		watchedAt: string | null;
		source: 'manual';
		createdAt: string;
	}[] = [];
	for (const entry of entries) {
		const key = `${entry.seasonNumber}:${entry.episodeNumber}`;
		const rows = byEpisode.get(key) ?? [];
		if (shouldSkipWatchInsert(rows, entry.watchedAt)) continue;
		inserts.push({
			userId,
			titleId,
			seasonNumber: entry.seasonNumber,
			episodeNumber: entry.episodeNumber,
			watchedAt: entry.watchedAt,
			source: 'manual',
			createdAt
		});
		rows.push({ watchedAt: entry.watchedAt });
		byEpisode.set(key, rows);
	}
	if (inserts.length === 0) return;
	await db.insert(watchHistory).values(inserts);
}

export async function listTitleHistory(
	userId: string,
	titleId: number,
	seasonNumber?: number,
	episodeNumber?: number
) {
	const filters = [eq(watchHistory.userId, userId), eq(watchHistory.titleId, titleId)];
	if (seasonNumber !== undefined) filters.push(eq(watchHistory.seasonNumber, seasonNumber));
	if (episodeNumber !== undefined) filters.push(eq(watchHistory.episodeNumber, episodeNumber));
	return db
		.select({
			id: watchHistory.id,
			seasonNumber: watchHistory.seasonNumber,
			episodeNumber: watchHistory.episodeNumber,
			watchedAt: watchHistory.watchedAt,
			source: watchHistory.source
		})
		.from(watchHistory)
		.where(and(...filters))
		.orderBy(desc(watchHistory.watchedAt), desc(watchHistory.id));
}

export async function listDatedAnchors(userId: string, titleId: number | null) {
	const rows = await db
		.select({
			id: watchHistory.id,
			titleId: watchHistory.titleId,
			kind: titles.kind,
			tmdbId: titles.tmdbId,
			title: titles.title,
			seasonNumber: watchHistory.seasonNumber,
			episodeNumber: watchHistory.episodeNumber,
			watchedAt: watchHistory.watchedAt
		})
		.from(watchHistory)
		.innerJoin(titles, eq(titles.id, watchHistory.titleId))
		.where(and(eq(watchHistory.userId, userId), isNotNull(watchHistory.watchedAt)))
		.orderBy(desc(watchHistory.watchedAt), desc(watchHistory.id));

	const dated = rows.filter((row) => row.watchedAt);
	const sameTitle = titleId ? dated.filter((row) => row.titleId === titleId) : [];
	const others = dated.filter((row) => row.titleId !== titleId).slice(0, 24);
	return { sameTitle, others };
}

async function persistEffectiveWatchStatus(userId: string, titleId: number) {
	const status = await effectiveStatusForTitle(userId, titleId);
	if (status.listed && status.watchStatus) {
		await db
			.update(watchlist)
			.set({ status: status.watchStatus, updatedAt: stamp() })
			.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)));
	}
	return status;
}

export async function persistWatchStatusesForTitle(titleId: number) {
	const listed = await db
		.select({ userId: watchlist.userId })
		.from(watchlist)
		.where(eq(watchlist.titleId, titleId));
	for (const row of listed) {
		await persistEffectiveWatchStatus(row.userId, titleId);
	}
}

export async function deleteWatchHistory(userId: string, id: number) {
	const [row] = await db
		.select({
			id: watchHistory.id,
			titleId: watchHistory.titleId,
			seasonNumber: watchHistory.seasonNumber,
			episodeNumber: watchHistory.episodeNumber,
			watchedAt: watchHistory.watchedAt,
			source: watchHistory.source
		})
		.from(watchHistory)
		.where(and(eq(watchHistory.userId, userId), eq(watchHistory.id, id)))
		.limit(1);
	if (!row) return null;
	await db
		.delete(watchHistory)
		.where(and(eq(watchHistory.userId, userId), eq(watchHistory.id, id)));
	if (row.source === 'jellyfin') {
		await rememberJellyfinHandledPlay(userId, {
			titleId: row.titleId,
			seasonNumber: row.seasonNumber,
			episodeNumber: row.episodeNumber,
			lastPlayedAt: row.watchedAt
		});
	}
	const status = await persistEffectiveWatchStatus(userId, row.titleId);
	await remonitorAfterHistoryDelete(
		userId,
		{
			titleId: row.titleId,
			seasonNumber: row.seasonNumber,
			episodeNumber: row.episodeNumber
		},
		'delete-history'
	);
	return { ...status, titleId: row.titleId };
}
