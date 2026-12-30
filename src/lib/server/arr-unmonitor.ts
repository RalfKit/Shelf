import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import { db } from './db/index.js';
import { radarrMovies, sonarrSeries, titles, watchHistory, watchlist } from './db/schema.js';
import { shortRequestFailure } from './http-error.js';
import { actionLabel, logFailureBatch, logInfo, logWarn, withLogContext } from './log.js';
import { effectiveRadarrConnection, radarrConfigRow } from './radarr-config.js';
import {
	getRadarrMovie,
	getRadarrMovies,
	monitorRadarrMovies,
	unmonitorRadarrMovies,
	type RadarrMovie
} from './radarr.js';
import { effectiveSonarrConnection, sonarrConfigRow } from './sonarr-config.js';
import {
	getSonarrEpisodes,
	getSonarrSeries,
	getSonarrSeriesById,
	monitorSonarrEpisodes,
	setSonarrSeriesMonitoring,
	unmonitorSonarrEpisodes,
	type SonarrEpisode,
	type SonarrSeries
} from './sonarr.js';

export type WatchedTitleRef = {
	titleId: number;
	seasonNumber: number | null;
	episodeNumber: number | null;
};

const activeWatchlistStatuses = ['planned', 'watching'] as const;

function warn(service: string, action: string, detail: string) {
	logWarn(service, `${actionLabel(action)}: ${detail}`);
}

function watchKey(titleId: number, seasonNumber: number | null, episodeNumber: number | null) {
	return `${titleId}:${seasonNumber ?? ''}:${episodeNumber ?? ''}`;
}

async function otherUsersNeedMovie(titleId: number, exceptUserId: string) {
	const others = await db
		.select({ userId: watchlist.userId })
		.from(watchlist)
		.where(
			and(
				eq(watchlist.titleId, titleId),
				ne(watchlist.userId, exceptUserId),
				inArray(watchlist.status, [...activeWatchlistStatuses])
			)
		);
	for (const other of others) {
		const [watched] = await db
			.select({ id: watchHistory.id })
			.from(watchHistory)
			.where(and(eq(watchHistory.userId, other.userId), eq(watchHistory.titleId, titleId)))
			.limit(1);
		if (!watched) return true;
	}
	return false;
}

async function otherUsersNeedEpisode(
	titleId: number,
	exceptUserId: string,
	seasonNumber: number,
	episodeNumber: number
) {
	const others = await db
		.select({ userId: watchlist.userId })
		.from(watchlist)
		.where(
			and(
				eq(watchlist.titleId, titleId),
				ne(watchlist.userId, exceptUserId),
				inArray(watchlist.status, [...activeWatchlistStatuses])
			)
		);
	for (const other of others) {
		const [watched] = await db
			.select({ id: watchHistory.id })
			.from(watchHistory)
			.where(
				and(
					eq(watchHistory.userId, other.userId),
					eq(watchHistory.titleId, titleId),
					eq(watchHistory.seasonNumber, seasonNumber),
					eq(watchHistory.episodeNumber, episodeNumber)
				)
			)
			.limit(1);
		if (!watched) return true;
	}
	return false;
}

async function loadTitles(titleIds: number[]) {
	const rows = [];
	for (let index = 0; index < titleIds.length; index += 200) {
		const chunk = titleIds.slice(index, index + 200);
		rows.push(
			...(await db
				.select({
					id: titles.id,
					kind: titles.kind,
					tmdbId: titles.tmdbId,
					tvdbId: titles.tvdbId,
					title: titles.title
				})
				.from(titles)
				.where(inArray(titles.id, chunk)))
		);
	}
	return new Map(rows.map((row) => [row.id, row]));
}

function cachedRadarrMovie(row: typeof radarrMovies.$inferSelect): RadarrMovie {
	return {
		id: row.radarrId,
		title: row.title,
		titleSlug: row.titleSlug,
		tmdbId: row.tmdbId,
		monitored: row.monitored,
		hasFile: row.hasFile,
		status: row.status,
		path: row.path
	};
}

async function radarrMoviesByTmdb(
	connection: { url: string; apiKey: string },
	neededTmdbIds: number[] = []
) {
	const cached = await db.select().from(radarrMovies);
	if (cached.length > 0) {
		const map = new Map(cached.map((row) => [row.tmdbId, cachedRadarrMovie(row)]));
		if (neededTmdbIds.length === 0 || neededTmdbIds.every((id) => map.has(id))) return map;
	}
	const movies = await getRadarrMovies(connection);
	return new Map(movies.map((movie) => [movie.tmdbId, movie]));
}

function cachedSonarrSeries(row: typeof sonarrSeries.$inferSelect): SonarrSeries {
	return {
		id: row.sonarrId,
		title: row.title,
		titleSlug: row.titleSlug,
		tvdbId: row.tvdbId,
		tmdbId: row.tmdbId,
		monitored: row.monitored,
		status: row.status,
		path: row.path,
		episodeFileCount: row.episodeFileCount,
		episodeCount: row.episodeCount
	};
}

async function sonarrLibrary(
	connection: { url: string; apiKey: string },
	needed: { tmdbId: number; tvdbId: number | null }[]
) {
	const cached = await db.select().from(sonarrSeries);
	if (cached.length > 0) {
		const library = cached.map(cachedSonarrSeries);
		const complete = needed.every(
			(item) =>
				library.some((series) => series.tmdbId === item.tmdbId) ||
				(item.tvdbId != null && library.some((series) => series.tvdbId === item.tvdbId))
		);
		if (complete) return library;
	}
	return getSonarrSeries(connection);
}

function matchSonarrSeries(series: SonarrSeries[], tmdbId: number, tvdbId: number | null) {
	return (
		series.find((item) => item.tmdbId === tmdbId) ??
		(tvdbId ? (series.find((item) => item.tvdbId === tvdbId) ?? null) : null)
	);
}

async function cachedSonarrSeriesId(tmdbId: number, tvdbId: number | null) {
	const [byTmdb] = await db
		.select({ sonarrId: sonarrSeries.sonarrId })
		.from(sonarrSeries)
		.where(eq(sonarrSeries.tmdbId, tmdbId))
		.limit(1);
	if (byTmdb) return byTmdb.sonarrId;
	if (!tvdbId) return null;
	const [byTvdb] = await db
		.select({ sonarrId: sonarrSeries.sonarrId })
		.from(sonarrSeries)
		.where(eq(sonarrSeries.tvdbId, tvdbId))
		.limit(1);
	return byTvdb?.sonarrId ?? null;
}

async function findSonarrSeriesForTitle(
	connection: { url: string; apiKey: string },
	tmdbId: number,
	tvdbId: number | null
) {
	const cachedId = await cachedSonarrSeriesId(tmdbId, tvdbId);
	if (cachedId) {
		const live = await getSonarrSeriesById(connection, cachedId);
		if (live) return live;
	}
	const library = await getSonarrSeries(connection);
	return matchSonarrSeries(library, tmdbId, tvdbId);
}

async function findRadarrMovieForTitle(
	connection: { url: string; apiKey: string },
	tmdbId: number
) {
	const [cached] = await db
		.select({ radarrId: radarrMovies.radarrId })
		.from(radarrMovies)
		.where(eq(radarrMovies.tmdbId, tmdbId))
		.limit(1);
	if (cached) {
		const live = await getRadarrMovie(connection, cached.radarrId);
		if (live) return live;
	}
	const movies = await radarrMoviesByTmdb(connection);
	return movies.get(tmdbId) ?? null;
}

async function unmonitorWatchedMovies(
	userId: string,
	movies: { titleId: number; tmdbId: number; title: string }[],
	action: string
) {
	if (movies.length === 0) return;
	const row = await radarrConfigRow();
	if (row.watchedAction !== 'unmonitor') return;
	const connection = await effectiveRadarrConnection();
	if (!connection) return;

	let byTmdb: Map<number, RadarrMovie>;
	try {
		byTmdb = await radarrMoviesByTmdb(
			connection,
			movies.map((movie) => movie.tmdbId)
		);
	} catch (cause) {
		warn('radarr', action, `Bibliothek laden fehlgeschlagen: ${shortRequestFailure(cause)}`);
		return;
	}

	const pending: RadarrMovie[] = [];
	const missing: string[] = [];
	const skipped: string[] = [];
	for (const movie of movies) {
		try {
			if (await otherUsersNeedMovie(movie.titleId, userId)) continue;
			const match = byTmdb.get(movie.tmdbId) ?? null;
			if (!match) {
				missing.push(`Film „${movie.title}“ (TMDB ${movie.tmdbId})`);
				continue;
			}
			if (!match.monitored) continue;
			pending.push(match);
		} catch (cause) {
			skipped.push(`Film „${movie.title}“ (TMDB ${movie.tmdbId}): ${shortRequestFailure(cause)}`);
		}
	}
	logFailureBatch('radarr', `${actionLabel(action)}: Film fehlt`, missing);
	logFailureBatch('radarr', `${actionLabel(action)}: Film übersprungen`, skipped);

	if (pending.length === 0) return;
	try {
		await unmonitorRadarrMovies(
			connection,
			pending.map((movie) => movie.id)
		);
		await setRadarrCacheMonitored(
			pending.map((movie) => movie.id),
			false
		);
		logInfo(
			'radarr',
			`${actionLabel(action)}: ${pending.length} ${pending.length === 1 ? 'Film' : 'Filme'} nicht mehr überwacht`
		);
	} catch (cause) {
		const examples = pending
			.slice(0, 3)
			.map((movie) => `Film „${movie.title}“ (TMDB ${movie.tmdbId})`)
			.join('; ');
		warn(
			'radarr',
			action,
			`Überwachung entfernen fehlgeschlagen (${pending.length}): ${shortRequestFailure(cause)}${examples ? `, z. B. ${examples}` : ''}`
		);
	}
}

async function setRadarrCacheMonitored(radarrIds: number[], monitored: boolean) {
	if (radarrIds.length === 0) return;
	await db
		.update(radarrMovies)
		.set({ monitored, updatedAt: new Date().toISOString() })
		.where(inArray(radarrMovies.radarrId, radarrIds));
}

async function remainingWatchCount(
	userId: string,
	titleId: number,
	seasonNumber: number | null,
	episodeNumber: number | null
) {
	const filters = [eq(watchHistory.userId, userId), eq(watchHistory.titleId, titleId)];
	if (seasonNumber == null) filters.push(isNull(watchHistory.seasonNumber));
	else filters.push(eq(watchHistory.seasonNumber, seasonNumber));
	if (episodeNumber == null) filters.push(isNull(watchHistory.episodeNumber));
	else filters.push(eq(watchHistory.episodeNumber, episodeNumber));
	const rows = await db
		.select({ id: watchHistory.id })
		.from(watchHistory)
		.where(and(...filters));
	return rows.length;
}

async function listedActiveStatus(userId: string, titleId: number) {
	const [row] = await db
		.select({ status: watchlist.status })
		.from(watchlist)
		.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)))
		.limit(1);
	return row?.status === 'planned' || row?.status === 'watching' ? row.status : null;
}

async function applyRemonitor(userId: string, watch: WatchedTitleRef, action: string) {
	if (
		(await remainingWatchCount(userId, watch.titleId, watch.seasonNumber, watch.episodeNumber)) > 0
	) {
		return;
	}
	const stored = (await loadTitles([watch.titleId])).get(watch.titleId);
	if (!stored) return;

	if (stored.kind === 'movie') {
		const row = await radarrConfigRow();
		if (row.watchedAction !== 'unmonitor') return;
		const connection = await effectiveRadarrConnection();
		if (!connection) return;
		if (!(await listedActiveStatus(userId, watch.titleId))) return;
		try {
			const movies = await radarrMoviesByTmdb(connection, [stored.tmdbId]);
			const match = movies.get(stored.tmdbId);
			if (!match) {
				warn('radarr', action, `Film „${stored.title}“ (TMDB ${stored.tmdbId}) fehlt`);
				return;
			}
			if (match.monitored) return;
			await monitorRadarrMovies(connection, [match.id]);
			await setRadarrCacheMonitored([match.id], true);
		} catch (cause) {
			warn(
				'radarr',
				action,
				`Überwachung wiederherstellen fehlgeschlagen (Film „${stored.title}“ (TMDB ${stored.tmdbId})): ${shortRequestFailure(cause)}`
			);
		}
		return;
	}

	if (watch.seasonNumber == null || watch.episodeNumber == null) return;
	const row = await sonarrConfigRow();
	if (row.watchedAction !== 'unmonitor') return;
	const connection = await effectiveSonarrConnection();
	if (!connection) return;
	if (!(await listedActiveStatus(userId, watch.titleId))) return;
	try {
		const library = await sonarrLibrary(connection, [
			{ tmdbId: stored.tmdbId, tvdbId: stored.tvdbId }
		]);
		const match = matchSonarrSeries(library, stored.tmdbId, stored.tvdbId);
		if (!match) {
			warn('sonarr', action, `Serie „${stored.title}“ (TMDB ${stored.tmdbId}) fehlt`);
			return;
		}
		const episodes = await getSonarrEpisodes(connection, match.id);
		const episode = episodes.find(
			(item) =>
				item.seasonNumber === watch.seasonNumber && item.episodeNumber === watch.episodeNumber
		);
		if (!episode || episode.monitored) return;
		await monitorSonarrEpisodes(connection, [episode.id]);
	} catch (cause) {
		warn(
			'sonarr',
			action,
			`Überwachung wiederherstellen fehlgeschlagen (Serie „${stored.title}“ (TMDB ${stored.tmdbId})): ${shortRequestFailure(cause)}`
		);
	}
}

export async function remonitorAfterHistoryDelete(
	userId: string,
	watch: WatchedTitleRef,
	action: string
) {
	await withLogContext(
		{ action: actionLabel(action), user: userId, quietRequests: true },
		async () => {
			try {
				await applyRemonitor(userId, watch, action);
			} catch (cause) {
				warn(
					'arr',
					action,
					`Überwachung wiederherstellen fehlgeschlagen (Benutzer ${userId}): ${shortRequestFailure(cause)}`
				);
			}
		}
	);
}

async function unmonitorWatchedSeries(
	userId: string,
	seriesWatches: {
		titleId: number;
		tmdbId: number;
		tvdbId: number | null;
		title: string;
		episodes: { seasonNumber: number; episodeNumber: number }[];
	}[],
	action: string
) {
	if (seriesWatches.length === 0) return;
	const row = await sonarrConfigRow();
	if (row.watchedAction !== 'unmonitor') return;
	const connection = await effectiveSonarrConnection();
	if (!connection) return;

	let library: SonarrSeries[];
	try {
		library = await sonarrLibrary(
			connection,
			seriesWatches.map((show) => ({ tmdbId: show.tmdbId, tvdbId: show.tvdbId }))
		);
	} catch (cause) {
		warn('sonarr', action, `Bibliothek laden fehlgeschlagen: ${shortRequestFailure(cause)}`);
		return;
	}

	const missing: string[] = [];
	const skipped: string[] = [];
	let changed = 0;
	for (const show of seriesWatches) {
		try {
			const match = matchSonarrSeries(library, show.tmdbId, show.tvdbId) ?? null;
			if (!match) {
				missing.push(`Serie „${show.title}“ (TMDB ${show.tmdbId})`);
				continue;
			}

			const allowed: { seasonNumber: number; episodeNumber: number }[] = [];
			for (const episode of show.episodes) {
				if (
					await otherUsersNeedEpisode(
						show.titleId,
						userId,
						episode.seasonNumber,
						episode.episodeNumber
					)
				) {
					continue;
				}
				allowed.push(episode);
			}
			if (allowed.length === 0) continue;

			const sonarrEpisodes = await getSonarrEpisodes(connection, match.id);
			const wanted = new Set(
				allowed.map((episode) => `${episode.seasonNumber}:${episode.episodeNumber}`)
			);
			const episodeIds = sonarrEpisodes
				.filter(
					(episode) =>
						episode.monitored && wanted.has(`${episode.seasonNumber}:${episode.episodeNumber}`)
				)
				.map((episode) => episode.id);
			if (episodeIds.length === 0) continue;
			await unmonitorSonarrEpisodes(connection, episodeIds);
			changed += episodeIds.length;
		} catch (cause) {
			skipped.push(`Serie „${show.title}“ (TMDB ${show.tmdbId}): ${shortRequestFailure(cause)}`);
		}
	}
	logFailureBatch('sonarr', `${actionLabel(action)}: Serie fehlt`, missing);
	logFailureBatch('sonarr', `${actionLabel(action)}: Serie übersprungen`, skipped);
	if (changed > 0) {
		logInfo(
			'sonarr',
			`${actionLabel(action)}: ${changed} ${changed === 1 ? 'Folge' : 'Folgen'} nicht mehr überwacht`
		);
	}
}

async function applyUnmonitor(userId: string, watches: WatchedTitleRef[], action: string) {
	const unique = new Map<string, WatchedTitleRef>();
	for (const watch of watches) {
		unique.set(watchKey(watch.titleId, watch.seasonNumber, watch.episodeNumber), watch);
	}
	if (unique.size === 0) return;

	const stored = await loadTitles([...new Set([...unique.values()].map((watch) => watch.titleId))]);
	const movies: { titleId: number; tmdbId: number; title: string }[] = [];
	const series = new Map<
		number,
		{
			titleId: number;
			tmdbId: number;
			tvdbId: number | null;
			title: string;
			episodes: { seasonNumber: number; episodeNumber: number }[];
		}
	>();

	for (const watch of unique.values()) {
		const title = stored.get(watch.titleId);
		if (!title) continue;
		if (title.kind === 'movie') {
			movies.push({ titleId: title.id, tmdbId: title.tmdbId, title: title.title });
			continue;
		}
		if (watch.seasonNumber == null || watch.episodeNumber == null) continue;
		const current = series.get(title.id) ?? {
			titleId: title.id,
			tmdbId: title.tmdbId,
			tvdbId: title.tvdbId,
			title: title.title,
			episodes: []
		};
		current.episodes.push({
			seasonNumber: watch.seasonNumber,
			episodeNumber: watch.episodeNumber
		});
		series.set(title.id, current);
	}

	await unmonitorWatchedMovies(userId, movies, action);
	await unmonitorWatchedSeries(userId, [...series.values()], action);
}

export async function unmonitorWatchedTitles(
	userId: string,
	watches: WatchedTitleRef[],
	action: string
) {
	await withLogContext(
		{ action: actionLabel(action), user: userId, quietRequests: true },
		async () => {
			try {
				await applyUnmonitor(userId, watches, action);
			} catch (cause) {
				warn(
					'arr',
					action,
					`Überwachung entfernen fehlgeschlagen (Benutzer ${userId}): ${shortRequestFailure(cause)}`
				);
			}
		}
	);
}

async function titleByMedia(kind: 'movie' | 'series', tmdbId: number) {
	const [row] = await db
		.select({
			id: titles.id,
			kind: titles.kind,
			tmdbId: titles.tmdbId,
			tvdbId: titles.tvdbId,
			title: titles.title
		})
		.from(titles)
		.where(and(eq(titles.kind, kind), eq(titles.tmdbId, tmdbId)))
		.limit(1);
	return row ?? null;
}

async function userWatchRefs(userId: string, titleId: number): Promise<WatchedTitleRef[]> {
	const rows = await db
		.select({
			seasonNumber: watchHistory.seasonNumber,
			episodeNumber: watchHistory.episodeNumber
		})
		.from(watchHistory)
		.where(and(eq(watchHistory.userId, userId), eq(watchHistory.titleId, titleId)));
	const unique = new Map<string, WatchedTitleRef>();
	for (const row of rows) {
		unique.set(watchKey(titleId, row.seasonNumber, row.episodeNumber), {
			titleId,
			seasonNumber: row.seasonNumber,
			episodeNumber: row.episodeNumber
		});
	}
	return [...unique.values()];
}

export async function shouldAddMovieUnmonitored(userId: string, tmdbId: number) {
	const row = await radarrConfigRow();
	if (row.watchedAction !== 'unmonitor') return false;
	const title = await titleByMedia('movie', tmdbId);
	if (!title) return false;
	const watches = await userWatchRefs(userId, title.id);
	if (watches.length === 0) return false;
	return !(await otherUsersNeedMovie(title.id, userId));
}

export async function shouldDeferSonarrSearchOnAdd(userId: string, tmdbId: number) {
	const row = await sonarrConfigRow();
	if (row.watchedAction !== 'unmonitor') return false;
	const title = await titleByMedia('series', tmdbId);
	if (!title) return false;
	const watches = await userWatchRefs(userId, title.id);
	return watches.some((watch) => watch.seasonNumber != null && watch.episodeNumber != null);
}

export async function unmonitorExistingWatchesAfterAdd(
	userId: string,
	kind: 'movie' | 'series',
	tmdbId: number
) {
	const title = await titleByMedia(kind, tmdbId);
	if (!title) return;
	const watches = await userWatchRefs(userId, title.id);
	await unmonitorWatchedTitles(userId, watches, 'watchlist-add');
}

async function otherUsersHaveActiveTitle(titleId: number, exceptUserId: string) {
	const [row] = await db
		.select({ userId: watchlist.userId })
		.from(watchlist)
		.where(
			and(
				eq(watchlist.titleId, titleId),
				ne(watchlist.userId, exceptUserId),
				inArray(watchlist.status, [...activeWatchlistStatuses])
			)
		)
		.limit(1);
	return Boolean(row);
}

async function setSonarrCacheMonitored(sonarrId: number, monitored: boolean) {
	await db
		.update(sonarrSeries)
		.set({ monitored, updatedAt: new Date().toISOString() })
		.where(eq(sonarrSeries.sonarrId, sonarrId));
}

async function applyDroppedSync(input: {
	userId: string;
	titleId: number;
	previousStatus: string | null;
	nextStatus: string | null;
}) {
	const droppedNow = input.nextStatus === 'dropped';
	const resumed =
		input.previousStatus === 'dropped' &&
		(input.nextStatus === 'planned' || input.nextStatus === 'watching');
	if (!droppedNow && !resumed) return;

	const title = (await loadTitles([input.titleId])).get(input.titleId);
	if (!title) return;

	if (title.kind === 'movie') {
		const row = await radarrConfigRow();
		if (row.watchedAction !== 'unmonitor') return;
		const connection = await effectiveRadarrConnection();
		if (!connection) return;
		try {
			const match = await findRadarrMovieForTitle(connection, title.tmdbId);
			if (!match) {
				warn('radarr', 'status-change', `Film „${title.title}“ (TMDB ${title.tmdbId}) fehlt`);
				return;
			}
			if (droppedNow) {
				if (await otherUsersNeedMovie(title.id, input.userId)) return;
				if (!match.monitored) return;
				await unmonitorRadarrMovies(connection, [match.id]);
				await setRadarrCacheMonitored([match.id], false);
				return;
			}
			const watches = await userWatchRefs(input.userId, title.id);
			if (watches.length > 0 || match.monitored) return;
			await monitorRadarrMovies(connection, [match.id]);
			await setRadarrCacheMonitored([match.id], true);
		} catch (cause) {
			warn(
				'radarr',
				'status-change',
				`Statusabgleich fehlgeschlagen (Film „${title.title}“ (TMDB ${title.tmdbId})): ${shortRequestFailure(cause)}`
			);
		}
		return;
	}

	const row = await sonarrConfigRow();
	if (row.watchedAction !== 'unmonitor') return;
	const connection = await effectiveSonarrConnection();
	if (!connection) return;
	try {
		const match = await findSonarrSeriesForTitle(connection, title.tmdbId, title.tvdbId);
		if (!match) {
			warn('sonarr', 'status-change', `Serie „${title.title}“ (TMDB ${title.tmdbId}) fehlt`);
			return;
		}
		if (droppedNow) {
			if (await otherUsersHaveActiveTitle(title.id, input.userId)) return;
			await unmonitorDroppedSeries(connection, match, title.id, input.userId);
			return;
		}
		await remonitorResumedSeries(connection, match, title.id, input.userId);
	} catch (cause) {
		warn(
			'sonarr',
			'status-change',
			`Statusabgleich fehlgeschlagen (Serie „${title.title}“ (TMDB ${title.tmdbId})): ${shortRequestFailure(cause)}`
		);
	}
}

async function episodeNeededByHousehold(
	titleId: number,
	userId: string,
	episode: SonarrEpisode,
	watched: Set<string>
) {
	if (episode.seasonNumber <= 0) return false;
	const key = `${episode.seasonNumber}:${episode.episodeNumber}`;
	if (!watched.has(key)) return true;
	return otherUsersNeedEpisode(titleId, userId, episode.seasonNumber, episode.episodeNumber);
}

async function unmonitorDroppedSeries(
	connection: { url: string; apiKey: string },
	match: SonarrSeries,
	titleId: number,
	userId: string
) {
	await setSonarrSeriesMonitoring(connection, match.id, {
		monitored: false,
		seasonMonitored: () => false
	});
	const episodes = await getSonarrEpisodes(connection, match.id);
	const keep: number[] = [];
	const drop: number[] = [];
	for (const episode of episodes) {
		const needed =
			episode.seasonNumber > 0 &&
			(await otherUsersNeedEpisode(titleId, userId, episode.seasonNumber, episode.episodeNumber));
		if (needed) keep.push(episode.id);
		else if (episode.monitored) drop.push(episode.id);
	}
	if (drop.length > 0) await unmonitorSonarrEpisodes(connection, drop);
	if (keep.length > 0) await monitorSonarrEpisodes(connection, keep);
	await setSonarrCacheMonitored(match.id, false);
}

async function remonitorResumedSeries(
	connection: { url: string; apiKey: string },
	match: SonarrSeries,
	titleId: number,
	userId: string
) {
	const watches = await userWatchRefs(userId, titleId);
	const watched = new Set(
		watches
			.filter((watch) => watch.seasonNumber != null && watch.episodeNumber != null)
			.map((watch) => `${watch.seasonNumber}:${watch.episodeNumber}`)
	);
	const episodes = await getSonarrEpisodes(connection, match.id);
	const seasonsWithEpisodes = new Set<number>();
	const seasonsToMonitor = new Set<number>();

	for (const episode of episodes) {
		if (episode.seasonNumber <= 0) continue;
		seasonsWithEpisodes.add(episode.seasonNumber);
		if (await episodeNeededByHousehold(titleId, userId, episode, watched)) {
			seasonsToMonitor.add(episode.seasonNumber);
		}
	}

	await setSonarrSeriesMonitoring(connection, match.id, {
		monitored: true,
		seasonMonitored: (seasonNumber) =>
			seasonNumber > 0 &&
			(seasonsToMonitor.has(seasonNumber) || !seasonsWithEpisodes.has(seasonNumber))
	});
	// Sonarr monitors every episode when a season flag turns on, so watched
	// episodes are corrected after the series update.
	const refreshed = await getSonarrEpisodes(connection, match.id);
	const monitorAfter: number[] = [];
	const unmonitorAfter: number[] = [];
	for (const episode of refreshed) {
		if (episode.seasonNumber <= 0) {
			if (episode.monitored) unmonitorAfter.push(episode.id);
			continue;
		}
		const needed = await episodeNeededByHousehold(titleId, userId, episode, watched);
		if (needed && !episode.monitored) monitorAfter.push(episode.id);
		if (!needed && episode.monitored) unmonitorAfter.push(episode.id);
	}
	if (monitorAfter.length > 0) await monitorSonarrEpisodes(connection, monitorAfter);
	if (unmonitorAfter.length > 0) await unmonitorSonarrEpisodes(connection, unmonitorAfter);
	await setSonarrCacheMonitored(match.id, true);
}

export async function syncArrForWatchStatusChange(input: {
	userId: string;
	titleId: number;
	previousStatus: string | null;
	nextStatus: string | null;
}) {
	await withLogContext(
		{ action: 'Status ändern', user: input.userId, quietRequests: true },
		async () => {
			try {
				await applyDroppedSync(input);
			} catch (cause) {
				warn(
					'arr',
					'status-change',
					`Statusabgleich fehlgeschlagen (Benutzer ${input.userId}): ${shortRequestFailure(cause)}`
				);
			}
		}
	);
}
