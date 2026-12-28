import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteRadarrMovie, unmonitorRadarrMovies } from './radarr.js';
import { deleteSonarrSeries, getSonarrEpisodes, unmonitorSonarrEpisodes } from './sonarr.js';

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('Arr delete requests', () => {
	it('deletes a Radarr movie with deleteFiles=false', async () => {
		const fetchMock = vi.fn().mockResolvedValue({
			status: 200,
			text: async () => ''
		});
		vi.stubGlobal('fetch', fetchMock);

		await deleteRadarrMovie({ url: 'http://radarr.local', apiKey: 'key' }, 9);

		expect(fetchMock).toHaveBeenCalledOnce();
		const url = fetchMock.mock.calls[0]?.[0] as URL;
		expect(String(url)).toBe('http://radarr.local/api/v3/movie/9?deleteFiles=false');
		expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'DELETE' });
	});

	it('deletes a Sonarr series with deleteFiles=false', async () => {
		const fetchMock = vi.fn().mockResolvedValue({
			status: 200,
			text: async () => ''
		});
		vi.stubGlobal('fetch', fetchMock);

		await deleteSonarrSeries({ url: 'http://sonarr.local', apiKey: 'key' }, 4);

		expect(fetchMock).toHaveBeenCalledOnce();
		const url = fetchMock.mock.calls[0]?.[0] as URL;
		expect(String(url)).toBe('http://sonarr.local/api/v3/series/4?deleteFiles=false');
		expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'DELETE' });
	});

	it('unmonitors Radarr movies through the editor without deleting files', async () => {
		const fetchMock = vi.fn().mockResolvedValue({
			status: 200,
			text: async () => '{}'
		});
		vi.stubGlobal('fetch', fetchMock);

		await unmonitorRadarrMovies({ url: 'http://radarr.local', apiKey: 'key' }, [9, 9, 10]);

		expect(fetchMock).toHaveBeenCalledOnce();
		const url = fetchMock.mock.calls[0]?.[0] as URL;
		expect(String(url)).toBe('http://radarr.local/api/v3/movie/editor');
		expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
			method: 'PUT',
			body: JSON.stringify({ movieIds: [9, 10], monitored: false })
		});
	});

	it('unmonitors Sonarr episodes through episode/monitor and never the series', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce({
				status: 200,
				text: async () =>
					JSON.stringify([
						{
							id: 11,
							seriesId: 4,
							seasonNumber: 1,
							episodeNumber: 1,
							monitored: true
						},
						{
							id: 12,
							seriesId: 4,
							seasonNumber: 1,
							episodeNumber: 2,
							monitored: true
						}
					])
			})
			.mockResolvedValueOnce({
				status: 200,
				text: async () => '[]'
			});
		vi.stubGlobal('fetch', fetchMock);

		const episodes = await getSonarrEpisodes({ url: 'http://sonarr.local', apiKey: 'key' }, 4);
		await unmonitorSonarrEpisodes(
			{ url: 'http://sonarr.local', apiKey: 'key' },
			episodes.map((episode) => episode.id)
		);

		expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
			'http://sonarr.local/api/v3/episode?seriesId=4'
		);
		expect(String(fetchMock.mock.calls[1]?.[0])).toBe('http://sonarr.local/api/v3/episode/monitor');
		expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
			method: 'PUT',
			body: JSON.stringify({ episodeIds: [11, 12], monitored: false })
		});
		expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('/api/v3/series/'))).toBe(
			false
		);
	});
});
