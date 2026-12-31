import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
	DATABASE_URL: '/tmp/shelf-vitest-arr-unmonitor.sqlite',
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
	getRadarrMovie: vi.fn(),
	getRadarrMovies: vi.fn(),
	radarrErrorMessage: vi.fn((error: unknown) =>
		error instanceof Error ? error.message : 'Radarr-Fehler'
	),
	monitorRadarrMovies: vi.fn(),
	unmonitorRadarrMovies: vi.fn()
}));
const sonarrConfig = vi.hoisted(() => ({
	effectiveSonarrConnection: vi.fn(),
	sonarrConfigRow: vi.fn()
}));
const sonarrClient = vi.hoisted(() => ({
	getSonarrEpisodes: vi.fn(),
	getSonarrSeries: vi.fn(),
	getSonarrSeriesById: vi.fn(),
	sonarrErrorMessage: vi.fn((error: unknown) =>
		error instanceof Error ? error.message : 'Sonarr-Fehler'
	),
	monitorSonarrEpisodes: vi.fn(),
	setSonarrSeriesMonitoring: vi.fn(),
	unmonitorSonarrEpisodes: vi.fn()
}));

vi.mock('$app/env/private', () => env);
vi.mock('$app/env', () => ({ building: false }));
vi.mock('./radarr-config.js', () => radarrConfig);
vi.mock('./radarr.js', () => radarrClient);
vi.mock('./sonarr-config.js', () => sonarrConfig);
vi.mock('./sonarr.js', () => sonarrClient);

const {
	remonitorAfterHistoryDelete,
	syncArrForWatchStatusChange,
	unmonitorExistingWatchesAfterAdd,
	unmonitorWatchedTitles
} = await import('./arr-unmonitor.js');
const { db } = await import('./db/index.js');
const { titles, user, watchHistory, watchlist } = await import('./db/schema.js');

const radarrConnection = { url: 'http://radarr', apiKey: 'key' };
const sonarrConnection = { url: 'http://sonarr', apiKey: 'key' };

const radarrMovie = {
	id: 9,
	title: 'Dune',
	titleSlug: 'dune',
	tmdbId: 438631,
	monitored: true,
	hasFile: true,
	status: 'released',
	path: '/movies/Dune'
};

const sonarrShow = {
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
};

const sonarrEpisodes = [
	{ id: 11, seriesId: 4, seasonNumber: 1, episodeNumber: 1, monitored: true },
	{ id: 12, seriesId: 4, seasonNumber: 1, episodeNumber: 2, monitored: true },
	{ id: 13, seriesId: 4, seasonNumber: 1, episodeNumber: 3, monitored: true },
	{ id: 21, seriesId: 4, seasonNumber: 2, episodeNumber: 1, monitored: true }
];

async function createUser(id: string) {
	await db.insert(user).values({
		id,
		name: id,
		email: `${id}@example.com`,
		emailVerified: true
	});
}

async function createMovie() {
	const [row] = await db
		.insert(titles)
		.values({
			kind: 'movie',
			tmdbId: 438631,
			title: 'Dune',
			genres: [],
			metadataLanguage: 'de',
			updatedAt: '2026-01-01T00:00:00.000Z'
		})
		.returning({ id: titles.id });
	return row.id;
}

async function createSeries() {
	const [row] = await db
		.insert(titles)
		.values({
			kind: 'series',
			tmdbId: 70523,
			tvdbId: 100,
			title: 'Dark',
			genres: [],
			metadataLanguage: 'de',
			updatedAt: '2026-01-01T00:00:00.000Z'
		})
		.returning({ id: titles.id });
	return row.id;
}

async function listTitle(
	userId: string,
	titleId: number,
	status: 'planned' | 'watching' | 'watched'
) {
	await db.insert(watchlist).values({
		userId,
		titleId,
		status,
		addedAt: '2026-01-01T00:00:00.000Z',
		updatedAt: '2026-01-01T00:00:00.000Z'
	});
}

beforeEach(async () => {
	vi.clearAllMocks();
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	await db.delete(watchHistory);
	await db.delete(watchlist);
	await db.delete(titles);
	await db.delete(user);
	await createUser('user-1');
	radarrConfig.effectiveRadarrConnection.mockResolvedValue(radarrConnection);
	radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'none' });
	radarrClient.getRadarrMovies.mockResolvedValue([radarrMovie]);
	radarrClient.monitorRadarrMovies.mockResolvedValue(undefined);
	radarrClient.unmonitorRadarrMovies.mockResolvedValue(undefined);
	sonarrConfig.effectiveSonarrConnection.mockResolvedValue(sonarrConnection);
	sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'none' });
	sonarrClient.getSonarrSeries.mockResolvedValue([sonarrShow]);
	sonarrClient.getSonarrSeriesById.mockResolvedValue(sonarrShow);
	sonarrClient.setSonarrSeriesMonitoring.mockResolvedValue(sonarrShow);
	sonarrClient.getSonarrEpisodes.mockResolvedValue(sonarrEpisodes);
	sonarrClient.monitorSonarrEpisodes.mockResolvedValue(undefined);
	sonarrClient.unmonitorSonarrEpisodes.mockResolvedValue(undefined);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('Radarr watched unmonitor', () => {
	it('does nothing when the watched action is none', async () => {
		const titleId = await createMovie();
		await unmonitorWatchedTitles(
			'user-1',
			[{ titleId, seasonNumber: null, episodeNumber: null }],
			'mark-watched'
		);
		expect(radarrClient.getRadarrMovies).not.toHaveBeenCalled();
		expect(radarrClient.unmonitorRadarrMovies).not.toHaveBeenCalled();
	});

	it('unmonitors a watched movie without deleting files', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const titleId = await createMovie();
		await db.insert(watchHistory).values({
			userId: 'user-1',
			titleId,
			watchedAt: '2026-02-01T20:00:00.000Z',
			source: 'manual'
		});

		await unmonitorWatchedTitles(
			'user-1',
			[{ titleId, seasonNumber: null, episodeNumber: null }],
			'mark-watched'
		);

		expect(radarrClient.unmonitorRadarrMovies).toHaveBeenCalledWith(radarrConnection, [9]);
	});

	it('skips movies that are not in Radarr', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		radarrClient.getRadarrMovies.mockResolvedValue([]);
		const titleId = await createMovie();

		await expect(
			unmonitorWatchedTitles(
				'user-1',
				[{ titleId, seasonNumber: null, episodeNumber: null }],
				'mark-watched'
			)
		).resolves.toBeUndefined();
		expect(radarrClient.unmonitorRadarrMovies).not.toHaveBeenCalled();
		expect(console.warn).toHaveBeenCalledWith(
			expect.stringMatching(
				/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \[radarr\] Als gesehen markieren: Film fehlt: Film „Dune“ \(TMDB 438631\)$/
			)
		);
	});

	it('continues when Radarr is unreachable', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		radarrClient.getRadarrMovies.mockRejectedValue(new Error('Radarr antwortete mit 503.'));
		const titleId = await createMovie();

		await expect(
			unmonitorWatchedTitles(
				'user-1',
				[{ titleId, seasonNumber: null, episodeNumber: null }],
				'jellyfin-sync'
			)
		).resolves.toBeUndefined();
		expect(console.warn).toHaveBeenCalledWith(
			expect.stringMatching(
				/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \[radarr\] Jellyfin-Sync: Bibliothek laden fehlgeschlagen: HTTP 503$/
			)
		);
	});
});

describe('Sonarr watched unmonitor', () => {
	it('unmonitors only the watched episode and leaves the series monitored', async () => {
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const titleId = await createSeries();

		await unmonitorWatchedTitles(
			'user-1',
			[{ titleId, seasonNumber: 1, episodeNumber: 2 }],
			'mark-watched'
		);

		expect(sonarrClient.getSonarrEpisodes).toHaveBeenCalledOnce();
		expect(sonarrClient.getSonarrEpisodes).toHaveBeenCalledWith(sonarrConnection, 4);
		expect(sonarrClient.unmonitorSonarrEpisodes).toHaveBeenCalledWith(sonarrConnection, [12]);
		expect(sonarrClient.setSonarrSeriesMonitoring).not.toHaveBeenCalled();
	});

	it('batches a whole season into one episode lookup and one unmonitor call', async () => {
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const titleId = await createSeries();

		await unmonitorWatchedTitles(
			'user-1',
			[
				{ titleId, seasonNumber: 1, episodeNumber: 1 },
				{ titleId, seasonNumber: 1, episodeNumber: 2 },
				{ titleId, seasonNumber: 1, episodeNumber: 1 }
			],
			'mark-watched'
		);

		expect(sonarrClient.getSonarrSeries).toHaveBeenCalledOnce();
		expect(sonarrClient.getSonarrEpisodes).toHaveBeenCalledOnce();
		expect(sonarrClient.unmonitorSonarrEpisodes).toHaveBeenCalledOnce();
		expect(sonarrClient.unmonitorSonarrEpisodes).toHaveBeenCalledWith(sonarrConnection, [11, 12]);
		expect(sonarrClient.setSonarrSeriesMonitoring).not.toHaveBeenCalled();
	});

	it('does not unmonitor unwatched or future episodes', async () => {
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const titleId = await createSeries();

		await unmonitorWatchedTitles(
			'user-1',
			[{ titleId, seasonNumber: 1, episodeNumber: 1 }],
			'mark-watched'
		);

		const episodeIds = sonarrClient.unmonitorSonarrEpisodes.mock.calls[0]?.[1] as number[];
		expect(episodeIds).toEqual([11]);
		expect(episodeIds).not.toContain(13);
		expect(episodeIds).not.toContain(21);
	});
});

describe('household protection', () => {
	it('unmonitors a movie when no other user still needs it', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const titleId = await createMovie();
		await unmonitorWatchedTitles(
			'user-1',
			[{ titleId, seasonNumber: null, episodeNumber: null }],
			'mark-watched'
		);
		expect(radarrClient.unmonitorRadarrMovies).toHaveBeenCalledWith(radarrConnection, [9]);
	});

	it('keeps a movie monitored while another user has it planned and unwatched', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const titleId = await createMovie();
		await createUser('user-2');
		await listTitle('user-2', titleId, 'planned');

		await unmonitorWatchedTitles(
			'user-1',
			[{ titleId, seasonNumber: null, episodeNumber: null }],
			'mark-watched'
		);
		expect(radarrClient.unmonitorRadarrMovies).not.toHaveBeenCalled();
	});

	it('unmonitors a movie after the other watchlist user has already watched it', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const titleId = await createMovie();
		await createUser('user-2');
		await listTitle('user-2', titleId, 'watching');
		await db.insert(watchHistory).values({
			userId: 'user-2',
			titleId,
			watchedAt: '2026-02-02T20:00:00.000Z',
			source: 'manual'
		});

		await unmonitorWatchedTitles(
			'user-1',
			[{ titleId, seasonNumber: null, episodeNumber: null }],
			'mark-watched'
		);
		expect(radarrClient.unmonitorRadarrMovies).toHaveBeenCalledWith(radarrConnection, [9]);
	});

	it('keeps an episode monitored while another user still needs that episode', async () => {
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const titleId = await createSeries();
		await createUser('user-2');
		await listTitle('user-2', titleId, 'watching');
		await db.insert(watchHistory).values({
			userId: 'user-2',
			titleId,
			seasonNumber: 1,
			episodeNumber: 1,
			watchedAt: '2026-02-02T20:00:00.000Z',
			source: 'manual'
		});

		await unmonitorWatchedTitles(
			'user-1',
			[
				{ titleId, seasonNumber: 1, episodeNumber: 1 },
				{ titleId, seasonNumber: 1, episodeNumber: 2 }
			],
			'mark-watched'
		);

		expect(sonarrClient.unmonitorSonarrEpisodes).toHaveBeenCalledWith(sonarrConnection, [11]);
	});
});

describe('re-monitor after deleting watch history', () => {
	it('re-monitors a Radarr movie when the last watch entry is gone and the title is planned', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		radarrClient.getRadarrMovies.mockResolvedValue([{ ...radarrMovie, monitored: false }]);
		const titleId = await createMovie();
		await listTitle('user-1', titleId, 'planned');

		await remonitorAfterHistoryDelete(
			'user-1',
			{ titleId, seasonNumber: null, episodeNumber: null },
			'delete-history'
		);

		expect(radarrClient.monitorRadarrMovies).toHaveBeenCalledWith(radarrConnection, [9]);
	});

	it('does not re-monitor a movie while another watch entry remains', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		radarrClient.getRadarrMovies.mockResolvedValue([{ ...radarrMovie, monitored: false }]);
		const titleId = await createMovie();
		await listTitle('user-1', titleId, 'planned');
		await db.insert(watchHistory).values({
			userId: 'user-1',
			titleId,
			watchedAt: '2026-02-03T20:00:00.000Z',
			source: 'manual'
		});

		await remonitorAfterHistoryDelete(
			'user-1',
			{ titleId, seasonNumber: null, episodeNumber: null },
			'delete-history'
		);

		expect(radarrClient.monitorRadarrMovies).not.toHaveBeenCalled();
	});

	it('does not re-monitor when the title is not on the watchlist or watchedAction is none', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		radarrClient.getRadarrMovies.mockResolvedValue([{ ...radarrMovie, monitored: false }]);
		const titleId = await createMovie();

		await remonitorAfterHistoryDelete(
			'user-1',
			{ titleId, seasonNumber: null, episodeNumber: null },
			'delete-history'
		);
		expect(radarrClient.monitorRadarrMovies).not.toHaveBeenCalled();

		await listTitle('user-1', titleId, 'planned');
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'none' });
		await remonitorAfterHistoryDelete(
			'user-1',
			{ titleId, seasonNumber: null, episodeNumber: null },
			'delete-history'
		);
		expect(radarrClient.monitorRadarrMovies).not.toHaveBeenCalled();
	});

	it('re-monitors a Sonarr episode when the last watch entry for that episode is gone', async () => {
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		sonarrClient.getSonarrEpisodes.mockResolvedValue(
			sonarrEpisodes.map((episode) =>
				episode.episodeNumber === 2 && episode.seasonNumber === 1
					? { ...episode, monitored: false }
					: episode
			)
		);
		const titleId = await createSeries();
		await listTitle('user-1', titleId, 'watching');

		await remonitorAfterHistoryDelete(
			'user-1',
			{ titleId, seasonNumber: 1, episodeNumber: 2 },
			'delete-history'
		);

		expect(sonarrClient.monitorSonarrEpisodes).toHaveBeenCalledWith(sonarrConnection, [12]);
		expect(sonarrClient.setSonarrSeriesMonitoring).not.toHaveBeenCalled();
	});

	it('continues when Radarr fails during re-monitor', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		radarrClient.getRadarrMovies.mockRejectedValue(new Error('Radarr antwortete mit 503.'));
		const titleId = await createMovie();
		await listTitle('user-1', titleId, 'watching');

		await expect(
			remonitorAfterHistoryDelete(
				'user-1',
				{ titleId, seasonNumber: null, episodeNumber: null },
				'delete-history'
			)
		).resolves.toBeUndefined();
		expect(console.warn).toHaveBeenCalledWith(
			expect.stringMatching(
				/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \[radarr\] Verlauf löschen: Überwachung wiederherstellen fehlgeschlagen \(Film „Dune“ \(TMDB 438631\)\): HTTP 503$/
			)
		);
	});
});

describe('unmonitor existing watches after Arr add', () => {
	it('unmonitors only already watched episodes when a series is added again', async () => {
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const titleId = await createSeries();
		await db.insert(watchHistory).values([
			{
				userId: 'user-1',
				titleId,
				seasonNumber: 1,
				episodeNumber: 1,
				watchedAt: '2026-02-01T20:00:00.000Z',
				source: 'manual'
			},
			{
				userId: 'user-1',
				titleId,
				seasonNumber: 1,
				episodeNumber: 2,
				watchedAt: '2026-02-02T20:00:00.000Z',
				source: 'manual'
			}
		]);

		await unmonitorExistingWatchesAfterAdd('user-1', 'series', 70523);

		expect(sonarrClient.getSonarrEpisodes).toHaveBeenCalledWith(sonarrConnection, 4);
		expect(sonarrClient.unmonitorSonarrEpisodes).toHaveBeenCalledWith(sonarrConnection, [11, 12]);
		expect(sonarrClient.setSonarrSeriesMonitoring).not.toHaveBeenCalled();
	});
});

describe('dropped status Arr sync', () => {
	it('unmonitors a dropped movie and series when no other user still needs them', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const movieId = await createMovie();
		const seriesId = await createSeries();

		await syncArrForWatchStatusChange({
			userId: 'user-1',
			titleId: movieId,
			previousStatus: 'watching',
			nextStatus: 'dropped'
		});
		await syncArrForWatchStatusChange({
			userId: 'user-1',
			titleId: seriesId,
			previousStatus: 'watching',
			nextStatus: 'dropped'
		});

		expect(radarrClient.unmonitorRadarrMovies).toHaveBeenCalledWith(radarrConnection, [9]);
		expect(sonarrClient.setSonarrSeriesMonitoring).toHaveBeenCalledWith(
			sonarrConnection,
			4,
			expect.objectContaining({ monitored: false })
		);
		expect(sonarrClient.unmonitorSonarrEpisodes).toHaveBeenCalledWith(
			sonarrConnection,
			[11, 12, 13, 21]
		);
	});

	it('keeps a dropped title monitored while another user still has it planned or watching', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const movieId = await createMovie();
		const seriesId = await createSeries();
		await createUser('user-2');
		await listTitle('user-2', movieId, 'planned');
		await listTitle('user-2', seriesId, 'watching');

		await syncArrForWatchStatusChange({
			userId: 'user-1',
			titleId: movieId,
			previousStatus: 'planned',
			nextStatus: 'dropped'
		});
		await syncArrForWatchStatusChange({
			userId: 'user-1',
			titleId: seriesId,
			previousStatus: 'watching',
			nextStatus: 'dropped'
		});

		expect(radarrClient.unmonitorRadarrMovies).not.toHaveBeenCalled();
		expect(sonarrClient.setSonarrSeriesMonitoring).not.toHaveBeenCalled();
	});

	it('re-monitors an unwatched movie and a series when resuming from dropped', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		radarrClient.getRadarrMovies.mockResolvedValue([{ ...radarrMovie, monitored: false }]);
		sonarrClient.getSonarrSeries.mockResolvedValue([{ ...sonarrShow, monitored: false }]);
		const movieId = await createMovie();
		const seriesId = await createSeries();

		await syncArrForWatchStatusChange({
			userId: 'user-1',
			titleId: movieId,
			previousStatus: 'dropped',
			nextStatus: 'planned'
		});
		await syncArrForWatchStatusChange({
			userId: 'user-1',
			titleId: seriesId,
			previousStatus: 'dropped',
			nextStatus: 'watching'
		});

		expect(radarrClient.monitorRadarrMovies).toHaveBeenCalledWith(radarrConnection, [9]);
		expect(sonarrClient.setSonarrSeriesMonitoring).toHaveBeenCalledWith(
			sonarrConnection,
			4,
			expect.objectContaining({ monitored: true })
		);
	});

	it('re-monitors unwatched episodes and regular seasons when resuming a dropped series', async () => {
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		const unmonitored = sonarrEpisodes.map((episode) => ({ ...episode, monitored: false }));
		sonarrClient.getSonarrSeries.mockResolvedValue([{ ...sonarrShow, monitored: false }]);
		sonarrClient.getSonarrEpisodes.mockResolvedValue(unmonitored);
		const seriesId = await createSeries();
		await db.insert(watchHistory).values([
			{
				userId: 'user-1',
				titleId: seriesId,
				seasonNumber: 1,
				episodeNumber: 1,
				watchedAt: '2026-02-01T20:00:00.000Z',
				source: 'manual'
			},
			{
				userId: 'user-1',
				titleId: seriesId,
				seasonNumber: 1,
				episodeNumber: 2,
				watchedAt: '2026-02-02T20:00:00.000Z',
				source: 'manual'
			}
		]);

		await syncArrForWatchStatusChange({
			userId: 'user-1',
			titleId: seriesId,
			previousStatus: 'dropped',
			nextStatus: 'watching'
		});

		const monitoring = sonarrClient.setSonarrSeriesMonitoring.mock.calls[0]?.[2] as {
			monitored: boolean;
			seasonMonitored: (seasonNumber: number) => boolean;
		};
		expect(monitoring.monitored).toBe(true);
		expect(monitoring.seasonMonitored(0)).toBe(false);
		expect(monitoring.seasonMonitored(1)).toBe(true);
		expect(monitoring.seasonMonitored(2)).toBe(true);
		expect(sonarrClient.monitorSonarrEpisodes).toHaveBeenCalledWith(sonarrConnection, [13, 21]);
		expect(sonarrClient.unmonitorSonarrEpisodes).not.toHaveBeenCalled();
	});

	it('keeps a watched episode monitored on resume when another user still needs it', async () => {
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		sonarrClient.getSonarrSeries.mockResolvedValue([{ ...sonarrShow, monitored: false }]);
		sonarrClient.getSonarrEpisodes.mockResolvedValue(
			sonarrEpisodes.map((episode) => ({ ...episode, monitored: false }))
		);
		const seriesId = await createSeries();
		await createUser('user-2');
		await listTitle('user-2', seriesId, 'watching');
		await db.insert(watchHistory).values({
			userId: 'user-1',
			titleId: seriesId,
			seasonNumber: 1,
			episodeNumber: 1,
			watchedAt: '2026-02-01T20:00:00.000Z',
			source: 'manual'
		});

		await syncArrForWatchStatusChange({
			userId: 'user-1',
			titleId: seriesId,
			previousStatus: 'dropped',
			nextStatus: 'planned'
		});

		expect(sonarrClient.monitorSonarrEpisodes).toHaveBeenCalledWith(
			sonarrConnection,
			[11, 12, 13, 21]
		);
	});

	it('does not re-monitor a movie that was already watched when resuming from dropped', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		radarrClient.getRadarrMovies.mockResolvedValue([{ ...radarrMovie, monitored: false }]);
		const movieId = await createMovie();
		await db.insert(watchHistory).values({
			userId: 'user-1',
			titleId: movieId,
			watchedAt: '2026-02-01T20:00:00.000Z',
			source: 'manual'
		});

		await syncArrForWatchStatusChange({
			userId: 'user-1',
			titleId: movieId,
			previousStatus: 'dropped',
			nextStatus: 'watching'
		});

		expect(radarrClient.monitorRadarrMovies).not.toHaveBeenCalled();
	});

	it('continues when Sonarr is unreachable during a dropped status change', async () => {
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchedAction: 'unmonitor' });
		sonarrClient.getSonarrSeries.mockRejectedValue(new Error('Sonarr antwortete mit 503.'));
		const seriesId = await createSeries();

		await expect(
			syncArrForWatchStatusChange({
				userId: 'user-1',
				titleId: seriesId,
				previousStatus: 'watching',
				nextStatus: 'dropped'
			})
		).resolves.toBeUndefined();
		expect(console.warn).toHaveBeenCalledWith(
			expect.stringMatching(
				/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \[sonarr\] Status ändern: Statusabgleich fehlgeschlagen \(Serie „Dark“ \(TMDB 70523\)\): HTTP 503$/
			)
		);
	});
});
