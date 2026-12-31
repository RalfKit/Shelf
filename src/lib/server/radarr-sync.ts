import { and, eq, inArray, sql } from 'drizzle-orm';
import { findTitle, metadataLanguageFor, upsertTitle } from './catalog.js';
import { db } from './db/index.js';
import { radarrConfig, radarrMovies, titles, user, watchlist } from './db/schema.js';
import { effectiveRadarrConnection, radarrConfigRow } from './radarr-config.js';
import {
	getRadarrMovies,
	radarrErrorMessage,
	testRadarrConnection,
	type RadarrMovie
} from './radarr.js';
import { createRunLogger, logError, logWarn, tmdbLoadFailure, withLogContext } from './log.js';
import { getTitle, tmdbLanguage } from './tmdb.js';

type SyncResult = {
	ok: boolean;
	summary: string;
	error?: string;
};

export type RadarrSyncProgress = {
	running: boolean;
	phase: string;
	processed: number;
	total: number;
	startedAt: string | null;
};

type SyncGlobal = typeof globalThis & {
	shelfRadarrSync?: Promise<SyncResult>;
	shelfRadarrTimer?: ReturnType<typeof setInterval>;
	shelfRadarrProgress?: RadarrSyncProgress;
};

const syncGlobal = globalThis as SyncGlobal;
const idleProgress: RadarrSyncProgress = {
	running: false,
	phase: '',
	processed: 0,
	total: 0,
	startedAt: null
};

function stamp() {
	return new Date().toISOString();
}

function yieldLoop() {
	return new Promise<void>((resolve) => setImmediate(resolve));
}

function setProgress(patch: Partial<RadarrSyncProgress>) {
	syncGlobal.shelfRadarrProgress = { ...radarrSyncProgress(), ...patch };
}

export function radarrSyncProgress(): RadarrSyncProgress {
	return syncGlobal.shelfRadarrProgress ?? idleProgress;
}

export async function radarrMatchForTitle(tmdbId: number) {
	const [match] = await db
		.select()
		.from(radarrMovies)
		.where(eq(radarrMovies.tmdbId, tmdbId))
		.limit(1);
	return match ?? null;
}

function radarrMovieHref(baseUrl: string, match: { tmdbId: number; titleSlug: string }) {
	const slug = match.titleSlug.trim();
	const path = slug ? encodeURIComponent(slug) : String(match.tmdbId);
	return `${baseUrl}/movie/${path}`;
}

export async function radarrTitleState(tmdbId: number) {
	const connection = await effectiveRadarrConnection();
	const row = await radarrConfigRow();
	const match = connection ? await radarrMatchForTitle(tmdbId) : null;
	const canAdd = Boolean(connection && row.rootFolderPath && row.qualityProfileId);
	return {
		configured: Boolean(connection),
		canAdd,
		href: match && connection ? radarrMovieHref(connection.url, match) : null,
		monitored: match?.monitored ?? null,
		hasFile: match?.hasFile ?? null
	};
}

export async function deleteRadarrMovieCache(radarrId: number) {
	await db.delete(radarrMovies).where(eq(radarrMovies.radarrId, radarrId));
}

export async function upsertRadarrMovie(movie: RadarrMovie) {
	const updatedAt = stamp();
	await db
		.insert(radarrMovies)
		.values({
			radarrId: movie.id,
			tmdbId: movie.tmdbId,
			title: movie.title,
			titleSlug: movie.titleSlug,
			monitored: movie.monitored,
			hasFile: movie.hasFile,
			status: movie.status,
			path: movie.path,
			updatedAt
		})
		.onConflictDoUpdate({
			target: radarrMovies.radarrId,
			set: {
				tmdbId: movie.tmdbId,
				title: movie.title,
				titleSlug: movie.titleSlug,
				monitored: movie.monitored,
				hasFile: movie.hasFile,
				status: movie.status,
				path: movie.path,
				updatedAt
			}
		});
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

export async function importRadarrWatchlist() {
	const people = await db
		.select({ id: user.id, mode: user.radarrWatchlistSync })
		.from(user)
		.where(inArray(user.radarrWatchlistSync, ['once', 'always']));
	if (people.length === 0) return 0;
	const language = (await metadataLanguageFor(people[0].id)) ?? 'de';
	const rows = await db.select().from(radarrMovies);
	const unique = new Map<number, string>();
	for (const row of rows) {
		if (row.tmdbId > 0 && !unique.has(row.tmdbId)) unique.set(row.tmdbId, row.title);
	}

	const missing: number[] = [];
	for (const tmdbId of unique.keys()) {
		const stored = await findTitle('movie', tmdbId);
		if (!stored) missing.push(tmdbId);
	}
	setProgress({ phase: 'Titel laden', processed: 0, total: missing.length });
	let hydrated = 0;
	const hydrateFailures: string[] = [];
	await withLogContext({ quietRequests: true }, async () => {
		await mapPool(missing, 4, async (tmdbId) => {
			try {
				const remote = await getTitle('movie', tmdbId, tmdbLanguage(language));
				if (remote.ok) await upsertTitle(remote.title, language);
				else if (remote.reason !== 'missing-key') {
					hydrateFailures.push(tmdbLoadFailure('movie', tmdbId, unique.get(tmdbId), remote.detail));
				}
			} catch {
				hydrateFailures.push(
					tmdbLoadFailure('movie', tmdbId, unique.get(tmdbId), 'nicht erreichbar')
				);
			}
			hydrated += 1;
			setProgress({ processed: hydrated });
			await yieldLoop();
		});
	});
	if (hydrateFailures.length === 1) {
		logWarn('tmdb', `Watchlist-Sync: ${hydrateFailures[0]}`);
	} else if (hydrateFailures.length > 1) {
		logWarn(
			'tmdb',
			`Watchlist-Sync: ${hydrateFailures.length} Titel nicht geladen, z. B. ${hydrateFailures.slice(0, 3).join('; ')}`
		);
	}

	const titleIds: number[] = [];
	for (const tmdbId of unique.keys()) {
		const stored = await findTitle('movie', tmdbId);
		if (stored) titleIds.push(stored.id);
		await yieldLoop();
	}

	let added = 0;
	setProgress({ phase: 'Watchlist', processed: 0, total: people.length });
	for (const person of people) {
		const existing = await db
			.select({ titleId: watchlist.titleId })
			.from(watchlist)
			.where(eq(watchlist.userId, person.id));
		const listed = new Set(existing.map((row) => row.titleId));
		const inserts: {
			userId: string;
			titleId: number;
			status: 'planned';
			addedAt: string;
			updatedAt: string;
		}[] = [];
		for (const titleId of titleIds) {
			if (listed.has(titleId)) continue;
			listed.add(titleId);
			const addedAt = stamp();
			inserts.push({
				userId: person.id,
				titleId,
				status: 'planned',
				addedAt,
				updatedAt: addedAt
			});
		}
		for (let index = 0; index < inserts.length; index += 50) {
			await db
				.insert(watchlist)
				.values(inserts.slice(index, index + 50))
				.onConflictDoNothing();
			await yieldLoop();
		}
		added += inserts.length;
		if (person.mode === 'once') {
			await db
				.update(user)
				.set({ radarrWatchlistSync: 'none' })
				.where(and(eq(user.id, person.id), eq(user.radarrWatchlistSync, 'once')));
		}
		setProgress({ processed: people.indexOf(person) + 1 });
	}
	return added;
}

async function runSync(): Promise<SyncResult> {
	const connection = await effectiveRadarrConnection();
	if (!connection) return { ok: false, summary: '', error: 'Radarr ist nicht eingerichtet.' };

	const runLog = createRunLogger('radarr', 'Sync');

	try {
		setProgress({ phase: 'Verbindung', processed: 0, total: 0 });
		await testRadarrConnection(connection);
		const movies = await getRadarrMovies(connection);
		runLog.start(movies.length);
		setProgress({ phase: 'Bibliothek', processed: 0, total: movies.length });
		const keep = new Set(movies.map((item) => item.id));
		for (let index = 0; index < movies.length; index += 50) {
			const chunk = movies.slice(index, index + 50);
			const updatedAt = stamp();
			await db
				.insert(radarrMovies)
				.values(
					chunk.map((item) => ({
						radarrId: item.id,
						tmdbId: item.tmdbId,
						title: item.title,
						titleSlug: item.titleSlug,
						monitored: item.monitored,
						hasFile: item.hasFile,
						status: item.status,
						path: item.path,
						updatedAt
					}))
				)
				.onConflictDoUpdate({
					target: radarrMovies.radarrId,
					set: {
						tmdbId: sql`excluded.tmdb_id`,
						title: sql`excluded.title`,
						titleSlug: sql`excluded.title_slug`,
						monitored: sql`excluded.monitored`,
						hasFile: sql`excluded.has_file`,
						status: sql`excluded.status`,
						path: sql`excluded.path`,
						updatedAt
					}
				});
			setProgress({ processed: Math.min(index + chunk.length, movies.length) });
			runLog.progress(Math.min(index + chunk.length, movies.length), movies.length, 'Bibliothek');
			await yieldLoop();
		}
		const existing = await db.select({ radarrId: radarrMovies.radarrId }).from(radarrMovies);
		const stale = existing.filter((row) => !keep.has(row.radarrId)).map((row) => row.radarrId);
		for (let index = 0; index < stale.length; index += 50) {
			await db
				.delete(radarrMovies)
				.where(inArray(radarrMovies.radarrId, stale.slice(index, index + 50)));
			await yieldLoop();
		}
		const watchlistAdded = await importRadarrWatchlist();
		const summary = `${movies.length} Filme, ${watchlistAdded} neu auf der Watchlist`;
		await db
			.update(radarrConfig)
			.set({
				lastSyncAt: stamp(),
				lastSyncStatus: 'ok',
				lastSyncSummary: summary,
				lastSyncError: null
			})
			.where(eq(radarrConfig.id, 1));
		runLog.done(summary, watchlistAdded > 0 || stale.length > 0);
		return { ok: true, summary };
	} catch (cause) {
		const message = radarrErrorMessage(cause);
		logError('radarr', `Sync fehlgeschlagen: ${message}`, cause);
		await db
			.update(radarrConfig)
			.set({
				lastSyncAt: stamp(),
				lastSyncStatus: 'error',
				lastSyncError: message
			})
			.where(eq(radarrConfig.id, 1));
		return { ok: false, summary: '', error: message };
	}
}

export async function syncRadarr() {
	if (syncGlobal.shelfRadarrSync) return syncGlobal.shelfRadarrSync;
	setProgress({
		running: true,
		phase: 'Start',
		processed: 0,
		total: 0,
		startedAt: stamp()
	});
	const pending = withLogContext({ action: 'Sync', quietRequests: true }, () => runSync()).finally(
		() => {
			syncGlobal.shelfRadarrSync = undefined;
			setProgress({ ...idleProgress });
		}
	);
	syncGlobal.shelfRadarrSync = pending;
	return pending;
}

export function triggerRadarrSyncInBackground() {
	if (syncGlobal.shelfRadarrSync) return false;
	void syncRadarr();
	return true;
}

async function maybeSync() {
	const connection = await effectiveRadarrConnection();
	if (!connection) return;
	const row = await radarrConfigRow();
	if (row.syncIntervalMinutes <= 0) return;
	if (row.lastSyncAt) {
		const age = Date.now() - new Date(row.lastSyncAt).getTime();
		if (age < row.syncIntervalMinutes * 60_000) return;
	}
	triggerRadarrSyncInBackground();
}

export function startRadarrScheduler() {
	if (syncGlobal.shelfRadarrTimer) return;
	syncGlobal.shelfRadarrTimer = setInterval(() => {
		void maybeSync();
	}, 60_000);
	syncGlobal.shelfRadarrTimer.unref?.();
	setImmediate(() => {
		void maybeSync();
	});
}

export async function plannedRadarrList() {
	const rows = await db
		.select({
			tmdbId: titles.tmdbId,
			title: titles.title
		})
		.from(watchlist)
		.innerJoin(titles, eq(titles.id, watchlist.titleId))
		.where(and(eq(watchlist.status, 'planned'), eq(titles.kind, 'movie')));
	const unique = new Map<number, { tmdbId: number; title: string }>();
	for (const row of rows) {
		if (row.tmdbId > 0 && !unique.has(row.tmdbId)) unique.set(row.tmdbId, row);
	}
	return [...unique.values()];
}
