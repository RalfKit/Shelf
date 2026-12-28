import { beforeEach, describe, expect, it, vi } from 'vitest';

const catalog = vi.hoisted(() => ({
	clearWatchStatus: vi.fn(),
	deleteTitleWatchHistory: vi.fn(),
	listedWatchStatus: vi.fn(),
	listedWatchStatusByTitleId: vi.fn(),
	otherUsersHavePlannedTitle: vi.fn(),
	removeWatchItem: vi.fn()
}));
const radarrConfig = vi.hoisted(() => ({
	effectiveRadarrConnection: vi.fn(),
	radarrConfigRow: vi.fn()
}));
const radarrClient = vi.hoisted(() => ({
	deleteRadarrMovie: vi.fn(),
	getRadarrMovies: vi.fn(),
	radarrErrorMessage: vi.fn((error: unknown) =>
		error instanceof Error ? error.message : 'Radarr-Fehler'
	),
	unmonitorRadarrMovie: vi.fn()
}));
const radarrSync = vi.hoisted(() => ({
	deleteRadarrMovieCache: vi.fn(),
	radarrMatchForTitle: vi.fn(),
	upsertRadarrMovie: vi.fn()
}));
const sonarrConfig = vi.hoisted(() => ({
	effectiveSonarrConnection: vi.fn(),
	sonarrConfigRow: vi.fn()
}));
const sonarrClient = vi.hoisted(() => ({
	deleteSonarrSeries: vi.fn(),
	getSonarrSeries: vi.fn(),
	sonarrErrorMessage: vi.fn((error: unknown) =>
		error instanceof Error ? error.message : 'Sonarr-Fehler'
	),
	unmonitorSonarrSeries: vi.fn()
}));
const sonarrSync = vi.hoisted(() => ({
	deleteSonarrSeriesCache: vi.fn(),
	resolveTvdbId: vi.fn(),
	sonarrMatchForTitle: vi.fn(),
	upsertSonarrSeries: vi.fn()
}));

vi.mock('./catalog.js', () => catalog);
vi.mock('./radarr-config.js', () => radarrConfig);
vi.mock('./radarr.js', () => radarrClient);
vi.mock('./radarr-sync.js', () => radarrSync);
vi.mock('./sonarr-config.js', () => sonarrConfig);
vi.mock('./sonarr.js', () => sonarrClient);
vi.mock('./sonarr-sync.js', () => sonarrSync);

const { autoRemovePlannedTitle, removeWatchlistTitle } = await import('./arr-remove.js');

const radarrConnection = { url: 'http://radarr', apiKey: 'key' };
const sonarrConnection = { url: 'http://sonarr', apiKey: 'key' };

beforeEach(() => {
	vi.clearAllMocks();
	catalog.otherUsersHavePlannedTitle.mockResolvedValue(false);
	catalog.listedWatchStatus.mockResolvedValue({
		titleId: 11,
		status: 'planned',
		kind: 'movie',
		tmdbId: 438631
	});
	radarrConfig.effectiveRadarrConnection.mockResolvedValue(radarrConnection);
	radarrConfig.radarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'none' });
	radarrSync.radarrMatchForTitle.mockResolvedValue({
		radarrId: 9,
		tmdbId: 438631,
		title: 'Dune'
	});
	radarrClient.unmonitorRadarrMovie.mockResolvedValue({
		id: 9,
		title: 'Dune',
		titleSlug: 'dune',
		tmdbId: 438631,
		monitored: false,
		hasFile: true,
		status: 'released',
		path: '/movies/Dune'
	});

	sonarrConfig.effectiveSonarrConnection.mockResolvedValue(sonarrConnection);
	sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'none' });
	sonarrSync.sonarrMatchForTitle.mockResolvedValue({
		sonarrId: 4,
		tmdbId: 70523,
		title: 'Dark'
	});
	sonarrClient.unmonitorSonarrSeries.mockResolvedValue({
		id: 4,
		title: 'Dark',
		titleSlug: 'dark',
		tvdbId: 100,
		tmdbId: 70523,
		monitored: false,
		status: 'continuing',
		path: '/tv/Dark',
		episodeFileCount: 3,
		episodeCount: 8
	});
});

describe('autoRemovePlannedTitle', () => {
	it('does nothing in Radarr or Sonarr when the admin action is none', async () => {
		await expect(
			autoRemovePlannedTitle({
				userId: 'user-1',
				mediaType: 'movie',
				tmdbId: 438631,
				titleId: 11,
				previousStatus: 'planned'
			})
		).resolves.toBeNull();
		await expect(
			autoRemovePlannedTitle({
				userId: 'user-1',
				mediaType: 'tv',
				tmdbId: 70523,
				titleId: 12,
				previousStatus: 'planned'
			})
		).resolves.toBeNull();
		expect(radarrClient.unmonitorRadarrMovie).not.toHaveBeenCalled();
		expect(radarrClient.deleteRadarrMovie).not.toHaveBeenCalled();
		expect(sonarrClient.unmonitorSonarrSeries).not.toHaveBeenCalled();
		expect(sonarrClient.deleteSonarrSeries).not.toHaveBeenCalled();
	});

	it('unmonitors a Radarr movie and a Sonarr series', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'unmonitor' });
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'unmonitor' });

		await expect(
			autoRemovePlannedTitle({
				userId: 'user-1',
				mediaType: 'movie',
				tmdbId: 438631,
				titleId: 11,
				previousStatus: 'planned'
			})
		).resolves.toEqual({
			notice: 'Von der Merkliste entfernt. Dune ist in Radarr jetzt nicht überwacht.',
			noticeOk: true
		});
		await expect(
			autoRemovePlannedTitle({
				userId: 'user-1',
				mediaType: 'tv',
				tmdbId: 70523,
				titleId: 12,
				previousStatus: 'planned'
			})
		).resolves.toEqual({
			notice: 'Von der Merkliste entfernt. Dark ist in Sonarr jetzt nicht überwacht.',
			noticeOk: true
		});
		expect(radarrClient.unmonitorRadarrMovie).toHaveBeenCalledWith(radarrConnection, 9);
		expect(sonarrClient.unmonitorSonarrSeries).toHaveBeenCalledWith(sonarrConnection, 4);
	});

	it('deletes from Radarr and Sonarr without removing files', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'delete' });
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'delete' });

		await autoRemovePlannedTitle({
			userId: 'user-1',
			mediaType: 'movie',
			tmdbId: 438631,
			titleId: 11,
			previousStatus: 'planned'
		});
		await autoRemovePlannedTitle({
			userId: 'user-1',
			mediaType: 'tv',
			tmdbId: 70523,
			titleId: 12,
			previousStatus: 'planned'
		});

		expect(radarrClient.deleteRadarrMovie).toHaveBeenCalledWith(radarrConnection, 9);
		expect(sonarrClient.deleteSonarrSeries).toHaveBeenCalledWith(sonarrConnection, 4);
		expect(radarrClient.deleteRadarrMovie.mock.calls[0]?.[0]).toEqual(radarrConnection);
	});

	it('skips unmonitor and delete when another user still has the title as planned or watching', async () => {
		catalog.otherUsersHavePlannedTitle.mockResolvedValue(true);
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'delete' });
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'unmonitor' });

		await expect(
			autoRemovePlannedTitle({
				userId: 'user-1',
				mediaType: 'movie',
				tmdbId: 438631,
				titleId: 11,
				previousStatus: 'planned'
			})
		).resolves.toEqual({
			notice:
				'Von der Merkliste entfernt. Der Titel bleibt in Radarr, weil ihn noch jemand auf der Merkliste hat.',
			noticeOk: true
		});
		await autoRemovePlannedTitle({
			userId: 'user-1',
			mediaType: 'tv',
			tmdbId: 70523,
			titleId: 12,
			previousStatus: 'planned'
		});
		expect(radarrClient.deleteRadarrMovie).not.toHaveBeenCalled();
		expect(sonarrClient.unmonitorSonarrSeries).not.toHaveBeenCalled();
	});

	it('treats a missing Radarr or Sonarr title as a no-op', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'delete' });
		sonarrConfig.sonarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'unmonitor' });
		radarrSync.radarrMatchForTitle.mockResolvedValue(null);
		radarrClient.getRadarrMovies.mockResolvedValue([]);
		sonarrSync.sonarrMatchForTitle.mockResolvedValue(null);
		sonarrClient.getSonarrSeries.mockResolvedValue([]);
		sonarrSync.resolveTvdbId.mockResolvedValue(100);

		await expect(
			autoRemovePlannedTitle({
				userId: 'user-1',
				mediaType: 'movie',
				tmdbId: 438631,
				titleId: 11,
				previousStatus: 'planned'
			})
		).resolves.toBeNull();
		await expect(
			autoRemovePlannedTitle({
				userId: 'user-1',
				mediaType: 'tv',
				tmdbId: 70523,
				titleId: 12,
				previousStatus: 'planned'
			})
		).resolves.toBeNull();
	});

	it('still reports a German notice when Radarr or Sonarr is unreachable', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'unmonitor' });
		radarrClient.unmonitorRadarrMovie.mockRejectedValue(new Error('Radarr antwortete mit 503.'));

		await expect(
			autoRemovePlannedTitle({
				userId: 'user-1',
				mediaType: 'movie',
				tmdbId: 438631,
				titleId: 11,
				previousStatus: 'planned'
			})
		).resolves.toEqual({
			notice:
				'Von der Merkliste entfernt. Radarr konnte den Titel nicht aktualisieren: Radarr antwortete mit 503.',
			noticeOk: false
		});
	});

	it('runs the remove action for watched, watching, paused, and dropped titles', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'delete' });
		for (const previousStatus of ['watched', 'watching', 'paused', 'dropped'] as const) {
			radarrClient.deleteRadarrMovie.mockClear();
			await autoRemovePlannedTitle({
				userId: 'user-1',
				mediaType: 'movie',
				tmdbId: 438631,
				titleId: 11,
				previousStatus
			});
			expect(radarrClient.deleteRadarrMovie).toHaveBeenCalledWith(radarrConnection, 9);
		}
	});

	it('still skips Arr changes for non-planned titles when another user is watching', async () => {
		catalog.otherUsersHavePlannedTitle.mockResolvedValue(true);
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'delete' });
		await expect(
			autoRemovePlannedTitle({
				userId: 'user-1',
				mediaType: 'movie',
				tmdbId: 438631,
				titleId: 11,
				previousStatus: 'watched'
			})
		).resolves.toEqual({
			notice:
				'Von der Merkliste entfernt. Der Titel bleibt in Radarr, weil ihn noch jemand auf der Merkliste hat.',
			noticeOk: true
		});
		expect(radarrClient.deleteRadarrMovie).not.toHaveBeenCalled();
	});
});

describe('removeWatchlistTitle', () => {
	it('removes the Shelf entry even when Radarr fails', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({ watchlistRemoveAction: 'delete' });
		radarrClient.deleteRadarrMovie.mockRejectedValue(new Error('Radarr antwortete mit 503.'));

		await expect(removeWatchlistTitle('user-1', 'movie', 438631)).resolves.toEqual({
			notice:
				'Von der Merkliste entfernt. Radarr konnte den Titel nicht aktualisieren: Radarr antwortete mit 503.',
			noticeOk: false
		});
		expect(catalog.clearWatchStatus).toHaveBeenCalledWith('user-1', 'movie', 438631);
		expect(catalog.deleteTitleWatchHistory).not.toHaveBeenCalled();
	});

	it('keeps watch history by default and deletes it only when requested', async () => {
		await removeWatchlistTitle('user-1', 'movie', 438631);
		expect(catalog.deleteTitleWatchHistory).not.toHaveBeenCalled();

		await removeWatchlistTitle('user-1', 'movie', 438631, { deleteHistory: true });
		expect(catalog.deleteTitleWatchHistory).toHaveBeenCalledWith('user-1', 11);
	});
});
