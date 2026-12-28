import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SofaExport } from '#lib/sofa-export.js';

const env = vi.hoisted(() => ({
	DATABASE_URL: '/tmp/shelf-vitest-arr-unmonitor-import.sqlite',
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

const radarrConfig = vi.hoisted(() => ({
	effectiveRadarrConnection: vi.fn(),
	radarrConfigRow: vi.fn()
}));
const radarrClient = vi.hoisted(() => ({
	getRadarrMovies: vi.fn(),
	radarrErrorMessage: vi.fn((error: unknown) =>
		error instanceof Error ? error.message : 'Radarr-Fehler'
	),
	unmonitorRadarrMovies: vi.fn()
}));
const sonarrConfig = vi.hoisted(() => ({
	effectiveSonarrConnection: vi.fn(),
	sonarrConfigRow: vi.fn()
}));
const sonarrClient = vi.hoisted(() => ({
	getSonarrEpisodes: vi.fn(),
	getSonarrSeries: vi.fn(),
	sonarrErrorMessage: vi.fn((error: unknown) =>
		error instanceof Error ? error.message : 'Sonarr-Fehler'
	),
	unmonitorSonarrEpisodes: vi.fn()
}));
const tmdb = vi.hoisted(() => ({
	getTitle: vi.fn(),
	tmdbLanguage: vi.fn((value: string) => (value === 'en' ? 'en-US' : 'de-DE'))
}));

vi.mock('$app/env/private', () => env);
vi.mock('$app/env', () => ({ building: false }));
vi.mock('./radarr-config.js', () => radarrConfig);
vi.mock('./radarr.js', () => radarrClient);
vi.mock('./sonarr-config.js', () => sonarrConfig);
vi.mock('./sonarr.js', () => sonarrClient);
vi.mock('./tmdb.js', () => tmdb);

const { db } = await import('./db/index.js');
const { titles, user, watchHistory, watchlist } = await import('./db/schema.js');
const { runSofaImport } = await import('./sofa-import.js');

const userId = 'sofa-unmonitor-user';

function sofaExport(): SofaExport {
	return {
		version: 1,
		exportedAt: '2026-02-01T00:00:00.000Z',
		user: { name: 'Ralf', email: 'ralf@example.com' },
		library: [],
		movieWatches: [
			{ tmdbId: 438631, title: 'Dune', year: 2021, watchedAt: '2026-02-01T20:00:00.000Z' }
		],
		episodeWatches: [
			{
				showTmdbId: 70523,
				showTitle: 'Dark',
				showYear: 2017,
				seasonNumber: 1,
				episodeNumber: 1,
				episodeName: 'Geheimnisse',
				watchedAt: '2026-02-01T21:00:00.000Z'
			}
		],
		ratings: []
	};
}

beforeEach(async () => {
	vi.clearAllMocks();
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	await db.delete(watchHistory);
	await db.delete(watchlist);
	await db.delete(titles);
	await db.delete(user);
	await db.insert(user).values({
		id: userId,
		name: 'Ralf',
		email: 'sofa-unmonitor@example.com',
		emailVerified: true
	});
	await db.insert(titles).values([
		{
			kind: 'movie',
			tmdbId: 438631,
			title: 'Dune',
			episodeCount: null,
			genres: [],
			metadataLanguage: 'de',
			updatedAt: '2026-01-01T00:00:00.000Z'
		},
		{
			kind: 'series',
			tmdbId: 70523,
			tvdbId: 100,
			title: 'Dark',
			episodeCount: 8,
			genres: [],
			metadataLanguage: 'de',
			updatedAt: '2026-01-01T00:00:00.000Z'
		}
	]);
	radarrConfig.effectiveRadarrConnection.mockResolvedValue({ url: 'http://radarr', apiKey: 'key' });
	sonarrConfig.effectiveSonarrConnection.mockResolvedValue({ url: 'http://sonarr', apiKey: 'key' });
	radarrClient.getRadarrMovies.mockResolvedValue([
		{
			id: 9,
			title: 'Dune',
			titleSlug: 'dune',
			tmdbId: 438631,
			monitored: true,
			hasFile: true,
			status: 'released',
			path: '/movies/Dune'
		}
	]);
	sonarrClient.getSonarrSeries.mockResolvedValue([
		{
			id: 4,
			title: 'Dark',
			titleSlug: 'dark',
			tvdbId: 100,
			tmdbId: 70523,
			monitored: true,
			status: 'continuing',
			path: '/tv/Dark',
			episodeFileCount: 3,
			episodeCount: 8
		}
	]);
	sonarrClient.getSonarrEpisodes.mockResolvedValue([
		{ id: 11, seriesId: 4, seasonNumber: 1, episodeNumber: 1, monitored: true },
		{ id: 12, seriesId: 4, seasonNumber: 1, episodeNumber: 2, monitored: true }
	]);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('import unmonitor integration', () => {
	it('does not touch Radarr or Sonarr when watched actions are none', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'none' });
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'none' });

		const result = await runSofaImport(userId, sofaExport(), false);
		expect(result.ok).toBe(true);
		expect(radarrClient.unmonitorRadarrMovies).not.toHaveBeenCalled();
		expect(sonarrClient.unmonitorSonarrEpisodes).not.toHaveBeenCalled();
	});

	it('unmonitors imported watched movies and episodes when the admin setting is active', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });

		const result = await runSofaImport(userId, sofaExport(), false);
		expect(result.ok).toBe(true);
		expect(radarrClient.unmonitorRadarrMovies).toHaveBeenCalledWith(
			{ url: 'http://radarr', apiKey: 'key' },
			[9]
		);
		expect(sonarrClient.unmonitorSonarrEpisodes).toHaveBeenCalledWith(
			{ url: 'http://sonarr', apiKey: 'key' },
			[11]
		);
		expect(sonarrClient.getSonarrEpisodes).toHaveBeenCalledOnce();
	});

	it('still finishes the import when Radarr fails', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'none' });
		radarrClient.getRadarrMovies.mockRejectedValue(new Error('Radarr antwortete mit 503.'));

		await expect(runSofaImport(userId, sofaExport(), false)).resolves.toMatchObject({ ok: true });
		const movie = await db.select().from(titles).where(eq(titles.tmdbId, 438631));
		expect(movie).toHaveLength(1);
		const history = await db.select().from(watchHistory).where(eq(watchHistory.userId, userId));
		expect(history.length).toBeGreaterThan(0);
	});
});
