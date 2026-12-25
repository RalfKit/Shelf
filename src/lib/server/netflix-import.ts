import { eq } from 'drizzle-orm';
import { type MediaType } from '#lib/media.js';
import {
	matchEpisode,
	netflixWatchedAt,
	parseNetflixDate,
	parseNetflixTitle,
	pickTitleMatch,
	type DateOrder,
	type NetflixCsvRow
} from '#lib/netflix-activity.js';
import { metadataLanguageFor, trackAfterWatch, type MetadataLanguage } from './catalog.js';
import { db, dedupeWatchHistory } from './db/index.js';
import { titles, watchHistory } from './db/schema.js';
import { createImportJob, stamp, yieldLoop } from './file-import.js';
import { ensureImportedTitle } from './import-titles.js';
import { watchDuplicateWindowMinutes } from './settings.js';
import { getSeasonEpisodes, searchTmdb, tmdbLanguage, type SeasonEpisode } from './tmdb.js';
import { shouldSkipNetflixWatch } from './watch-insert.js';

const netflixJob = createImportJob('netflix');

export function netflixImportProgress(userId: string) {
	return netflixJob.progress(userId);
}

function historyKey(titleId: number, seasonNumber: number | null, episodeNumber: number | null) {
	return `${titleId}:${seasonNumber ?? ''}:${episodeNumber ?? ''}`;
}

function fallbackLanguage(language: MetadataLanguage) {
	return language === 'de' ? 'en-US' : 'de-DE';
}

async function searchCandidates(
	query: string,
	mediaType: MediaType,
	language: MetadataLanguage,
	cache: Map<string, { id: number; title: string; year: string | null }[]>
) {
	const languages = [tmdbLanguage(language), fallbackLanguage(language)];
	const hits: { id: number; title: string; year: string | null }[] = [];
	for (const lang of languages) {
		const key = `${mediaType}:${lang}:${query.toLowerCase()}`;
		let cached = cache.get(key);
		if (!cached) {
			const result = await searchTmdb(query, mediaType, lang);
			cached =
				'results' in result
					? result.results.map((hit) => ({ id: hit.id, title: hit.title, year: hit.year }))
					: [];
			cache.set(key, cached);
		}
		hits.push(...cached);
	}
	return hits;
}

async function seasonEpisodes(
	tmdbId: number,
	seasonNumber: number,
	language: MetadataLanguage,
	cache: Map<string, SeasonEpisode[]>
) {
	const languages = [tmdbLanguage(language), fallbackLanguage(language)];
	const merged = new Map<number, SeasonEpisode>();
	for (const lang of languages) {
		const key = `${tmdbId}:${seasonNumber}:${lang}`;
		let episodes = cache.get(key);
		if (!episodes) {
			const result = await getSeasonEpisodes(tmdbId, seasonNumber, lang);
			episodes = result.ok ? result.episodes : [];
			cache.set(key, episodes);
		}
		for (const episode of episodes) {
			const existing = merged.get(episode.episodeNumber);
			if (!existing) {
				merged.set(episode.episodeNumber, episode);
				continue;
			}
			if (existing.name !== episode.name) {
				merged.set(episode.episodeNumber, {
					...existing,
					name: `${existing.name} ${episode.name}`
				});
			}
		}
	}
	return [...merged.values()];
}

async function runNetflixImport(userId: string, rows: NetflixCsvRow[], order: DateOrder) {
	dedupeWatchHistory();
	const windowMinutes = await watchDuplicateWindowMinutes();
	const language = (await metadataLanguageFor(userId)) ?? 'de';
	const searchCache = new Map<string, { id: number; title: string; year: string | null }[]>();
	const seasonCache = new Map<string, SeasonEpisode[]>();
	const stored = new Map<string, typeof titles.$inferSelect>();

	const existingHistory = await db
		.select({
			titleId: watchHistory.titleId,
			seasonNumber: watchHistory.seasonNumber,
			episodeNumber: watchHistory.episodeNumber,
			watchedAt: watchHistory.watchedAt
		})
		.from(watchHistory)
		.where(eq(watchHistory.userId, userId));
	const historyByKey = new Map<string, { watchedAt: string | null }[]>();
	for (const row of existingHistory) {
		const key = historyKey(row.titleId, row.seasonNumber, row.episodeNumber);
		const list = historyByKey.get(key) ?? [];
		list.push({ watchedAt: row.watchedAt });
		historyByKey.set(key, list);
	}

	const counts = { movies: 0, episodes: 0, skipped: 0 };
	const unmatched: string[] = [];
	const errors: string[] = [];
	const affected = new Set<number>();
	const historyInserts: {
		userId: string;
		titleId: number;
		seasonNumber: number | null;
		episodeNumber: number | null;
		watchedAt: string;
		source: 'import';
		createdAt: string;
	}[] = [];

	netflixJob.setProgress(userId, { phase: 'Einträge zuordnen', processed: 0, total: rows.length });

	for (let index = 0; index < rows.length; index += 1) {
		const row = rows[index];
		const day = parseNetflixDate(row.date, order);
		if (!row.title || !day) {
			unmatched.push(row.title || `Zeile ${row.line}`);
			netflixJob.setProgress(userId, { processed: index + 1 });
			await yieldLoop();
			continue;
		}

		const parsed = parseNetflixTitle(row.title);
		try {
			if (parsed.kind === 'movie') {
				const match = pickTitleMatch(
					parsed.title,
					await searchCandidates(parsed.title, 'movie', language, searchCache)
				);
				if (match.status !== 'matched') {
					const tvMatch = pickTitleMatch(
						parsed.title,
						await searchCandidates(parsed.title, 'tv', language, searchCache)
					);
					if (tvMatch.status === 'matched') {
						unmatched.push(row.title);
						continue;
					} else if (match.status === 'ambiguous' || tvMatch.status === 'ambiguous') {
						unmatched.push(`${row.title} (mehrdeutig)`);
						continue;
					}
				}
				if (match.status !== 'matched') {
					unmatched.push(row.title);
					continue;
				}
				const titleId = await ensureImportedTitle('movie', match.hit.id, language, stored);
				if (!titleId) {
					unmatched.push(row.title);
					continue;
				}
				const key = historyKey(titleId, null, null);
				const existing = historyByKey.get(key) ?? [];
				const watchedAt = netflixWatchedAt(day);
				if (shouldSkipNetflixWatch(existing, day, watchedAt, windowMinutes)) {
					counts.skipped += 1;
				} else {
					historyInserts.push({
						userId,
						titleId,
						seasonNumber: null,
						episodeNumber: null,
						watchedAt,
						source: 'import',
						createdAt: stamp()
					});
					existing.push({ watchedAt });
					historyByKey.set(key, existing);
					affected.add(titleId);
					counts.movies += 1;
				}
			} else {
				const match = pickTitleMatch(
					parsed.showTitle,
					await searchCandidates(parsed.showTitle, 'tv', language, searchCache)
				);
				if (match.status === 'ambiguous') {
					unmatched.push(`${row.title} (mehrdeutig)`);
					continue;
				}
				if (match.status !== 'matched') {
					unmatched.push(row.title);
					continue;
				}
				const seasonNumber = parsed.seasonNumber ?? 1;
				const episodes = await seasonEpisodes(match.hit.id, seasonNumber, language, seasonCache);
				const episodeMatch = matchEpisode(
					parsed.episodeTitle,
					parsed.episodeNumber,
					episodes.map((episode) => ({
						episodeNumber: episode.episodeNumber,
						name: episode.name
					}))
				);
				if (episodeMatch.status !== 'matched') {
					unmatched.push(
						episodeMatch.status === 'ambiguous' ? `${row.title} (mehrdeutig)` : row.title
					);
					continue;
				}
				const titleId = await ensureImportedTitle('tv', match.hit.id, language, stored);
				if (!titleId) {
					unmatched.push(row.title);
					continue;
				}
				const key = historyKey(titleId, seasonNumber, episodeMatch.episode.episodeNumber);
				const existing = historyByKey.get(key) ?? [];
				const watchedAt = netflixWatchedAt(day);
				if (shouldSkipNetflixWatch(existing, day, watchedAt, windowMinutes)) {
					counts.skipped += 1;
				} else {
					historyInserts.push({
						userId,
						titleId,
						seasonNumber,
						episodeNumber: episodeMatch.episode.episodeNumber,
						watchedAt,
						source: 'import',
						createdAt: stamp()
					});
					existing.push({ watchedAt });
					historyByKey.set(key, existing);
					affected.add(titleId);
					counts.episodes += 1;
				}
			}
		} catch (cause) {
			errors.push(
				cause instanceof Error
					? `${row.title}: ${cause.message}`
					: `${row.title}: Zuordnung fehlgeschlagen.`
			);
		} finally {
			netflixJob.setProgress(userId, { processed: index + 1 });
			await yieldLoop();
		}
	}

	netflixJob.setProgress(userId, {
		phase: 'Verlauf speichern',
		processed: 0,
		total: historyInserts.length
	});
	for (let index = 0; index < historyInserts.length; index += 50) {
		await db
			.insert(watchHistory)
			.values(historyInserts.slice(index, index + 50))
			.onConflictDoNothing();
		netflixJob.setProgress(userId, { processed: Math.min(index + 50, historyInserts.length) });
		await yieldLoop();
	}

	for (const titleId of affected) {
		await trackAfterWatch(userId, titleId);
		await yieldLoop();
	}

	const summary = `${counts.movies} Filme, ${counts.episodes} Folgen, ${counts.skipped} übersprungen, ${unmatched.length} nicht zugeordnet`;
	return { ok: true, summary, unmatched, errors };
}

export function triggerNetflixImportInBackground(
	userId: string,
	rows: NetflixCsvRow[],
	order: DateOrder
) {
	return netflixJob.trigger(userId, () => runNetflixImport(userId, rows, order));
}
