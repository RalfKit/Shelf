import { TMDB_API_KEY } from '$app/env/private';
import { yearFrom, type MediaType, type SeasonInfo, type TitleInfo } from '#lib/media.js';

export type MediaFilter = 'all' | 'movie' | 'tv';

export type SearchHit = {
	id: number;
	mediaType: 'movie' | 'tv';
	title: string;
	year: string | null;
	overview: string;
	posterUrl: string | null;
};

type TmdbFailure = 'missing-key' | 'not-found' | 'unavailable';

type TmdbItem = {
	id?: number;
	media_type?: string;
	title?: string;
	name?: string;
	overview?: string;
	poster_path?: string | null;
	release_date?: string;
	first_air_date?: string;
};

type TmdbGenre = { name?: string };

type TmdbSeason = {
	season_number?: number;
	name?: string;
	episode_count?: number;
	air_date?: string | null;
	poster_path?: string | null;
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
	episode_run_time?: number[];
	genres?: TmdbGenre[];
	number_of_seasons?: number;
	number_of_episodes?: number;
	seasons?: TmdbSeason[];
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
	return {
		id: item.id,
		mediaType: kind,
		title,
		year: yearFrom(date),
		overview: item.overview?.trim() ?? '',
		posterUrl: item.poster_path ? `${posterBase}${item.poster_path}` : null
	};
}

async function tmdbGet(
	path: string,
	params: Record<string, string>
): Promise<{ ok: true; body: unknown } | { ok: false; reason: TmdbFailure }> {
	const apiKey = TMDB_API_KEY;
	if (!apiKey) return { ok: false, reason: 'missing-key' };

	const url = new URL(`https://api.themoviedb.org/3/${path}`);
	for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
	const headers = new Headers();
	if (apiKey.startsWith('eyJ')) headers.set('Authorization', `Bearer ${apiKey}`);
	else url.searchParams.set('api_key', apiKey);

	try {
		const response = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
		if (response.status === 404) return { ok: false, reason: 'not-found' };
		if (!response.ok) return { ok: false, reason: 'unavailable' };
		return { ok: true, body: await response.json() };
	} catch {
		return { ok: false, reason: 'unavailable' };
	}
}

export async function searchTmdb(
	query: string,
	type: MediaFilter,
	language: string
): Promise<{ results: SearchHit[] } | { error: string }> {
	const endpoint = type === 'all' ? 'search/multi' : `search/${type}`;
	const response = await tmdbGet(endpoint, { query, language, include_adult: 'false' });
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

function textOrNull(value: string | undefined) {
	const text = value?.trim();
	return text ? text : null;
}

function positiveMinutes(value: number | null | undefined) {
	return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

function genreNames(genres: TmdbGenre[] | undefined) {
	return [...new Set((genres ?? []).map((genre) => genre.name?.trim() ?? '').filter(Boolean))];
}

function seasonsFrom(seasons: TmdbSeason[] | undefined): SeasonInfo[] {
	return (seasons ?? [])
		.flatMap((season) => {
			if (typeof season.season_number !== 'number' || !Number.isInteger(season.season_number)) return [];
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
	return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

export async function getTitle(
	mediaType: MediaType,
	tmdbId: number,
	language: string
): Promise<{ ok: true; title: TitleInfo } | { ok: false; reason: TmdbFailure }> {
	const path = mediaType === 'movie' ? `movie/${tmdbId}` : `tv/${tmdbId}`;
	const response = await tmdbGet(path, { language });
	if (!response.ok) return response;

	const body = response.body as TmdbTitle;
	const title = textOrNull(mediaType === 'movie' ? body.title : body.name);
	if (!title) return { ok: false, reason: 'not-found' };

	const releaseDate = textOrNull(mediaType === 'movie' ? body.release_date : body.first_air_date);
	const original = textOrNull(mediaType === 'movie' ? body.original_title : body.original_name);
	const runtime =
		mediaType === 'movie'
			? positiveMinutes(body.runtime)
			: positiveMinutes(body.episode_run_time?.find((minutes) => minutes > 0));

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
			posterPath: body.poster_path ?? null,
			backdropPath: body.backdrop_path ?? null,
			genres: genreNames(body.genres),
			seasonCount: mediaType === 'tv' ? countOrNull(body.number_of_seasons) : null,
			episodeCount: mediaType === 'tv' ? countOrNull(body.number_of_episodes) : null,
			seasons: mediaType === 'tv' ? seasonsFrom(body.seasons) : []
		}
	};
}
