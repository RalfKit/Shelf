import { afterEach, describe, expect, it, vi } from 'vitest';
import { addRadarrMovie, getRadarrMovies, lookupRadarrMovieByTmdb } from './radarr.js';
import { withLogContext } from './log.js';

const connection = { url: 'http://radarr.local', apiKey: 'secret-key', timeoutMs: 50 };

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function timeoutFetch() {
	return vi.fn((_url: URL, init?: { signal?: AbortSignal }) => {
		return new Promise((_, reject) => {
			const abort = () => {
				const error = new Error('The operation was aborted due to timeout');
				error.name = 'TimeoutError';
				reject(error);
			};
			if (init?.signal?.aborted) abort();
			else init?.signal?.addEventListener('abort', abort, { once: true });
		});
	});
}

describe('Radarr request logging', () => {
	it('logs a timeout as a one-liner with title context and no stack', async () => {
		vi.stubGlobal('fetch', timeoutFetch());
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});

		await expect(
			withLogContext(
				{ action: 'Film hinzufügen', title: 'Dune', tmdbId: 438631, mediaType: 'movie' },
				() => lookupRadarrMovieByTmdb(connection, 438631)
			)
		).rejects.toThrow(/Timeout nach/);

		expect(error).toHaveBeenCalled();
		const line = String(error.mock.calls[0]?.[0] ?? '');
		expect(line).toMatch(
			/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \[radarr\] Film hinzufügen fehlgeschlagen \(Film „Dune“ \(TMDB 438631\)\): Timeout nach 50ms$/
		);
		expect(error.mock.calls[0]).toHaveLength(1);
		expect(line).not.toContain('secret-key');
		expect(line).not.toContain('api');
	});

	it('logs connection refused without a stack', async () => {
		const cause = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:7878'), {
			code: 'ECONNREFUSED'
		});
		const failure = new TypeError('fetch failed');
		failure.cause = cause;
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(failure));
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});

		await expect(
			withLogContext({ action: 'Sofa-Import' }, () => getRadarrMovies(connection))
		).rejects.toThrow(/Verbindung abgelehnt/);

		expect(error.mock.calls[0]?.[0]).toMatch(
			/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \[radarr\] Sofa-Import fehlgeschlagen: Verbindung abgelehnt$/
		);
	});

	it('logs HTTP errors with status and keeps add payload secrets out of the log', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue({
				status: 503,
				text: async () => 'unavailable'
			})
		);
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});

		await expect(
			withLogContext(
				{ action: 'Film hinzufügen', title: 'Dune', tmdbId: 438631, mediaType: 'movie' },
				() =>
					addRadarrMovie(
						connection,
						{ title: 'Dune', tmdbId: 438631 },
						{
							rootFolderPath: '/movies',
							qualityProfileId: 1,
							minimumAvailability: 'released',
							searchForMovie: false
						}
					)
			)
		).rejects.toThrow(/antwortete mit 503/);

		expect(error.mock.calls[0]?.[0]).toMatch(
			/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \[radarr\] Film hinzufügen fehlgeschlagen \(Film „Dune“ \(TMDB 438631\)\): HTTP 503$/
		);
	});
});
