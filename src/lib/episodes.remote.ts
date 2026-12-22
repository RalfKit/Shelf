import { command, getRequestEvent } from '$app/server';
import { isMediaType, kindFor, positiveId, type MediaType } from '#lib/media.js';
import {
	episodeWatchCounts,
	findTitle,
	insertEpisodeWatches,
	listTitleHistory,
	metadataLanguageFor,
	titleFromRow,
	upsertTitle
} from '#lib/server/catalog.js';
import { getSeasonEpisodes, getTitle, tmdbLanguage, type SeasonEpisode } from '#lib/server/tmdb.js';
import { error, redirect } from '@sveltejs/kit';

function schema<T>(validate: (value: unknown) => T | null, message: string) {
	return {
		'~standard': {
			version: 1 as const,
			vendor: 'shelf',
			types: undefined as unknown as { input: T; output: T },
			validate(value: unknown): { value: T; issues?: undefined } | { issues: { message: string }[] } {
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
};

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
	if (!markSeasonWatched && episodeNumber === null) return null;
	return {
		tmdbId,
		seasonNumber,
		episodeNumber: episodeNumber ?? undefined,
		includePrior,
		markSeasonWatched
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

function tmdbError(reason: 'missing-key' | 'not-found' | 'unavailable'): never {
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

function reverseTimestamps(
	episodes: { seasonNumber: number; episode: SeasonEpisode }[],
	showRuntime: number | null,
	now: Date
) {
	const stamps = new Array<string>(episodes.length);
	let cursor = now.getTime();
	for (let index = episodes.length - 1; index >= 0; index -= 1) {
		stamps[index] = new Date(cursor).toISOString();
		cursor -= runtimeOf(episodes[index].episode, showRuntime) * 60_000;
	}
	return episodes.map((entry, index) => ({
		seasonNumber: entry.seasonNumber,
		episodeNumber: entry.episode.episodeNumber,
		watchedAt: stamps[index]
	}));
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
	const watchedKeys = new Set(
		watched.map((row) => `${row.seasonNumber}-${row.episodeNumber}`)
	);
	const showRuntime = title.runtimeMinutes;
	const now = new Date();

	let targets: { seasonNumber: number; episode: SeasonEpisode }[] = [];

	if (input.markSeasonWatched) {
		const episodes = await loadSeason(input.tmdbId, input.seasonNumber, language);
		const unwatched = episodes.filter(
			(episode) => !watchedKeys.has(`${input.seasonNumber}-${episode.episodeNumber}`)
		);
		const chosen = unwatched.length > 0 ? unwatched : episodes;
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
					if (watchedKeys.has(`${seasonNumber}-${episode.episodeNumber}`)) continue;
					targets.push({ seasonNumber, episode });
				}
			}
		}
		targets.push({ seasonNumber: input.seasonNumber, episode: current });
	}

	const entries =
		targets.length === 1 && !input.includePrior && !input.markSeasonWatched
			? [
					{
						seasonNumber: targets[0].seasonNumber,
						episodeNumber: targets[0].episode.episodeNumber,
						watchedAt: now.toISOString()
					}
				]
			: reverseTimestamps(targets, showRuntime, now);

	await insertEpisodeWatches(user.id, titleId, entries);
	return { logged: entries.length };
});

export const getWatchHistoryEntries = command(historyInput, async (input) => {
	const user = await requireUser();
	const stored = await findTitle(kindFor(input.mediaType), input.tmdbId);
	if (!stored) return { entries: [] };
	const rows = await listTitleHistory(
		user.id,
		stored.id,
		input.seasonNumber,
		input.episodeNumber
	);
	const dated = rows.filter((row) => row.watchedAt);
	const undated = rows.filter((row) => !row.watchedAt);
	return { entries: [...dated, ...undated] };
});
