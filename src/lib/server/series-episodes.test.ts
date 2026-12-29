import { describe, expect, it } from 'vitest';
import { airedWatchProgress, computeEffectiveStatus } from './status.js';

const now = new Date(2026, 11, 29, 12, 0, 0);

describe('airedWatchProgress', () => {
	it('ignores unaired and undated episodes when deciding if a series is complete', () => {
		const progress = airedWatchProgress(
			[
				{ seasonNumber: 1, episodeNumber: 1, watchedAt: '2026-12-01T00:00:00.000Z' },
				{ seasonNumber: 1, episodeNumber: 2, watchedAt: '2026-12-02T00:00:00.000Z' }
			],
			[
				{ seasonNumber: 1, episodeNumber: 1, airDate: '2026-12-01' },
				{ seasonNumber: 1, episodeNumber: 2, airDate: '2026-12-08' },
				{ seasonNumber: 1, episodeNumber: 3, airDate: '2027-01-05' },
				{ seasonNumber: 1, episodeNumber: 4, airDate: null }
			],
			4,
			now
		);

		expect(progress.distinctRegularEpisodes).toBe(2);
		expect(progress.episodeCount).toBe(2);
		expect(
			computeEffectiveStatus({
				kind: 'series',
				onWatchlist: true,
				manualStatus: null,
				episodeCount: progress.episodeCount,
				movieWatchCount: 0,
				distinctRegularEpisodes: progress.distinctRegularEpisodes,
				latestDatedWatchedAt: progress.latestDatedWatchedAt,
				pauseAfterDays: 14,
				now
			})
		).toBe('watched');
	});

	it('returns a completed series to watching after a cached episode airs', () => {
		const cached = [
			{ seasonNumber: 1, episodeNumber: 1, airDate: '2026-12-01' },
			{ seasonNumber: 1, episodeNumber: 2, airDate: '2026-12-30' }
		];
		const watches = [{ seasonNumber: 1, episodeNumber: 1, watchedAt: '2026-12-29T00:00:00.000Z' }];

		const before = airedWatchProgress(watches, cached, 2, now);
		expect(before.episodeCount).toBe(1);
		expect(before.distinctRegularEpisodes).toBe(1);

		const after = airedWatchProgress(watches, cached, 2, new Date(2026, 11, 30, 12, 0, 0));
		expect(after.episodeCount).toBe(2);
		expect(after.distinctRegularEpisodes).toBe(1);
		expect(
			computeEffectiveStatus({
				kind: 'series',
				onWatchlist: true,
				manualStatus: null,
				episodeCount: after.episodeCount,
				movieWatchCount: 0,
				distinctRegularEpisodes: after.distinctRegularEpisodes,
				latestDatedWatchedAt: after.latestDatedWatchedAt,
				pauseAfterDays: 14,
				now: new Date(2026, 11, 30, 12, 0, 0)
			})
		).toBe('watching');
	});

	it('falls back to the stored episode count when no episode cache exists', () => {
		const progress = airedWatchProgress(
			[{ seasonNumber: 1, episodeNumber: 1, watchedAt: '2026-12-01T00:00:00.000Z' }],
			undefined,
			10,
			now
		);
		expect(progress.distinctRegularEpisodes).toBe(1);
		expect(progress.episodeCount).toBe(10);
	});
});
