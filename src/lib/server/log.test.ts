import { afterEach, describe, expect, it, vi } from 'vitest';
import { timeoutError } from './http-error.js';
import {
	currentLogLevel,
	logInfo,
	logRequestFailure,
	redactSecrets,
	withLogContext
} from './log.js';

afterEach(() => {
	vi.restoreAllMocks();
	delete process.env.LOG_LEVEL;
});

describe('server logging', () => {
	it('defaults to info and accepts LOG_LEVEL', () => {
		expect(currentLogLevel()).toBe('info');
		process.env.LOG_LEVEL = 'debug';
		expect(currentLogLevel()).toBe('debug');
	});

	it('redacts API keys in query strings and headers', () => {
		expect(
			redactSecrets('https://api.themoviedb.org/3/movie/1?api_key=secret-key&language=de')
		).toBe('https://api.themoviedb.org/3/movie/1?api_key=***&language=de');
		expect(redactSecrets('Authorization: Bearer abc.def')).toBe('Authorization: Bearer ***');
	});

	it('writes contextual timeout failures without a stack', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		await withLogContext(
			{ action: 'Film hinzufügen', title: 'Dune', tmdbId: 438631, mediaType: 'movie' },
			async () => {
				logRequestFailure('radarr', timeoutError(10000), { timeoutMs: 10000 });
			}
		);
		expect(error).toHaveBeenCalledOnce();
		expect(error.mock.calls[0]).toEqual([
			'[radarr] Film hinzufügen fehlgeschlagen (Film „Dune“ (TMDB 438631)): Timeout nach 10s'
		]);
	});

	it('keeps a stack for unexpected errors', () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const cause = new Error('kaputt');
		logRequestFailure('radarr', cause);
		expect(error).toHaveBeenCalledOnce();
		expect(error.mock.calls[0]?.[0]).toBe('[radarr] Anfrage fehlgeschlagen: kaputt');
		expect(error.mock.calls[0]?.[1]).toBe(cause);
	});

	it('hides info logs when LOG_LEVEL is error', () => {
		process.env.LOG_LEVEL = 'error';
		const info = vi.spyOn(console, 'log').mockImplementation(() => {});
		logInfo('radarr', 'Sync: 1 Filme');
		expect(info).not.toHaveBeenCalled();
	});
});
