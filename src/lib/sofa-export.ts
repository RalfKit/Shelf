import { normalizeHistoryWatchedAt, type MediaType, type WatchStatus } from './media.js';

export const sofaExportVersion = 1;

export const sofaVersionError =
	'Dieser Import ist für Sofa-Export Version 1 gebaut. Andere Versionen können ein anderes Format haben.';

export type SofaLibraryStatus = 'completed' | 'in_progress' | 'watchlist';

export type SofaLibraryItem = {
	tmdbId: number;
	title: string;
	year?: number;
	type: MediaType;
	status: SofaLibraryStatus;
	addedAt: string;
};

export type SofaMovieWatch = {
	tmdbId: number;
	title: string;
	year: number;
	watchedAt: string;
};

export type SofaEpisodeWatch = {
	showTmdbId: number;
	showTitle: string;
	showYear: number;
	seasonNumber: number;
	episodeNumber: number;
	episodeName: string;
	watchedAt: string;
};

export type SofaRating = {
	tmdbId: number;
	title: string;
	year: number;
	type: MediaType;
	rating: number;
	ratedAt: string;
};

export type SofaExport = {
	version: 1;
	exportedAt: string;
	user: { name: string; email: string };
	library: SofaLibraryItem[];
	movieWatches: SofaMovieWatch[];
	episodeWatches: SofaEpisodeWatch[];
	ratings: SofaRating[];
};

export type SofaParseResult = { ok: true; data: SofaExport } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function positiveInt(value: unknown) {
	return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

function nonNegativeInt(value: unknown) {
	return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function text(value: unknown) {
	return typeof value === 'string' ? value.trim() : '';
}

function mediaType(value: unknown): MediaType | null {
	return value === 'movie' || value === 'tv' ? value : null;
}

function libraryStatus(value: unknown): SofaLibraryStatus | null {
	return value === 'completed' || value === 'in_progress' || value === 'watchlist' ? value : null;
}

export function sofaStarsToShelfScore(rating: unknown) {
	if (typeof rating !== 'number' || !Number.isInteger(rating) || rating <= 0) return null;
	if (rating > 5) return null;
	return rating * 2;
}

export function sofaLibraryWatchStatus(status: SofaLibraryStatus): WatchStatus {
	if (status === 'completed') return 'watched';
	if (status === 'in_progress') return 'watching';
	return 'planned';
}

const statusRank: Record<WatchStatus, number> = {
	planned: 0,
	watching: 1,
	paused: 1,
	dropped: 1,
	watched: 2
};

export function shouldUpgradeLibraryStatus(
	existing: WatchStatus | null,
	incoming: WatchStatus,
	manualStatus: string | null
) {
	if (manualStatus === 'paused' || manualStatus === 'dropped') return false;
	if (!existing) return true;
	return statusRank[incoming] > statusRank[existing];
}

function parseLibrary(value: unknown): SofaLibraryItem[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => {
		if (!isRecord(item)) return [];
		const tmdbId = positiveInt(item.tmdbId);
		const type = mediaType(item.type);
		const status = libraryStatus(item.status);
		if (!tmdbId || !type || !status) return [];
		return [
			{
				tmdbId,
				title: text(item.title),
				year: typeof item.year === 'number' && Number.isInteger(item.year) ? item.year : undefined,
				type,
				status,
				addedAt: text(item.addedAt)
			}
		];
	});
}

function parseMovieWatches(value: unknown): SofaMovieWatch[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => {
		if (!isRecord(item)) return [];
		const tmdbId = positiveInt(item.tmdbId);
		if (!tmdbId) return [];
		return [
			{
				tmdbId,
				title: text(item.title),
				year: typeof item.year === 'number' && Number.isInteger(item.year) ? item.year : 0,
				watchedAt: text(item.watchedAt)
			}
		];
	});
}

function parseEpisodeWatches(value: unknown): SofaEpisodeWatch[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => {
		if (!isRecord(item)) return [];
		const showTmdbId = positiveInt(item.showTmdbId);
		const seasonNumber = nonNegativeInt(item.seasonNumber);
		const episodeNumber = nonNegativeInt(item.episodeNumber);
		if (!showTmdbId || seasonNumber === null || episodeNumber === null) return [];
		return [
			{
				showTmdbId,
				showTitle: text(item.showTitle),
				showYear:
					typeof item.showYear === 'number' && Number.isInteger(item.showYear) ? item.showYear : 0,
				seasonNumber,
				episodeNumber,
				episodeName: text(item.episodeName),
				watchedAt: text(item.watchedAt)
			}
		];
	});
}

function parseRatings(value: unknown): SofaRating[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => {
		if (!isRecord(item)) return [];
		const tmdbId = positiveInt(item.tmdbId);
		const type = mediaType(item.type);
		const rating = typeof item.rating === 'number' ? item.rating : Number.NaN;
		if (!tmdbId || !type || !Number.isInteger(rating)) return [];
		return [
			{
				tmdbId,
				title: text(item.title),
				year: typeof item.year === 'number' && Number.isInteger(item.year) ? item.year : 0,
				type,
				rating,
				ratedAt: text(item.ratedAt)
			}
		];
	});
}

export function parseSofaExport(raw: unknown): SofaParseResult {
	let value = raw;
	if (typeof raw === 'string') {
		try {
			value = JSON.parse(raw) as unknown;
		} catch {
			return { ok: false, error: 'Die Sofa-Datei ist kein gültiges JSON.' };
		}
	}
	if (!isRecord(value)) {
		return { ok: false, error: 'Die Sofa-Datei hat ein ungültiges Format.' };
	}
	if (value.version !== sofaExportVersion) {
		return { ok: false, error: sofaVersionError };
	}

	const user = isRecord(value.user)
		? { name: text(value.user.name), email: text(value.user.email) }
		: { name: '', email: '' };

	return {
		ok: true,
		data: {
			version: 1,
			exportedAt: text(value.exportedAt),
			user,
			library: parseLibrary(value.library),
			movieWatches: parseMovieWatches(value.movieWatches),
			episodeWatches: parseEpisodeWatches(value.episodeWatches),
			ratings: parseRatings(value.ratings)
		}
	};
}

export function sofaWatchedAt(value: string) {
	return normalizeHistoryWatchedAt(value);
}
