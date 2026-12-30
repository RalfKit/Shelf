import type { MediaType, TitleKind, WatchStatus } from '#lib/media.js';
import { mediaTypeFor } from '#lib/media.js';
import {
	clearWatchStatus,
	deleteTitleWatchHistory,
	listedWatchStatus,
	listedWatchStatusByTitleId,
	otherUsersHavePlannedTitle,
	removeWatchItem
} from './catalog.js';
import { effectiveRadarrConnection, radarrConfigRow } from './radarr-config.js';
import {
	deleteRadarrMovie,
	getRadarrMovies,
	radarrErrorMessage,
	unmonitorRadarrMovie
} from './radarr.js';
import { deleteRadarrMovieCache, radarrMatchForTitle, upsertRadarrMovie } from './radarr-sync.js';
import { effectiveSonarrConnection, sonarrConfigRow } from './sonarr-config.js';
import {
	deleteSonarrSeries,
	getSonarrSeries,
	sonarrErrorMessage,
	unmonitorSonarrSeries
} from './sonarr.js';
import {
	deleteSonarrSeriesCache,
	resolveTvdbId,
	sonarrMatchForTitle,
	upsertSonarrSeries
} from './sonarr-sync.js';
import type { WatchlistArrNotice } from './arr-add.js';
import { withLogContext } from './log.js';

type RemoveAction = 'none' | 'unmonitor' | 'delete';

async function radarrMovieId(tmdbId: number) {
	const cached = await radarrMatchForTitle(tmdbId);
	if (cached) return { id: cached.radarrId, title: cached.title };
	const connection = await effectiveRadarrConnection();
	if (!connection) return null;
	const movies = await getRadarrMovies(connection);
	const match = movies.find((movie) => movie.tmdbId === tmdbId) ?? null;
	if (match) await upsertRadarrMovie(match);
	return match ? { id: match.id, title: match.title } : null;
}

async function sonarrSeriesId(tmdbId: number) {
	const cached = await sonarrMatchForTitle(tmdbId);
	if (cached) return { id: cached.sonarrId, title: cached.title };
	const connection = await effectiveSonarrConnection();
	if (!connection) return null;
	const tvdbId = await resolveTvdbId(tmdbId);
	const series = await getSonarrSeries(connection);
	const match =
		series.find((item) => item.tmdbId === tmdbId) ??
		(tvdbId ? (series.find((item) => item.tvdbId === tvdbId) ?? null) : null);
	if (match) await upsertSonarrSeries(match, tmdbId);
	return match ? { id: match.id, title: match.title } : null;
}

async function applyRadarrRemove(
	tmdbId: number,
	action: RemoveAction
): Promise<WatchlistArrNotice | null> {
	if (action === 'none') return null;
	const connection = await effectiveRadarrConnection();
	if (!connection) return null;
	const movie = await radarrMovieId(tmdbId);
	if (!movie) return null;

	if (action === 'unmonitor') {
		const updated = await unmonitorRadarrMovie(connection, movie.id);
		if (!updated) {
			await deleteRadarrMovieCache(movie.id);
			return null;
		}
		await upsertRadarrMovie(updated);
		return {
			notice: `Von der Merkliste entfernt. ${updated.title} ist in Radarr jetzt nicht überwacht.`,
			noticeOk: true
		};
	}

	await deleteRadarrMovie(connection, movie.id);
	await deleteRadarrMovieCache(movie.id);
	return {
		notice: `Von der Merkliste entfernt. ${movie.title} wurde aus Radarr entfernt. Vorhandene Dateien bleiben erhalten.`,
		noticeOk: true
	};
}

async function applySonarrRemove(
	tmdbId: number,
	action: RemoveAction
): Promise<WatchlistArrNotice | null> {
	if (action === 'none') return null;
	const connection = await effectiveSonarrConnection();
	if (!connection) return null;
	const series = await sonarrSeriesId(tmdbId);
	if (!series) return null;

	if (action === 'unmonitor') {
		const updated = await unmonitorSonarrSeries(connection, series.id);
		if (!updated) {
			await deleteSonarrSeriesCache(series.id);
			return null;
		}
		await upsertSonarrSeries(updated, tmdbId);
		return {
			notice: `Von der Merkliste entfernt. ${updated.title} ist in Sonarr jetzt nicht überwacht.`,
			noticeOk: true
		};
	}

	await deleteSonarrSeries(connection, series.id);
	await deleteSonarrSeriesCache(series.id);
	return {
		notice: `Von der Merkliste entfernt. ${series.title} wurde aus Sonarr entfernt. Vorhandene Dateien bleiben erhalten.`,
		noticeOk: true
	};
}

export async function autoRemovePlannedTitle(input: {
	userId: string;
	mediaType: MediaType;
	tmdbId: number;
	titleId: number;
	previousStatus: WatchStatus | string | null;
}): Promise<WatchlistArrNotice | null> {
	if (!input.previousStatus) return null;
	return withLogContext(
		{
			action: input.mediaType === 'movie' ? 'Film entfernen' : 'Serie entfernen',
			tmdbId: input.tmdbId,
			mediaType: input.mediaType,
			user: input.userId
		},
		() => autoRemovePlannedTitleInner(input)
	);
}

async function autoRemovePlannedTitleInner(input: {
	userId: string;
	mediaType: MediaType;
	tmdbId: number;
	titleId: number;
	previousStatus: WatchStatus | string | null;
}): Promise<WatchlistArrNotice | null> {
	try {
		if (await otherUsersHavePlannedTitle(input.titleId, input.userId)) {
			const action =
				input.mediaType === 'movie'
					? (await radarrConfigRow()).watchlistRemoveAction
					: (await sonarrConfigRow()).watchlistRemoveAction;
			if (action === 'none') return null;
			const service = input.mediaType === 'movie' ? 'Radarr' : 'Sonarr';
			return {
				notice: `Von der Merkliste entfernt. Der Titel bleibt in ${service}, weil ihn noch jemand auf der Merkliste hat.`,
				noticeOk: true
			};
		}

		if (input.mediaType === 'movie') {
			const row = await radarrConfigRow();
			return await applyRadarrRemove(input.tmdbId, row.watchlistRemoveAction);
		}
		const row = await sonarrConfigRow();
		return await applySonarrRemove(input.tmdbId, row.watchlistRemoveAction);
	} catch (cause) {
		const service = input.mediaType === 'movie' ? 'Radarr' : 'Sonarr';
		const message =
			input.mediaType === 'movie' ? radarrErrorMessage(cause) : sonarrErrorMessage(cause);
		return {
			notice: `Von der Merkliste entfernt. ${service} konnte den Titel nicht aktualisieren: ${message}`,
			noticeOk: false
		};
	}
}

export async function removeWatchlistTitle(
	userId: string,
	kind: TitleKind,
	tmdbId: number,
	options?: { deleteHistory?: boolean }
) {
	const listed = await listedWatchStatus(userId, kind, tmdbId);
	await clearWatchStatus(userId, kind, tmdbId);
	if (listed && options?.deleteHistory) await deleteTitleWatchHistory(userId, listed.titleId);
	if (!listed) return null;
	return autoRemovePlannedTitle({
		userId,
		mediaType: mediaTypeFor(kind),
		tmdbId,
		titleId: listed.titleId,
		previousStatus: listed.status
	});
}

export async function removeWatchlistItem(
	userId: string,
	titleId: number,
	options?: { deleteHistory?: boolean }
) {
	const listed = await listedWatchStatusByTitleId(userId, titleId);
	await removeWatchItem(userId, titleId);
	if (listed && options?.deleteHistory) await deleteTitleWatchHistory(userId, titleId);
	if (!listed) return null;
	return autoRemovePlannedTitle({
		userId,
		mediaType: mediaTypeFor(listed.kind),
		tmdbId: listed.tmdbId,
		titleId,
		previousStatus: listed.status
	});
}
