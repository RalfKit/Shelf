import { and, eq, inArray } from 'drizzle-orm';
import { episodeHasAired } from '#lib/media.js';
import { db } from './db/index.js';
import { episodes, seasons, sonarrSeries, titles, watchlist } from './db/schema.js';
import { createRunLogger, tmdbLoadFailure } from './log.js';
import { effectiveSonarrConnection } from './sonarr-config.js';
import { getSonarrEpisodes } from './sonarr.js';
import { getSeasonEpisodes, getTitle, tmdbConfigured, tmdbLanguage } from './tmdb.js';
import { airedWatchProgress, type WatchHistoryProgressRow } from './status.js';

type CacheGlobal = typeof globalThis & { shelfEpisodeCache?: Promise<void> };
const cacheGlobal = globalThis as CacheGlobal;

function yieldLoop() {
	return new Promise<void>((resolve) => setImmediate(resolve));
}

type CachedEpisode = {
	seasonNumber: number;
	episodeNumber: number;
	airDate: string | null;
};

function stamp() {
	return new Date().toISOString();
}

function syntheticSeasonId(seriesKey: number, seasonNumber: number) {
	return -(Math.abs(seriesKey) * 1000 + seasonNumber + 1);
}

function syntheticEpisodeId(seasonKey: number, episodeNumber: number) {
	return -(Math.abs(seasonKey) * 1000 + episodeNumber + 1);
}

async function upsertSeason(input: {
	titleId: number;
	tmdbId: number;
	seasonNumber: number;
	name: string | null;
	airDate: string | null;
}) {
	const [existing] = await db
		.select({ id: seasons.id })
		.from(seasons)
		.where(and(eq(seasons.titleId, input.titleId), eq(seasons.seasonNumber, input.seasonNumber)))
		.limit(1);
	if (existing) {
		await db
			.update(seasons)
			.set({
				tmdbId: input.tmdbId,
				name: input.name,
				airDate: input.airDate
			})
			.where(eq(seasons.id, existing.id));
		return existing.id;
	}
	const inserted = await db
		.insert(seasons)
		.values({
			titleId: input.titleId,
			tmdbId: input.tmdbId,
			seasonNumber: input.seasonNumber,
			name: input.name,
			airDate: input.airDate
		})
		.returning({ id: seasons.id });
	return inserted[0]?.id ?? null;
}

async function upsertEpisode(input: {
	seasonId: number;
	tmdbId: number;
	episodeNumber: number;
	title: string;
	overview: string | null;
	airDate: string | null;
	runtimeMinutes: number | null;
	stillPath: string | null;
}) {
	const [existing] = await db
		.select({ id: episodes.id })
		.from(episodes)
		.where(
			and(eq(episodes.seasonId, input.seasonId), eq(episodes.episodeNumber, input.episodeNumber))
		)
		.limit(1);
	if (existing) {
		await db
			.update(episodes)
			.set({
				tmdbId: input.tmdbId,
				title: input.title,
				overview: input.overview,
				airDate: input.airDate,
				runtimeMinutes: input.runtimeMinutes,
				stillPath: input.stillPath
			})
			.where(eq(episodes.id, existing.id));
		return;
	}
	await db.insert(episodes).values(input);
}

async function cacheFromTmdb(titleId: number, tmdbId: number, language: string) {
	const remote = await getTitle('tv', tmdbId, tmdbLanguage(language));
	if (!remote?.ok) return false;
	const details = await Promise.all(
		remote.title.seasons.map((season) =>
			getSeasonEpisodes(tmdbId, season.seasonNumber, tmdbLanguage(language))
		)
	);
	for (const [index, season] of remote.title.seasons.entries()) {
		const detail = details[index];
		if (!detail?.ok) return false;
		const seasonId = await upsertSeason({
			titleId,
			tmdbId: detail.seasonTmdbId ?? syntheticSeasonId(tmdbId, season.seasonNumber),
			seasonNumber: season.seasonNumber,
			name: detail.name ?? season.name,
			airDate: detail.airDate
		});
		if (!seasonId) return false;
		for (const episode of detail.episodes) {
			await upsertEpisode({
				seasonId,
				tmdbId:
					episode.tmdbId ??
					syntheticEpisodeId(detail.seasonTmdbId ?? season.seasonNumber, episode.episodeNumber),
				episodeNumber: episode.episodeNumber,
				title: episode.name,
				overview: episode.overview,
				airDate: episode.airDate,
				runtimeMinutes: episode.runtimeMinutes,
				stillPath: episode.stillPath
			});
		}
		await yieldLoop();
	}
	return remote.title.seasons.length > 0;
}

async function cacheFromSonarr(titleId: number, tmdbId: number) {
	const connection = await effectiveSonarrConnection();
	if (!connection) return false;
	const [match] = await db
		.select({ sonarrId: sonarrSeries.sonarrId })
		.from(sonarrSeries)
		.where(eq(sonarrSeries.tmdbId, tmdbId))
		.limit(1);
	if (!match) return false;
	const rows = await getSonarrEpisodes(connection, match.sonarrId);
	if (rows.length === 0) return false;
	const bySeason = new Map<number, typeof rows>();
	for (const episode of rows) {
		const list = bySeason.get(episode.seasonNumber) ?? [];
		list.push(episode);
		bySeason.set(episode.seasonNumber, list);
	}
	for (const [seasonNumber, seasonEpisodes] of bySeason) {
		const seasonId = await upsertSeason({
			titleId,
			tmdbId: syntheticSeasonId(match.sonarrId, seasonNumber),
			seasonNumber,
			name: seasonNumber === 0 ? 'Specials' : `Staffel ${seasonNumber}`,
			airDate: null
		});
		if (!seasonId) return false;
		for (const episode of seasonEpisodes) {
			await upsertEpisode({
				seasonId,
				tmdbId: -episode.id,
				episodeNumber: episode.episodeNumber,
				title: episode.title || `Folge ${episode.episodeNumber}`,
				overview: null,
				airDate: episode.airDate,
				runtimeMinutes: null,
				stillPath: null
			});
			await yieldLoop();
		}
	}
	return true;
}

export function cacheIsFresh(row: { episodesCachedAt: string | null; updatedAt: string }) {
	return Boolean(row.episodesCachedAt && row.episodesCachedAt >= row.updatedAt);
}

export function refreshSeriesEpisodesInBackground(titleId: number, language?: string) {
	void ensureSeriesEpisodesCached(titleId, { language }).catch(() => undefined);
}

export async function ensureSeriesEpisodesCached(
	titleId: number,
	options?: { force?: boolean; language?: string }
) {
	const [row] = await db
		.select({
			id: titles.id,
			kind: titles.kind,
			tmdbId: titles.tmdbId,
			updatedAt: titles.updatedAt,
			episodesCachedAt: titles.episodesCachedAt,
			metadataLanguage: titles.metadataLanguage
		})
		.from(titles)
		.where(eq(titles.id, titleId))
		.limit(1);
	if (!row || row.kind !== 'series') return false;
	if (!options?.force && cacheIsFresh(row)) return true;

	const language = options?.language ?? row.metadataLanguage;
	const cached =
		(await cacheFromTmdb(titleId, row.tmdbId, language).catch(() => false)) ||
		(await cacheFromSonarr(titleId, row.tmdbId).catch(() => false));
	if (!cached) return Boolean(row.episodesCachedAt);
	await db.update(titles).set({ episodesCachedAt: stamp() }).where(eq(titles.id, titleId));
	return true;
}

async function refreshMissingSeriesEpisodeCaches() {
	const rows = await db
		.select({
			id: titles.id,
			tmdbId: titles.tmdbId,
			title: titles.title,
			updatedAt: titles.updatedAt,
			episodesCachedAt: titles.episodesCachedAt,
			metadataLanguage: titles.metadataLanguage
		})
		.from(watchlist)
		.innerJoin(titles, eq(titles.id, watchlist.titleId))
		.where(eq(titles.kind, 'series'));
	const unique = new Map<number, (typeof rows)[number]>();
	for (const row of rows) unique.set(row.id, row);
	const stale = [...unique.values()].filter((row) => !cacheIsFresh(row));
	if (stale.length === 0) return;
	if (!tmdbConfigured() && !(await effectiveSonarrConnection())) return;

	const log = createRunLogger('tmdb', 'Folgen-Cache');
	log.start(stale.length);
	let processed = 0;
	const failures: string[] = [];
	for (const row of stale) {
		const ok = await ensureSeriesEpisodesCached(row.id, { language: row.metadataLanguage });
		if (!ok) {
			failures.push(tmdbLoadFailure('tv', row.tmdbId, row.title, 'nicht erreichbar'));
		}
		processed += 1;
		log.progress(processed, stale.length);
		await yieldLoop();
	}
	if (failures.length === 1) {
		log.done(`1 Serie ohne Folgendaten, ${failures[0]}`);
	} else if (failures.length > 1) {
		log.done(
			`${stale.length} Serien, ${failures.length} ohne Folgendaten, z. B. ${failures.slice(0, 3).join('; ')}`
		);
	} else {
		log.done(`${stale.length} Serien`);
	}
}

export function seriesEpisodeCacheBusy() {
	return Boolean(cacheGlobal.shelfEpisodeCache);
}

export function startSeriesEpisodeCacheRefresh() {
	if (cacheGlobal.shelfEpisodeCache) return;
	cacheGlobal.shelfEpisodeCache = refreshMissingSeriesEpisodeCaches()
		.catch(() => undefined)
		.finally(() => {
			cacheGlobal.shelfEpisodeCache = undefined;
		});
}

async function cachedEpisodesFor(titleIds: number[]) {
	const byTitle = new Map<number, CachedEpisode[]>();
	if (titleIds.length === 0) return byTitle;
	const rows = await db
		.select({
			titleId: seasons.titleId,
			seasonNumber: seasons.seasonNumber,
			episodeNumber: episodes.episodeNumber,
			airDate: episodes.airDate
		})
		.from(episodes)
		.innerJoin(seasons, eq(seasons.id, episodes.seasonId))
		.where(inArray(seasons.titleId, titleIds));
	for (const row of rows) {
		const list = byTitle.get(row.titleId) ?? [];
		list.push({
			seasonNumber: row.seasonNumber,
			episodeNumber: row.episodeNumber,
			airDate: row.airDate
		});
		byTitle.set(row.titleId, list);
	}
	return byTitle;
}

export async function airedEpisodeCountsBySeason(titleId: number, now = new Date()) {
	const counts: Record<number, number> = {};
	const cached = (await cachedEpisodesFor([titleId])).get(titleId) ?? [];
	for (const episode of cached) {
		if (!episodeHasAired(episode.airDate, now)) continue;
		counts[episode.seasonNumber] = (counts[episode.seasonNumber] ?? 0) + 1;
	}
	return counts;
}

export async function seriesProgressForTitles(
	titleIds: number[],
	historyRows: (WatchHistoryProgressRow & { titleId: number })[],
	fallbackCounts: Map<number, number | null>,
	now = new Date()
) {
	const cached = await cachedEpisodesFor(titleIds);
	const grouped = new Map<number, WatchHistoryProgressRow[]>();
	for (const row of historyRows) {
		const list = grouped.get(row.titleId) ?? [];
		list.push(row);
		grouped.set(row.titleId, list);
	}
	const stats = new Map<
		number,
		{
			movieWatchCount: number;
			distinctRegularEpisodes: number;
			latestDatedWatchedAt: string | null;
			episodeCount: number | null;
		}
	>();
	for (const titleId of titleIds) {
		stats.set(
			titleId,
			airedWatchProgress(
				grouped.get(titleId) ?? [],
				cached.get(titleId),
				fallbackCounts.get(titleId) ?? null,
				now
			)
		);
	}
	return stats;
}
