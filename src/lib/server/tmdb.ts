import { TMDB_API_KEY } from '$app/env/private';
import { normalizeRequestError, shortRequestFailure } from './http-error.js';
import { logRequestFailure, withLogContext } from './log.js';
import {
	yearFrom,
	type CastMember,
	type MediaType,
	type RelatedTitle,
	type SeasonInfo,
	type TitleCollection,
	type TitleInfo,
	type TitleVideo
} from '#lib/media.js';
import { parseTrailingSearchYear } from '#lib/search-query.js';

export type MediaFilter = 'all' | 'movie' | 'tv';

export type SearchHit = {
	id: number;
	mediaType: 'movie' | 'tv';
	title: string;
	originalTitle: string | null;
	year: string | null;
	overview: string;
	posterUrl: string | null;
	popularity: number;
	voteCount: number;
};

type TmdbFailure = 'missing-key' | 'not-found' | 'unavailable' | 'rate-limited';

export type TmdbResult<T> =
	| { ok: true; title: T }
	| { ok: false; reason: TmdbFailure; detail: string; retryAfterMs?: number };

type TmdbItem = {
	id?: number;
	media_type?: string;
	title?: string;
	name?: string;
	original_title?: string;
	original_name?: string;
	overview?: string;
	poster_path?: string | null;
	release_date?: string;
	first_air_date?: string;
	popularity?: number;
	vote_count?: number;
};

type TmdbGenre = { name?: string };

type TmdbSeason = {
	id?: number;
	season_number?: number;
	name?: string;
	episode_count?: number;
	air_date?: string | null;
	poster_path?: string | null;
};

type TmdbCast = {
	id?: number;
	name?: string;
	character?: string;
	profile_path?: string | null;
	order?: number;
};

type TmdbVideo = {
	key?: string;
	name?: string;
	site?: string;
	type?: string;
	official?: boolean;
	iso_639_1?: string | null;
};

type TmdbRelated = {
	id?: number;
	title?: string;
	name?: string;
	poster_path?: string | null;
	release_date?: string;
	first_air_date?: string;
};

type TmdbTranslation = {
	iso_639_1?: string;
	iso_3166_1?: string;
	data?: { title?: string; name?: string };
};

type TmdbTitle = {
	id?: number;
	title?: string;
	name?: string;
	original_title?: string;
	original_name?: string;
	overview?: string;
	poster_path?: string | null;
	backdrop_path?: string | null;
	release_date?: string;
	first_air_date?: string;
	runtime?: number | null;
	status?: string;
	episode_run_time?: number[];
	genres?: TmdbGenre[];
	number_of_seasons?: number;
	number_of_episodes?: number;
	seasons?: TmdbSeason[];
	belongs_to_collection?: { id?: number; name?: string } | null;
	credits?: { cast?: TmdbCast[] };
	videos?: { results?: TmdbVideo[] };
	recommendations?: { results?: TmdbRelated[] };
	similar?: { results?: TmdbRelated[] };
	translations?: { translations?: TmdbTranslation[] };
};

type TmdbCollection = {
	id?: number;
	name?: string;
	parts?: TmdbRelated[];
};

const posterBase = 'https://image.tmdb.org/t/p/w342';

export function mediaFilter(value: string | null): MediaFilter {
	return value === 'movie' || value === 'tv' ? value : 'all';
}

export function tmdbLanguage(metadataLanguage: string | null | undefined) {
	return metadataLanguage === 'en' ? 'en-US' : 'de-DE';
}

export function tmdbConfigured() {
	return TMDB_API_KEY.length > 0;
}

function toHit(item: TmdbItem, fallback: 'movie' | 'tv' | null): SearchHit | null {
	const kind = item.media_type === 'movie' || item.media_type === 'tv' ? item.media_type : fallback;
	if (kind !== 'movie' && kind !== 'tv') return null;
	const title = (kind === 'movie' ? item.title : item.name)?.trim();
	if (!title || typeof item.id !== 'number') return null;
	const date = kind === 'movie' ? item.release_date : item.first_air_date;
	const original = (kind === 'movie' ? item.original_title : item.original_name)?.trim() || null;
	return {
		id: item.id,
		mediaType: kind,
		title,
		originalTitle: original,
		year: yearFrom(date),
		overview: item.overview?.trim() ?? '',
		posterUrl: item.poster_path ? `${posterBase}${item.poster_path}` : null,
		popularity: typeof item.popularity === 'number' ? item.popularity : 0,
		voteCount: typeof item.vote_count === 'number' ? item.vote_count : 0
	};
}

function retryAfterMs(response: Response) {
	const header = response.headers.get('retry-after')?.trim();
	if (!header) return 60_000;
	const seconds = Number(header);
	if (Number.isFinite(seconds) && seconds >= 0) {
		return Math.min(Math.max(seconds, 1) * 1000, 15 * 60_000);
	}
	const date = Date.parse(header);
	if (!Number.isNaN(date)) return Math.min(Math.max(date - Date.now(), 1000), 15 * 60_000);
	return 60_000;
}

async function tmdbGet(
	path: string,
	params: Record<string, string>
): Promise<
	| { ok: true; body: unknown }
	| { ok: false; reason: TmdbFailure; detail: string; retryAfterMs?: number }
> {
	const apiKey = TMDB_API_KEY;
	if (!apiKey) return { ok: false, reason: 'missing-key', detail: 'TMDB ist nicht eingerichtet' };

	const url = new URL(`https://api.themoviedb.org/3/${path}`);
	for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
	const headers = new Headers();
	if (apiKey.startsWith('eyJ')) headers.set('Authorization', `Bearer ${apiKey}`);
	else url.searchParams.set('api_key', apiKey);

	try {
		const response = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
		if (response.status === 404) return { ok: false, reason: 'not-found', detail: 'HTTP 404' };
		if (response.status === 429) {
			const waitMs = retryAfterMs(response);
			const error = new Error(`TMDB antwortete mit 429`) as Error & { status: number };
			error.status = 429;
			logRequestFailure('tmdb', error, { timeoutMs: 10000, fallbackAction: 'Titel laden' });
			return { ok: false, reason: 'rate-limited', detail: 'HTTP 429', retryAfterMs: waitMs };
		}
		if (!response.ok) {
			const error = new Error(`TMDB antwortete mit ${response.status}`) as Error & {
				status: number;
			};
			error.status = response.status;
			logRequestFailure('tmdb', error, { timeoutMs: 10000, fallbackAction: 'Titel laden' });
			return { ok: false, reason: 'unavailable', detail: `HTTP ${response.status}` };
		}
		return { ok: true, body: await response.json() };
	} catch (error) {
		const normalized = normalizeRequestError(error, 10000);
		logRequestFailure('tmdb', normalized, { timeoutMs: 10000, fallbackAction: 'Titel laden' });
		return {
			ok: false,
			reason: 'unavailable',
			detail: shortRequestFailure(normalized, 10000)
		};
	}
}

export type SeasonEpisode = {
	tmdbId: number | null;
	episodeNumber: number;
	name: string;
	overview: string | null;
	airDate: string | null;
	runtimeMinutes: number | null;
	stillPath: string | null;
};

export async function getSeasonEpisodes(
	tvId: number,
	seasonNumber: number,
	language: string
): Promise<
	| {
			ok: true;
			seasonTmdbId: number | null;
			name: string | null;
			airDate: string | null;
			episodes: SeasonEpisode[];
	  }
	| { ok: false; reason: TmdbFailure; detail: string }
> {
	const response = await withLogContext({ tmdbId: tvId, mediaType: 'tv' }, () =>
		tmdbGet(`tv/${tvId}/season/${seasonNumber}`, { language })
	);
	if (!response.ok) return response;
	const body = response.body as {
		id?: number;
		name?: string;
		air_date?: string | null;
		episodes?: {
			id?: number;
			episode_number?: number;
			name?: string;
			overview?: string;
			air_date?: string | null;
			runtime?: number | null;
			still_path?: string | null;
		}[];
	};
	const episodes = (body.episodes ?? [])
		.flatMap((episode) => {
			if (typeof episode.episode_number !== 'number' || !Number.isInteger(episode.episode_number)) {
				return [];
			}
			if (episode.episode_number < 0) return [];
			const name = episode.name?.trim() || `Folge ${episode.episode_number}`;
			return [
				{
					tmdbId: typeof episode.id === 'number' && episode.id > 0 ? episode.id : null,
					episodeNumber: episode.episode_number,
					name,
					overview: episode.overview?.trim() || null,
					airDate: episode.air_date?.trim() || null,
					runtimeMinutes:
						typeof episode.runtime === 'number' && episode.runtime > 0
							? Math.round(episode.runtime)
							: null,
					stillPath: episode.still_path ?? null
				}
			];
		})
		.sort((a, b) => a.episodeNumber - b.episodeNumber);
	return {
		ok: true,
		seasonTmdbId: typeof body.id === 'number' && body.id > 0 ? body.id : null,
		name: textOrNull(body.name),
		airDate: body.air_date?.trim() || null,
		episodes
	};
}

export async function findTmdbIdByTvdb(tvdbId: number) {
	const response = await tmdbGet(`find/${tvdbId}`, { external_source: 'tvdb_id' });
	if (!response.ok) return null;
	const body = response.body as { tv_results?: { id?: number }[] };
	const id = body.tv_results?.[0]?.id;
	return typeof id === 'number' && id > 0 ? id : null;
}

export async function getTvExternalIds(tmdbId: number) {
	const response = await tmdbGet(`tv/${tmdbId}/external_ids`, {});
	if (!response.ok) return null;
	const body = response.body as { tvdb_id?: number | null };
	return typeof body.tvdb_id === 'number' && body.tvdb_id > 0 ? body.tvdb_id : null;
}

export async function titleRecommendations(
	mediaType: MediaType,
	tmdbId: number,
	language: string
): Promise<SearchHit[]> {
	const path =
		mediaType === 'movie' ? `movie/${tmdbId}/recommendations` : `tv/${tmdbId}/recommendations`;
	const response = await tmdbGet(path, { language });
	if (!response.ok) return [];
	const payload = response.body as { results?: TmdbItem[] };
	return (payload.results ?? [])
		.map((item) => toHit(item, mediaType))
		.filter((item): item is SearchHit => item !== null);
}

export async function weeklyTrending(
	language: string
): Promise<{ results: SearchHit[] } | { error: 'missing-key' | 'unavailable' }> {
	const response = await tmdbGet('trending/all/week', { language });
	if (!response.ok)
		return { error: response.reason === 'missing-key' ? 'missing-key' : 'unavailable' };
	const payload = response.body as { results?: TmdbItem[] };
	const results = (payload.results ?? [])
		.map((item) => toHit(item, null))
		.filter((item): item is SearchHit => item !== null)
		.slice(0, 16);
	return { results };
}

export async function searchTmdb(
	query: string,
	type: MediaFilter,
	language: string,
	year?: string | null
): Promise<{ results: SearchHit[] } | { error: string }> {
	if (type === 'all' && year) {
		const [movies, shows] = await Promise.all([
			searchTmdb(query, 'movie', language, year),
			searchTmdb(query, 'tv', language, year)
		]);
		if ('error' in movies) return movies;
		if ('error' in shows) return shows;
		return {
			results: [...movies.results, ...shows.results].sort(
				(a, b) => b.popularity - a.popularity || b.voteCount - a.voteCount
			)
		};
	}

	const endpoint = type === 'all' ? 'search/multi' : `search/${type}`;
	const params: Record<string, string> = { query, language, include_adult: 'false' };
	if (year && type === 'movie') params.primary_release_year = year;
	if (year && type === 'tv') params.first_air_date_year = year;
	const response = await tmdbGet(endpoint, params);
	if (!response.ok) {
		if (response.reason === 'missing-key') return { error: 'missing-key' };
		return { error: 'Die Suche ist gerade nicht erreichbar.' };
	}

	const payload = response.body as { results?: TmdbItem[] };
	const fallback = type === 'all' ? null : type;
	const results = (payload.results ?? [])
		.map((item) => toHit(item, fallback))
		.filter((item): item is SearchHit => item !== null);
	return { results };
}

export async function searchTmdbQuery(
	query: string,
	type: MediaFilter,
	language: string
): Promise<{ results: SearchHit[] } | { error: string }> {
	const parsed = parseTrailingSearchYear(query);
	if (!parsed) return searchTmdb(query, type, language);

	const byYear = await searchTmdb(parsed.title, type, language, parsed.year);
	if ('error' in byYear || byYear.results.length > 0) return byYear;

	const byTitle = await searchTmdb(parsed.title, type, language);
	if ('error' in byTitle || byTitle.results.length > 0) return byTitle;

	return searchTmdb(query, type, language);
}

function textOrNull(value: string | undefined) {
	const text = value?.trim();
	return text ? text : null;
}

function languageCode(language: string) {
	return language.trim().slice(0, 2).toLowerCase();
}

function translationTitle(
	translations: TmdbTranslation[] | undefined,
	mediaType: MediaType,
	iso639: string
) {
	const matches = (translations ?? []).filter((entry) => entry.iso_639_1 === iso639);
	const ranked =
		iso639 === 'en'
			? [...matches].sort((a, b) => Number(b.iso_3166_1 === 'US') - Number(a.iso_3166_1 === 'US'))
			: matches;
	for (const entry of ranked) {
		const title = textOrNull(mediaType === 'movie' ? entry.data?.title : entry.data?.name);
		if (title) return title;
	}
	return null;
}

/** Prefer the configured language, then English, then TMDB's localized/original title. */
export function preferredTmdbTitle(input: {
	mediaType: MediaType;
	language: string;
	localized: string | null;
	original: string | null;
	translations?: TmdbTranslation[];
}) {
	const requested = languageCode(input.language);
	const fromRequested = translationTitle(input.translations, input.mediaType, requested);
	if (fromRequested) return fromRequested;
	if (input.localized && input.original && input.localized !== input.original) {
		return input.localized;
	}
	if (requested !== 'en') {
		const english = translationTitle(input.translations, input.mediaType, 'en');
		if (english) return english;
	}
	return input.localized ?? input.original;
}

function positiveMinutes(value: number | null | undefined) {
	return typeof value === 'number' && Number.isFinite(value) && value > 0
		? Math.round(value)
		: null;
}

function genreNames(genres: TmdbGenre[] | undefined) {
	return [...new Set((genres ?? []).map((genre) => genre.name?.trim() ?? '').filter(Boolean))];
}

function seasonsFrom(seasons: TmdbSeason[] | undefined): SeasonInfo[] {
	return (seasons ?? [])
		.flatMap((season) => {
			if (typeof season.season_number !== 'number' || !Number.isInteger(season.season_number))
				return [];
			if (season.season_number < 0) return [];
			return [
				{
					seasonNumber: season.season_number,
					name: textOrNull(season.name),
					episodeCount:
						typeof season.episode_count === 'number' && season.episode_count > 0
							? Math.round(season.episode_count)
							: 0,
					year: yearFrom(season.air_date),
					posterPath: season.poster_path ?? null
				}
			];
		})
		.sort((a, b) => a.seasonNumber - b.seasonNumber);
}

function countOrNull(value: number | undefined) {
	return typeof value === 'number' && Number.isFinite(value) && value > 0
		? Math.round(value)
		: null;
}

function castFrom(cast: TmdbCast[] | undefined): CastMember[] {
	return (cast ?? [])
		.flatMap((member) => {
			const name = textOrNull(member.name);
			if (!name || typeof member.id !== 'number') return [];
			return [
				{
					id: member.id,
					name,
					character: textOrNull(member.character),
					profilePath: member.profile_path ?? null,
					order: typeof member.order === 'number' ? member.order : Number.MAX_SAFE_INTEGER
				}
			];
		})
		.sort((a, b) => a.order - b.order)
		.slice(0, 16)
		.map((member) => ({
			id: member.id,
			name: member.name,
			character: member.character,
			profilePath: member.profilePath
		}));
}

function videoLanguage(language: string) {
	return language.startsWith('de') ? 'de' : 'en';
}

function videosFrom(videos: TmdbVideo[] | undefined, language: string): TitleVideo[] {
	const preferred = videoLanguage(language);
	return (videos ?? [])
		.flatMap((video) => {
			const key = video.key?.trim() ?? '';
			const name = textOrNull(video.name);
			if (video.site !== 'YouTube' || !/^[A-Za-z0-9_-]{6,20}$/.test(key) || !name) return [];
			const typeRank = video.type === 'Trailer' ? 0 : video.type === 'Teaser' ? 1 : 2;
			const officialRank = video.official ? 0 : 1;
			const lang = video.iso_639_1 ?? '';
			const langRank = lang === preferred ? 0 : lang === 'en' ? 1 : 2;
			return [{ key, name, type: video.type?.trim() || 'Video', typeRank, officialRank, langRank }];
		})
		.sort(
			(a, b) =>
				a.typeRank - b.typeRank || a.officialRank - b.officialRank || a.langRank - b.langRank
		)
		.slice(0, 6)
		.map((video) => ({
			key: video.key,
			name: video.name,
			type: video.type
		}));
}

function relatedFrom(
	items: TmdbRelated[] | undefined,
	mediaType: MediaType,
	currentId: number,
	seen: Set<number>
) {
	const related: RelatedTitle[] = [];
	for (const item of items ?? []) {
		if (typeof item.id !== 'number' || item.id === currentId || seen.has(item.id)) continue;
		const title = textOrNull(mediaType === 'movie' ? item.title : item.name);
		if (!title) continue;
		seen.add(item.id);
		const date = mediaType === 'movie' ? item.release_date : item.first_air_date;
		related.push({
			tmdbId: item.id,
			mediaType,
			title,
			year: yearFrom(date),
			posterPath: item.poster_path ?? null
		});
	}
	return related;
}

function similarFrom(body: TmdbTitle, mediaType: MediaType, currentId: number): RelatedTitle[] {
	const seen = new Set<number>();
	const recommended = relatedFrom(body.recommendations?.results, mediaType, currentId, seen);
	const similar =
		recommended.length > 0
			? recommended
			: relatedFrom(body.similar?.results, mediaType, currentId, seen);
	return similar.slice(0, 16);
}

async function collectionFrom(
	collectionId: number,
	language: string
): Promise<TitleCollection | null> {
	const response = await tmdbGet(`collection/${collectionId}`, { language });
	if (!response.ok) return null;
	const body = response.body as TmdbCollection;
	const name = textOrNull(body.name);
	if (!name || typeof body.id !== 'number') return null;
	const parts = (body.parts ?? [])
		.flatMap((part) => {
			const title = textOrNull(part.title);
			if (!title || typeof part.id !== 'number') return [];
			return [
				{
					tmdbId: part.id,
					mediaType: 'movie' as const,
					title,
					year: yearFrom(part.release_date),
					posterPath: part.poster_path ?? null,
					releaseDate: part.release_date ?? ''
				}
			];
		})
		.sort((a, b) => {
			if (!a.releaseDate && !b.releaseDate) return 0;
			if (!a.releaseDate) return 1;
			if (!b.releaseDate) return -1;
			return a.releaseDate.localeCompare(b.releaseDate);
		})
		.map((part) => ({
			tmdbId: part.tmdbId,
			mediaType: part.mediaType,
			title: part.title,
			year: part.year,
			posterPath: part.posterPath
		}));
	return { id: body.id, name, parts };
}

export async function getTitle(
	mediaType: MediaType,
	tmdbId: number,
	language: string,
	extras = false
): Promise<TmdbResult<TitleInfo>> {
	return withLogContext({ tmdbId, mediaType }, () =>
		loadTitle(mediaType, tmdbId, language, extras)
	);
}

async function englishTitleFallback(
	path: string,
	mediaType: MediaType
): Promise<{
	title: string | null;
	retryAfterMs?: number;
	reason?: TmdbFailure;
	detail?: string;
}> {
	const response = await tmdbGet(path, { language: 'en-US' });
	if (!response.ok) {
		return {
			title: null,
			reason: response.reason,
			detail: response.detail,
			retryAfterMs: response.retryAfterMs
		};
	}
	const body = response.body as TmdbTitle;
	return { title: textOrNull(mediaType === 'movie' ? body.title : body.name) };
}

async function loadTitle(
	mediaType: MediaType,
	tmdbId: number,
	language: string,
	extras: boolean
): Promise<TmdbResult<TitleInfo>> {
	const path = mediaType === 'movie' ? `movie/${tmdbId}` : `tv/${tmdbId}`;
	const params: Record<string, string> = {
		language,
		append_to_response: extras
			? 'credits,videos,recommendations,similar,translations'
			: 'translations'
	};
	if (extras) {
		params.include_video_language = language.startsWith('de') ? 'de,en,null' : 'en,null';
	}
	const response = await tmdbGet(path, params);
	if (!response.ok) return response;

	const body = response.body as TmdbTitle;
	const localized = textOrNull(mediaType === 'movie' ? body.title : body.name);
	const original = textOrNull(mediaType === 'movie' ? body.original_title : body.original_name);
	let title = preferredTmdbTitle({
		mediaType,
		language,
		localized,
		original,
		translations: body.translations?.translations
	});
	if (
		title &&
		original &&
		title === original &&
		languageCode(language) !== 'en' &&
		!translationTitle(body.translations?.translations, mediaType, 'en')
	) {
		const english = await englishTitleFallback(path, mediaType);
		if (english.reason === 'rate-limited') {
			return {
				ok: false,
				reason: 'rate-limited',
				detail: english.detail ?? 'HTTP 429',
				retryAfterMs: english.retryAfterMs
			};
		}
		if (english.title) title = english.title;
	}
	if (!title) return { ok: false, reason: 'not-found', detail: 'HTTP 404' };

	const releaseDate = textOrNull(mediaType === 'movie' ? body.release_date : body.first_air_date);
	const runtime =
		mediaType === 'movie'
			? positiveMinutes(body.runtime)
			: positiveMinutes(body.episode_run_time?.find((minutes) => minutes > 0));

	const collectionId = body.belongs_to_collection?.id;
	const collection =
		extras && mediaType === 'movie' && typeof collectionId === 'number'
			? await collectionFrom(collectionId, language)
			: null;

	return {
		ok: true,
		title: {
			mediaType,
			tmdbId,
			title,
			originalTitle: original,
			overview: textOrNull(body.overview),
			releaseDate,
			year: yearFrom(releaseDate),
			runtimeMinutes: runtime,
			tmdbStatus: textOrNull(body.status),
			posterPath: body.poster_path ?? null,
			backdropPath: body.backdrop_path ?? null,
			genres: genreNames(body.genres),
			seasonCount: mediaType === 'tv' ? countOrNull(body.number_of_seasons) : null,
			episodeCount: mediaType === 'tv' ? countOrNull(body.number_of_episodes) : null,
			seasons: mediaType === 'tv' ? seasonsFrom(body.seasons) : [],
			cast: extras ? castFrom(body.credits?.cast) : [],
			videos: extras ? videosFrom(body.videos?.results, language) : [],
			collection,
			similar: extras ? similarFrom(body, mediaType, tmdbId) : []
		}
	};
}
