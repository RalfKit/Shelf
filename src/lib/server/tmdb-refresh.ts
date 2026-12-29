import { eq } from 'drizzle-orm';
import type { TitleKind } from '#lib/media.js';
import { persistWatchStatusesForTitle, upsertTitle } from './catalog.js';
import { db } from './db/index.js';
import { titles } from './db/schema.js';
import { logInfo, withLogContext } from './log.js';
import { tmdbRefreshIntervals, type TmdbRefreshIntervals } from './settings.js';
import { getTitle, tmdbConfigured, tmdbLanguage } from './tmdb.js';

export const tmdbRefreshBatchSize = 4;
export const tmdbRefreshDelayMs = 400;
const tickMs = 60_000;
const startDelayMs = 15_000;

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
	shelfTmdbRefreshStart?: ReturnType<typeof setTimeout>;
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
			return 'rate-limited' as const;
		}
		if (remote.reason === 'not-found') {
			await markRefreshed(row.id);
			return 'failed' as const;
		}
		return 'failed' as const;
	}

	const titleId = await upsertTitle(remote.title, language);
	if (remote.title.episodeCount !== row.episodeCount) {
		await persistWatchStatusesForTitle(titleId);
	}
	return titleChanged(row, remote.title) ? ('changed' as const) : ('unchanged' as const);
}

export async function refreshDueTmdbTitles() {
	if (!tmdbConfigured()) return;
	if (refreshGlobal.shelfTmdbRefreshRunning) return;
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
		await withLogContext({ action: 'Metadaten aktualisieren', quietRequests: true }, async () => {
			for (const row of due) {
				if (processed > 0) await sleep(tmdbRefreshDelayMs);
				const result = await refreshOne(row);
				processed += 1;
				if (result === 'changed') changed += 1;
				if (result === 'failed') failed += 1;
				if (result === 'rate-limited') {
					failed += 1;
					break;
				}
			}
		});

		if (changed > 0 || failed > 0) {
			logInfo(
				'tmdb',
				`Metadaten aktualisiert: ${processed} Titel, ${changed} Titel geändert, ${failed} fehlgeschlagen`
			);
		}
	} finally {
		refreshGlobal.shelfTmdbRefreshRunning = false;
	}
}

export function startTmdbRefreshScheduler() {
	if (refreshGlobal.shelfTmdbRefreshTimer) return;
	refreshGlobal.shelfTmdbRefreshStart = setTimeout(() => {
		void refreshDueTmdbTitles();
	}, startDelayMs);
	refreshGlobal.shelfTmdbRefreshStart.unref?.();
	refreshGlobal.shelfTmdbRefreshTimer = setInterval(() => {
		void refreshDueTmdbTitles();
	}, tickMs);
	refreshGlobal.shelfTmdbRefreshTimer.unref?.();
}
