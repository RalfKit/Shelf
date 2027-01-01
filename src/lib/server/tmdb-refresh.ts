import { eq } from 'drizzle-orm';
import type { TitleKind } from '#lib/media.js';
import { persistWatchStatusesForTitle, upsertTitle } from './catalog.js';
import { db } from './db/index.js';
import { titles } from './db/schema.js';
import { logDebug, logInfo, tmdbLoadFailure, withLogContext } from './log.js';
import { ensureSeriesEpisodesCached, seriesEpisodeCacheBusy } from './series-episodes.js';
import { tmdbRefreshIntervals, type TmdbRefreshIntervals } from './settings.js';
import { getTitle, tmdbConfigured, tmdbLanguage } from './tmdb.js';

export const tmdbRefreshBatchSize = 10;
export const tmdbRefreshDelayMs = 400;
const tickMs = 60_000;

const activeSeriesStatuses = new Set([
	'Returning Series',
	'In Production',
	'Pilot',
	'Post Production'
]);
const endedSeriesStatuses = new Set(['Ended', 'Canceled', 'Cancelled']);

export type TmdbRefreshBucket = 'active' | 'ended' | 'other';

export type TmdbRefreshCandidate = {
	id: number;
	kind: TitleKind;
	tmdbId: number;
	tmdbStatus: string | null;
	metadataLanguage: string;
	metadataRefreshedAt: string | null;
	title: string;
	posterPath: string | null;
	episodeCount: number | null;
};

type RefreshGlobal = typeof globalThis & {
	shelfTmdbRefreshTimer?: ReturnType<typeof setInterval>;
	shelfTmdbRefreshRunning?: boolean;
	shelfTmdbRefreshPauseUntil?: number;
};

const refreshGlobal = globalThis as RefreshGlobal;

export function tmdbRefreshBucket(kind: TitleKind, status: string | null): TmdbRefreshBucket {
	const value = status?.trim() ?? '';
	if (kind === 'series') {
		if (activeSeriesStatuses.has(value)) return 'active';
		if (endedSeriesStatuses.has(value)) return 'ended';
		return 'other';
	}
	if (value === 'Released') return 'ended';
	return 'other';
}

export function tmdbRefreshIntervalDays(
	kind: TitleKind,
	status: string | null,
	intervals: TmdbRefreshIntervals
) {
	const bucket = tmdbRefreshBucket(kind, status);
	if (bucket === 'active') return intervals.activeDays;
	if (bucket === 'ended') return intervals.endedDays;
	return intervals.otherDays;
}

export function isTmdbRefreshDue(
	refreshedAt: string | null,
	intervalDays: number,
	now: Date = new Date()
) {
	if (intervalDays <= 0) return false;
	if (!refreshedAt) return true;
	const then = new Date(refreshedAt).getTime();
	if (Number.isNaN(then)) return true;
	return now.getTime() - then >= intervalDays * 24 * 60 * 60 * 1000;
}

export function dueTmdbRefreshTitles<T extends TmdbRefreshCandidate>(
	rows: T[],
	intervals: TmdbRefreshIntervals,
	now: Date = new Date(),
	limit = tmdbRefreshBatchSize
) {
	return rows
		.filter((row) =>
			isTmdbRefreshDue(
				row.metadataRefreshedAt,
				tmdbRefreshIntervalDays(row.kind, row.tmdbStatus, intervals),
				now
			)
		)
		.sort((a, b) => {
			const aTime = a.metadataRefreshedAt ? new Date(a.metadataRefreshedAt).getTime() : 0;
			const bTime = b.metadataRefreshedAt ? new Date(b.metadataRefreshedAt).getTime() : 0;
			const aSafe = Number.isNaN(aTime) ? 0 : aTime;
			const bSafe = Number.isNaN(bTime) ? 0 : bTime;
			return aSafe - bSafe || a.id - b.id;
		})
		.slice(0, Math.max(0, limit));
}

function sleep(ms: number) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function yieldLoop() {
	return new Promise<void>((resolve) => setImmediate(resolve));
}

function titleChanged(
	before: TmdbRefreshCandidate,
	after: {
		title: string;
		posterPath: string | null;
		tmdbStatus: string | null;
		episodeCount: number | null;
	}
) {
	return (
		before.title !== after.title ||
		before.posterPath !== after.posterPath ||
		before.tmdbStatus !== after.tmdbStatus ||
		before.episodeCount !== after.episodeCount
	);
}

async function markRefreshed(titleId: number) {
	await db
		.update(titles)
		.set({ metadataRefreshedAt: new Date().toISOString() })
		.where(eq(titles.id, titleId));
}

async function refreshOne(row: TmdbRefreshCandidate) {
	const language = row.metadataLanguage === 'en' ? 'en' : 'de';
	const mediaType = row.kind === 'series' ? 'tv' : 'movie';
	const remote = await getTitle(mediaType, row.tmdbId, tmdbLanguage(language));
	if (!remote.ok) {
		if (remote.reason === 'rate-limited') {
			refreshGlobal.shelfTmdbRefreshPauseUntil = Date.now() + (remote.retryAfterMs ?? 60_000);
			return {
				status: 'rate-limited' as const,
				failure: tmdbLoadFailure(mediaType, row.tmdbId, row.title, remote.detail)
			};
		}
		if (remote.reason === 'not-found') {
			await markRefreshed(row.id);
		}
		return {
			status: 'failed' as const,
			failure: tmdbLoadFailure(mediaType, row.tmdbId, row.title, remote.detail)
		};
	}

	const [before] = await db
		.select({
			updatedAt: titles.updatedAt,
			episodesCachedAt: titles.episodesCachedAt
		})
		.from(titles)
		.where(eq(titles.id, row.id))
		.limit(1);
	const cacheWasFresh = Boolean(
		before?.episodesCachedAt && before.episodesCachedAt >= before.updatedAt
	);

	const titleId = await upsertTitle(remote.title, language);
	if (remote.title.episodeCount !== row.episodeCount) {
		await persistWatchStatusesForTitle(titleId);
		if (row.kind === 'series') {
			await ensureSeriesEpisodesCached(titleId, { force: true, language });
		}
	} else if (row.kind === 'series' && cacheWasFresh) {
		const [stored] = await db
			.select({ updatedAt: titles.updatedAt })
			.from(titles)
			.where(eq(titles.id, titleId))
			.limit(1);
		if (stored) {
			await db
				.update(titles)
				.set({ episodesCachedAt: stored.updatedAt })
				.where(eq(titles.id, titleId));
		}
	}
	if (row.kind === 'series') {
		try {
			const { retryPendingSonarrAddAfterMetadata } = await import('./arr-add.js');
			await retryPendingSonarrAddAfterMetadata(row.tmdbId);
		} catch (cause) {
			logDebug(
				'sonarr',
				`Serie (TMDB ${row.tmdbId}) nach Metadaten-Refresh weiterhin nicht in Sonarr: ${
					cause instanceof Error ? cause.message : 'unbekannt'
				}`
			);
		}
	}
	return {
		status: titleChanged(row, remote.title) ? ('changed' as const) : ('unchanged' as const)
	};
}

export async function refreshDueTmdbTitles() {
	if (!tmdbConfigured()) return;
	if (refreshGlobal.shelfTmdbRefreshRunning) return;
	if (seriesEpisodeCacheBusy()) return;
	if ((refreshGlobal.shelfTmdbRefreshPauseUntil ?? 0) > Date.now()) return;

	refreshGlobal.shelfTmdbRefreshRunning = true;
	try {
		const intervals = await tmdbRefreshIntervals();
		const rows = await db
			.select({
				id: titles.id,
				kind: titles.kind,
				tmdbId: titles.tmdbId,
				tmdbStatus: titles.tmdbStatus,
				metadataLanguage: titles.metadataLanguage,
				metadataRefreshedAt: titles.metadataRefreshedAt,
				title: titles.title,
				posterPath: titles.posterPath,
				episodeCount: titles.episodeCount
			})
			.from(titles);
		const due = dueTmdbRefreshTitles(rows, intervals);
		if (due.length === 0) return;

		let processed = 0;
		let changed = 0;
		let failed = 0;
		const failures: string[] = [];
		await withLogContext({ action: 'Metadaten aktualisieren', quietRequests: true }, async () => {
			for (const row of due) {
				if (seriesEpisodeCacheBusy()) break;
				if (processed > 0) {
					await yieldLoop();
					await sleep(tmdbRefreshDelayMs);
				}
				const result = await refreshOne(row);
				processed += 1;
				if (result.status === 'changed') changed += 1;
				if (result.status === 'failed' || result.status === 'rate-limited') {
					failed += 1;
					if (result.failure) failures.push(result.failure);
				}
				if (result.status === 'rate-limited') break;
				await yieldLoop();
			}
		});

		if (changed > 0 || failed > 0) {
			const summary = `Metadaten aktualisiert: ${processed} Titel, ${changed} Titel geändert, ${failed} fehlgeschlagen`;
			logInfo(
				'tmdb',
				failures.length > 0 ? `${summary}, z. B. ${failures.slice(0, 3).join('; ')}` : summary
			);
		}
	} finally {
		refreshGlobal.shelfTmdbRefreshRunning = false;
	}
}

export function startTmdbRefreshScheduler() {
	if (refreshGlobal.shelfTmdbRefreshTimer) return;
	void refreshDueTmdbTitles();
	refreshGlobal.shelfTmdbRefreshTimer = setInterval(() => {
		void refreshDueTmdbTitles();
	}, tickMs);
	refreshGlobal.shelfTmdbRefreshTimer.unref?.();
}
