import { normalizeHistoryWatchedAt } from '#lib/media.js';
import { and, eq } from 'drizzle-orm';
import {
	effectiveStatusForTitle,
	findTitle,
	metadataLanguageFor,
	shouldSkipWatchInsert,
	upsertTitle
} from './catalog.js';
import { unmonitorWatchedTitles } from './arr-unmonitor.js';
import { db, dedupeWatchHistory } from './db/index.js';
import { ratings, traktUserAuth, user, watchHistory, watchlist } from './db/schema.js';
import {
	formatDuration,
	logError,
	logInfo,
	logWarn,
	tmdbLoadFailure,
	withLogContext
} from './log.js';
import { watchDuplicateWindowMinutes } from './settings.js';
import {
	historyKey,
	persistImportedWatchInserts,
	persistImportedWatchUpdates,
	queueImportedWatch,
	rememberImportedWatch,
	type HistoryInsert,
	type HistoryUpdate,
	type ImportedWatchRow
} from './imported-watches.js';
import { hasNearbyWatch, importSummaryWithUndatedUpdates } from './watch-insert.js';
import { effectiveTraktApp, traktUserAuthRow } from './trakt-config.js';
import {
	fetchTraktPages,
	getTraktProfile,
	refreshTraktToken,
	traktErrorMessage,
	type TraktHistoryEpisode,
	type TraktHistoryMovie,
	type TraktRatingMovie,
	type TraktRatingShow,
	type TraktWatchlistMovie,
	type TraktWatchlistShow
} from './trakt.js';
import { getTitle, tmdbLanguage } from './tmdb.js';

export type TraktImportOptions = {
	importHistory: boolean;
	importWatchlist: boolean;
	importRatings: boolean;
	replaceUndated: boolean;
};

export type TraktImportProgress = {
	running: boolean;
	phase: string;
	processed: number;
	total: number;
	startedAt: string | null;
	summary: string | null;
	error: string | null;
};

type ImportResult = {
	ok: boolean;
	summary: string;
	error?: string;
};

type ImportGlobal = typeof globalThis & {
	shelfTraktImport?: Map<string, Promise<ImportResult>>;
	shelfTraktProgress?: Map<string, TraktImportProgress>;
};

const importGlobal = globalThis as ImportGlobal;
const idleProgress: TraktImportProgress = {
	running: false,
	phase: '',
	processed: 0,
	total: 0,
	startedAt: null,
	summary: null,
	error: null
};

function stamp() {
	return new Date().toISOString();
}

function yieldLoop() {
	return new Promise<void>((resolve) => setImmediate(resolve));
}

function progressMap() {
	importGlobal.shelfTraktProgress ??= new Map();
	return importGlobal.shelfTraktProgress;
}

function importMap() {
	importGlobal.shelfTraktImport ??= new Map();
	return importGlobal.shelfTraktImport;
}

function setProgress(userId: string, patch: Partial<TraktImportProgress>) {
	progressMap().set(userId, { ...traktImportProgress(userId), ...patch });
}

export function traktImportProgress(userId: string): TraktImportProgress {
	return progressMap().get(userId) ?? idleProgress;
}

async function mapPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
	let index = 0;
	async function run() {
		while (index < items.length) {
			const current = items[index];
			index += 1;
			await worker(current);
		}
	}
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
}

function positiveTmdb(value: unknown) {
	return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

function tokenExpiry(expiresIn: number, createdAt?: number) {
	const start = createdAt && createdAt > 0 ? createdAt * 1000 : Date.now();
	return new Date(start + expiresIn * 1000).toISOString();
}

export async function ensureFreshTraktToken(userId: string) {
	const app = await effectiveTraktApp();
	const auth = await traktUserAuthRow(userId);
	if (!app || !auth) return null;
	const expires = new Date(auth.expiresAt).getTime();
	if (Number.isFinite(expires) && expires - Date.now() > 60_000) {
		return { ...app, accessToken: auth.accessToken, username: auth.traktUsername };
	}
	const redirectUri = auth.redirectUri?.trim() || '';
	if (!redirectUri) return null;
	const tokens = await refreshTraktToken(app.clientId, auth.refreshToken, redirectUri);
	const profile = await getTraktProfile(app.clientId, tokens.access_token);
	await db
		.update(traktUserAuth)
		.set({
			accessToken: tokens.access_token,
			refreshToken: tokens.refresh_token,
			expiresAt: tokenExpiry(tokens.expires_in, tokens.created_at),
			traktUsername: profile.username ?? auth.traktUsername
		})
		.where(eq(traktUserAuth.userId, userId));
	return {
		...app,
		accessToken: tokens.access_token,
		username: profile.username ?? auth.traktUsername
	};
}

function shouldSkipHistory(
	existing: { watchedAt: string | null }[],
	watchedAt: string | null,
	windowMinutes: number
) {
	if (shouldSkipWatchInsert(existing, watchedAt)) return true;
	if (!watchedAt) return existing.some((row) => row.watchedAt == null);
	const played = new Date(watchedAt).getTime();
	if (Number.isNaN(played)) return existing.length > 0;
	return hasNearbyWatch(existing, watchedAt, windowMinutes);
}

async function runImport(userId: string, options: TraktImportOptions): Promise<ImportResult> {
	return withLogContext({ action: 'Trakt-Import', user: userId }, () =>
		runImportInner(userId, options)
	);
}

async function runImportInner(userId: string, options: TraktImportOptions): Promise<ImportResult> {
	const started = Date.now();
	const [person] = await db
		.select({ name: user.name })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	const userLabel = person?.name || userId;
	logInfo('trakt', `Import gestartet (Benutzer ${userLabel})`);
	const session = await ensureFreshTraktToken(userId);
	if (!session) {
		logError('trakt', `Import fehlgeschlagen (Benutzer ${userLabel}): Trakt ist nicht verbunden.`);
		return { ok: false, summary: '', error: 'Trakt ist nicht verbunden.' };
	}

	const counts = {
		history: 0,
		watchlist: 0,
		ratings: 0,
		skipped: 0
	};

	try {
		dedupeWatchHistory();
		const windowMinutes = await watchDuplicateWindowMinutes();
		const language = (await metadataLanguageFor(userId)) ?? 'de';
		const needed = new Map<string, { mediaType: 'movie' | 'tv'; tmdbId: number }>();
		const remember = (mediaType: 'movie' | 'tv', tmdbId: number | null) => {
			if (!tmdbId) return;
			needed.set(`${mediaType}-${tmdbId}`, { mediaType, tmdbId });
		};

		let movies: TraktHistoryMovie[] = [];
		let episodes: TraktHistoryEpisode[] = [];
		let watchlistMovies: TraktWatchlistMovie[] = [];
		let watchlistShows: TraktWatchlistShow[] = [];
		let ratingMovies: TraktRatingMovie[] = [];
		let ratingShows: TraktRatingShow[] = [];

		if (options.importHistory) {
			setProgress(userId, { phase: 'Verlauf Filme', processed: 0, total: 0 });
			movies = await fetchTraktPages<TraktHistoryMovie>(
				'/users/me/history/movies',
				session.clientId,
				session.accessToken,
				(page, pageCount) => setProgress(userId, { processed: page, total: pageCount })
			);
			setProgress(userId, { phase: 'Verlauf Folgen', processed: 0, total: 0 });
			episodes = await fetchTraktPages<TraktHistoryEpisode>(
				'/users/me/history/episodes',
				session.clientId,
				session.accessToken,
				(page, pageCount) => setProgress(userId, { processed: page, total: pageCount })
			);
			for (const row of movies) remember('movie', positiveTmdb(row.movie?.ids?.tmdb));
			for (const row of episodes) remember('tv', positiveTmdb(row.show?.ids?.tmdb));
		}

		if (options.importWatchlist) {
			setProgress(userId, { phase: 'Watchlist', processed: 0, total: 0 });
			watchlistMovies = await fetchTraktPages<TraktWatchlistMovie>(
				'/users/me/watchlist/movies',
				session.clientId,
				session.accessToken,
				(page, pageCount) => setProgress(userId, { processed: page, total: pageCount })
			);
			watchlistShows = await fetchTraktPages<TraktWatchlistShow>(
				'/users/me/watchlist/shows',
				session.clientId,
				session.accessToken,
				(page, pageCount) => setProgress(userId, { processed: page, total: pageCount })
			);
			for (const row of watchlistMovies) remember('movie', positiveTmdb(row.movie?.ids?.tmdb));
			for (const row of watchlistShows) remember('tv', positiveTmdb(row.show?.ids?.tmdb));
		}

		if (options.importRatings) {
			setProgress(userId, { phase: 'Bewertungen', processed: 0, total: 0 });
			ratingMovies = await fetchTraktPages<TraktRatingMovie>(
				'/users/me/ratings/movies',
				session.clientId,
				session.accessToken,
				(page, pageCount) => setProgress(userId, { processed: page, total: pageCount })
			);
			ratingShows = await fetchTraktPages<TraktRatingShow>(
				'/users/me/ratings/shows',
				session.clientId,
				session.accessToken,
				(page, pageCount) => setProgress(userId, { processed: page, total: pageCount })
			);
			for (const row of ratingMovies) remember('movie', positiveTmdb(row.movie?.ids?.tmdb));
			for (const row of ratingShows) remember('tv', positiveTmdb(row.show?.ids?.tmdb));
		}

		const missing: { mediaType: 'movie' | 'tv'; tmdbId: number }[] = [];
		for (const item of needed.values()) {
			const stored = await findTitle(item.mediaType === 'tv' ? 'series' : 'movie', item.tmdbId);
			if (!stored) missing.push(item);
		}
		setProgress(userId, { phase: 'Titel laden', processed: 0, total: missing.length });
		let hydrated = 0;
		const hydrateFailures: string[] = [];
		await withLogContext({ quietRequests: true }, async () => {
			await mapPool(missing, 4, async (item) => {
				try {
					const remote = await getTitle(item.mediaType, item.tmdbId, tmdbLanguage(language));
					if (remote.ok) await upsertTitle(remote.title, language);
					else if (remote.reason !== 'missing-key') {
						hydrateFailures.push(tmdbLoadFailure(item.mediaType, item.tmdbId, null, remote.detail));
					}
				} catch {
					hydrateFailures.push(
						tmdbLoadFailure(item.mediaType, item.tmdbId, null, 'nicht erreichbar')
					);
				}
				hydrated += 1;
				setProgress(userId, { processed: hydrated });
				await yieldLoop();
			});
		});
		if (hydrateFailures.length === 1) {
			logWarn('tmdb', `Trakt-Import: ${hydrateFailures[0]}`);
		} else if (hydrateFailures.length > 1) {
			logWarn(
				'tmdb',
				`Trakt-Import: ${hydrateFailures.length} Titel nicht geladen, z. B. ${hydrateFailures.slice(0, 3).join('; ')}`
			);
		}

		const titleIds = new Map<string, number>();
		for (const item of needed.values()) {
			const stored = await findTitle(item.mediaType === 'tv' ? 'series' : 'movie', item.tmdbId);
			if (stored) titleIds.set(`${item.mediaType}-${item.tmdbId}`, stored.id);
			await yieldLoop();
		}

		const existingHistory = await db
			.select({
				id: watchHistory.id,
				titleId: watchHistory.titleId,
				seasonNumber: watchHistory.seasonNumber,
				episodeNumber: watchHistory.episodeNumber,
				watchedAt: watchHistory.watchedAt
			})
			.from(watchHistory)
			.where(eq(watchHistory.userId, userId));
		const historyByKey = new Map<string, ImportedWatchRow[]>();
		for (const row of existingHistory) {
			const key = historyKey(row.titleId, row.seasonNumber, row.episodeNumber);
			const list = historyByKey.get(key) ?? [];
			list.push({ id: row.id, watchedAt: row.watchedAt });
			historyByKey.set(key, list);
		}

		const affected = new Set<number>();
		const historyInserts: HistoryInsert[] = [];
		const historyUpdates: HistoryUpdate[] = [];
		let updatedUndated = 0;

		if (options.importHistory) {
			setProgress(userId, {
				phase: 'Verlauf speichern',
				processed: 0,
				total: movies.length + episodes.length
			});
			let processed = 0;
			const queueHistory = (
				titleId: number,
				seasonNumber: number | null,
				episodeNumber: number | null,
				watchedAt: string | null
			) => {
				const key = historyKey(titleId, seasonNumber, episodeNumber);
				const existing = historyByKey.get(key) ?? [];
				const decision = queueImportedWatch({
					existing,
					watchedAt,
					replaceUndated: options.replaceUndated,
					duplicate: shouldSkipHistory(existing, watchedAt, windowMinutes)
				});
				if (decision.action === 'skip') {
					counts.skipped += 1;
					return;
				}
				if (decision.action === 'update' && watchedAt) {
					historyUpdates.push({ id: decision.id, watchedAt, source: 'trakt' });
				} else {
					historyInserts.push({
						userId,
						titleId,
						seasonNumber,
						episodeNumber,
						watchedAt,
						source: 'trakt',
						createdAt: stamp()
					});
				}
				rememberImportedWatch(existing, decision, watchedAt);
				historyByKey.set(key, existing);
				affected.add(titleId);
				counts.history += 1;
			};

			for (const row of movies) {
				const tmdbId = positiveTmdb(row.movie?.ids?.tmdb);
				const titleId = tmdbId ? titleIds.get(`movie-${tmdbId}`) : undefined;
				if (titleId) queueHistory(titleId, null, null, normalizeHistoryWatchedAt(row.watched_at));
				processed += 1;
				if (processed % 50 === 0) {
					setProgress(userId, { processed });
					await yieldLoop();
				}
			}
			for (const row of episodes) {
				const tmdbId = positiveTmdb(row.show?.ids?.tmdb);
				const titleId = tmdbId ? titleIds.get(`tv-${tmdbId}`) : undefined;
				const season = row.episode?.season;
				const episode = row.episode?.number;
				if (titleId && typeof season === 'number' && typeof episode === 'number') {
					queueHistory(titleId, season, episode, normalizeHistoryWatchedAt(row.watched_at));
				}
				processed += 1;
				if (processed % 50 === 0) {
					setProgress(userId, { processed });
					await yieldLoop();
				}
			}
			updatedUndated = await persistImportedWatchUpdates(historyUpdates, db);
			await persistImportedWatchInserts(historyInserts, db);
			await unmonitorWatchedTitles(
				userId,
				historyInserts.map((row) => ({
					titleId: row.titleId,
					seasonNumber: row.seasonNumber,
					episodeNumber: row.episodeNumber
				})),
				'trakt-import'
			);
		}

		if (options.importWatchlist) {
			const existingList = await db
				.select({ titleId: watchlist.titleId })
				.from(watchlist)
				.where(eq(watchlist.userId, userId));
			const listed = new Set(existingList.map((row) => row.titleId));
			const inserts: {
				userId: string;
				titleId: number;
				status: 'planned';
				addedAt: string;
				updatedAt: string;
			}[] = [];
			const consider = (mediaType: 'movie' | 'tv', tmdbId: number | null) => {
				const titleId = tmdbId ? titleIds.get(`${mediaType}-${tmdbId}`) : undefined;
				if (!titleId || listed.has(titleId)) {
					if (titleId) counts.skipped += 1;
					return;
				}
				listed.add(titleId);
				const addedAt = stamp();
				inserts.push({ userId, titleId, status: 'planned', addedAt, updatedAt: addedAt });
			};
			for (const row of watchlistMovies) consider('movie', positiveTmdb(row.movie?.ids?.tmdb));
			for (const row of watchlistShows) consider('tv', positiveTmdb(row.show?.ids?.tmdb));
			for (let index = 0; index < inserts.length; index += 50) {
				await db
					.insert(watchlist)
					.values(inserts.slice(index, index + 50))
					.onConflictDoNothing();
				await yieldLoop();
			}
			counts.watchlist = inserts.length;
		}

		if (options.importRatings) {
			const existingRatings = await db
				.select({ titleId: ratings.titleId })
				.from(ratings)
				.where(eq(ratings.userId, userId));
			const rated = new Set(existingRatings.map((row) => row.titleId));
			const inserts: { userId: string; titleId: number; score: number; updatedAt: string }[] = [];
			const consider = (
				mediaType: 'movie' | 'tv',
				tmdbId: number | null,
				rating: number | undefined
			) => {
				const titleId = tmdbId ? titleIds.get(`${mediaType}-${tmdbId}`) : undefined;
				const score = typeof rating === 'number' ? Math.round(rating) : NaN;
				if (!titleId || rated.has(titleId) || !Number.isInteger(score) || score < 1 || score > 10) {
					if (titleId) counts.skipped += 1;
					return;
				}
				rated.add(titleId);
				inserts.push({ userId, titleId, score, updatedAt: stamp() });
			};
			for (const row of ratingMovies)
				consider('movie', positiveTmdb(row.movie?.ids?.tmdb), row.rating);
			for (const row of ratingShows) consider('tv', positiveTmdb(row.show?.ids?.tmdb), row.rating);
			for (let index = 0; index < inserts.length; index += 50) {
				await db
					.insert(ratings)
					.values(inserts.slice(index, index + 50))
					.onConflictDoNothing();
				await yieldLoop();
			}
			counts.ratings = inserts.length;
		}

		setProgress(userId, { phase: 'Status', processed: 0, total: affected.size });
		let statusProcessed = 0;
		for (const titleId of affected) {
			const [existing] = await db
				.select({ titleId: watchlist.titleId })
				.from(watchlist)
				.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)))
				.limit(1);
			if (!existing) {
				const addedAt = stamp();
				await db.insert(watchlist).values({
					userId,
					titleId,
					status: 'watching',
					manualStatus: null,
					addedAt,
					updatedAt: addedAt
				});
			}
			const status = await effectiveStatusForTitle(userId, titleId);
			if (status.watchStatus) {
				await db
					.update(watchlist)
					.set({ status: status.watchStatus, updatedAt: stamp() })
					.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)));
			}
			statusProcessed += 1;
			setProgress(userId, { processed: statusProcessed });
			await yieldLoop();
		}

		const summary = importSummaryWithUndatedUpdates(
			`${counts.history} Verlauf, ${counts.watchlist} Watchlist, ${counts.ratings} Bewertungen, ${counts.skipped} übersprungen`,
			updatedUndated
		);
		await db
			.update(traktUserAuth)
			.set({
				lastImportAt: stamp(),
				lastImportStatus: 'ok',
				lastImportSummary: summary,
				lastImportError: null
			})
			.where(eq(traktUserAuth.userId, userId));
		setProgress(userId, { summary, error: null });
		logInfo(
			'trakt',
			`Import abgeschlossen (Benutzer ${userLabel}): ${summary} (${formatDuration(Date.now() - started)})`
		);
		return { ok: true, summary };
	} catch (cause) {
		const message = traktErrorMessage(cause);
		logError('trakt', `Import fehlgeschlagen (Benutzer ${userLabel}): ${message}`, cause);
		await db
			.update(traktUserAuth)
			.set({
				lastImportAt: stamp(),
				lastImportStatus: 'error',
				lastImportError: message
			})
			.where(eq(traktUserAuth.userId, userId));
		setProgress(userId, { error: message });
		return { ok: false, summary: '', error: message };
	}
}

export function triggerTraktImportInBackground(userId: string, options: TraktImportOptions) {
	if (importMap().has(userId)) return false;
	setProgress(userId, {
		running: true,
		phase: 'Start',
		processed: 0,
		total: 0,
		startedAt: stamp(),
		summary: null,
		error: null
	});
	const pending = runImport(userId, options).finally(() => {
		importMap().delete(userId);
		const current = traktImportProgress(userId);
		setProgress(userId, { ...idleProgress, summary: current.summary, error: current.error });
	});
	importMap().set(userId, pending);
	void pending;
	return true;
}

export function traktTokenExpiry(expiresIn: number, createdAt?: number) {
	return tokenExpiry(expiresIn, createdAt);
}
