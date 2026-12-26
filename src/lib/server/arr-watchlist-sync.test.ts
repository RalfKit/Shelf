import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const tempDir = mkdtempSync(join(tmpdir(), 'shelf-arr-watchlist-'));
const env = vi.hoisted(() => ({
	DATABASE_URL: '',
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
env.DATABASE_URL = join(tempDir, 'shelf.sqlite');

vi.mock('$app/env/private', () => env);

const tmdb = vi.hoisted(() => ({
	findTmdbIdByTvdb: vi.fn(),
	getTitle: vi.fn(),
	getTvExternalIds: vi.fn(),
	tmdbLanguage: vi.fn((value: string) => value)
}));

vi.mock('./tmdb.js', () => tmdb);

const { db } = await import('./db/index.js');
const { radarrMovies, sonarrSeries, titles, user, watchlist } = await import('./db/schema.js');
const { importRadarrWatchlist } = await import('./radarr-sync.js');
const { importSonarrWatchlist } = await import('./sonarr-sync.js');

const movieTmdbId = 550;
const seriesTmdbId = 1396;
const seriesTvdbId = 81189;

async function insertUser(
	id: string,
	modes: { sonarr?: 'none' | 'once' | 'always'; radarr?: 'none' | 'once' | 'always' } = {}
) {
	await db.insert(user).values({
		id,
		name: id,
		email: `${id}@example.com`,
		sonarrWatchlistSync: modes.sonarr ?? 'none',
		radarrWatchlistSync: modes.radarr ?? 'none'
	});
}

async function seedLibrary() {
	const updatedAt = '2026-01-01T00:00:00.000Z';
	await db.insert(titles).values([
		{
			kind: 'movie',
			tmdbId: movieTmdbId,
			title: 'Fight Club',
			updatedAt
		},
		{
			kind: 'series',
			tmdbId: seriesTmdbId,
			title: 'Breaking Bad',
			episodeCount: 62,
			tvdbId: seriesTvdbId,
			updatedAt
		}
	]);
	await db.insert(radarrMovies).values({
		radarrId: 1,
		tmdbId: movieTmdbId,
		title: 'Fight Club',
		titleSlug: 'fight-club',
		updatedAt
	});
	await db.insert(sonarrSeries).values({
		sonarrId: 1,
		tvdbId: seriesTvdbId,
		tmdbId: seriesTmdbId,
		title: 'Breaking Bad',
		titleSlug: 'breaking-bad',
		updatedAt
	});
}

async function titleId(kind: 'movie' | 'series', tmdbId: number) {
	const [row] = await db
		.select({ id: titles.id })
		.from(titles)
		.where(and(eq(titles.kind, kind), eq(titles.tmdbId, tmdbId)));
	if (!row) throw new Error(`missing ${kind} ${tmdbId}`);
	return row.id;
}

async function watchlistTitleIds(userId: string) {
	const rows = await db
		.select({ titleId: watchlist.titleId })
		.from(watchlist)
		.where(eq(watchlist.userId, userId));
	return rows.map((row) => row.titleId).sort((a, b) => a - b);
}

async function userModes(userId: string) {
	const [row] = await db
		.select({
			sonarrWatchlistSync: user.sonarrWatchlistSync,
			radarrWatchlistSync: user.radarrWatchlistSync
		})
		.from(user)
		.where(eq(user.id, userId));
	return row;
}

beforeEach(async () => {
	vi.clearAllMocks();
	tmdb.getTitle.mockResolvedValue({ ok: false });
	tmdb.findTmdbIdByTvdb.mockResolvedValue(null);
	tmdb.getTvExternalIds.mockResolvedValue(null);
	await db.delete(watchlist);
	await db.delete(radarrMovies);
	await db.delete(sonarrSeries);
	await db.delete(titles);
	await db.delete(user);
	await seedLibrary();
});

afterAll(() => {
	rmSync(tempDir, { recursive: true, force: true });
});

describe('Radarr watchlist sync modes', () => {
	it('does not touch watchlists when every user stays on the default none mode', async () => {
		await insertUser('alice');
		await insertUser('bob');

		expect(await importRadarrWatchlist()).toBe(0);
		expect(await watchlistTitleIds('alice')).toEqual([]);
		expect(await watchlistTitleIds('bob')).toEqual([]);
		expect(await userModes('alice')).toMatchObject({ radarrWatchlistSync: 'none' });
		expect(tmdb.getTitle).not.toHaveBeenCalled();
	});

	it('imports once for that user, then resets to none so a later sync does not restore removed titles', async () => {
		await insertUser('alice', { radarr: 'once' });
		await insertUser('bob');
		const movieId = await titleId('movie', movieTmdbId);

		expect(await importRadarrWatchlist()).toBe(1);
		expect(await watchlistTitleIds('alice')).toEqual([movieId]);
		expect(await watchlistTitleIds('bob')).toEqual([]);
		expect(await userModes('alice')).toMatchObject({ radarrWatchlistSync: 'none' });

		await db.delete(watchlist).where(eq(watchlist.userId, 'alice'));
		expect(await importRadarrWatchlist()).toBe(0);
		expect(await watchlistTitleIds('alice')).toEqual([]);
		expect(await watchlistTitleIds('bob')).toEqual([]);
	});

	it('keeps syncing always users while leaving none users untouched', async () => {
		await insertUser('alice', { radarr: 'always' });
		await insertUser('bob');
		const movieId = await titleId('movie', movieTmdbId);

		expect(await importRadarrWatchlist()).toBe(1);
		expect(await watchlistTitleIds('alice')).toEqual([movieId]);
		expect(await watchlistTitleIds('bob')).toEqual([]);
		expect(await userModes('alice')).toMatchObject({ radarrWatchlistSync: 'always' });

		await db.delete(watchlist).where(eq(watchlist.userId, 'alice'));
		expect(await importRadarrWatchlist()).toBe(1);
		expect(await watchlistTitleIds('alice')).toEqual([movieId]);
		expect(await watchlistTitleIds('bob')).toEqual([]);
		expect(await userModes('alice')).toMatchObject({ radarrWatchlistSync: 'always' });
	});
});

describe('Sonarr watchlist sync modes', () => {
	it('does not touch watchlists when every user stays on the default none mode', async () => {
		await insertUser('alice');
		await insertUser('bob');

		expect(await importSonarrWatchlist()).toBe(0);
		expect(await watchlistTitleIds('alice')).toEqual([]);
		expect(await watchlistTitleIds('bob')).toEqual([]);
		expect(await userModes('alice')).toMatchObject({ sonarrWatchlistSync: 'none' });
		expect(tmdb.getTitle).not.toHaveBeenCalled();
	});

	it('imports once for that user, then resets to none so a later sync does not restore removed titles', async () => {
		await insertUser('alice', { sonarr: 'once' });
		await insertUser('bob');
		const seriesId = await titleId('series', seriesTmdbId);

		expect(await importSonarrWatchlist()).toBe(1);
		expect(await watchlistTitleIds('alice')).toEqual([seriesId]);
		expect(await watchlistTitleIds('bob')).toEqual([]);
		expect(await userModes('alice')).toMatchObject({ sonarrWatchlistSync: 'none' });

		await db.delete(watchlist).where(eq(watchlist.userId, 'alice'));
		expect(await importSonarrWatchlist()).toBe(0);
		expect(await watchlistTitleIds('alice')).toEqual([]);
		expect(await watchlistTitleIds('bob')).toEqual([]);
	});

	it('keeps syncing always users while leaving none users untouched', async () => {
		await insertUser('alice', { sonarr: 'always' });
		await insertUser('bob');
		const seriesId = await titleId('series', seriesTmdbId);

		expect(await importSonarrWatchlist()).toBe(1);
		expect(await watchlistTitleIds('alice')).toEqual([seriesId]);
		expect(await watchlistTitleIds('bob')).toEqual([]);
		expect(await userModes('alice')).toMatchObject({ sonarrWatchlistSync: 'always' });

		await db.delete(watchlist).where(eq(watchlist.userId, 'alice'));
		expect(await importSonarrWatchlist()).toBe(1);
		expect(await watchlistTitleIds('alice')).toEqual([seriesId]);
		expect(await watchlistTitleIds('bob')).toEqual([]);
		expect(await userModes('alice')).toMatchObject({ sonarrWatchlistSync: 'always' });
	});
});
