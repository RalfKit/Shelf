import { command, getRequestEvent } from '$app/server';
import {
	episodeHasAired,
	isDateMode,
	isMediaType,
	kindFor,
	positiveId,
	type DateChoice,
	type MediaType
} from '#lib/media.js';
import {
	episodeWatchCounts,
	findTitle,
	insertEpisodeWatches,
	listTitleHistory,
	metadataLanguageFor,
	titleFromRow,
	trackAfterWatch,
	upsertTitle
} from '#lib/server/catalog.js';
import { unmonitorWatchedTitles } from '#lib/server/arr-unmonitor.js';
import { timestampsForChoice } from '#lib/server/watch-dates.js';
import { getSeasonEpisodes, getTitle, tmdbLanguage, type SeasonEpisode } from '#lib/server/tmdb.js';
import { error, redirect } from '@sveltejs/kit';

function schema<T>(validate: (value: unknown) => T | null, message: string) {
	return {
		'~standard': {
			version: 1 as const,
			vendor: 'shelf',
			types: undefined as unknown as { input: T; output: T },
			validate(
				value: unknown
			): { value: T; issues?: undefined } | { issues: { message: string }[] } {
				const parsed = validate(value);
				if (!parsed) return { issues: [{ message }] };
				return { value: parsed };
			}
		}
	};
}

function intField(value: unknown, min: number) {
	return typeof value === 'number' && Number.isInteger(value) && value >= min ? value : null;
}

const seasonInput = schema((value) => {
	if (!value || typeof value !== 'object') return null;
	const tmdbId = positiveId('tmdbId' in value ? value.tmdbId : null);
	const seasonNumber = intField('seasonNumber' in value ? value.seasonNumber : null, 0);
	if (!tmdbId || seasonNumber === null) return null;
	return { tmdbId, seasonNumber };
}, 'Die Staffel ist ungültig.');

type LogInput = {
	tmdbId: number;
	seasonNumber: number;
	episodeNumber?: number;
	includePrior?: boolean;
	markSeasonWatched?: boolean;
} & Partial<DateChoice>;

function dateChoiceFrom(value: object): DateChoice | null {
	const mode = 'mode' in value && typeof value.mode === 'string' ? value.mode : 'now';
	if (!isDateMode(mode)) return null;
	const customAt =
		'customAt' in value && typeof value.customAt === 'string' ? value.customAt : undefined;
	const beforeId = 'beforeId' in value ? (positiveId(value.beforeId) ?? undefined) : undefined;
	const afterId = 'afterId' in value ? (positiveId(value.afterId) ?? undefined) : undefined;
	if (mode === 'custom' && !customAt) return null;
	if (mode === 'between' && !beforeId && !afterId) return null;
	return { mode, customAt, beforeId, afterId };
}

const logInput = schema((value): LogInput | null => {
	if (!value || typeof value !== 'object') return null;
	const tmdbId = positiveId('tmdbId' in value ? value.tmdbId : null);
	const seasonNumber = intField('seasonNumber' in value ? value.seasonNumber : null, 0);
	if (!tmdbId || seasonNumber === null) return null;
	const markSeasonWatched = 'markSeasonWatched' in value && value.markSeasonWatched === true;
	const includePrior = 'includePrior' in value && value.includePrior === true;
	const episodeNumber =
		'episodeNumber' in value && value.episodeNumber !== undefined
			? intField(value.episodeNumber, 0)
			: null;
	const choice = dateChoiceFrom(value);
	if ((!markSeasonWatched && episodeNumber === null) || !choice) return null;
	return {
		tmdbId,
		seasonNumber,
		episodeNumber: episodeNumber ?? undefined,
		includePrior,
		markSeasonWatched,
		...choice
	};
}, 'Die Folge ist ungültig.');

type HistoryInput = {
	mediaType: MediaType;
	tmdbId: number;
	seasonNumber?: number;
	episodeNumber?: number;
};

const historyInput = schema((value): HistoryInput | null => {
	if (!value || typeof value !== 'object') return null;
	const mediaType = 'mediaType' in value ? String(value.mediaType) : '';
	const tmdbId = positiveId('tmdbId' in value ? value.tmdbId : null);
	if (!isMediaType(mediaType) || !tmdbId) return null;
	const seasonNumber =
		'seasonNumber' in value && value.seasonNumber !== undefined && value.seasonNumber !== null
			? intField(value.seasonNumber, 0)
			: undefined;
	const episodeNumber =
		'episodeNumber' in value && value.episodeNumber !== undefined && value.episodeNumber !== null
			? intField(value.episodeNumber, 0)
			: undefined;
	if (seasonNumber === null || episodeNumber === null) return null;
	return { mediaType: mediaType as MediaType, tmdbId, seasonNumber, episodeNumber };
}, 'Der Verlauf ist ungültig.');

async function requireUser() {
	const { locals } = getRequestEvent();
	if (!locals.user) redirect(303, '/login');
	return locals.user;
}

async function languageOf(userId: string) {
	const language = await metadataLanguageFor(userId);
	if (!language) error(401, 'Nicht angemeldet');
	return language;
}

function tmdbError(reason: 'missing-key' | 'not-found' | 'unavailable' | 'rate-limited'): never {
	if (reason === 'missing-key') error(400, 'Die Filmdaten sind noch nicht eingerichtet.');
	if (reason === 'not-found') error(404, 'Die Staffel wurde nicht gefunden.');
	error(503, 'Die Filmdaten sind gerade nicht erreichbar.');
}

async function loadSeason(tvId: number, seasonNumber: number, language: string) {
	const season = await getSeasonEpisodes(tvId, seasonNumber, tmdbLanguage(language));
	if (!season.ok) tmdbError(season.reason);
	return season.episodes;
}

function runtimeOf(episode: SeasonEpisode, showRuntime: number | null) {
	return episode.runtimeMinutes ?? showRuntime ?? 45;
}

export const fetchSeasonEpisodes = command(seasonInput, async ({ tmdbId, seasonNumber }) => {
	const user = await requireUser();
	const language = await languageOf(user.id);
	return { episodes: await loadSeason(tmdbId, seasonNumber, language) };
});

export const logEpisodesWatched = command(logInput, async (input) => {
	const user = await requireUser();
	const language = await languageOf(user.id);
	const remote = await getTitle('tv', input.tmdbId, tmdbLanguage(language));
	const stored = remote.ok ? remote.title : null;
	const fallback = stored ? null : await findTitle('series', input.tmdbId);
	const title = stored ?? (fallback ? titleFromRow(fallback) : null);
	if (!title) {
		if (!remote.ok) tmdbError(remote.reason);
		error(404, 'Die Serie wurde nicht gefunden.');
	}

	const titleId = await upsertTitle(title, language);
	const watched = await episodeWatchCounts(user.id, titleId);
	const watchedKeys = new Set(watched.map((row) => `${row.seasonNumber}-${row.episodeNumber}`));
	const showRuntime = title.runtimeMinutes;

	let targets: { seasonNumber: number; episode: SeasonEpisode }[] = [];

	if (input.markSeasonWatched) {
		const episodes = await loadSeason(input.tmdbId, input.seasonNumber, language);
		const aired = episodes.filter((episode) => episodeHasAired(episode.airDate));
		const unwatched = aired.filter(
			(episode) => !watchedKeys.has(`${input.seasonNumber}-${episode.episodeNumber}`)
		);
		const chosen = unwatched.length > 0 ? unwatched : aired;
		targets = chosen.map((episode) => ({ seasonNumber: input.seasonNumber, episode }));
	} else if (input.episodeNumber !== undefined) {
		const targetEpisode = input.episodeNumber;
		const seasonEpisodes = await loadSeason(input.tmdbId, input.seasonNumber, language);
		const current = seasonEpisodes.find((episode) => episode.episodeNumber === targetEpisode);
		if (!current) error(404, 'Die Folge wurde nicht gefunden.');

		if (input.includePrior && input.seasonNumber >= 1) {
			for (let seasonNumber = 1; seasonNumber <= input.seasonNumber; seasonNumber += 1) {
				const episodes =
					seasonNumber === input.seasonNumber
						? seasonEpisodes
						: await loadSeason(input.tmdbId, seasonNumber, language);
				for (const episode of episodes) {
					const beforeTarget =
						seasonNumber < input.seasonNumber || episode.episodeNumber < targetEpisode;
					if (!beforeTarget) continue;
					if (!episodeHasAired(episode.airDate)) continue;
					if (watchedKeys.has(`${seasonNumber}-${episode.episodeNumber}`)) continue;
					targets.push({ seasonNumber, episode });
				}
			}
		}
		targets.push({ seasonNumber: input.seasonNumber, episode: current });
	}

	const stamps = await timestampsForChoice(
		user.id,
		{ ...input, mode: input.mode ?? 'now' },
		{
			count: targets.length,
			runtimes: targets.map((entry) => runtimeOf(entry.episode, showRuntime)),
			releaseDates: targets.map((entry) => entry.episode.airDate)
		}
	);
	const entries = targets.map((entry, index) => ({
		seasonNumber: entry.seasonNumber,
		episodeNumber: entry.episode.episodeNumber,
		watchedAt: stamps[index] ?? null
	}));

	await insertEpisodeWatches(user.id, titleId, entries);
	await unmonitorWatchedTitles(
		user.id,
		entries.map((entry) => ({
			titleId,
			seasonNumber: entry.seasonNumber,
			episodeNumber: entry.episodeNumber
		})),
		'mark-watched'
	);
	const status = await trackAfterWatch(user.id, titleId);
	return { logged: entries.length, ...status };
});

export const getWatchHistoryEntries = command(historyInput, async (input) => {
	const user = await requireUser();
	const stored = await findTitle(kindFor(input.mediaType), input.tmdbId);
	if (!stored) return { entries: [] };
	const rows = await listTitleHistory(user.id, stored.id, input.seasonNumber, input.episodeNumber);
	const dated = rows.filter((row) => row.watchedAt);
	const undated = rows.filter((row) => !row.watchedAt);
	return { entries: [...dated, ...undated] };
});
