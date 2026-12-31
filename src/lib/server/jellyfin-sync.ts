import { and, eq, inArray, sql } from 'drizzle-orm';
import { kindFor, normalizeHistoryWatchedAt, type MediaType } from '#lib/media.js';
import { unmonitorWatchedTitles, type WatchedTitleRef } from './arr-unmonitor.js';
import { findTitle, metadataLanguageFor, trackAfterWatch, upsertTitle } from './catalog.js';
import { clearJellyfinEpochDates, db, dedupeWatchHistory } from './db/index.js';
import {
	jellyfinConfig,
	jellyfinLibrary,
	titles,
	user,
	watchHistory,
	watchlist
} from './db/schema.js';
import { effectiveJellyfinConnection, jellyfinConfigRow } from './jellyfin-config.js';
import {
	getJellyfinLibraryItems,
	getJellyfinPlayedItems,
	jellyfinErrorMessage,
	testJellyfinConnection,
	type JellyfinPlayedItem
} from './jellyfin.js';
import {
	createRunLogger,
	logDebug,
	logError,
	logWarn,
	tmdbLoadFailure,
	withLogContext
} from './log.js';
import { getTitle, tmdbLanguage } from './tmdb.js';
import { watchDuplicateWindowMinutes } from './settings.js';
import {
	jellyfinHandledPlayKey,
	loadJellyfinHandledPlays,
	rememberJellyfinHandledPlay
} from './jellyfin-handled.js';
import {
	alreadyImportedWatch,
	jellyfinPlayAlreadyHandled,
	nearbyJellyfinWatch,
	shouldAdvanceJellyfinHandledPlay,
	type WatchHistoryMatch
} from './watch-insert.js';

type SyncResult = {
	ok: boolean;
	summary: string;
	error?: string;
};

export type JellyfinSyncProgress = {
	running: boolean;
	phase: string;
	processed: number;
	total: number;
	startedAt: string | null;
};

type SyncGlobal = typeof globalThis & {
	shelfJellyfinSync?: Promise<SyncResult>;
	shelfJellyfinTimer?: ReturnType<typeof setInterval>;
	shelfJellyfinProgress?: JellyfinSyncProgress;
};

const syncGlobal = globalThis as SyncGlobal;
const idleProgress: JellyfinSyncProgress = {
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

function setProgress(patch: Partial<JellyfinSyncProgress>) {
	syncGlobal.shelfJellyfinProgress = { ...jellyfinSyncProgress(), ...patch };
}

export function jellyfinSyncProgress(): JellyfinSyncProgress {
	return syncGlobal.shelfJellyfinProgress ?? idleProgress;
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

function titleKey(mediaType: MediaType, tmdbId: number) {
	return `${mediaType}-${tmdbId}`;
}

function historyKey(titleId: number, seasonNumber: number | null, episodeNumber: number | null) {
	return `${titleId}:${seasonNumber ?? ''}:${episodeNumber ?? ''}`;
}

async function refreshLibrary(serverId: string | null) {
	const connection = await effectiveJellyfinConnection();
	if (!connection) return 0;
	const items = await getJellyfinLibraryItems(connection);
	const updatedAt = stamp();
	const keep = new Set(items.map((item) => titleKey(item.mediaType, item.tmdbId)));
	setProgress({ phase: 'Bibliothek', processed: 0, total: items.length });

	for (let index = 0; index < items.length; index += 50) {
		const chunk = items.slice(index, index + 50);
		await db
			.insert(jellyfinLibrary)
			.values(
				chunk.map((item) => ({
					mediaType: item.mediaType,
					tmdbId: item.tmdbId,
					jellyfinItemId: item.jellyfinItemId,
					jellyfinServerId: serverId,
					updatedAt
				}))
			)
			.onConflictDoUpdate({
				target: [jellyfinLibrary.mediaType, jellyfinLibrary.tmdbId],
				set: {
					jellyfinItemId: sql`excluded.jellyfin_item_id`,
					jellyfinServerId: serverId,
					updatedAt
				}
			});
		setProgress({ processed: Math.min(index + chunk.length, items.length) });
		await yieldLoop();
	}

	const existing = await db.select().from(jellyfinLibrary);
	const stale = existing.filter((row) => !keep.has(titleKey(row.mediaType, row.tmdbId)));
	for (let index = 0; index < stale.length; index += 50) {
		const chunk = stale.slice(index, index + 50);
		for (const row of chunk) {
			await db
				.delete(jellyfinLibrary)
				.where(
					and(eq(jellyfinLibrary.mediaType, row.mediaType), eq(jellyfinLibrary.tmdbId, row.tmdbId))
				);
		}
		await yieldLoop();
	}
	return items.length;
}

async function loadStoredTitles(keys: { mediaType: MediaType; tmdbId: number }[]) {
	const stored = new Map<string, typeof titles.$inferSelect>();
	const movieIds = keys.filter((key) => key.mediaType === 'movie').map((key) => key.tmdbId);
	const seriesIds = keys.filter((key) => key.mediaType === 'tv').map((key) => key.tmdbId);
	for (const [kind, ids] of [
		['movie', movieIds],
		['series', seriesIds]
	] as const) {
		for (let index = 0; index < ids.length; index += 200) {
			const chunk = ids.slice(index, index + 200);
			if (chunk.length === 0) continue;
			const rows = await db
				.select()
				.from(titles)
				.where(and(eq(titles.kind, kind), inArray(titles.tmdbId, chunk)));
			for (const row of rows) {
				stored.set(titleKey(kind === 'movie' ? 'movie' : 'tv', row.tmdbId), row);
			}
			await yieldLoop();
		}
	}
	return stored;
}

async function ensureTitle(
	mediaType: MediaType,
	tmdbId: number,
	language: 'de' | 'en',
	stored: Map<string, typeof titles.$inferSelect>
) {
	const key = titleKey(mediaType, tmdbId);
	const existing = stored.get(key);
	if (existing && (mediaType === 'movie' || existing.episodeCount !== null)) {
		return { id: existing.id, detail: null };
	}
	const remote = await getTitle(mediaType, tmdbId, tmdbLanguage(language));
	if (!remote.ok) return { id: existing?.id ?? null, detail: remote.detail };
	const id = await upsertTitle(remote.title, language);
	const saved = await findTitle(kindFor(mediaType), tmdbId);
	if (saved) stored.set(key, saved);
	return { id, detail: null };
}

async function importLibraryWatchlist(userId: string, jellyfinUserId: string) {
	const connection = await effectiveJellyfinConnection();
	if (!connection) {
		return { added: 0, items: [] as Awaited<ReturnType<typeof getJellyfinLibraryItems>> };
	}
	const language = (await metadataLanguageFor(userId)) ?? 'de';
	const items = await getJellyfinLibraryItems(connection, jellyfinUserId);
	const unique = new Map<string, { mediaType: MediaType; tmdbId: number }>();
	for (const item of items) unique.set(titleKey(item.mediaType, item.tmdbId), item);
	const library = [...unique.values()];
	const stored = await loadStoredTitles(library);
	const missing = library.filter((item) => {
		const row = stored.get(titleKey(item.mediaType, item.tmdbId));
		return !row || (item.mediaType === 'tv' && row.episodeCount === null);
	});
	setProgress({ phase: 'Bibliothek laden', processed: 0, total: missing.length });
	let hydrated = 0;
	const hydrateFailures: string[] = [];
	await withLogContext({ quietRequests: true }, async () => {
		await mapPool(missing, 4, async (item) => {
			try {
				const ensured = await ensureTitle(item.mediaType, item.tmdbId, language, stored);
				if (!ensured.id) {
					const storedTitle = stored.get(titleKey(item.mediaType, item.tmdbId))?.title;
					hydrateFailures.push(
						tmdbLoadFailure(
							item.mediaType,
							item.tmdbId,
							storedTitle,
							ensured.detail ?? 'nicht gefunden oder nicht erreichbar'
						)
					);
				}
			} catch {
				hydrateFailures.push(
					tmdbLoadFailure(item.mediaType, item.tmdbId, null, 'nicht erreichbar')
				);
			}
			hydrated += 1;
			setProgress({ processed: hydrated });
			await yieldLoop();
		});
	});
	if (hydrateFailures.length === 1) {
		logWarn('tmdb', `Jellyfin-Sync: ${hydrateFailures[0]}`);
	} else if (hydrateFailures.length > 1) {
		logWarn(
			'tmdb',
			`Jellyfin-Sync: ${hydrateFailures.length} Titel nicht geladen, z. B. ${hydrateFailures.slice(0, 3).join('; ')}`
		);
	}

	const existing = await db
		.select({ titleId: watchlist.titleId })
		.from(watchlist)
		.where(eq(watchlist.userId, userId));
	const listed = new Set(existing.map((row) => row.titleId));
	const inserts: {
		userId: string;
		titleId: number;
		status: 'planned';
		addedAt: string;
		updatedAt: string;
	}[] = [];
	for (const item of library) {
		const titleId = stored.get(titleKey(item.mediaType, item.tmdbId))?.id;
		if (!titleId || listed.has(titleId)) continue;
		listed.add(titleId);
		const addedAt = stamp();
		inserts.push({ userId, titleId, status: 'planned', addedAt, updatedAt: addedAt });
	}
	setProgress({ phase: 'Watchlist', processed: 0, total: inserts.length });
	for (let index = 0; index < inserts.length; index += 50) {
		await db
			.insert(watchlist)
			.values(inserts.slice(index, index + 50))
			.onConflictDoNothing();
		setProgress({ processed: Math.min(index + 50, inserts.length) });
		await yieldLoop();
	}
	return { added: inserts.length, items };
}

async function importUser(
	userId: string,
	jellyfinUserId: string,
	libraryItems?: Awaited<ReturnType<typeof getJellyfinLibraryItems>>
) {
	const connection = await effectiveJellyfinConnection();
	if (!connection) return { movies: 0, episodes: 0, skippedDeleted: 0 };
	const language = (await metadataLanguageFor(userId)) ?? 'de';
	const played = await getJellyfinPlayedItems(connection, jellyfinUserId, libraryItems);
	const groups = new Map<string, JellyfinPlayedItem[]>();
	for (const item of played) {
		const key = titleKey(item.mediaType, item.tmdbId);
		const list = groups.get(key) ?? [];
		list.push(item);
		groups.set(key, list);
	}

	const stored = await loadStoredTitles(
		[...groups.values()].map((items) => ({
			mediaType: items[0].mediaType,
			tmdbId: items[0].tmdbId
		}))
	);
	const missing = [...groups.values()]
		.map((items) => items[0])
		.filter((item) => {
			const row = stored.get(titleKey(item.mediaType, item.tmdbId));
			return !row || (item.mediaType === 'tv' && row.episodeCount === null);
		});
	setProgress({ phase: 'Titel laden', processed: 0, total: missing.length });
	let hydrated = 0;
	const hydrateFailures: string[] = [];
	await withLogContext({ quietRequests: true }, async () => {
		await mapPool(missing, 4, async (item) => {
			try {
				const ensured = await ensureTitle(item.mediaType, item.tmdbId, language, stored);
				if (!ensured.id) {
					const storedTitle = stored.get(titleKey(item.mediaType, item.tmdbId))?.title;
					hydrateFailures.push(
						tmdbLoadFailure(
							item.mediaType,
							item.tmdbId,
							storedTitle,
							ensured.detail ?? 'nicht gefunden oder nicht erreichbar'
						)
					);
				}
			} catch {
				hydrateFailures.push(
					tmdbLoadFailure(item.mediaType, item.tmdbId, null, 'nicht erreichbar')
				);
			}
			hydrated += 1;
			setProgress({ processed: hydrated });
			await yieldLoop();
		});
	});
	if (hydrateFailures.length === 1) {
		logWarn('tmdb', `Jellyfin-Sync: ${hydrateFailures[0]}`);
	} else if (hydrateFailures.length > 1) {
		logWarn(
			'tmdb',
			`Jellyfin-Sync: ${hydrateFailures.length} Titel nicht geladen, z. B. ${hydrateFailures.slice(0, 3).join('; ')}`
		);
	}

	const windowMinutes = await watchDuplicateWindowMinutes();
	const historyRows = await db
		.select({
			id: watchHistory.id,
			titleId: watchHistory.titleId,
			seasonNumber: watchHistory.seasonNumber,
			episodeNumber: watchHistory.episodeNumber,
			watchedAt: watchHistory.watchedAt,
			source: watchHistory.source
		})
		.from(watchHistory)
		.where(eq(watchHistory.userId, userId));
	const history = new Map<string, WatchHistoryMatch[]>();
	for (const row of historyRows) {
		const key = historyKey(row.titleId, row.seasonNumber, row.episodeNumber);
		const list = history.get(key) ?? [];
		list.push({ id: row.id, watchedAt: row.watchedAt, source: row.source });
		history.set(key, list);
	}
	const handledPlays = await loadJellyfinHandledPlays(userId);

	let movies = 0;
	let episodes = 0;
	let skippedDeleted = 0;
	let processed = 0;
	const newlyWatched: WatchedTitleRef[] = [];
	setProgress({ phase: 'Verlauf', processed: 0, total: groups.size });
	for (const items of groups.values()) {
		const first = items[0];
		const titleId = (await ensureTitle(first.mediaType, first.tmdbId, language, stored)).id;
		if (!titleId) {
			processed += 1;
			setProgress({ processed });
			await yieldLoop();
			continue;
		}

		const inserts: {
			userId: string;
			titleId: number;
			seasonNumber: number | null;
			episodeNumber: number | null;
			watchedAt: string | null;
			source: 'jellyfin';
			createdAt: string;
		}[] = [];
		for (const item of items) {
			const key = historyKey(titleId, item.seasonNumber, item.episodeNumber);
			const existing = history.get(key) ?? [];
			const watchedAt = normalizeHistoryWatchedAt(item.lastPlayedAt);
			const handledKey = jellyfinHandledPlayKey(titleId, item.seasonNumber, item.episodeNumber);
			const handled = handledPlays.get(handledKey);
			if (alreadyImportedWatch(existing, watchedAt, windowMinutes)) {
				if (watchedAt) {
					const nearby = nearbyJellyfinWatch(existing, watchedAt, windowMinutes);
					const incoming = new Date(watchedAt).getTime();
					const current = nearby?.watchedAt ? new Date(nearby.watchedAt).getTime() : Number.NaN;
					if (
						nearby?.id &&
						!Number.isNaN(incoming) &&
						incoming > current &&
						!existing.some((row) => row.watchedAt === watchedAt)
					) {
						await db.update(watchHistory).set({ watchedAt }).where(eq(watchHistory.id, nearby.id));
						nearby.watchedAt = watchedAt;
					}
				}
				if (
					existing.some((row) => row.source === 'jellyfin') &&
					(!handled || shouldAdvanceJellyfinHandledPlay(handled.lastPlayedAt, watchedAt))
				) {
					await rememberJellyfinHandledPlay(userId, {
						titleId,
						seasonNumber: item.seasonNumber,
						episodeNumber: item.episodeNumber,
						lastPlayedAt: watchedAt
					});
					handledPlays.set(handledKey, {
						titleId,
						seasonNumber: item.seasonNumber,
						episodeNumber: item.episodeNumber,
						lastPlayedAt: watchedAt
					});
				}
				continue;
			}
			if (jellyfinPlayAlreadyHandled(handled, watchedAt, windowMinutes)) {
				skippedDeleted += 1;
				continue;
			}
			if (!watchedAt && existing.some((row) => row.watchedAt == null)) continue;
			const createdAt = stamp();
			inserts.push({
				userId,
				titleId,
				seasonNumber: item.seasonNumber,
				episodeNumber: item.episodeNumber,
				watchedAt,
				source: 'jellyfin',
				createdAt
			});
			existing.push({ watchedAt, source: 'jellyfin' });
			history.set(key, existing);
			if (item.mediaType === 'movie') movies += 1;
			else episodes += 1;
		}

		for (let index = 0; index < inserts.length; index += 50) {
			await db
				.insert(watchHistory)
				.values(inserts.slice(index, index + 50))
				.onConflictDoNothing();
		}
		for (const row of inserts) {
			await rememberJellyfinHandledPlay(userId, {
				titleId: row.titleId,
				seasonNumber: row.seasonNumber,
				episodeNumber: row.episodeNumber,
				lastPlayedAt: row.watchedAt
			});
			handledPlays.set(jellyfinHandledPlayKey(row.titleId, row.seasonNumber, row.episodeNumber), {
				titleId: row.titleId,
				seasonNumber: row.seasonNumber,
				episodeNumber: row.episodeNumber,
				lastPlayedAt: row.watchedAt
			});
			newlyWatched.push({
				titleId: row.titleId,
				seasonNumber: row.seasonNumber,
				episodeNumber: row.episodeNumber
			});
		}
		if (inserts.length > 0) await trackAfterWatch(userId, titleId);
		processed += 1;
		setProgress({ processed });
		await yieldLoop();
	}
	await unmonitorWatchedTitles(userId, newlyWatched, 'jellyfin-sync');
	return { movies, episodes, skippedDeleted };
}

async function runSync(userId?: string): Promise<SyncResult> {
	const connection = await effectiveJellyfinConnection();
	if (!connection) {
		return { ok: false, summary: '', error: 'Jellyfin ist nicht eingerichtet.' };
	}

	const runLog = createRunLogger('jellyfin', 'Sync');
	try {
		clearJellyfinEpochDates();
		dedupeWatchHistory();
		setProgress({ phase: 'Verbindung', processed: 0, total: 0 });
		const info = await testJellyfinConnection(connection);
		await db
			.update(jellyfinConfig)
			.set({ serverId: info.id, serverName: info.name })
			.where(eq(jellyfinConfig.id, 1));
		const libraryCount = await refreshLibrary(info.id);
		runLog.start(libraryCount);
		const people = await db.select({ id: user.id, jellyfinUserId: user.jellyfinUserId }).from(user);
		const mapped = people.filter(
			(person) => person.jellyfinUserId && (!userId || person.id === userId)
		);
		let movies = 0;
		let episodes = 0;
		let watchlistAdded = 0;
		let skippedDeleted = 0;
		for (const person of mapped) {
			if (!person.jellyfinUserId) continue;
			const library = await importLibraryWatchlist(person.id, person.jellyfinUserId);
			watchlistAdded += library.added;
			const imported = await importUser(person.id, person.jellyfinUserId, library.items);
			movies += imported.movies;
			episodes += imported.episodes;
			skippedDeleted += imported.skippedDeleted;
		}
		dedupeWatchHistory();
		const summary = `${libraryCount} Bibliothekstitel, ${movies} neue Filme, ${episodes} neue Folgen, ${watchlistAdded} neu auf der Watchlist${
			skippedDeleted > 0 ? `, ${skippedDeleted} gelöschte übersprungen` : ''
		}`;
		if (skippedDeleted > 0) {
			logDebug('jellyfin', `${skippedDeleted} gelöschte Sichtungen nicht erneut übernommen`);
		}
		await db
			.update(jellyfinConfig)
			.set({
				lastSyncAt: stamp(),
				lastSyncStatus: 'ok',
				lastSyncSummary: summary,
				lastSyncError: null
			})
			.where(eq(jellyfinConfig.id, 1));
		runLog.done(summary, movies > 0 || episodes > 0 || watchlistAdded > 0);
		return { ok: true, summary };
	} catch (cause) {
		const message = jellyfinErrorMessage(cause);
		logError('jellyfin', `Sync fehlgeschlagen: ${message}`, cause);
		await db
			.update(jellyfinConfig)
			.set({
				lastSyncAt: stamp(),
				lastSyncStatus: 'error',
				lastSyncError: message
			})
			.where(eq(jellyfinConfig.id, 1));
		return { ok: false, summary: '', error: message };
	}
}

export async function syncJellyfin(options?: { userId?: string }) {
	if (syncGlobal.shelfJellyfinSync) return syncGlobal.shelfJellyfinSync;
	setProgress({
		running: true,
		phase: 'Start',
		processed: 0,
		total: 0,
		startedAt: stamp()
	});
	const pending = withLogContext({ action: 'Sync', quietRequests: true }, () =>
		runSync(options?.userId)
	).finally(() => {
		syncGlobal.shelfJellyfinSync = undefined;
		setProgress({ ...idleProgress });
	});
	syncGlobal.shelfJellyfinSync = pending;
	return pending;
}

export function triggerJellyfinSyncInBackground(options?: { userId?: string }) {
	if (syncGlobal.shelfJellyfinSync) return false;
	void syncJellyfin(options);
	return true;
}

export async function jellyfinLibraryLink(mediaType: MediaType, tmdbId: number) {
	const connection = await effectiveJellyfinConnection();
	if (!connection) return null;
	const [row] = await db
		.select({ jellyfinItemId: jellyfinLibrary.jellyfinItemId })
		.from(jellyfinLibrary)
		.where(and(eq(jellyfinLibrary.mediaType, mediaType), eq(jellyfinLibrary.tmdbId, tmdbId)))
		.limit(1);
	if (!row) return null;
	return `${connection.url}/web/index.html#!/details?id=${encodeURIComponent(row.jellyfinItemId)}`;
}

async function maybeSync() {
	const connection = await effectiveJellyfinConnection();
	if (!connection) return;
	const row = await jellyfinConfigRow();
	if (row.syncIntervalMinutes <= 0) return;
	if (row.lastSyncAt) {
		const age = Date.now() - new Date(row.lastSyncAt).getTime();
		if (age < row.syncIntervalMinutes * 60_000) return;
	}
	triggerJellyfinSyncInBackground();
}

export function startJellyfinScheduler() {
	if (syncGlobal.shelfJellyfinTimer) return;
	syncGlobal.shelfJellyfinTimer = setInterval(() => {
		void maybeSync();
	}, 60_000);
	syncGlobal.shelfJellyfinTimer.unref?.();
	setImmediate(() => {
		void maybeSync();
	});
}
