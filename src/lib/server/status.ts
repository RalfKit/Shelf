import type { ManualStatus, TitleKind, WatchStatus } from '#lib/media.js';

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
