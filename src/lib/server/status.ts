import {
	episodeHasAired,
	type ManualStatus,
	type TitleKind,
	type WatchStatus
} from '#lib/media.js';

export type CachedEpisodeAirDate = {
	seasonNumber: number;
	episodeNumber: number;
	airDate: string | null;
};

export type WatchHistoryProgressRow = {
	seasonNumber: number | null;
	episodeNumber: number | null;
	watchedAt: string | null;
};

export function countWatchProgress(rows: WatchHistoryProgressRow[]) {
	let movieWatchCount = 0;
	let latestDatedWatchedAt: string | null = null;
	const seen = new Set<string>();

	for (const row of rows) {
		if (row.seasonNumber === null && row.episodeNumber === null) {
			movieWatchCount += 1;
		} else if (row.seasonNumber !== null && row.seasonNumber >= 1 && row.episodeNumber !== null) {
			seen.add(`${row.seasonNumber}-${row.episodeNumber}`);
		}
		if (row.watchedAt && (!latestDatedWatchedAt || row.watchedAt > latestDatedWatchedAt)) {
			latestDatedWatchedAt = row.watchedAt;
		}
	}

	return {
		movieWatchCount,
		distinctRegularEpisodes: seen.size,
		latestDatedWatchedAt
	};
}

export function airedWatchProgress(
	rows: WatchHistoryProgressRow[],
	cached: CachedEpisodeAirDate[] | undefined,
	fallbackEpisodeCount: number | null,
	now = new Date()
) {
	const progress = countWatchProgress(rows);
	if (!cached || cached.length === 0) {
		return { ...progress, episodeCount: fallbackEpisodeCount };
	}

	const aired = new Set<string>();
	for (const episode of cached) {
		if (episode.seasonNumber < 1) continue;
		if (!episodeHasAired(episode.airDate, now)) continue;
		aired.add(`${episode.seasonNumber}-${episode.episodeNumber}`);
	}

	const watchedAired = new Set<string>();
	for (const row of rows) {
		if (row.seasonNumber === null || row.seasonNumber < 1 || row.episodeNumber === null) continue;
		const key = `${row.seasonNumber}-${row.episodeNumber}`;
		if (aired.has(key)) watchedAired.add(key);
	}

	return {
		...progress,
		distinctRegularEpisodes: watchedAired.size,
		episodeCount: aired.size
	};
}

export function computeEffectiveStatus(input: {
	kind: TitleKind;
	onWatchlist: boolean;
	manualStatus: ManualStatus | null;
	episodeCount: number | null;
	movieWatchCount: number;
	distinctRegularEpisodes: number;
	latestDatedWatchedAt: string | null;
	pauseAfterDays: number;
	now?: Date;
}): WatchStatus | null {
	if (input.manualStatus === 'dropped') return 'dropped';
	if (input.manualStatus === 'paused') return 'paused';

	if (input.kind === 'movie') {
		if (input.movieWatchCount >= 1) return 'watched';
		return input.onWatchlist ? 'planned' : null;
	}

	if (input.distinctRegularEpisodes <= 0) {
		return input.onWatchlist ? 'planned' : null;
	}

	if (
		input.episodeCount !== null &&
		input.episodeCount > 0 &&
		input.distinctRegularEpisodes >= input.episodeCount
	) {
		return 'watched';
	}

	if (input.pauseAfterDays > 0 && input.latestDatedWatchedAt) {
		const watchedAt = new Date(input.latestDatedWatchedAt).getTime();
		const now = (input.now ?? new Date()).getTime();
		if (!Number.isNaN(watchedAt) && now - watchedAt > input.pauseAfterDays * 24 * 60 * 60 * 1000) {
			return 'paused';
		}
	}

	return 'watching';
}
