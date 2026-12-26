import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteRadarrMovie } from './radarr.js';
import { deleteSonarrSeries } from './sonarr.js';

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
});
