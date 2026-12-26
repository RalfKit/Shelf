import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TitleInfo } from '#lib/media.js';

const env = vi.hoisted(() => ({
	DATABASE_URL: '/tmp/shelf-vitest-catalog.sqlite',
	BETTER_AUTH_SECRET: 'vitest-placeholder-secret-not-used-in-unit-tests',
	BETTER_AUTH_URL: 'http://localhost:5173',
	TMDB_API_KEY: '',
	JELLYFIN_URL: '',
	JELLYFIN_API_KEY: '',
	JELLYFIN_ALLOW_INSECURE_TLS: '',
	SONARR_URL: '',
	SONARR_API_KEY: '',
	SONARR_ALLOW_INSECURE_TLS: '',
	RADARR_URL: '',
	RADARR_API_KEY: '',
	RADARR_ALLOW_INSECURE_TLS: '',
	TRAKT_CLIENT_ID: ''
}));

vi.mock('$app/env/private', () => env);
vi.mock('$app/env', () => ({ building: false }));

const {
	findTitle,
	highRatingMinScore,
	listHighRatings,
	listWatchlist,
	saveRating,
	saveWatchStatus,
	trackAfterWatch,
	updateWatchItem
} = await import('./catalog.js');
const { db } = await import('./db/index.js');
const { ratings, titles, user, watchHistory, watchlist } = await import('./db/schema.js');
const { recentlyAddedPlanned } = await import('./home.js');

function movieTitle(tmdbId: number, title: string): TitleInfo {
	return {
		mediaType: 'movie',
		tmdbId,
		title,
		originalTitle: title,
		overview: null,
		releaseDate: '2020-01-01',
		year: '2020',
		runtimeMinutes: 120,
		tmdbStatus: null,
		posterPath: null,
		backdropPath: null,
		genres: [],
		seasonCount: null,
		episodeCount: null,
		seasons: [],
		cast: [],
		videos: [],
		collection: null,
		similar: []
	};
}

async function createUser(id: string) {
	await db.insert(user).values({
		id,
		name: 'Ralf',
		email: `${id}@example.com`,
		emailVerified: true
	});
}

afterEach(async () => {
	await db.delete(watchHistory);
	await db.delete(ratings);
	await db.delete(watchlist);
	await db.delete(titles);
	await db.delete(user);
});

describe('watchlist addedAt', () => {
	it('keeps addedAt unchanged when an existing item is updated', async () => {
		await createUser('user-added-at');
		await saveWatchStatus('user-added-at', movieTitle(550, 'Fight Club'), 'de', 'planned');
		const stored = await findTitle('movie', 550);
		expect(stored).not.toBeNull();

		await db
			.update(watchlist)
			.set({ addedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' })
			.where(eq(watchlist.titleId, stored!.id));

		await saveWatchStatus('user-added-at', movieTitle(550, 'Fight Club'), 'de', 'planned');
		await updateWatchItem('user-added-at', stored!.id, 'watching');
		await trackAfterWatch('user-added-at', stored!.id);

		const [row] = await db
			.select({ addedAt: watchlist.addedAt, updatedAt: watchlist.updatedAt })
			.from(watchlist)
			.where(eq(watchlist.titleId, stored!.id));

		expect(row?.addedAt).toBe('2026-01-01T00:00:00.000Z');
		expect(row?.updatedAt).not.toBe('2026-01-01T00:00:00.000Z');
	});

	it('lists recently added planned titles by addedAt and ignores later status updates', async () => {
		await createUser('user-planned');
		await saveWatchStatus('user-planned', movieTitle(1, 'Alt geplant'), 'de', 'planned');
		await saveWatchStatus('user-planned', movieTitle(2, 'Neu geplant'), 'de', 'planned');
		await saveWatchStatus('user-planned', movieTitle(3, 'Gerade gesehen'), 'de', 'planned');

		const older = await findTitle('movie', 1);
		const newer = await findTitle('movie', 2);
		const watched = await findTitle('movie', 3);
		expect(older && newer && watched).toBeTruthy();

		await db
			.update(watchlist)
			.set({ addedAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' })
			.where(eq(watchlist.titleId, older!.id));
		await db
			.update(watchlist)
			.set({ addedAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z' })
			.where(eq(watchlist.titleId, newer!.id));
		await db
			.update(watchlist)
			.set({ addedAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z' })
			.where(eq(watchlist.titleId, watched!.id));

		await db.insert(watchHistory).values({
			userId: 'user-planned',
			titleId: watched!.id,
			watchedAt: '2026-12-26T12:00:00.000Z',
			source: 'manual',
			createdAt: '2026-12-26T12:00:00.000Z'
		});
		await trackAfterWatch('user-planned', watched!.id);

		const recent = recentlyAddedPlanned(await listWatchlist('user-planned'));
		expect(recent.map((row) => row.title)).toEqual(['Neu geplant', 'Alt geplant']);
		expect(recent.every((row) => row.status === 'planned')).toBe(true);
	});
});

describe('listHighRatings', () => {
	it('uses the 1-10 Shelf scale and keeps scores of 7 or higher', async () => {
		await createUser('user-ratings');
		await saveRating('user-ratings', movieTitle(1, 'Niedrig'), 'de', 6);
		await saveRating('user-ratings', movieTitle(2, 'Gut'), 'de', 7);
		await saveRating('user-ratings', movieTitle(3, 'Sehr gut'), 'de', 10);
		await saveRating('user-ratings', movieTitle(4, 'Mittel'), 'de', 8);

		const rated = await listHighRatings('user-ratings');
		expect(highRatingMinScore).toBe(7);
		expect(rated.map((row) => ({ title: row.title, score: row.score }))).toEqual([
			{ title: 'Sehr gut', score: 10 },
			{ title: 'Mittel', score: 8 },
			{ title: 'Gut', score: 7 }
		]);
	});
});
