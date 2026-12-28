import { mediaTypeFor, type MediaType, type TitleKind, type WatchStatus } from '#lib/media.js';

export type HomeSeedTitle = {
	mediaType: MediaType;
	tmdbId: number;
	title: string;
};

export type HomeSeedSource = {
	kind: TitleKind;
	tmdbId: number;
	title: string;
};

export function cardKey(mediaType: MediaType, tmdbId: number) {
	return `${mediaType}-${tmdbId}`;
}

export function recentlyAddedPlanned<T extends { status: WatchStatus | string; addedAt: string }>(
	rows: T[],
	limit = 8
) {
	return rows
		.filter((row) => row.status === 'planned')
		.sort((left, right) => right.addedAt.localeCompare(left.addedAt))
		.slice(0, limit);
}

export function pickRecommendationSeeds(
	rows: HomeSeedSource[],
	options?: { exclude?: HomeSeedTitle[]; limitPerKind?: number }
) {
	const limitPerKind = options?.limitPerKind ?? 2;
	const movies: HomeSeedTitle[] = [];
	const shows: HomeSeedTitle[] = [];
	const seen = new Set(
		(options?.exclude ?? []).map((seed) => cardKey(seed.mediaType, seed.tmdbId))
	);

	for (const row of rows) {
		const mediaType = mediaTypeFor(row.kind);
		const bucket = mediaType === 'movie' ? movies : shows;
		if (bucket.length === limitPerKind) continue;
		const key = cardKey(mediaType, row.tmdbId);
		if (seen.has(key)) continue;
		seen.add(key);
		bucket.push({ mediaType, tmdbId: row.tmdbId, title: row.title });
	}

	const seeds: HomeSeedTitle[] = [];
	for (let index = 0; index < limitPerKind; index += 1) {
		if (movies[index]) seeds.push(movies[index]);
		if (shows[index]) seeds.push(shows[index]);
	}
	return seeds;
}
