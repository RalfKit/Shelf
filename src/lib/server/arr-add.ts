import type { MediaType, WatchStatus } from '#lib/media.js';
import { findTitle, metadataLanguageFor, upsertTitle } from './catalog.js';
import { effectiveRadarrConnection, radarrConfigRow } from './radarr-config.js';
import {
	addRadarrMovie,
	getRadarrMovies,
	lookupRadarrMovieByTmdb,
	radarrErrorMessage
} from './radarr.js';
import {
	shouldAddMovieUnmonitored,
	shouldDeferSonarrSearchOnAdd,
	unmonitorExistingWatchesAfterAdd
} from './arr-unmonitor.js';
import { radarrMatchForTitle, upsertRadarrMovie } from './radarr-sync.js';
import { effectiveSonarrConnection, sonarrConfigRow } from './sonarr-config.js';
import {
	addSonarrSeries,
	getSonarrSeries,
	lookupSonarrSeriesByTvdb,
	searchSonarrSeries,
	sonarrErrorMessage
} from './sonarr.js';
import { resolveTvdbId, sonarrMatchForTitle, upsertSonarrSeries } from './sonarr-sync.js';
import {
	clearSonarrPendingAdd,
	listSonarrPendingAdds,
	rememberSonarrPendingAdd,
	sonarrPendingAdd,
	watchlistUserForPendingSeries
} from './sonarr-pending.js';
import { logDebug, logInfo, logWarn, withLogContext } from './log.js';
import { getTitle, tmdbLanguage } from './tmdb.js';

export const sonarrPendingAddMessage =
	'Sonarr hat die Serie noch nicht gefunden (keine TVDB-ID) – Shelf versucht es beim nächsten Sync automatisch erneut.';

export type ArrAddResult =
	| { status: 'skipped'; reason: 'unconfigured' | 'missing-defaults' }
	| { status: 'added'; title: string }
	| { status: 'exists'; title: string }
	| { status: 'failed'; message: string; httpStatus?: number };

export type SonarrAddResult = ArrAddResult | { status: 'pending'; message: string };

export type WatchlistArrNotice = {
	notice: string;
	noticeOk: boolean;
};

function alreadyAdded(error: unknown) {
	const message = error instanceof Error ? error.message : '';
	const body =
		error && typeof error === 'object' && 'body' in error && typeof error.body === 'string'
			? error.body
			: '';
	return /already been added|already exists/i.test(`${message} ${body}`);
}

function lookupId(value: unknown) {
	return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

async function refreshRadarrMovie(tmdbId: number) {
	const connection = await effectiveRadarrConnection();
	if (!connection) return null;
	const movies = await getRadarrMovies(connection);
	const match = movies.find((movie) => movie.tmdbId === tmdbId) ?? null;
	if (match) await upsertRadarrMovie(match);
	return match;
}

async function refreshSonarrSeries(tmdbId: number, tvdbId: number) {
	const connection = await effectiveSonarrConnection();
	if (!connection) return null;
	const series = await getSonarrSeries(connection);
	const match =
		series.find((item) => item.tmdbId === tmdbId) ??
		series.find((item) => item.tvdbId === tvdbId) ??
		null;
	if (match) await upsertSonarrSeries(match, tmdbId);
	return match;
}

export async function addMovieToRadarrLibrary(
	tmdbId: number,
	userId: string
): Promise<ArrAddResult> {
	const stored = await findTitle('movie', tmdbId);
	return withLogContext(
		{ action: 'Film hinzufügen', tmdbId, mediaType: 'movie', title: stored?.title, user: userId },
		() => addMovieToRadarrLibraryInner(tmdbId, userId)
	);
}

async function addMovieToRadarrLibraryInner(tmdbId: number, userId: string): Promise<ArrAddResult> {
	const connection = await effectiveRadarrConnection();
	const row = await radarrConfigRow();
	if (!connection) return { status: 'skipped', reason: 'unconfigured' };
	if (!row.rootFolderPath || !row.qualityProfileId) {
		return { status: 'skipped', reason: 'missing-defaults' };
	}

	const existing = await radarrMatchForTitle(tmdbId);
	if (existing) {
		await unmonitorExistingWatchesAfterAdd(userId, 'movie', tmdbId);
		return { status: 'exists', title: existing.title };
	}

	if (!(await findTitle('movie', tmdbId))) {
		const language = (await metadataLanguageFor(userId)) ?? 'de';
		const remote = await getTitle('movie', tmdbId, tmdbLanguage(language));
		if (remote.ok) {
			await upsertTitle(remote.title, language);
		} else if (remote.reason !== 'missing-key') {
			return {
				status: 'failed',
				message: 'Die Filmdaten sind gerade nicht erreichbar.',
				httpStatus: 503
			};
		}
	}

	try {
		const lookup = await lookupRadarrMovieByTmdb(connection, tmdbId);
		if (!lookup) {
			return { status: 'failed', message: 'Radarr hat den Film nicht gefunden.', httpStatus: 404 };
		}
		if (lookupId(lookup.id)) {
			const match = await refreshRadarrMovie(tmdbId);
			await unmonitorExistingWatchesAfterAdd(userId, 'movie', tmdbId);
			return { status: 'exists', title: match?.title ?? lookup.title ?? 'Der Film' };
		}
		const addUnmonitored = await shouldAddMovieUnmonitored(userId, tmdbId);
		const created = await addRadarrMovie(connection, lookup, {
			rootFolderPath: row.rootFolderPath,
			qualityProfileId: row.qualityProfileId,
			minimumAvailability: row.minimumAvailability,
			searchForMovie: addUnmonitored ? false : row.searchOnAdd,
			monitored: !addUnmonitored
		});
		await upsertRadarrMovie(created);
		return { status: 'added', title: created.title };
	} catch (cause) {
		if (alreadyAdded(cause)) {
			try {
				const match = await refreshRadarrMovie(tmdbId);
				await unmonitorExistingWatchesAfterAdd(userId, 'movie', tmdbId);
				return { status: 'exists', title: match?.title ?? 'Der Film' };
			} catch {
				return { status: 'exists', title: 'Der Film' };
			}
		}
		return { status: 'failed', message: radarrErrorMessage(cause) };
	}
}

export async function addSeriesToSonarrLibrary(
	tmdbId: number,
	userId: string
): Promise<SonarrAddResult> {
	const storedTitle = await findTitle('series', tmdbId);
	return withLogContext(
		{
			action: 'Serie hinzufügen',
			tmdbId,
			mediaType: 'tv',
			title: storedTitle?.title,
			user: userId
		},
		() => addSeriesToSonarrLibraryInner(tmdbId, userId)
	);
}

async function addSeriesToSonarrLibraryInner(
	tmdbId: number,
	userId: string
): Promise<SonarrAddResult> {
	const connection = await effectiveSonarrConnection();
	const row = await sonarrConfigRow();
	if (!connection) return { status: 'skipped', reason: 'unconfigured' };
	if (!row.rootFolderPath || !row.qualityProfileId) {
		return { status: 'skipped', reason: 'missing-defaults' };
	}

	const existing = await sonarrMatchForTitle(tmdbId);
	if (existing) {
		await clearSonarrPendingAdd(tmdbId);
		await unmonitorExistingWatchesAfterAdd(userId, 'series', tmdbId);
		return { status: 'exists', title: existing.title };
	}

	let stored = await findTitle('series', tmdbId);
	if (!stored) {
		const language = (await metadataLanguageFor(userId)) ?? 'de';
		const remote = await getTitle('tv', tmdbId, tmdbLanguage(language));
		if (remote.ok) {
			await upsertTitle(remote.title, language);
			stored = await findTitle('series', tmdbId);
		} else if (remote.reason !== 'missing-key') {
			return {
				status: 'failed',
				message: 'Die Seriendaten sind gerade nicht erreichbar.',
				httpStatus: 503
			};
		}
	}

	const tvdbId = stored?.tvdbId ?? (await resolveTvdbId(tmdbId));
	if (!tvdbId) {
		await rememberSonarrPendingAdd(tmdbId, userId);
		return { status: 'pending', message: sonarrPendingAddMessage };
	}

	try {
		const lookup = await lookupSonarrSeriesByTvdb(connection, tvdbId);
		if (!lookup) {
			return { status: 'failed', message: 'Sonarr hat die Serie nicht gefunden.', httpStatus: 404 };
		}
		if (lookupId(lookup.id)) {
			const match = await refreshSonarrSeries(tmdbId, tvdbId);
			await clearSonarrPendingAdd(tmdbId);
			await unmonitorExistingWatchesAfterAdd(userId, 'series', tmdbId);
			return { status: 'exists', title: match?.title ?? lookup.title ?? 'Die Serie' };
		}
		const deferSearch = await shouldDeferSonarrSearchOnAdd(userId, tmdbId);
		const created = await addSonarrSeries(connection, lookup, {
			rootFolderPath: row.rootFolderPath,
			qualityProfileId: row.qualityProfileId,
			monitor: row.defaultMonitor,
			searchForMissingEpisodes: deferSearch ? false : row.searchOnAdd
		});
		await upsertSonarrSeries(created, tmdbId);
		await clearSonarrPendingAdd(tmdbId);
		if (deferSearch) {
			await unmonitorExistingWatchesAfterAdd(userId, 'series', tmdbId);
			if (row.searchOnAdd) {
				try {
					await searchSonarrSeries(connection, created.id);
				} catch (cause) {
					logWarn(
						'sonarr',
						`Watchlist: Serie „${created.title}“ (TMDB ${tmdbId}) Suche starten fehlgeschlagen: ${sonarrErrorMessage(cause)}`
					);
				}
			}
		}
		return { status: 'added', title: created.title };
	} catch (cause) {
		if (alreadyAdded(cause)) {
			try {
				const match = await refreshSonarrSeries(tmdbId, tvdbId);
				await clearSonarrPendingAdd(tmdbId);
				await unmonitorExistingWatchesAfterAdd(userId, 'series', tmdbId);
				return { status: 'exists', title: match?.title ?? 'Die Serie' };
			} catch {
				await clearSonarrPendingAdd(tmdbId);
				return { status: 'exists', title: 'Die Serie' };
			}
		}
		return { status: 'failed', message: sonarrErrorMessage(cause) };
	}
}

function noticeFor(
	mediaType: MediaType,
	result: ArrAddResult | SonarrAddResult
): WatchlistArrNotice | null {
	if (result.status === 'skipped') return null;
	const service = mediaType === 'movie' ? 'Radarr' : 'Sonarr';
	if (result.status === 'added') {
		return {
			notice: `Zur Watchlist hinzugefügt. ${result.title} wurde zu ${service} hinzugefügt.`,
			noticeOk: true
		};
	}
	if (result.status === 'exists') {
		return {
			notice: `Zur Watchlist hinzugefügt. ${result.title} ist bereits in ${service}.`,
			noticeOk: true
		};
	}
	if (result.status === 'pending') {
		return {
			notice: `Zur Watchlist hinzugefügt. ${result.message}`,
			noticeOk: false
		};
	}
	return {
		notice: `Zur Watchlist hinzugefügt. ${service} konnte den Titel nicht übernehmen: ${result.message}`,
		noticeOk: false
	};
}

export async function retryPendingSonarrAdds(tmdbId?: number) {
	const rows = tmdbId
		? [await sonarrPendingAdd(tmdbId)].flatMap((row) => (row ? [row] : []))
		: await listSonarrPendingAdds();
	for (const row of rows) {
		const userId = await watchlistUserForPendingSeries(row.tmdbId, row.userId);
		if (!userId) {
			await clearSonarrPendingAdd(row.tmdbId);
			continue;
		}
		const stored = await findTitle('series', row.tmdbId);
		const result = await addSeriesToSonarrLibrary(row.tmdbId, userId);
		if (result.status === 'added') {
			logInfo(
				'sonarr',
				`Serie „${result.title}“ (TMDB ${row.tmdbId}) nachträglich zu Sonarr hinzugefügt`
			);
			continue;
		}
		if (result.status !== 'pending' && result.status !== 'failed') continue;
		logDebug(
			'sonarr',
			`Serie „${stored?.title ?? 'Serie'}“ (TMDB ${row.tmdbId}) weiterhin nicht in Sonarr: ${result.message}`
		);
	}
}

export async function retryPendingSonarrAddAfterMetadata(tmdbId: number) {
	if (!(await sonarrPendingAdd(tmdbId))) return;
	if (!(await resolveTvdbId(tmdbId))) return;
	await retryPendingSonarrAdds(tmdbId);
}

export async function autoAddPlannedTitle(input: {
	userId: string;
	mediaType: MediaType;
	tmdbId: number;
	status: WatchStatus;
}): Promise<WatchlistArrNotice | null> {
	if (input.status !== 'planned') return null;
	try {
		const result =
			input.mediaType === 'movie'
				? await addMovieToRadarrLibrary(input.tmdbId, input.userId)
				: await addSeriesToSonarrLibrary(input.tmdbId, input.userId);
		return noticeFor(input.mediaType, result);
	} catch (cause) {
		const service = input.mediaType === 'movie' ? 'Radarr' : 'Sonarr';
		const message =
			input.mediaType === 'movie' ? radarrErrorMessage(cause) : sonarrErrorMessage(cause);
		return {
			notice: `Zur Watchlist hinzugefügt. ${service} konnte den Titel nicht übernehmen: ${message}`,
			noticeOk: false
		};
	}
}
