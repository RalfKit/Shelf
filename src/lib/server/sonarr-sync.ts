import { and, eq, inArray, sql } from 'drizzle-orm';
import {
	cacheTitleTvdbId,
	findSeriesByTvdbId,
	findTitle,
	metadataLanguageFor,
	upsertTitle
} from './catalog.js';
import { db } from './db/index.js';
import { sonarrConfig, sonarrSeries, titles, user, watchlist } from './db/schema.js';
import { effectiveSonarrConnection, sonarrConfigRow } from './sonarr-config.js';
import {
	getSonarrSeries,
	sonarrErrorMessage,
	testSonarrConnection,
	type SonarrSeries
} from './sonarr.js';
import { createRunLogger, logError, logWarn, tmdbLoadFailure, withLogContext } from './log.js';
import { findTmdbIdByTvdb, getTitle, getTvExternalIds, tmdbLanguage } from './tmdb.js';

type SyncResult = {
	ok: boolean;
	summary: string;
	error?: string;
};

export type SonarrSyncProgress = {
	running: boolean;
	phase: string;
	processed: number;
	total: number;
	startedAt: string | null;
};

type SyncGlobal = typeof globalThis & {
	shelfSonarrSync?: Promise<SyncResult>;
	shelfSonarrTimer?: ReturnType<typeof setInterval>;
	shelfSonarrProgress?: SonarrSyncProgress;
};

const syncGlobal = globalThis as SyncGlobal;
const idleProgress: SonarrSyncProgress = {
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

function setProgress(patch: Partial<SonarrSyncProgress>) {
	syncGlobal.shelfSonarrProgress = { ...sonarrSyncProgress(), ...patch };
}

export function sonarrSyncProgress(): SonarrSyncProgress {
	return syncGlobal.shelfSonarrProgress ?? idleProgress;
}

export async function resolveTvdbId(tmdbId: number) {
	const stored = await findTitle('series', tmdbId);
	if (stored?.tvdbId) return stored.tvdbId;
	const tvdbId = await getTvExternalIds(tmdbId);
	if (tvdbId && stored) await cacheTitleTvdbId(tmdbId, tvdbId);
	return tvdbId;
}

export async function sonarrMatchForTitle(tmdbId: number) {
	const [byTmdb] = await db
		.select()
		.from(sonarrSeries)
		.where(eq(sonarrSeries.tmdbId, tmdbId))
		.limit(1);
	if (byTmdb) return byTmdb;
	const tvdbId = await resolveTvdbId(tmdbId);
	if (!tvdbId) return null;
	const [byTvdb] = await db
		.select()
		.from(sonarrSeries)
		.where(eq(sonarrSeries.tvdbId, tvdbId))
		.limit(1);
	if (byTvdb && byTvdb.tmdbId !== tmdbId) {
		await db.update(sonarrSeries).set({ tmdbId }).where(eq(sonarrSeries.sonarrId, byTvdb.sonarrId));
		return { ...byTvdb, tmdbId };
	}
	return byTvdb ?? null;
}

export async function sonarrTitleState(tmdbId: number) {
	const connection = await effectiveSonarrConnection();
	const row = await sonarrConfigRow();
	const match = connection ? await sonarrMatchForTitle(tmdbId) : null;
	const canAdd = Boolean(connection && row.rootFolderPath && row.qualityProfileId);
	return {
		configured: Boolean(connection),
		canAdd,
		href:
			match && connection
				? `${connection.url}/series/${encodeURIComponent(match.titleSlug)}`
				: null,
		monitored: match?.monitored ?? null,
		episodeFileCount: match?.episodeFileCount ?? null,
		episodeCount: match?.episodeCount ?? null
	};
}

export async function deleteSonarrSeriesCache(sonarrId: number) {
	await db.delete(sonarrSeries).where(eq(sonarrSeries.sonarrId, sonarrId));
}

export async function upsertSonarrSeries(series: SonarrSeries, tmdbId?: number | null) {
	const updatedAt = stamp();
	await db
		.insert(sonarrSeries)
		.values({
			sonarrId: series.id,
			tvdbId: series.tvdbId,
			tmdbId: tmdbId ?? series.tmdbId,
			title: series.title,
			titleSlug: series.titleSlug,
			monitored: series.monitored,
			status: series.status,
			episodeFileCount: series.episodeFileCount,
			episodeCount: series.episodeCount,
			path: series.path,
			updatedAt
		})
		.onConflictDoUpdate({
			target: sonarrSeries.sonarrId,
			set: {
				tvdbId: series.tvdbId,
				tmdbId: tmdbId ?? series.tmdbId,
				title: series.title,
				titleSlug: series.titleSlug,
				monitored: series.monitored,
				status: series.status,
				episodeFileCount: series.episodeFileCount,
				episodeCount: series.episodeCount,
				path: series.path,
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

async function resolveSonarrTmdbId(row: typeof sonarrSeries.$inferSelect) {
	if (row.tmdbId && row.tmdbId > 0) return row.tmdbId;
	const stored = await findSeriesByTvdbId(row.tvdbId);
	if (stored) {
		await db
			.update(sonarrSeries)
			.set({ tmdbId: stored.tmdbId })
			.where(eq(sonarrSeries.sonarrId, row.sonarrId));
		return stored.tmdbId;
	}
	const tmdbId = await findTmdbIdByTvdb(row.tvdbId);
	if (!tmdbId) return null;
	await db.update(sonarrSeries).set({ tmdbId }).where(eq(sonarrSeries.sonarrId, row.sonarrId));
	return tmdbId;
}

export async function importSonarrWatchlist() {
	const people = await db
		.select({ id: user.id, mode: user.sonarrWatchlistSync })
		.from(user)
		.where(inArray(user.sonarrWatchlistSync, ['once', 'always']));
	if (people.length === 0) return 0;
	const language = (await metadataLanguageFor(people[0].id)) ?? 'de';
	const rows = await db.select().from(sonarrSeries);
	setProgress({ phase: 'TMDB', processed: 0, total: rows.length });
	const resolved: { tmdbId: number; tvdbId: number; title: string }[] = [];
	let processed = 0;
	const matchFailures: string[] = [];
	await withLogContext({ quietRequests: true }, async () => {
		await mapPool(rows, 4, async (row) => {
			try {
				const tmdbId = await resolveSonarrTmdbId(row);
				if (tmdbId) resolved.push({ tmdbId, tvdbId: row.tvdbId, title: row.title });
			} catch {
				matchFailures.push(`Serie „${row.title}“ (TVDB ${row.tvdbId})`);
			}
			processed += 1;
			setProgress({ processed });
			await yieldLoop();
		});
	});
	if (matchFailures.length === 1) {
		logWarn('tmdb', `Watchlist-Sync: TMDB-Zuordnung fehlgeschlagen (${matchFailures[0]})`);
	} else if (matchFailures.length > 1) {
		logWarn(
			'tmdb',
			`Watchlist-Sync: ${matchFailures.length} Serien ohne TMDB-Zuordnung, z. B. ${matchFailures.slice(0, 3).join(', ')}`
		);
	}

	const unique = new Map<number, { tvdbId: number; title: string }>();
	for (const item of resolved) unique.set(item.tmdbId, { tvdbId: item.tvdbId, title: item.title });
	const missing: number[] = [];
	for (const tmdbId of unique.keys()) {
		const stored = await findTitle('series', tmdbId);
		if (!stored || stored.episodeCount === null) missing.push(tmdbId);
	}
	setProgress({ phase: 'Titel laden', processed: 0, total: missing.length });
	let hydrated = 0;
	const hydrateFailures: string[] = [];
	await withLogContext({ quietRequests: true }, async () => {
		await mapPool(missing, 4, async (tmdbId) => {
			try {
				const remote = await getTitle('tv', tmdbId, tmdbLanguage(language));
				if (remote.ok) await upsertTitle(remote.title, language);
				else if (remote.reason !== 'missing-key') {
					let detail = remote.detail;
					if (remote.reason === 'not-found') {
						const asMovie = await getTitle('movie', tmdbId, tmdbLanguage(language));
						if (asMovie.ok) {
							detail = `${remote.detail}, TMDB kennt die ID als Film „${asMovie.title.title}“`;
						}
					}
					hydrateFailures.push(tmdbLoadFailure('tv', tmdbId, unique.get(tmdbId)?.title, detail));
				}
			} catch {
				hydrateFailures.push(
					tmdbLoadFailure('tv', tmdbId, unique.get(tmdbId)?.title, 'nicht erreichbar')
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

	for (const [tmdbId, match] of unique) {
		const stored = await findTitle('series', tmdbId);
		if (stored && stored.tvdbId !== match.tvdbId) await cacheTitleTvdbId(tmdbId, match.tvdbId);
	}

	const titleIds: number[] = [];
	for (const tmdbId of unique.keys()) {
		const stored = await findTitle('series', tmdbId);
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
				.set({ sonarrWatchlistSync: 'none' })
				.where(and(eq(user.id, person.id), eq(user.sonarrWatchlistSync, 'once')));
		}
		setProgress({ processed: people.indexOf(person) + 1 });
	}
	return added;
}

async function runSync(): Promise<SyncResult> {
	const connection = await effectiveSonarrConnection();
	if (!connection) return { ok: false, summary: '', error: 'Sonarr ist nicht eingerichtet.' };

	const runLog = createRunLogger('sonarr', 'Sync');

	try {
		setProgress({ phase: 'Verbindung', processed: 0, total: 0 });
		await testSonarrConnection(connection);
		const series = await getSonarrSeries(connection);
		runLog.start(series.length);
		setProgress({ phase: 'Bibliothek', processed: 0, total: series.length });
		const keep = new Set(series.map((item) => item.id));
		for (let index = 0; index < series.length; index += 50) {
			const chunk = series.slice(index, index + 50);
			const updatedAt = stamp();
			await db
				.insert(sonarrSeries)
				.values(
					chunk.map((item) => ({
						sonarrId: item.id,
						tvdbId: item.tvdbId,
						tmdbId: item.tmdbId,
						title: item.title,
						titleSlug: item.titleSlug,
						monitored: item.monitored,
						status: item.status,
						episodeFileCount: item.episodeFileCount,
						episodeCount: item.episodeCount,
						path: item.path,
						updatedAt
					}))
				)
				.onConflictDoUpdate({
					target: sonarrSeries.sonarrId,
					set: {
						tvdbId: sql`excluded.tvdb_id`,
						tmdbId: sql`coalesce(excluded.tmdb_id, ${sonarrSeries.tmdbId})`,
						title: sql`excluded.title`,
						titleSlug: sql`excluded.title_slug`,
						monitored: sql`excluded.monitored`,
						status: sql`excluded.status`,
						episodeFileCount: sql`excluded.episode_file_count`,
						episodeCount: sql`excluded.episode_count`,
						path: sql`excluded.path`,
						updatedAt
					}
				});
			setProgress({ processed: Math.min(index + chunk.length, series.length) });
			runLog.progress(Math.min(index + chunk.length, series.length), series.length, 'Bibliothek');
			await yieldLoop();
		}
		const existing = await db.select({ sonarrId: sonarrSeries.sonarrId }).from(sonarrSeries);
		const stale = existing.filter((row) => !keep.has(row.sonarrId)).map((row) => row.sonarrId);
		for (let index = 0; index < stale.length; index += 50) {
			await db
				.delete(sonarrSeries)
				.where(inArray(sonarrSeries.sonarrId, stale.slice(index, index + 50)));
			await yieldLoop();
		}
		const watchlistAdded = await importSonarrWatchlist();
		try {
			const { retryPendingSonarrAdds } = await import('./arr-add.js');
			await retryPendingSonarrAdds();
		} catch (cause) {
			logWarn(
				'sonarr',
				`Ausstehende Serien konnten nicht übernommen werden: ${sonarrErrorMessage(cause)}`
			);
		}
		const summary = `${series.length} Serien, ${watchlistAdded} neu auf der Watchlist`;
		await db
			.update(sonarrConfig)
			.set({
				lastSyncAt: stamp(),
				lastSyncStatus: 'ok',
				lastSyncSummary: summary,
				lastSyncError: null
			})
			.where(eq(sonarrConfig.id, 1));
		runLog.done(summary, watchlistAdded > 0 || stale.length > 0);
		return { ok: true, summary };
	} catch (cause) {
		const message = sonarrErrorMessage(cause);
		logError('sonarr', `Sync fehlgeschlagen: ${message}`, cause);
		await db
			.update(sonarrConfig)
			.set({
				lastSyncAt: stamp(),
				lastSyncStatus: 'error',
				lastSyncError: message
			})
			.where(eq(sonarrConfig.id, 1));
		return { ok: false, summary: '', error: message };
	}
}

export async function syncSonarr() {
	if (syncGlobal.shelfSonarrSync) return syncGlobal.shelfSonarrSync;
	setProgress({
		running: true,
		phase: 'Start',
		processed: 0,
		total: 0,
		startedAt: stamp()
	});
	const pending = withLogContext({ action: 'Sync', quietRequests: true }, () => runSync()).finally(
		() => {
			syncGlobal.shelfSonarrSync = undefined;
			setProgress({ ...idleProgress });
		}
	);
	syncGlobal.shelfSonarrSync = pending;
	return pending;
}

export function triggerSonarrSyncInBackground() {
	if (syncGlobal.shelfSonarrSync) return false;
	void syncSonarr();
	return true;
}

async function maybeSync() {
	const connection = await effectiveSonarrConnection();
	if (!connection) return;
	const row = await sonarrConfigRow();
	if (row.syncIntervalMinutes <= 0) return;
	if (row.lastSyncAt) {
		const age = Date.now() - new Date(row.lastSyncAt).getTime();
		if (age < row.syncIntervalMinutes * 60_000) return;
	}
	triggerSonarrSyncInBackground();
}

export function startSonarrScheduler() {
	if (syncGlobal.shelfSonarrTimer) return;
	syncGlobal.shelfSonarrTimer = setInterval(() => {
		void maybeSync();
	}, 60_000);
	syncGlobal.shelfSonarrTimer.unref?.();
	setImmediate(() => {
		void maybeSync();
	});
}

export async function plannedSonarrList() {
	const rows = await db
		.select({
			tmdbId: titles.tmdbId,
			tvdbId: titles.tvdbId,
			title: titles.title
		})
		.from(watchlist)
		.innerJoin(titles, eq(titles.id, watchlist.titleId))
		.where(and(eq(watchlist.status, 'planned'), eq(titles.kind, 'series')));
	const series = rows.filter((row) => row.tmdbId > 0);
	const unique = new Map<number, { tmdbId: number; tvdbId: number | null; title: string }>();
	for (const row of series) {
		if (!unique.has(row.tmdbId)) unique.set(row.tmdbId, row);
	}
	const items: { tvdbId: number; tmdbId: number; title: string }[] = [];
	for (const row of unique.values()) {
		const stored = await findTitle('series', row.tmdbId);
		if (!stored) continue;
		const tvdbId = stored.tvdbId ?? (await resolveTvdbId(row.tmdbId));
		if (!tvdbId) continue;
		items.push({ tvdbId, tmdbId: row.tmdbId, title: stored.title });
		await yieldLoop();
	}
	return items;
}
