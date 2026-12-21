import { TMDB_API_KEY } from '$app/env/private';

export type MediaFilter = 'all' | 'movie' | 'tv';

export type SearchHit = {
	id: number;
	mediaType: 'movie' | 'tv';
	title: string;
	year: string | null;
	overview: string;
	posterUrl: string | null;
};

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

const posterBase = 'https://image.tmdb.org/t/p/w342';

export function mediaFilter(value: string | null): MediaFilter {
	return value === 'movie' || value === 'tv' ? value : 'all';
}

export function tmdbLanguage(metadataLanguage: string | null | undefined) {
	return metadataLanguage === 'en' ? 'en-US' : 'de-DE';
}

function yearFrom(date: string | undefined) {
	if (!date || date.length < 4) return null;
	const year = date.slice(0, 4);
	return /^\d{4}$/.test(year) ? year : null;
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

export function tmdbConfigured() {
	return TMDB_API_KEY.length > 0;
}

export async function searchTmdb(
	query: string,
	type: MediaFilter,
	language: string
): Promise<{ results: SearchHit[] } | { error: string }> {
	const apiKey = TMDB_API_KEY;
	if (!apiKey) return { error: 'missing-key' };

	const endpoint = type === 'all' ? 'multi' : type;
	const url = new URL(`https://api.themoviedb.org/3/search/${endpoint}`);
	url.searchParams.set('query', query);
	url.searchParams.set('language', language);
	url.searchParams.set('include_adult', 'false');
	const headers = new Headers();
	if (apiKey.startsWith('eyJ')) headers.set('Authorization', `Bearer ${apiKey}`);
	else url.searchParams.set('api_key', apiKey);

	try {
		const response = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
		if (!response.ok) return { error: 'Die Suche ist gerade nicht erreichbar.' };
		const payload = (await response.json()) as { results?: TmdbItem[] };
		const fallback = type === 'all' ? null : type;
		const results = (payload.results ?? [])
			.map((item) => toHit(item, fallback))
			.filter((item): item is SearchHit => item !== null);
		return { results };
	} catch {
		return { error: 'Die Suche ist gerade nicht erreichbar.' };
	}
}
