import { beforeEach, describe, expect, it, vi } from 'vitest';

const radarrConfig = vi.hoisted(() => ({
	effectiveRadarrConnection: vi.fn(),
	radarrConfigRow: vi.fn()
}));
const radarrClient = vi.hoisted(() => ({
	addRadarrMovie: vi.fn(),
	getRadarrMovies: vi.fn(),
	lookupRadarrMovieByTmdb: vi.fn(),
	radarrErrorMessage: vi.fn((error: unknown) =>
		error instanceof Error ? error.message : 'Radarr-Fehler'
	)
}));
const radarrSync = vi.hoisted(() => ({
	radarrMatchForTitle: vi.fn(),
	upsertRadarrMovie: vi.fn()
}));
const sonarrConfig = vi.hoisted(() => ({
	effectiveSonarrConnection: vi.fn(),
	sonarrConfigRow: vi.fn()
}));
const sonarrClient = vi.hoisted(() => ({
	addSonarrSeries: vi.fn(),
	getSonarrSeries: vi.fn(),
	lookupSonarrSeriesByTvdb: vi.fn(),
	searchSonarrSeries: vi.fn(),
	sonarrErrorMessage: vi.fn((error: unknown) =>
		error instanceof Error ? error.message : 'Sonarr-Fehler'
	)
}));
const arrUnmonitor = vi.hoisted(() => ({
	shouldAddMovieUnmonitored: vi.fn(),
	shouldDeferSonarrSearchOnAdd: vi.fn(),
	unmonitorExistingWatchesAfterAdd: vi.fn()
}));
const sonarrSync = vi.hoisted(() => ({
	resolveTvdbId: vi.fn(),
	sonarrMatchForTitle: vi.fn(),
	upsertSonarrSeries: vi.fn()
}));
const catalog = vi.hoisted(() => ({
	findTitle: vi.fn(),
	metadataLanguageFor: vi.fn(),
	upsertTitle: vi.fn()
}));
const sonarrPending = vi.hoisted(() => ({
	clearSonarrPendingAdd: vi.fn(),
	listSonarrPendingAdds: vi.fn(),
	rememberSonarrPendingAdd: vi.fn(),
	sonarrPendingAdd: vi.fn(),
	watchlistUserForPendingSeries: vi.fn()
}));
const tmdb = vi.hoisted(() => ({
	getTitle: vi.fn(),
	tmdbLanguage: vi.fn((value: string) => value)
}));

vi.mock('./radarr-config.js', () => radarrConfig);
vi.mock('./radarr.js', () => radarrClient);
vi.mock('./radarr-sync.js', () => radarrSync);
vi.mock('./sonarr-config.js', () => sonarrConfig);
vi.mock('./sonarr.js', () => sonarrClient);
vi.mock('./sonarr-sync.js', () => sonarrSync);
vi.mock('./catalog.js', () => catalog);
vi.mock('./tmdb.js', () => tmdb);
vi.mock('./arr-unmonitor.js', () => arrUnmonitor);
vi.mock('./sonarr-pending.js', () => sonarrPending);

const {
	addMovieToRadarrLibrary,
	addSeriesToSonarrLibrary,
	autoAddPlannedTitle,
	retryPendingSonarrAdds,
	sonarrPendingAddMessage
} = await import('./arr-add.js');

const radarrConnection = { url: 'http://radarr', apiKey: 'key' };
const sonarrConnection = { url: 'http://sonarr', apiKey: 'key' };

beforeEach(() => {
	vi.clearAllMocks();
	radarrConfig.effectiveRadarrConnection.mockResolvedValue(radarrConnection);
	radarrConfig.radarrConfigRow.mockResolvedValue({
		rootFolderPath: '/movies',
		qualityProfileId: 1,
		minimumAvailability: 'released',
		searchOnAdd: true
	});
	radarrSync.radarrMatchForTitle.mockResolvedValue(null);
	radarrClient.lookupRadarrMovieByTmdb.mockResolvedValue({ title: 'Dune', tmdbId: 438631 });
	radarrClient.addRadarrMovie.mockResolvedValue({
		id: 9,
		title: 'Dune',
		titleSlug: 'dune',
		tmdbId: 438631,
		monitored: true,
		hasFile: false,
		status: 'released',
		path: '/movies/Dune'
	});
	catalog.findTitle.mockResolvedValue({ id: 1, tmdbId: 438631, tvdbId: 100 });
	catalog.metadataLanguageFor.mockResolvedValue('de');

	sonarrConfig.effectiveSonarrConnection.mockResolvedValue(sonarrConnection);
	sonarrConfig.sonarrConfigRow.mockResolvedValue({
		rootFolderPath: '/tv',
		qualityProfileId: 2,
		defaultMonitor: 'all',
		searchOnAdd: true
	});
	sonarrSync.sonarrMatchForTitle.mockResolvedValue(null);
	sonarrSync.resolveTvdbId.mockResolvedValue(100);
	sonarrClient.lookupSonarrSeriesByTvdb.mockResolvedValue({ title: 'Dark', tvdbId: 100 });
	arrUnmonitor.shouldAddMovieUnmonitored.mockResolvedValue(false);
	arrUnmonitor.shouldDeferSonarrSearchOnAdd.mockResolvedValue(false);
	arrUnmonitor.unmonitorExistingWatchesAfterAdd.mockResolvedValue(undefined);
	sonarrPending.clearSonarrPendingAdd.mockResolvedValue(undefined);
	sonarrPending.rememberSonarrPendingAdd.mockResolvedValue(undefined);
	sonarrPending.listSonarrPendingAdds.mockResolvedValue([]);
	sonarrPending.sonarrPendingAdd.mockResolvedValue(null);
	sonarrPending.watchlistUserForPendingSeries.mockResolvedValue('user-1');
	sonarrClient.searchSonarrSeries.mockResolvedValue(undefined);
	sonarrClient.addSonarrSeries.mockResolvedValue({
		id: 4,
		title: 'Dark',
		titleSlug: 'dark',
		tvdbId: 100,
		tmdbId: 70523,
		monitored: true,
		status: 'continuing',
		path: '/tv/Dark',
		episodeFileCount: 0,
		episodeCount: 8
	});
});

describe('autoAddPlannedTitle', () => {
	it('adds a planned movie to Radarr when defaults are configured', async () => {
		const notice = await autoAddPlannedTitle({
			userId: 'user-1',
			mediaType: 'movie',
			tmdbId: 438631,
			status: 'planned'
		});

		expect(radarrClient.addRadarrMovie).toHaveBeenCalledOnce();
		expect(notice).toEqual({
			notice: 'Zur Watchlist hinzugefügt. Dune wurde zu Radarr hinzugefügt.',
			noticeOk: true
		});
	});

	it('adds a planned series to Sonarr when defaults are configured', async () => {
		const notice = await autoAddPlannedTitle({
			userId: 'user-1',
			mediaType: 'tv',
			tmdbId: 70523,
			status: 'planned'
		});

		expect(sonarrClient.addSonarrSeries).toHaveBeenCalledOnce();
		expect(notice).toEqual({
			notice: 'Zur Watchlist hinzugefügt. Dark wurde zu Sonarr hinzugefügt.',
			noticeOk: true
		});
	});

	it('skips auto-add when the default root folder or quality profile is missing', async () => {
		radarrConfig.radarrConfigRow.mockResolvedValue({
			rootFolderPath: null,
			qualityProfileId: 1,
			minimumAvailability: 'released',
			searchOnAdd: true
		});
		sonarrConfig.sonarrConfigRow.mockResolvedValue({
			rootFolderPath: '/tv',
			qualityProfileId: null,
			defaultMonitor: 'all',
			searchOnAdd: true
		});

		await expect(
			autoAddPlannedTitle({
				userId: 'user-1',
				mediaType: 'movie',
				tmdbId: 438631,
				status: 'planned'
			})
		).resolves.toBeNull();
		await expect(
			autoAddPlannedTitle({
				userId: 'user-1',
				mediaType: 'tv',
				tmdbId: 70523,
				status: 'planned'
			})
		).resolves.toBeNull();
		expect(radarrClient.addRadarrMovie).not.toHaveBeenCalled();
		expect(sonarrClient.addSonarrSeries).not.toHaveBeenCalled();
	});

	it('skips auto-add when the watch status is not planned', async () => {
		await expect(
			autoAddPlannedTitle({
				userId: 'user-1',
				mediaType: 'movie',
				tmdbId: 438631,
				status: 'watched'
			})
		).resolves.toBeNull();
		expect(radarrClient.lookupRadarrMovieByTmdb).not.toHaveBeenCalled();
		expect(radarrClient.addRadarrMovie).not.toHaveBeenCalled();
	});

	it('keeps a failed Radarr add from throwing and reports it in German', async () => {
		radarrClient.addRadarrMovie.mockRejectedValue(new Error('Radarr antwortete mit 503.'));

		await expect(
			autoAddPlannedTitle({
				userId: 'user-1',
				mediaType: 'movie',
				tmdbId: 438631,
				status: 'planned'
			})
		).resolves.toEqual({
			notice:
				'Zur Watchlist hinzugefügt. Radarr konnte den Titel nicht übernehmen: Radarr antwortete mit 503.',
			noticeOk: false
		});
	});

	it('treats an already existing Radarr movie as synced', async () => {
		const error = new Error('Radarr antwortete mit 400.') as Error & { body: string };
		error.body = 'This movie has already been added';
		radarrClient.addRadarrMovie.mockRejectedValue(error);
		radarrClient.getRadarrMovies.mockResolvedValue([
			{
				id: 9,
				title: 'Dune',
				titleSlug: 'dune',
				tmdbId: 438631,
				monitored: true,
				hasFile: false,
				status: 'released',
				path: '/movies/Dune'
			}
		]);

		await expect(addMovieToRadarrLibrary(438631, 'user-1')).resolves.toEqual({
			status: 'exists',
			title: 'Dune'
		});
		await expect(
			autoAddPlannedTitle({
				userId: 'user-1',
				mediaType: 'movie',
				tmdbId: 438631,
				status: 'planned'
			})
		).resolves.toEqual({
			notice: 'Zur Watchlist hinzugefügt. Dune ist bereits in Radarr.',
			noticeOk: true
		});
	});

	it('treats an already existing Sonarr series as synced', async () => {
		sonarrSync.sonarrMatchForTitle.mockResolvedValue({ title: 'Dark' });

		await expect(addSeriesToSonarrLibrary(70523, 'user-1')).resolves.toEqual({
			status: 'exists',
			title: 'Dark'
		});
		expect(sonarrClient.addSonarrSeries).not.toHaveBeenCalled();
		expect(arrUnmonitor.unmonitorExistingWatchesAfterAdd).toHaveBeenCalledWith(
			'user-1',
			'series',
			70523
		);
	});

	it('unmonitors already watched episodes after re-adding a series to Sonarr', async () => {
		arrUnmonitor.shouldDeferSonarrSearchOnAdd.mockResolvedValue(true);

		await expect(addSeriesToSonarrLibrary(70523, 'user-1')).resolves.toEqual({
			status: 'added',
			title: 'Dark'
		});

		expect(sonarrClient.addSonarrSeries).toHaveBeenCalledWith(
			sonarrConnection,
			{ title: 'Dark', tvdbId: 100 },
			expect.objectContaining({ searchForMissingEpisodes: false })
		);
		expect(arrUnmonitor.unmonitorExistingWatchesAfterAdd).toHaveBeenCalledWith(
			'user-1',
			'series',
			70523
		);
		expect(sonarrClient.searchSonarrSeries).toHaveBeenCalledWith(sonarrConnection, 4);
		expect(arrUnmonitor.unmonitorExistingWatchesAfterAdd.mock.invocationCallOrder[0]).toBeLessThan(
			sonarrClient.searchSonarrSeries.mock.invocationCallOrder[0]
		);
	});

	it('keeps a series pending when TMDB has no TVDB ID and explains the automatic retry', async () => {
		catalog.findTitle.mockResolvedValue({
			id: 1,
			tmdbId: 347386,
			tvdbId: null,
			title: 'Mera × Death: The Strange Love Between Me and the Reaper'
		});
		sonarrSync.resolveTvdbId.mockResolvedValue(null);

		await expect(
			autoAddPlannedTitle({
				userId: 'user-1',
				mediaType: 'tv',
				tmdbId: 347386,
				status: 'planned'
			})
		).resolves.toEqual({
			notice: `Zur Watchlist hinzugefügt. ${sonarrPendingAddMessage}`,
			noticeOk: false
		});
		expect(sonarrPending.rememberSonarrPendingAdd).toHaveBeenCalledWith(347386, 'user-1');
		expect(sonarrClient.addSonarrSeries).not.toHaveBeenCalled();
	});

	it('adds a pending series later once a TVDB ID is available', async () => {
		sonarrPending.listSonarrPendingAdds.mockResolvedValue([
			{ tmdbId: 347386, userId: 'user-1', createdAt: '2027-01-01T00:00:00.000Z' }
		]);
		catalog.findTitle.mockResolvedValue({
			id: 1,
			tmdbId: 347386,
			tvdbId: 454545,
			title: 'Mera × Death: The Strange Love Between Me and the Reaper'
		});
		sonarrSync.resolveTvdbId.mockResolvedValue(454545);
		sonarrClient.lookupSonarrSeriesByTvdb.mockResolvedValue({
			title: 'Mera × Death: The Strange Love Between Me and the Reaper',
			tvdbId: 454545
		});
		sonarrClient.addSonarrSeries.mockResolvedValue({
			id: 8,
			title: 'Mera × Death: The Strange Love Between Me and the Reaper',
			titleSlug: 'mera-death',
			tvdbId: 454545,
			tmdbId: 347386,
			monitored: true,
			status: 'upcoming',
			path: '/tv/Mera',
			episodeFileCount: 0,
			episodeCount: 0
		});
		const info = vi.spyOn(console, 'log').mockImplementation(() => {});

		await retryPendingSonarrAdds();

		expect(sonarrClient.addSonarrSeries).toHaveBeenCalledOnce();
		expect(sonarrPending.clearSonarrPendingAdd).toHaveBeenCalledWith(347386);
		expect(info.mock.calls.some((call) => String(call[0]).includes('nachträglich zu Sonarr'))).toBe(
			true
		);
		info.mockRestore();
	});

	it('adds an already watched movie to Radarr unmonitored and without searching', async () => {
		arrUnmonitor.shouldAddMovieUnmonitored.mockResolvedValue(true);

		await expect(addMovieToRadarrLibrary(438631, 'user-1')).resolves.toEqual({
			status: 'added',
			title: 'Dune'
		});
		expect(radarrClient.addRadarrMovie).toHaveBeenCalledWith(
			radarrConnection,
			{ title: 'Dune', tmdbId: 438631 },
			expect.objectContaining({ monitored: false, searchForMovie: false })
		);
	});
});
