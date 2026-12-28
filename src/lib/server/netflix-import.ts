import { eq } from 'drizzle-orm';
import { type MediaType } from '#lib/media.js';
import {
	looksLikeEpisodeTitle,
	matchEpisode,
	formatNetflixEpisodeList,
	netflixDirectMatchPlan,
	netflixEpisodeTitle,
	netflixWatchedAt,
	parseEpisodeNumber,
	parseNetflixDate,
	parseNetflixTitle,
	pickTitleMatch,
	repeatedShowPrefixes,
	resolvedNetflixMediaType,
	applyRecognizedNetflixShow,
	formatGermanDay,
	unmatchedNetflixRow,
	type DateOrder,
	type EpisodeCandidate,
	type NetflixCsvRow,
	type NetflixTitleParse,
	type NetflixUnmatchedRow,
	type TitleCandidate
} from '#lib/netflix-activity.js';
import { unmonitorWatchedTitles } from './arr-unmonitor.js';
import { metadataLanguageFor, trackAfterWatch, type MetadataLanguage } from './catalog.js';
import { db, dedupeWatchHistory } from './db/index.js';
import { titles, user, watchHistory } from './db/schema.js';
import { formatDuration, logError, logInfo, logWarn, withLogContext } from './log.js';
import { fileImportStatusView, saveFileImportStatus } from './file-import-status.js';
import { createImportJob, stamp, yieldLoop } from './file-import.js';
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
import { ensureImportedTitle } from './import-titles.js';
import { watchDuplicateWindowMinutes } from './settings.js';
import {
	getSeasonEpisodes,
	getTitle,
	searchTmdb,
	tmdbLanguage,
	type SeasonEpisode
} from './tmdb.js';
import { importSummaryWithUndatedUpdates, shouldSkipNetflixWatch } from './watch-insert.js';

const netflixJob = createImportJob('netflix');

export function netflixImportProgress(userId: string) {
	return netflixJob.progress(userId);
}

export async function netflixImportView(userId: string) {
	const progress = netflixImportProgress(userId);
	const saved = await fileImportStatusView(userId, 'netflix', db);
	return {
		...progress,
		lastImportAt: saved.lastImportAt,
		summary: progress.summary ?? saved.lastImportSummary,
		error: progress.error ?? saved.lastImportError
	};
}

function fallbackLanguage(language: MetadataLanguage) {
	return language === 'de' ? 'en-US' : 'de-DE';
}

async function searchCandidates(
	query: string,
	mediaType: MediaType,
	language: MetadataLanguage,
	cache: Map<string, TitleCandidate[]>
) {
	const languages = [tmdbLanguage(language), fallbackLanguage(language)];
	const hits: TitleCandidate[] = [];
	for (const lang of languages) {
		const key = `${mediaType}:${lang}:${query.toLowerCase()}`;
		let cached = cache.get(key);
		if (!cached) {
			const result = await searchTmdb(query, mediaType, lang);
			cached =
				'results' in result
					? result.results.map((hit) => ({
							id: hit.id,
							title: hit.title,
							originalTitle: hit.originalTitle,
							year: hit.year,
							popularity: hit.popularity,
							voteCount: hit.voteCount
						}))
					: [];
			cache.set(key, cached);
		}
		hits.push(...cached);
	}
	return hits;
}

async function searchShowCandidates(
	queries: string[],
	language: MetadataLanguage,
	cache: Map<string, TitleCandidate[]>
) {
	const hits: TitleCandidate[] = [];
	for (const query of queries) {
		hits.push(...(await searchCandidates(query, 'tv', language, cache)));
	}
	return hits;
}

type NamedEpisode = SeasonEpisode & { names: string[] };

async function seasonEpisodes(
	tmdbId: number,
	seasonNumber: number,
	language: MetadataLanguage,
	cache: Map<string, NamedEpisode[]>
) {
	const languages = [tmdbLanguage(language), fallbackLanguage(language)];
	const key = `${tmdbId}:${seasonNumber}`;
	const cached = cache.get(key);
	if (cached) return cached;
	const merged = new Map<number, NamedEpisode>();
	for (const lang of languages) {
		const result = await getSeasonEpisodes(tmdbId, seasonNumber, lang);
		for (const episode of result.ok ? result.episodes : []) {
			const existing = merged.get(episode.episodeNumber);
			if (!existing) {
				merged.set(episode.episodeNumber, { ...episode, names: [episode.name] });
				continue;
			}
			if (!existing.names.includes(episode.name)) existing.names.push(episode.name);
		}
	}
	const episodes = [...merged.values()];
	cache.set(key, episodes);
	return episodes;
}

async function showSeasons(
	tmdbId: number,
	language: MetadataLanguage,
	cache: Map<number, number[]>
) {
	const cached = cache.get(tmdbId);
	if (cached) return cached;
	const remote = await getTitle('tv', tmdbId, tmdbLanguage(language));
	const seasons = remote.ok ? remote.title.seasons.map((season) => season.seasonNumber) : [1];
	if (!seasons.includes(0)) seasons.unshift(0);
	cache.set(tmdbId, seasons);
	return seasons;
}

function toEpisodeCandidates(episodes: NamedEpisode[]): EpisodeCandidate[] {
	return episodes.map((episode) => ({
		episodeNumber: episode.episodeNumber,
		names: episode.names
	}));
}

async function matchShowEpisode(
	tmdbId: number,
	seasonNumber: number | null,
	episodeTitle: string,
	episodeNumber: number | null,
	special: boolean,
	language: MetadataLanguage,
	seasonCache: Map<string, NamedEpisode[]>,
	showCache: Map<number, number[]>
) {
	const seasons = await showSeasons(tmdbId, language, showCache);
	const preferred = special
		? [0, ...(seasonNumber && seasonNumber !== 0 ? [seasonNumber] : []), ...seasons]
		: [
				...(seasonNumber !== null ? [seasonNumber] : [1]),
				...seasons.filter((season) => season !== (seasonNumber ?? 1))
			];
	const ordered = [...new Set(preferred)];
	let fallback: { seasonNumber: number; episodeNumber: number } | null = null;
	let fallbackCount = 0;

	for (const season of ordered) {
		const episodes = await seasonEpisodes(tmdbId, season, language, seasonCache);
		const matched = matchEpisode(episodeTitle, episodeNumber, toEpisodeCandidates(episodes));
		if (matched.status === 'ambiguous') return { status: 'ambiguous' as const };
		if (matched.status !== 'matched') continue;
		if (season === (seasonNumber ?? (special ? 0 : 1)) || episodeNumber !== null) {
			return {
				status: 'matched' as const,
				seasonNumber: season,
				episodeNumber: matched.episode.episodeNumber
			};
		}
		fallback = { seasonNumber: season, episodeNumber: matched.episode.episodeNumber };
		fallbackCount += 1;
		if (fallbackCount > 1) return { status: 'ambiguous' as const };
	}
	if (fallback && fallbackCount === 1) return { status: 'matched' as const, ...fallback };
	return { status: 'unmatched' as const };
}

export async function resolveTvShow(
	parsed: NetflixTitleParse,
	language: MetadataLanguage,
	searchCache: Map<string, TitleCandidate[]>,
	seasonCache: Map<string, NamedEpisode[]>,
	showCache: Map<number, number[]>,
	seasonHint: number | null = null,
	episodeHint: number | null = null
) {
	const showTitle = parsed.kind === 'movie' ? parsed.title : parsed.showTitle;
	const showTitles = parsed.kind === 'movie' ? [parsed.title] : parsed.showTitles;
	const hits = await searchShowCandidates(showTitles, language, searchCache);
	const match = pickTitleMatch(showTitle, hits, { mediaType: 'tv' });
	const candidates =
		match.status === 'matched'
			? [match.hit]
			: match.status === 'ambiguous'
				? match.hits.slice(0, 5)
				: [];
	if (candidates.length === 0) return { status: 'unmatched' as const };

	const parsedSeason = parsed.kind === 'episode' ? parsed.seasonNumber : null;
	const parsedEpisodeTitle =
		parsed.kind === 'movie' ? netflixEpisodeTitle(parsed.title) : parsed.episodeTitle;
	const parsedEpisodeNumber = parsed.kind === 'movie' ? null : parsed.episodeNumber;
	const special = parsed.kind === 'movie' ? false : parsed.special;

	const resolved: { tmdbId: number; seasonNumber: number; episodeNumber: number }[] = [];
	for (const candidate of candidates) {
		const episode = await matchShowEpisode(
			candidate.id,
			seasonHint ?? parsedSeason,
			parsedEpisodeTitle,
			episodeHint ?? parsedEpisodeNumber,
			special,
			language,
			seasonCache,
			showCache
		);
		if (episode.status === 'matched') {
			resolved.push({
				tmdbId: candidate.id,
				seasonNumber: episode.seasonNumber,
				episodeNumber: episode.episodeNumber
			});
		}
	}
	if (resolved.length === 1) return { status: 'matched' as const, ...resolved[0] };
	if (resolved.length > 1 || match.status === 'ambiguous') return { status: 'ambiguous' as const };
	if (match.status === 'matched') {
		return {
			status: 'unmatched' as const,
			recognized: {
				tmdbId: match.hit.id,
				type: 'tv' as const,
				season: seasonHint ?? parsedSeason
			}
		};
	}
	return { status: 'unmatched' as const };
}

async function matchSeasonEpisodeTitle(
	tmdbId: number,
	seasonNumber: number,
	episodeTitle: string,
	language: MetadataLanguage,
	seasonCache: Map<string, NamedEpisode[]>
) {
	const episodes = await seasonEpisodes(tmdbId, seasonNumber, language, seasonCache);
	const parsedEpisode = parseEpisodeNumber(episodeTitle);
	const matched = matchEpisode(
		parsedEpisode.episodeTitle,
		parsedEpisode.episodeNumber,
		toEpisodeCandidates(episodes)
	);
	if (matched.status !== 'matched') return { status: matched.status };
	return {
		status: 'matched' as const,
		seasonNumber,
		episodeNumber: matched.episode.episodeNumber
	};
}

async function matchDirectTmdbRow(
	row: NetflixCsvRow,
	plan: Exclude<ReturnType<typeof netflixDirectMatchPlan>, { mode: 'search' }>,
	parsed: NetflixTitleParse,
	language: MetadataLanguage,
	seasonCache: Map<string, NamedEpisode[]>,
	showCache: Map<number, number[]>,
	stored: Map<string, typeof titles.$inferSelect>
) {
	if (plan.mode === 'movie') {
		const titleId = await ensureImportedTitle('movie', plan.tmdbId, language, stored);
		if (titleId) {
			return {
				status: 'matched' as const,
				titleId,
				seasonNumber: null,
				episodeNumbers: [null],
				missingEpisodes: [] as number[],
				kind: 'movies' as const
			};
		}
		if (
			resolvedNetflixMediaType(row) === 'movie' ||
			row.tmdbType === 'movie' ||
			row.type === 'movie'
		) {
			return { status: 'unmatched' as const };
		}
	}

	const titleId = await ensureImportedTitle('tv', plan.tmdbId, language, stored);
	if (!titleId) return { status: 'unmatched' as const };

	if (plan.mode === 'tv-episode') {
		const seasonEpisodesForPlan = await seasonEpisodes(
			plan.tmdbId,
			plan.season,
			language,
			seasonCache
		);
		const available = new Set(seasonEpisodesForPlan.map((episode) => episode.episodeNumber));
		const matchedEpisodes = plan.episodes.filter((episode) => available.has(episode));
		const missingEpisodes = plan.episodes.filter((episode) => !available.has(episode));
		if (matchedEpisodes.length === 0) {
			return { status: 'unmatched' as const, missingEpisodes };
		}
		return {
			status: missingEpisodes.length > 0 ? ('partial' as const) : ('matched' as const),
			titleId,
			seasonNumber: plan.season,
			episodeNumbers: matchedEpisodes,
			missingEpisodes,
			kind: 'episodes' as const
		};
	}

	if (plan.mode === 'tv-season') {
		const matched = await matchSeasonEpisodeTitle(
			plan.tmdbId,
			plan.season,
			plan.episodeTitle,
			language,
			seasonCache
		);
		if (matched.status !== 'matched') return { status: 'unmatched' as const };
		return {
			status: 'matched' as const,
			titleId,
			seasonNumber: matched.seasonNumber,
			episodeNumbers: [matched.episodeNumber],
			missingEpisodes: [] as number[],
			kind: 'episodes' as const
		};
	}

	if (row.episodes.length > 1) {
		const seasonNumber = row.season ?? (parsed.kind === 'episode' ? parsed.seasonNumber : null);
		if (seasonNumber === null)
			return { status: 'unmatched' as const, missingEpisodes: row.episodes };
		const seasonEpisodesForPlan = await seasonEpisodes(
			plan.tmdbId,
			seasonNumber,
			language,
			seasonCache
		);
		const available = new Set(seasonEpisodesForPlan.map((episode) => episode.episodeNumber));
		const matchedEpisodes = row.episodes.filter((episode) => available.has(episode));
		const missingEpisodes = row.episodes.filter((episode) => !available.has(episode));
		if (matchedEpisodes.length === 0) {
			return { status: 'unmatched' as const, missingEpisodes };
		}
		return {
			status: missingEpisodes.length > 0 ? ('partial' as const) : ('matched' as const),
			titleId,
			seasonNumber,
			episodeNumbers: matchedEpisodes,
			missingEpisodes,
			kind: 'episodes' as const
		};
	}

	const seasonHint = row.season;
	const episodeHint = row.episode;
	const episodeTitle =
		parsed.kind === 'movie' ? netflixEpisodeTitle(row.title) : parsed.episodeTitle;
	const matched = await matchShowEpisode(
		plan.tmdbId,
		seasonHint ?? (parsed.kind === 'episode' ? parsed.seasonNumber : null),
		episodeTitle,
		episodeHint ?? (parsed.kind === 'movie' ? null : parsed.episodeNumber),
		parsed.kind === 'movie' ? false : parsed.special,
		language,
		seasonCache,
		showCache
	);
	if (matched.status !== 'matched') return { status: 'unmatched' as const };
	return {
		status: 'matched' as const,
		titleId,
		seasonNumber: matched.seasonNumber,
		episodeNumbers: [matched.episodeNumber],
		missingEpisodes: [] as number[],
		kind: 'episodes' as const
	};
}

function unmatchedEpisodeLabel(title: string, episodes: number[]) {
	if (episodes.length === 1) return `${title} (Folge ${episodes[0]})`;
	if (episodes.length > 1) return `${title} (Folgen ${episodes.join(', ')})`;
	return title;
}

function rowWithEpisodes(row: NetflixCsvRow, episodes: number[]): NetflixCsvRow {
	return {
		...row,
		episode: episodes[0] ?? null,
		episodes,
		episodeRaw: formatNetflixEpisodeList(episodes),
		episodeInvalid: false
	};
}

export async function runNetflixImport(
	userId: string,
	rows: NetflixCsvRow[],
	order: DateOrder,
	replaceUndated: boolean,
	fromDate: string | null = null
) {
	return withLogContext({ action: 'Netflix-Import', user: userId }, () =>
		runNetflixImportInner(userId, rows, order, replaceUndated, fromDate)
	);
}

async function runNetflixImportInner(
	userId: string,
	rows: NetflixCsvRow[],
	order: DateOrder,
	replaceUndated: boolean,
	fromDate: string | null = null
) {
	const started = Date.now();
	const [person] = await db
		.select({ name: user.name })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	const userLabel = person?.name || userId;
	logInfo('netflix', `Import gestartet (Benutzer ${userLabel}, ${rows.length} Einträge)`);
	dedupeWatchHistory();
	const windowMinutes = await watchDuplicateWindowMinutes();
	const language = (await metadataLanguageFor(userId)) ?? 'de';
	const searchCache = new Map<string, TitleCandidate[]>();
	const seasonCache = new Map<string, NamedEpisode[]>();
	const showCache = new Map<number, number[]>();
	const stored = new Map<string, typeof titles.$inferSelect>();
	const repeatedShows = repeatedShowPrefixes(rows.map((row) => row.title));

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

	const counts = { movies: 0, episodes: 0, skipped: 0, ignored: 0 };
	const unmatched: string[] = [];
	const unmatchedRows: NetflixUnmatchedRow[] = [];
	const errors: string[] = [];
	const markUnmatched = (
		row: NetflixCsvRow,
		label = row.title || `Zeile ${row.line}`,
		recognized: { tmdbId: number; type: 'movie' | 'tv'; season: number | null } | null = null
	) => {
		unmatched.push(label);
		unmatchedRows.push(unmatchedNetflixRow(applyRecognizedNetflixShow(row, recognized), order));
	};

	const recognizedFromRow = (
		row: NetflixCsvRow,
		parsed: NetflixTitleParse,
		type: 'movie' | 'tv'
	) => {
		if (row.tmdbId === null) return null;
		return {
			tmdbId: row.tmdbId,
			type: row.type ?? row.tmdbType ?? type,
			season: row.season ?? (parsed.kind === 'episode' ? parsed.seasonNumber : null)
		};
	};
	const affected = new Set<number>();
	const historyInserts: HistoryInsert[] = [];
	const historyUpdates: HistoryUpdate[] = [];

	netflixJob.setProgress(userId, { phase: 'Einträge zuordnen', processed: 0, total: rows.length });

	const queueWatch = (
		titleId: number,
		seasonNumber: number | null,
		episodeNumber: number | null,
		day: string,
		kind: 'movies' | 'episodes'
	) => {
		const key = historyKey(titleId, seasonNumber, episodeNumber);
		const existing = historyByKey.get(key) ?? [];
		const watchedAt = netflixWatchedAt(day);
		const decision = queueImportedWatch({
			existing,
			watchedAt,
			replaceUndated,
			duplicate: shouldSkipNetflixWatch(existing, day, watchedAt, windowMinutes)
		});
		if (decision.action === 'skip') {
			counts.skipped += 1;
			return;
		}
		if (decision.action === 'update') {
			historyUpdates.push({ id: decision.id, watchedAt, source: 'netflix' });
		} else {
			historyInserts.push({
				userId,
				titleId,
				seasonNumber,
				episodeNumber,
				watchedAt,
				source: 'netflix',
				createdAt: stamp()
			});
		}
		rememberImportedWatch(existing, decision, watchedAt);
		historyByKey.set(key, existing);
		affected.add(titleId);
		counts[kind] += 1;
	};

	await withLogContext({ quietRequests: true }, async () => {
		for (let index = 0; index < rows.length; index += 1) {
			const row = rows[index];
			const day = parseNetflixDate(row.date, order);
			if (fromDate && day && day < fromDate) {
				counts.ignored += 1;
				netflixJob.setProgress(userId, { processed: index + 1 });
				await yieldLoop();
				continue;
			}
			if (!row.title || !day) {
				markUnmatched(
					row,
					!day ? `${row.title || `Zeile ${row.line}`} (Datum ungültig)` : `Zeile ${row.line}`
				);
				netflixJob.setProgress(userId, { processed: index + 1 });
				await yieldLoop();
				continue;
			}

			const parsed = parseNetflixTitle(row.title);
			try {
				if (row.episodeInvalid) {
					markUnmatched(
						row,
						`${row.title} (Episode ungültig)`,
						recognizedFromRow(row, parsed, resolvedNetflixMediaType(row) ?? 'tv')
					);
					continue;
				}

				const plan = netflixDirectMatchPlan(row);
				if (plan.mode !== 'search') {
					const matched = await matchDirectTmdbRow(
						row,
						plan,
						parsed,
						language,
						seasonCache,
						showCache,
						stored
					);
					if (matched.status === 'unmatched') {
						markUnmatched(
							matched.missingEpisodes?.length ? rowWithEpisodes(row, matched.missingEpisodes) : row,
							matched.missingEpisodes?.length
								? unmatchedEpisodeLabel(row.title, matched.missingEpisodes)
								: row.title,
							recognizedFromRow(row, parsed, plan.mode === 'movie' ? 'movie' : 'tv')
						);
						continue;
					}
					for (const episodeNumber of matched.episodeNumbers) {
						queueWatch(matched.titleId, matched.seasonNumber, episodeNumber, day, matched.kind);
					}
					if (matched.status === 'partial') {
						markUnmatched(
							rowWithEpisodes(row, matched.missingEpisodes),
							unmatchedEpisodeLabel(row.title, matched.missingEpisodes),
							recognizedFromRow(row, parsed, 'tv')
						);
					}
					continue;
				}

				const hintedType = resolvedNetflixMediaType(row);
				const prefix = parsed.kind === 'movie' ? '' : parsed.showTitle.toLowerCase();
				const preferTv =
					hintedType === 'tv' ||
					row.season !== null ||
					row.episode !== null ||
					parsed.kind === 'episode' ||
					(parsed.kind === 'maybe' &&
						(looksLikeEpisodeTitle(parsed.episodeTitle) || repeatedShows.has(prefix)));

				if (!preferTv) {
					const movieTitle = parsed.title;
					const match = pickTitleMatch(
						movieTitle,
						await searchCandidates(movieTitle, 'movie', language, searchCache),
						{ mediaType: 'movie' }
					);
					if (match.status === 'matched') {
						const titleId = await ensureImportedTitle('movie', match.hit.id, language, stored);
						if (!titleId) markUnmatched(row);
						else queueWatch(titleId, null, null, day, 'movies');
						continue;
					}
					if (parsed.kind === 'movie' || hintedType === 'movie') {
						markUnmatched(
							row,
							match.status === 'ambiguous' ? `${row.title} (mehrdeutig)` : row.title
						);
						continue;
					}
				}

				const resolved = await resolveTvShow(
					parsed,
					language,
					searchCache,
					seasonCache,
					showCache,
					row.season,
					row.episode
				);
				if (resolved.status !== 'matched') {
					markUnmatched(
						row,
						resolved.status === 'ambiguous' ? `${row.title} (mehrdeutig)` : row.title,
						resolved.status === 'unmatched' ? (resolved.recognized ?? null) : null
					);
					continue;
				}
				const titleId = await ensureImportedTitle('tv', resolved.tmdbId, language, stored);
				if (!titleId) {
					markUnmatched(row, row.title, {
						tmdbId: resolved.tmdbId,
						type: 'tv',
						season:
							row.season ??
							(parsed.kind === 'episode' ? parsed.seasonNumber : resolved.seasonNumber)
					});
					continue;
				}
				if (row.episodes.length > 1) {
					const seasonEpisodesForRow = await seasonEpisodes(
						resolved.tmdbId,
						resolved.seasonNumber,
						language,
						seasonCache
					);
					const available = new Set(seasonEpisodesForRow.map((episode) => episode.episodeNumber));
					const matchedEpisodes = row.episodes.filter((episode) => available.has(episode));
					const missingEpisodes = row.episodes.filter((episode) => !available.has(episode));
					for (const episodeNumber of matchedEpisodes) {
						queueWatch(titleId, resolved.seasonNumber, episodeNumber, day, 'episodes');
					}
					if (missingEpisodes.length > 0) {
						markUnmatched(
							rowWithEpisodes(row, missingEpisodes),
							unmatchedEpisodeLabel(row.title, missingEpisodes),
							{
								tmdbId: resolved.tmdbId,
								type: 'tv',
								season: row.season ?? resolved.seasonNumber
							}
						);
					} else if (matchedEpisodes.length === 0) {
						markUnmatched(row, row.title, {
							tmdbId: resolved.tmdbId,
							type: 'tv',
							season: row.season ?? resolved.seasonNumber
						});
					}
					continue;
				}
				queueWatch(titleId, resolved.seasonNumber, resolved.episodeNumber, day, 'episodes');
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
	});

	netflixJob.setProgress(userId, {
		phase: 'Verlauf speichern',
		processed: 0,
		total: historyUpdates.length + historyInserts.length
	});
	const updatedUndated = await persistImportedWatchUpdates(historyUpdates, db);
	await persistImportedWatchInserts(historyInserts, db);
	await unmonitorWatchedTitles(
		userId,
		historyInserts.map((row) => ({
			titleId: row.titleId,
			seasonNumber: row.seasonNumber,
			episodeNumber: row.episodeNumber
		})),
		'netflix-import'
	);
	netflixJob.setProgress(userId, {
		processed: historyUpdates.length + historyInserts.length
	});

	for (const titleId of affected) {
		await trackAfterWatch(userId, titleId);
		await yieldLoop();
	}

	const ignoredSummary =
		fromDate && counts.ignored > 0
			? `, ${counts.ignored} vor ${formatGermanDay(fromDate)} ignoriert`
			: '';
	const summary = importSummaryWithUndatedUpdates(
		`${counts.movies} Filme, ${counts.episodes} Folgen, ${counts.skipped} übersprungen, ${unmatched.length} nicht zugeordnet${ignoredSummary}`,
		updatedUndated
	);
	const lastImportAt = await saveFileImportStatus(
		userId,
		'netflix',
		{
			status: 'ok',
			summary,
			error: null
		},
		db
	);
	netflixJob.setProgress(userId, { lastImportAt, summary, error: null });
	logInfo(
		'netflix',
		`Import abgeschlossen (Benutzer ${userLabel}): ${summary}, ${errors.length} fehlgeschlagen (${formatDuration(Date.now() - started)})`
	);
	if (errors.length === 1) logWarn('netflix', `Import: ${errors[0]}`);
	else if (errors.length > 1) {
		logWarn(
			'netflix',
			`Import: ${errors.length} Einträge fehlgeschlagen, z. B. ${errors.slice(0, 3).join('; ')}`
		);
	}
	return { ok: true, summary, unmatched, unmatchedRows, errors };
}

export function triggerNetflixImportInBackground(
	userId: string,
	rows: NetflixCsvRow[],
	order: DateOrder,
	replaceUndated = false,
	fromDate: string | null = null
) {
	return netflixJob.trigger(userId, async () => {
		try {
			return await runNetflixImport(userId, rows, order, replaceUndated, fromDate);
		} catch (cause) {
			const message =
				cause instanceof Error ? cause.message : 'Der Netflix-Import ist fehlgeschlagen.';
			logError('netflix', `Import fehlgeschlagen (Benutzer ${userId}): ${message}`, cause);
			const lastImportAt = await saveFileImportStatus(
				userId,
				'netflix',
				{
					status: 'error',
					summary: null,
					error: message
				},
				db
			);
			netflixJob.setProgress(userId, { lastImportAt, error: message, summary: null });
			throw cause;
		}
	});
}
