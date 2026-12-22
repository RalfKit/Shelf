import { and, eq, inArray, sql } from 'drizzle-orm';
import { cacheTitleTvdbId, findTitle } from './catalog.js';
import { db } from './db/index.js';
import { sonarrConfig, sonarrSeries, titles, watchlist } from './db/schema.js';
import { effectiveSonarrConnection, sonarrConfigRow } from './sonarr-config.js';
import {
	getSonarrSeries,
	sonarrErrorMessage,
	testSonarrConnection,
	type SonarrSeries
} from './sonarr.js';
import { getTvExternalIds } from './tmdb.js';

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
	const [byTmdb] = await db.select().from(sonarrSeries).where(eq(sonarrSeries.tmdbId, tmdbId)).limit(1);
	if (byTmdb) return byTmdb;
	const tvdbId = await resolveTvdbId(tmdbId);
	if (!tvdbId) return null;
	const [byTvdb] = await db.select().from(sonarrSeries).where(eq(sonarrSeries.tvdbId, tvdbId)).limit(1);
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
		href: match && connection ? `${connection.url}/series/${encodeURIComponent(match.titleSlug)}` : null,
		monitored: match?.monitored ?? null,
		episodeFileCount: match?.episodeFileCount ?? null,
		episodeCount: match?.episodeCount ?? null
	};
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

async function runSync(): Promise<SyncResult> {
	const connection = await effectiveSonarrConnection();
	if (!connection) return { ok: false, summary: '', error: 'Sonarr ist nicht eingerichtet.' };

	try {
		setProgress({ phase: 'Verbindung', processed: 0, total: 0 });
		await testSonarrConnection(connection);
		const series = await getSonarrSeries(connection);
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
						tmdbId: sql`excluded.tmdb_id`,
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
			await yieldLoop();
		}
		const existing = await db.select({ sonarrId: sonarrSeries.sonarrId }).from(sonarrSeries);
		const stale = existing.filter((row) => !keep.has(row.sonarrId)).map((row) => row.sonarrId);
		for (let index = 0; index < stale.length; index += 50) {
			await db.delete(sonarrSeries).where(inArray(sonarrSeries.sonarrId, stale.slice(index, index + 50)));
			await yieldLoop();
		}
		const summary = `${series.length} Serien`;
		await db
			.update(sonarrConfig)
			.set({
				lastSyncAt: stamp(),
				lastSyncStatus: 'ok',
				lastSyncSummary: summary,
				lastSyncError: null
			})
			.where(eq(sonarrConfig.id, 1));
		return { ok: true, summary };
	} catch (cause) {
		const message = sonarrErrorMessage(cause);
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
	const pending = runSync().finally(() => {
		syncGlobal.shelfSonarrSync = undefined;
		setProgress({ ...idleProgress });
	});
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
