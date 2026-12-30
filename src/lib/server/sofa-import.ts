import { and, eq } from 'drizzle-orm';
import {
	shouldUpgradeLibraryStatus,
	sofaLibraryWatchStatus,
	sofaStarsToShelfScore,
	sofaWatchedAt,
	type SofaExport
} from '#lib/sofa-export.js';
import { isWatchStatus, type MediaType } from '#lib/media.js';
import { unmonitorWatchedTitles } from './arr-unmonitor.js';
import { effectiveStatusForTitle, metadataLanguageFor, trackAfterWatch } from './catalog.js';
import { db, dedupeWatchHistory } from './db/index.js';
import { ratings, user, watchHistory, watchlist } from './db/schema.js';
import {
	formatDuration,
	logError,
	logInfo,
	logWarn,
	tmdbLoadFailure,
	withLogContext
} from './log.js';
import { fileImportStatusView, saveFileImportStatus } from './file-import-status.js';
import { createImportJob, mapPool, stamp, yieldLoop } from './file-import.js';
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
import { ensureImportedTitle, titleKey } from './import-titles.js';
import { watchDuplicateWindowMinutes } from './settings.js';
import { hasNearbyWatch, importSummaryWithUndatedUpdates } from './watch-insert.js';
import { titles } from './db/schema.js';

const sofaJob = createImportJob('sofa');

export function sofaImportProgress(userId: string) {
	return sofaJob.progress(userId);
}

export async function sofaImportView(userId: string) {
	const progress = sofaImportProgress(userId);
	const saved = await fileImportStatusView(userId, 'sofa', db);
	return {
		...progress,
		lastImportAt: saved.lastImportAt,
		summary: progress.summary ?? saved.lastImportSummary,
		error: progress.error ?? saved.lastImportError
	};
}

async function importUserLabel(userId: string) {
	const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
	return row?.name || userId;
}

export async function runSofaImport(userId: string, data: SofaExport, replaceUndated: boolean) {
	return withLogContext({ action: 'Sofa-Import', user: userId }, () =>
		runSofaImportInner(userId, data, replaceUndated)
	);
}

async function runSofaImportInner(userId: string, data: SofaExport, replaceUndated: boolean) {
	const started = Date.now();
	const userLabel = await importUserLabel(userId);
	logInfo(
		'sofa',
		`Import gestartet (Benutzer ${userLabel}, ${data.movieWatches.length} Filme, ${data.episodeWatches.length} Folgen)`
	);
	dedupeWatchHistory();
	const windowMinutes = await watchDuplicateWindowMinutes();
	const language = (await metadataLanguageFor(userId)) ?? 'de';
	const needed = new Map<string, { mediaType: MediaType; tmdbId: number }>();
	const remember = (mediaType: MediaType, tmdbId: number) => {
		needed.set(titleKey(mediaType, tmdbId), { mediaType, tmdbId });
	};

	for (const item of data.library) remember(item.type, item.tmdbId);
	for (const item of data.movieWatches) remember('movie', item.tmdbId);
	for (const item of data.episodeWatches) remember('tv', item.showTmdbId);
	for (const item of data.ratings) remember(item.type, item.tmdbId);

	const stored = new Map<string, typeof titles.$inferSelect>();
	const missing = [...needed.values()];
	sofaJob.setProgress(userId, { phase: 'Titel laden', processed: 0, total: missing.length });
	let hydrated = 0;
	const hydrateFailures: string[] = [];
	await withLogContext({ quietRequests: true }, async () => {
		await mapPool(missing, 4, async (item) => {
			try {
				const id = await ensureImportedTitle(item.mediaType, item.tmdbId, language, stored);
				if (!id) {
					hydrateFailures.push(
						tmdbLoadFailure(
							item.mediaType,
							item.tmdbId,
							stored.get(titleKey(item.mediaType, item.tmdbId))?.title,
							'nicht gefunden oder nicht erreichbar'
						)
					);
				}
			} catch {
				hydrateFailures.push(
					tmdbLoadFailure(item.mediaType, item.tmdbId, null, 'nicht erreichbar')
				);
			}
			hydrated += 1;
			sofaJob.setProgress(userId, { processed: hydrated });
			await yieldLoop();
		});
	});
	if (hydrateFailures.length === 1) {
		logWarn('tmdb', `Sofa-Import: ${hydrateFailures[0]}`);
	} else if (hydrateFailures.length > 1) {
		logWarn(
			'tmdb',
			`Sofa-Import: ${hydrateFailures.length} Titel nicht geladen, z. B. ${hydrateFailures.slice(0, 3).join('; ')}`
		);
	}

	const titleIds = new Map<string, number>();
	for (const item of needed.values()) {
		const id = stored.get(titleKey(item.mediaType, item.tmdbId))?.id;
		if (id) titleIds.set(titleKey(item.mediaType, item.tmdbId), id);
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

	const counts = { movies: 0, episodes: 0, watchlist: 0, ratings: 0, skipped: 0 };
	const errors: string[] = [];
	const affected = new Set<number>();
	const historyInserts: HistoryInsert[] = [];
	const historyUpdates: HistoryUpdate[] = [];

	const queueHistory = (
		titleId: number,
		seasonNumber: number | null,
		episodeNumber: number | null,
		watchedAt: string | null,
		kind: 'movies' | 'episodes'
	) => {
		const key = historyKey(titleId, seasonNumber, episodeNumber);
		const existing = historyByKey.get(key) ?? [];
		const decision = queueImportedWatch({
			existing,
			watchedAt,
			replaceUndated,
			duplicate: hasNearbyWatch(existing, watchedAt, windowMinutes)
		});
		if (decision.action === 'skip') {
			counts.skipped += 1;
			return;
		}
		if (decision.action === 'update' && watchedAt) {
			historyUpdates.push({ id: decision.id, watchedAt, source: 'sofa' });
		} else {
			historyInserts.push({
				userId,
				titleId,
				seasonNumber,
				episodeNumber,
				watchedAt,
				source: 'sofa',
				createdAt: stamp()
			});
		}
		rememberImportedWatch(existing, decision, watchedAt);
		historyByKey.set(key, existing);
		affected.add(titleId);
		counts[kind] += 1;
	};

	sofaJob.setProgress(userId, {
		phase: 'Verlauf speichern',
		processed: 0,
		total: data.movieWatches.length + data.episodeWatches.length
	});
	let processed = 0;
	for (const row of data.movieWatches) {
		const titleId = titleIds.get(titleKey('movie', row.tmdbId));
		if (!titleId) {
			errors.push(`Film ${row.title || row.tmdbId} konnte nicht geladen werden.`);
		} else {
			queueHistory(titleId, null, null, sofaWatchedAt(row.watchedAt), 'movies');
		}
		processed += 1;
		if (processed % 50 === 0) {
			sofaJob.setProgress(userId, { processed });
			await yieldLoop();
		}
	}
	for (const row of data.episodeWatches) {
		const titleId = titleIds.get(titleKey('tv', row.showTmdbId));
		if (!titleId) {
			errors.push(`Serie ${row.showTitle || row.showTmdbId} konnte nicht geladen werden.`);
		} else {
			queueHistory(
				titleId,
				row.seasonNumber,
				row.episodeNumber,
				sofaWatchedAt(row.watchedAt),
				'episodes'
			);
		}
		processed += 1;
		if (processed % 50 === 0) {
			sofaJob.setProgress(userId, { processed });
			await yieldLoop();
		}
	}
	const updatedUndated = await persistImportedWatchUpdates(historyUpdates, db);
	await persistImportedWatchInserts(historyInserts, db);
	await unmonitorWatchedTitles(
		userId,
		historyInserts.map((row) => ({
			titleId: row.titleId,
			seasonNumber: row.seasonNumber,
			episodeNumber: row.episodeNumber
		})),
		'sofa-import'
	);

	sofaJob.setProgress(userId, { phase: 'Watchlist', processed: 0, total: data.library.length });
	const existingList = await db
		.select({
			titleId: watchlist.titleId,
			status: watchlist.status,
			manualStatus: watchlist.manualStatus
		})
		.from(watchlist)
		.where(eq(watchlist.userId, userId));
	const listed = new Map(existingList.map((row) => [row.titleId, row]));
	for (const item of data.library) {
		const titleId = titleIds.get(titleKey(item.type, item.tmdbId));
		if (!titleId) {
			errors.push(`Watchlist-Titel ${item.title || item.tmdbId} konnte nicht geladen werden.`);
			continue;
		}
		const incoming = sofaLibraryWatchStatus(item.status);
		const current = listed.get(titleId);
		if (!current) {
			const addedAt = stamp();
			await db.insert(watchlist).values({
				userId,
				titleId,
				status: incoming,
				addedAt,
				updatedAt: addedAt
			});
			listed.set(titleId, { titleId, status: incoming, manualStatus: null });
			counts.watchlist += 1;
			affected.add(titleId);
			continue;
		}
		const existingStatus = isWatchStatus(current.status) ? current.status : null;
		if (shouldUpgradeLibraryStatus(existingStatus, incoming, current.manualStatus)) {
			await db
				.update(watchlist)
				.set({ status: incoming, updatedAt: stamp() })
				.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)));
			listed.set(titleId, { ...current, status: incoming });
			counts.watchlist += 1;
		} else {
			counts.skipped += 1;
		}
		affected.add(titleId);
	}

	sofaJob.setProgress(userId, { phase: 'Bewertungen', processed: 0, total: data.ratings.length });
	const existingRatings = await db
		.select({ titleId: ratings.titleId })
		.from(ratings)
		.where(eq(ratings.userId, userId));
	const rated = new Set(existingRatings.map((row) => row.titleId));
	const ratingInserts: { userId: string; titleId: number; score: number; updatedAt: string }[] = [];
	for (const item of data.ratings) {
		const score = sofaStarsToShelfScore(item.rating);
		const titleId = titleIds.get(titleKey(item.type, item.tmdbId));
		if (score === null) continue;
		if (!titleId || rated.has(titleId)) {
			if (titleId) counts.skipped += 1;
			else errors.push(`Bewertung ${item.title || item.tmdbId} konnte nicht geladen werden.`);
			continue;
		}
		rated.add(titleId);
		ratingInserts.push({ userId, titleId, score, updatedAt: stamp() });
	}
	for (let index = 0; index < ratingInserts.length; index += 50) {
		await db
			.insert(ratings)
			.values(ratingInserts.slice(index, index + 50))
			.onConflictDoNothing();
		await yieldLoop();
	}
	counts.ratings = ratingInserts.length;

	sofaJob.setProgress(userId, { phase: 'Status', processed: 0, total: affected.size });
	let statusProcessed = 0;
	for (const titleId of affected) {
		await trackAfterWatch(userId, titleId);
		const status = await effectiveStatusForTitle(userId, titleId);
		if (status.watchStatus) {
			await db
				.update(watchlist)
				.set({ status: status.watchStatus, updatedAt: stamp() })
				.where(and(eq(watchlist.userId, userId), eq(watchlist.titleId, titleId)));
		}
		statusProcessed += 1;
		sofaJob.setProgress(userId, { processed: statusProcessed });
		await yieldLoop();
	}

	const summary = importSummaryWithUndatedUpdates(
		`${counts.movies} Filme, ${counts.episodes} Folgen, ${counts.watchlist} Watchlist, ${counts.ratings} Bewertungen, ${counts.skipped} übersprungen`,
		updatedUndated
	);
	const lastImportAt = await saveFileImportStatus(
		userId,
		'sofa',
		{
			status: 'ok',
			summary,
			error: null
		},
		db
	);
	sofaJob.setProgress(userId, { lastImportAt, summary, error: null });
	const failed = errors.length;
	logInfo(
		'sofa',
		`Import abgeschlossen (Benutzer ${userLabel}): ${summary}, ${failed} fehlgeschlagen (${formatDuration(Date.now() - started)})`
	);
	if (failed === 1) logWarn('sofa', `Import: ${errors[0]}`);
	else if (failed > 1) {
		logWarn(
			'sofa',
			`Import: ${failed} Einträge fehlgeschlagen, z. B. ${errors.slice(0, 3).join('; ')}`
		);
	}
	return { ok: true, summary, errors, unmatched: [] as string[] };
}

export function triggerSofaImportInBackground(
	userId: string,
	data: SofaExport,
	replaceUndated = false
) {
	return sofaJob.trigger(userId, async () => {
		try {
			return await runSofaImport(userId, data, replaceUndated);
		} catch (cause) {
			const message =
				cause instanceof Error ? cause.message : 'Der Sofa-Import ist fehlgeschlagen.';
			logError('sofa', `Import fehlgeschlagen (Benutzer ${userId}): ${message}`, cause);
			const lastImportAt = await saveFileImportStatus(
				userId,
				'sofa',
				{
					status: 'error',
					summary: null,
					error: message
				},
				db
			);
			sofaJob.setProgress(userId, { lastImportAt, error: message, summary: null });
			throw cause;
		}
	});
}
