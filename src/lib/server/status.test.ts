import { describe, expect, it } from 'vitest';
import { computeEffectiveStatus, countWatchProgress } from './status.js';

const baseSeries = {
	kind: 'series' as const,
	onWatchlist: true,
	manualStatus: null,
	episodeCount: 10,
	movieWatchCount: 0,
	distinctRegularEpisodes: 0,
	latestDatedWatchedAt: null,
	pauseAfterDays: 14,
	now: new Date('2024-06-20T12:00:00.000Z')
};

describe('countWatchProgress', () => {
	it('counts movie watches and distinct regular episodes', () => {
		expect(
			countWatchProgress([
				{ seasonNumber: null, episodeNumber: null, watchedAt: '2024-06-01T00:00:00.000Z' },
				{ seasonNumber: 1, episodeNumber: 1, watchedAt: '2024-06-02T00:00:00.000Z' },
				{ seasonNumber: 1, episodeNumber: 1, watchedAt: '2024-06-03T00:00:00.000Z' },
				{ seasonNumber: 1, episodeNumber: 2, watchedAt: null }
			])
		).toEqual({
			movieWatchCount: 1,
			distinctRegularEpisodes: 2,
			latestDatedWatchedAt: '2024-06-03T00:00:00.000Z'
		});
	});

	it('excludes season 0 specials from regular episode progress', () => {
		expect(
			countWatchProgress([
				{ seasonNumber: 0, episodeNumber: 1, watchedAt: '2024-06-01T00:00:00.000Z' },
				{ seasonNumber: 0, episodeNumber: 2, watchedAt: '2024-06-02T00:00:00.000Z' }
			])
		).toEqual({
			movieWatchCount: 0,
			distinctRegularEpisodes: 0,
			latestDatedWatchedAt: '2024-06-02T00:00:00.000Z'
		});
	});
});

describe('computeEffectiveStatus', () => {
	it('derives movie status from watch count and watchlist membership', () => {
		expect(
			computeEffectiveStatus({
				...baseSeries,
				kind: 'movie',
				movieWatchCount: 1,
				onWatchlist: false
			})
		).toBe('watched');
		expect(
			computeEffectiveStatus({
				...baseSeries,
				kind: 'movie',
				movieWatchCount: 0,
				onWatchlist: true
			})
		).toBe('planned');
		expect(
			computeEffectiveStatus({
				...baseSeries,
				kind: 'movie',
				movieWatchCount: 0,
				onWatchlist: false
			})
		).toBeNull();
	});

	it('marks a series watched only after every regular episode is seen', () => {
		expect(computeEffectiveStatus({ ...baseSeries, distinctRegularEpisodes: 4 })).toBe('watching');
		expect(computeEffectiveStatus({ ...baseSeries, distinctRegularEpisodes: 10 })).toBe('watched');
	});

	it('keeps a series planned when only season 0 specials were counted', () => {
		const progress = countWatchProgress([
			{ seasonNumber: 0, episodeNumber: 1, watchedAt: '2024-06-18T00:00:00.000Z' }
		]);
		expect(
			computeEffectiveStatus({
				...baseSeries,
				distinctRegularEpisodes: progress.distinctRegularEpisodes,
				latestDatedWatchedAt: progress.latestDatedWatchedAt
			})
		).toBe('planned');
	});

	it('lets a manual paused or dropped status override derived progress', () => {
		expect(
			computeEffectiveStatus({
				...baseSeries,
				manualStatus: 'paused',
				distinctRegularEpisodes: 10
			})
		).toBe('paused');
		expect(
			computeEffectiveStatus({
				...baseSeries,
				manualStatus: 'dropped',
				distinctRegularEpisodes: 3
			})
		).toBe('dropped');
	});

	it('auto-pauses a watching series after pauseAfterDays without a dated watch', () => {
		expect(
			computeEffectiveStatus({
				...baseSeries,
				distinctRegularEpisodes: 2,
				latestDatedWatchedAt: '2024-06-01T12:00:00.000Z'
			})
		).toBe('paused');
		expect(
			computeEffectiveStatus({
				...baseSeries,
				distinctRegularEpisodes: 2,
				latestDatedWatchedAt: '2024-06-18T12:00:00.000Z'
			})
		).toBe('watching');
	});
});
