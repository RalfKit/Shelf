import { and, eq, isNull } from 'drizzle-orm';
import { kindFor, type MediaType } from '#lib/media.js';
import { findTitle, metadataLanguageFor, trackAfterWatch, upsertTitle } from './catalog.js';
import { db } from './db/index.js';
import { jellyfinConfig, jellyfinLibrary, user, watchHistory } from './db/schema.js';
import { effectiveJellyfinConnection, jellyfinConfigRow } from './jellyfin-config.js';
import {
	getJellyfinLibraryItems,
	getJellyfinPlayedItems,
	testJellyfinConnection,
	type JellyfinPlayedItem
} from './jellyfin.js';
import { getTitle, tmdbLanguage } from './tmdb.js';

type SyncResult = {
	ok: boolean;
	summary: string;
	error?: string;
};

type SyncGlobal = typeof globalThis & {
	shelfJellyfinSync?: Promise<SyncResult>;
	shelfJellyfinTimer?: ReturnType<typeof setInterval>;
};

const syncGlobal = globalThis as SyncGlobal;

function stamp() {
	return new Date().toISOString();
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

async function refreshLibrary(serverId: string | null) {
	const connection = await effectiveJellyfinConnection();
	if (!connection) return 0;
	const items = await getJellyfinLibraryItems(connection);
	const updatedAt = stamp();
	const keep = new Set(items.map((item) => `${item.mediaType}-${item.tmdbId}`));
	for (const item of items) {
		await db
			.insert(jellyfinLibrary)
			.values({
				mediaType: item.mediaType,
				tmdbId: item.tmdbId,
				jellyfinItemId: item.jellyfinItemId,
				jellyfinServerId: serverId,
				updatedAt
			})
			.onConflictDoUpdate({
				target: [jellyfinLibrary.mediaType, jellyfinLibrary.tmdbId],
				set: {
					jellyfinItemId: item.jellyfinItemId,
					jellyfinServerId: serverId,
					updatedAt
				}
			});
	}
	const existing = await db.select().from(jellyfinLibrary);
	for (const row of existing) {
		if (!keep.has(`${row.mediaType}-${row.tmdbId}`)) {
			await db
				.delete(jellyfinLibrary)
				.where(and(eq(jellyfinLibrary.mediaType, row.mediaType), eq(jellyfinLibrary.tmdbId, row.tmdbId)));
		}
	}
	return items.length;
}

async function ensureTitle(mediaType: MediaType, tmdbId: number, language: 'de' | 'en') {
	const stored = await findTitle(kindFor(mediaType), tmdbId);
	if (stored && (mediaType === 'movie' || stored.episodeCount !== null)) return stored.id;
	const remote = await getTitle(mediaType, tmdbId, tmdbLanguage(language));
	if (!remote.ok) return stored?.id ?? null;
	return upsertTitle(remote.title, language);
}

async function alreadyImported(
	userId: string,
	titleId: number,
	item: JellyfinPlayedItem
) {
	const filters = [eq(watchHistory.userId, userId), eq(watchHistory.titleId, titleId)];
	if (item.seasonNumber === null) filters.push(isNull(watchHistory.seasonNumber));
	else filters.push(eq(watchHistory.seasonNumber, item.seasonNumber));
	if (item.episodeNumber === null) filters.push(isNull(watchHistory.episodeNumber));
	else filters.push(eq(watchHistory.episodeNumber, item.episodeNumber));

	const rows = await db
		.select({ watchedAt: watchHistory.watchedAt })
		.from(watchHistory)
		.where(and(...filters));

	if (!item.lastPlayedAt) return rows.length > 0;
	const played = new Date(item.lastPlayedAt).getTime();
	if (Number.isNaN(played)) return rows.length > 0;
	return rows.some((row) => {
		if (!row.watchedAt) return false;
		const existing = new Date(row.watchedAt).getTime();
		return !Number.isNaN(existing) && Math.abs(existing - played) <= 2 * 60_000;
	});
}

async function importUser(userId: string, jellyfinUserId: string) {
	const connection = await effectiveJellyfinConnection();
	if (!connection) return { movies: 0, episodes: 0 };
	const language = (await metadataLanguageFor(userId)) ?? 'de';
	const played = await getJellyfinPlayedItems(connection, jellyfinUserId);
	const missing = new Map<string, { mediaType: MediaType; tmdbId: number }>();
	for (const item of played) {
		const stored = await findTitle(kindFor(item.mediaType), item.tmdbId);
		if (!stored || (item.mediaType === 'tv' && stored.episodeCount === null)) {
			missing.set(`${item.mediaType}-${item.tmdbId}`, { mediaType: item.mediaType, tmdbId: item.tmdbId });
		}
	}
	await mapPool([...missing.values()], 4, async (item) => {
		try {
			await ensureTitle(item.mediaType, item.tmdbId, language);
		} catch {
			// skip titles TMDB cannot hydrate
		}
	});

	let movies = 0;
	let episodes = 0;
	const touched = new Set<number>();
	for (const item of played) {
		const titleId = await ensureTitle(item.mediaType, item.tmdbId, language);
		if (!titleId) continue;
		if (await alreadyImported(userId, titleId, item)) {
			touched.add(titleId);
			continue;
		}
		const createdAt = stamp();
		await db.insert(watchHistory).values({
			userId,
			titleId,
			seasonNumber: item.seasonNumber,
			episodeNumber: item.episodeNumber,
			watchedAt: item.lastPlayedAt,
			source: 'jellyfin',
			createdAt
		});
		touched.add(titleId);
		if (item.mediaType === 'movie') movies += 1;
		else episodes += 1;
	}
	for (const titleId of touched) await trackAfterWatch(userId, titleId);
	return { movies, episodes };
}

async function runSync(userId?: string): Promise<SyncResult> {
	const connection = await effectiveJellyfinConnection();
	if (!connection) {
		return { ok: false, summary: '', error: 'Jellyfin ist nicht eingerichtet.' };
	}

	try {
		const info = await testJellyfinConnection(connection);
		await db
			.update(jellyfinConfig)
			.set({ serverId: info.id, serverName: info.name })
			.where(eq(jellyfinConfig.id, 1));
		const libraryCount = await refreshLibrary(info.id);
		const people = await db
			.select({ id: user.id, jellyfinUserId: user.jellyfinUserId })
			.from(user);
		const mapped = people.filter((person) => person.jellyfinUserId && (!userId || person.id === userId));
		let movies = 0;
		let episodes = 0;
		for (const person of mapped) {
			if (!person.jellyfinUserId) continue;
			const imported = await importUser(person.id, person.jellyfinUserId);
			movies += imported.movies;
			episodes += imported.episodes;
		}
		const summary = `${libraryCount} Bibliothekstitel, ${movies} neue Filme, ${episodes} neue Folgen`;
		await db
			.update(jellyfinConfig)
			.set({
				lastSyncAt: stamp(),
				lastSyncStatus: 'ok',
				lastSyncSummary: summary,
				lastSyncError: null
			})
			.where(eq(jellyfinConfig.id, 1));
		return { ok: true, summary };
	} catch (cause) {
		const message = cause instanceof Error ? cause.message : 'Die Synchronisierung ist fehlgeschlagen.';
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
	const pending = runSync(options?.userId).finally(() => {
		syncGlobal.shelfJellyfinSync = undefined;
	});
	syncGlobal.shelfJellyfinSync = pending;
	return pending;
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
	await syncJellyfin();
}

export function startJellyfinScheduler() {
	if (syncGlobal.shelfJellyfinTimer) return;
	syncGlobal.shelfJellyfinTimer = setInterval(() => {
		void maybeSync();
	}, 60_000);
	syncGlobal.shelfJellyfinTimer.unref?.();
}
