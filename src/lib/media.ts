export const watchStatuses = ['planned', 'watching', 'watched', 'paused', 'dropped'] as const;
export type WatchStatus = (typeof watchStatuses)[number];
export type ManualStatus = 'paused' | 'dropped';
export type MediaType = 'movie' | 'tv';
export type TitleKind = 'movie' | 'series';

export const watchStatusLabels: Record<WatchStatus, string> = {
	planned: 'Möchte ich sehen',
	watching: 'Schaue ich',
	watched: 'Gesehen',
	paused: 'Pausiert',
	dropped: 'Abgebrochen'
};

export const dateModes = ['now', 'custom', 'release', 'unknown', 'between'] as const;
export type DateMode = (typeof dateModes)[number];

export type DateChoice = {
	mode: DateMode;
	customAt?: string;
	beforeId?: number;
	afterId?: number;
};

export function isDateMode(value: string): value is DateMode {
	return (dateModes as readonly string[]).includes(value);
}

export function isManualStatus(value: string): value is ManualStatus {
	return value === 'paused' || value === 'dropped';
}

export const ratingScores = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export type SeasonInfo = {
	seasonNumber: number;
	name: string | null;
	episodeCount: number;
	airedEpisodeCount?: number;
	year: string | null;
	posterPath: string | null;
};

export function calendarDate(now = new Date()) {
	const year = now.getFullYear();
	const month = String(now.getMonth() + 1).padStart(2, '0');
	const day = String(now.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

/** Episodes without a valid air date count as not aired. */
export function episodeHasAired(airDate: string | null | undefined, now = new Date()) {
	if (!airDate) return false;
	const date = airDate.slice(0, 10);
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
	return date <= calendarDate(now);
}

export type CastMember = {
	id: number;
	name: string;
	character: string | null;
	profilePath: string | null;
};

export type TitleVideo = {
	key: string;
	name: string;
	type: string;
};

export type RelatedTitle = {
	tmdbId: number;
	mediaType: MediaType;
	title: string;
	year: string | null;
	posterPath: string | null;
};

export type TitleCollection = {
	id: number;
	name: string;
	parts: RelatedTitle[];
};

export type TitleInfo = {
	mediaType: MediaType;
	tmdbId: number;
	title: string;
	originalTitle: string | null;
	overview: string | null;
	releaseDate: string | null;
	year: string | null;
	runtimeMinutes: number | null;
	tmdbStatus: string | null;
	posterPath: string | null;
	backdropPath: string | null;
	genres: string[];
	seasonCount: number | null;
	episodeCount: number | null;
	seasons: SeasonInfo[];
	cast: CastMember[];
	videos: TitleVideo[];
	collection: TitleCollection | null;
	similar: RelatedTitle[];
};

export function isWatchStatus(value: string): value is WatchStatus {
	return (watchStatuses as readonly string[]).includes(value);
}

export function isMediaType(value: string): value is MediaType {
	return value === 'movie' || value === 'tv';
}

/** TMDB uses `tv`. The `titles.kind` column stores the same shows as `series`. */
export function kindFor(mediaType: MediaType): TitleKind {
	return mediaType === 'tv' ? 'series' : 'movie';
}

export function mediaTypeFor(kind: TitleKind): MediaType {
	return kind === 'series' ? 'tv' : 'movie';
}

export function mediaLabel(mediaType: MediaType) {
	return mediaType === 'movie' ? 'Film' : 'Serie';
}

const tmdbStatusLabels: Record<string, string> = {
	'Returning Series': 'laufend',
	Ended: 'abgeschlossen',
	Canceled: 'abgesetzt',
	Cancelled: 'abgesetzt',
	'In Production': 'in Produktion',
	Planned: 'geplant',
	Released: 'veröffentlicht',
	Rumored: 'Gerücht',
	'Post Production': 'Postproduktion',
	Pilot: 'Pilot'
};

export function tmdbStatusLabel(status: string | null | undefined) {
	const value = status?.trim();
	if (!value) return null;
	return tmdbStatusLabels[value] ?? value;
}

export function normalizeHistoryWatchedAt(value: string | null | undefined) {
	if (!value) return null;
	const trimmed = value.trim();
	if (!trimmed) return null;
	const numeric = /^[0-9]+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
	const time = Number.isFinite(numeric)
		? numeric < 1e12
			? numeric * 1000
			: numeric
		: new Date(trimmed).getTime();
	if (Number.isNaN(time) || time <= Date.parse('1970-01-02T00:00:00Z')) return null;
	return trimmed;
}

export const historySources = ['jellyfin', 'sofa', 'netflix', 'trakt', 'manual', 'import'] as const;
export type HistorySource = (typeof historySources)[number];

export function isHistorySource(value: string): value is HistorySource {
	return (historySources as readonly string[]).includes(value);
}

export function historySourceLabel(source: string) {
	if (source === 'jellyfin') return 'Jellyfin';
	if (source === 'trakt') return 'Trakt';
	if (source === 'sofa') return 'Sofa';
	if (source === 'netflix') return 'Netflix';
	if (source === 'import') return 'Import';
	if (source === 'manual') return 'Manuell';
	const trimmed = source.trim();
	return trimmed || 'Manuell';
}

export function historySourceBadgeClass(source: string) {
	if (source === 'netflix') return 'badge badge-sm history-source-badge history-source-netflix';
	if (source === 'jellyfin') return 'badge badge-sm history-source-badge history-source-jellyfin';
	if (source === 'sofa') return 'badge badge-sm history-source-badge history-source-sofa';
	if (source === 'trakt') return 'badge badge-sm history-source-badge history-source-trakt';
	return 'badge badge-ghost badge-sm';
}

export function yearFrom(date: string | null | undefined) {
	if (!date || date.length < 4) return null;
	const year = date.slice(0, 4);
	return /^\d{4}$/.test(year) ? year : null;
}

export function positiveId(value: unknown) {
	const text = String(value ?? '');
	if (!/^[1-9]\d{0,9}$/.test(text)) return null;
	const id = Number(text);
	return Number.isSafeInteger(id) ? id : null;
}

const imageBase = 'https://image.tmdb.org/t/p';

export function tmdbImage(
	path: string | null | undefined,
	size: 'w92' | 'w154' | 'w185' | 'w300' | 'w342' | 'w500' | 'w780'
) {
	if (!path) return null;
	return `${imageBase}/${size}${path}`;
}

export const posterGridSizes =
	'(max-width: 639px) 46vw, (max-width: 767px) 31vw, (max-width: 1023px) 23vw, (max-width: 1279px) 18vw, (max-width: 1535px) 15vw, 11vw';

export function tmdbSrcset(
	path: string | null | undefined,
	sizes: Array<'w92' | 'w154' | 'w185' | 'w342' | 'w500'>
) {
	if (!path) return null;
	return sizes.map((size) => `${imageBase}/${size}${path} ${size.slice(1)}w`).join(', ');
}
