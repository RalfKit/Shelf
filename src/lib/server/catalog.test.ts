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
	listRecentlyWatchedTitles,
	listWatchlist,
	listWatchlistPage,
	saveRating,
	clearWatchStatus,
	deleteTitleWatchHistory,
	saveWatchStatus,
	titleHasWatchHistory,
	trackAfterWatch,
	updateWatchItem
} = await import('./catalog.js');
const { db } = await import('./db/index.js');
const { ratings, titles, user, watchHistory, watchlist } = await import('./db/schema.js');
const { pickRecommendationSeeds, recentlyAddedPlanned } = await import('./home.js');

function seriesTitle(tmdbId: number, title: string): TitleInfo {
	return {
		...movieTitle(tmdbId, title),
		mediaType: 'tv',
		runtimeMinutes: 45,
		episodeCount: 10
	};
}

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

describe('listRecentlyWatchedTitles', () => {
	it('orders dated watch history by latest watched_at and ignores undated rows', async () => {
		await createUser('user-recent');
		await saveWatchStatus('user-recent', movieTitle(1, 'Alter Film'), 'de', 'watched');
		await saveWatchStatus('user-recent', movieTitle(2, 'Neuer Film'), 'de', 'watched');
		await saveWatchStatus('user-recent', seriesTitle(3, 'Alte Serie'), 'de', 'watching');
		await saveWatchStatus('user-recent', seriesTitle(4, 'Neue Serie'), 'de', 'watched');
		await saveWatchStatus('user-recent', movieTitle(5, 'Ohne Datum'), 'de', 'watched');
		await saveWatchStatus('user-recent', seriesTitle(6, 'Nur undatiert'), 'de', 'watching');

		const olderMovie = await findTitle('movie', 1);
		const newerMovie = await findTitle('movie', 2);
		const olderSeries = await findTitle('series', 3);
		const newerSeries = await findTitle('series', 4);
		const undatedMovie = await findTitle('movie', 5);
		const undatedSeries = await findTitle('series', 6);
		expect(
			olderMovie && newerMovie && olderSeries && newerSeries && undatedMovie && undatedSeries
		).toBeTruthy();

		await db.insert(watchHistory).values([
			{
				userId: 'user-recent',
				titleId: olderMovie!.id,
				watchedAt: '2026-12-10T12:00:00.000Z',
				source: 'manual',
				createdAt: '2026-12-10T12:00:00.000Z'
			},
			{
				userId: 'user-recent',
				titleId: newerMovie!.id,
				watchedAt: '2026-12-20T12:00:00.000Z',
				source: 'manual',
				createdAt: '2026-12-20T12:00:00.000Z'
			},
			{
				userId: 'user-recent',
				titleId: olderSeries!.id,
				seasonNumber: 1,
				episodeNumber: 1,
				watchedAt: '2026-12-12T12:00:00.000Z',
				source: 'manual',
				createdAt: '2026-12-12T12:00:00.000Z'
			},
			{
				userId: 'user-recent',
				titleId: olderSeries!.id,
				seasonNumber: 1,
				episodeNumber: 2,
				watchedAt: '2026-12-18T12:00:00.000Z',
				source: 'manual',
				createdAt: '2026-12-18T12:00:00.000Z'
			},
			{
				userId: 'user-recent',
				titleId: newerSeries!.id,
				seasonNumber: 1,
				episodeNumber: 1,
				watchedAt: '2026-12-26T12:00:00.000Z',
				source: 'manual',
				createdAt: '2026-12-26T12:00:00.000Z'
			},
			{
				userId: 'user-recent',
				titleId: undatedMovie!.id,
				watchedAt: null,
				source: 'manual',
				createdAt: '2026-12-27T12:00:00.000Z'
			},
			{
				userId: 'user-recent',
				titleId: undatedSeries!.id,
				seasonNumber: 1,
				episodeNumber: 1,
				watchedAt: '',
				source: 'manual',
				createdAt: '2026-12-27T13:00:00.000Z'
			}
		]);

		const recent = await listRecentlyWatchedTitles('user-recent');
		expect(recent.map((row) => row.title)).toEqual([
			'Neue Serie',
			'Neuer Film',
			'Alte Serie',
			'Alter Film'
		]);

		const rated = pickRecommendationSeeds([
			{ kind: 'movie', tmdbId: 2, title: 'Neuer Film' },
			{ kind: 'series', tmdbId: 4, title: 'Neue Serie' }
		]);
		expect(pickRecommendationSeeds(recent, { exclude: rated }).map((seed) => seed.title)).toEqual([
			'Alter Film',
			'Alte Serie'
		]);
	});
});

describe('listWatchlistPage', () => {
	it('returns status counts for the full list and only the requested page of items', async () => {
		await createUser('user-page');
		await saveWatchStatus('user-page', movieTitle(1, 'Eins'), 'de', 'planned');
		await saveWatchStatus('user-page', movieTitle(2, 'Zwei'), 'de', 'planned');
		await saveWatchStatus('user-page', movieTitle(3, 'Drei'), 'de', 'planned');

		const first = await listWatchlistPage('user-page', { status: 'planned', limit: 1 });
		expect(first.counts).toMatchObject({ all: 3, planned: 3, watching: 0 });
		expect(first.items).toHaveLength(1);
		expect(first.hasMore).toBe(true);
		expect(first.total).toBe(3);

		const second = await listWatchlistPage('user-page', {
			status: 'planned',
			offset: 2,
			limit: 1
		});
		expect(second.items).toHaveLength(1);
		expect(second.hasMore).toBe(false);
		expect(second.items[0]?.titleId).not.toBe(first.items[0]?.titleId);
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

describe('watchlist removal history', () => {
	it('keeps watch history when a title leaves the watchlist unless deletion is requested', async () => {
		await createUser('user-history-keep');
		await saveWatchStatus('user-history-keep', movieTitle(550, 'Fight Club'), 'de', 'watched');
		const stored = await findTitle('movie', 550);
		expect(stored).not.toBeNull();
		await db.insert(watchHistory).values({
			userId: 'user-history-keep',
			titleId: stored!.id,
			watchedAt: '2026-02-01T20:00:00.000Z',
			source: 'manual'
		});

		expect(await titleHasWatchHistory('user-history-keep', 'movie', 550)).toBe(true);
		await clearWatchStatus('user-history-keep', 'movie', 550);
		expect(await titleHasWatchHistory('user-history-keep', 'movie', 550)).toBe(true);

		await deleteTitleWatchHistory('user-history-keep', stored!.id);
		expect(await titleHasWatchHistory('user-history-keep', 'movie', 550)).toBe(false);
	});
});
