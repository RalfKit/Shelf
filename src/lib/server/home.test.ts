import { describe, expect, it } from 'vitest';
import { pickRecommendationSeeds, recentlyAddedPlanned } from './home.js';

describe('recentlyAddedPlanned', () => {
	it('keeps only planned titles and orders them by addedAt descending', () => {
		const rows = [
			{
				title: 'Gerade gesehen',
				status: 'watched',
				addedAt: '2026-12-20T10:00:00.000Z',
				updatedAt: '2026-12-26T18:00:00.000Z'
			},
			{
				title: 'Zuerst geplant',
				status: 'planned',
				addedAt: '2026-12-21T10:00:00.000Z',
				updatedAt: '2026-12-21T10:00:00.000Z'
			},
			{
				title: 'Schaue ich',
				status: 'watching',
				addedAt: '2026-12-22T10:00:00.000Z',
				updatedAt: '2026-12-26T19:00:00.000Z'
			},
			{
				title: 'Zuletzt geplant',
				status: 'planned',
				addedAt: '2026-12-25T10:00:00.000Z',
				updatedAt: '2026-12-25T10:00:00.000Z'
			}
		];

		expect(recentlyAddedPlanned(rows).map((row) => row.title)).toEqual([
			'Zuletzt geplant',
			'Zuerst geplant'
		]);
	});

	it('limits the planned row to eight titles', () => {
		const rows = Array.from({ length: 10 }, (_, index) => ({
			title: `Titel ${index + 1}`,
			status: 'planned' as const,
			addedAt: `2026-12-${String(index + 1).padStart(2, '0')}T10:00:00.000Z`
		}));

		expect(recentlyAddedPlanned(rows).map((row) => row.title)).toEqual([
			'Titel 10',
			'Titel 9',
			'Titel 8',
			'Titel 7',
			'Titel 6',
			'Titel 5',
			'Titel 4',
			'Titel 3'
		]);
	});
});

describe('pickRecommendationSeeds', () => {
	it('picks up to two movies and two series from highest-rated titles first', () => {
		const seeds = pickRecommendationSeeds([
			{ kind: 'movie', tmdbId: 1, title: 'Top Film' },
			{ kind: 'series', tmdbId: 2, title: 'Top Serie' },
			{ kind: 'movie', tmdbId: 3, title: 'Zweiter Film' },
			{ kind: 'movie', tmdbId: 4, title: 'Dritter Film' },
			{ kind: 'series', tmdbId: 5, title: 'Zweite Serie' },
			{ kind: 'series', tmdbId: 6, title: 'Dritte Serie' }
		]);

		expect(seeds.map((seed) => seed.title)).toEqual([
			'Top Film',
			'Top Serie',
			'Zweiter Film',
			'Zweite Serie'
		]);
	});

	it('seeds recently watched titles and skips titles already used for ratings', () => {
		const rated = pickRecommendationSeeds([
			{ kind: 'movie', tmdbId: 11, title: 'Bewerteter Film' },
			{ kind: 'series', tmdbId: 12, title: 'Bewertete Serie' }
		]);
		const recentlyWatched = pickRecommendationSeeds(
			[
				{ kind: 'movie', tmdbId: 11, title: 'Bewerteter Film' },
				{ kind: 'series', tmdbId: 21, title: 'Zuletzt gesehene Serie' },
				{ kind: 'movie', tmdbId: 22, title: 'Zuletzt gesehener Film' }
			],
			{ exclude: rated }
		);

		expect(recentlyWatched.map((seed) => seed.title)).toEqual([
			'Zuletzt gesehener Film',
			'Zuletzt gesehene Serie'
		]);
	});
});
