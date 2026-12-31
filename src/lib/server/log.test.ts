import { afterEach, describe, expect, it, vi } from 'vitest';
import { timeoutError } from './http-error.js';
import {
	createRunLogger,
	currentLogLevel,
	formatLogTimestamp,
	logInfo,
	logRequestFailure,
	logSlowRequest,
	redactSecrets,
	withLogContext
} from './log.js';

const stamped = (line: string) =>
	new RegExp(
		`^\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2} ${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`
	);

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
		expect(error.mock.calls[0]?.[0]).toMatch(
			stamped(
				'[radarr] Film hinzufügen fehlgeschlagen (Film „Dune“ (TMDB 438631)): Timeout nach 10s'
			)
		);
		expect(error.mock.calls[0]).toHaveLength(1);
	});

	it('keeps a stack for unexpected errors', () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const cause = new Error('kaputt');
		logRequestFailure('radarr', cause);
		expect(error).toHaveBeenCalledOnce();
		expect(error.mock.calls[0]?.[0]).toMatch(stamped('[radarr] Anfrage fehlgeschlagen: kaputt'));
		expect(error.mock.calls[0]?.[1]).toBe(cause);
	});

	it('hides info logs when LOG_LEVEL is error', () => {
		process.env.LOG_LEVEL = 'error';
		const info = vi.spyOn(console, 'log').mockImplementation(() => {});
		logInfo('radarr', 'Sync: 1 Filme');
		expect(info).not.toHaveBeenCalled();
	});

	it('prefixes log lines with local container time', () => {
		const previous = process.env.TZ;
		process.env.TZ = 'Europe/Berlin';
		expect(formatLogTimestamp(new Date('2026-12-31T00:39:12.000Z'))).toBe('2026-12-31 01:39:12');
		if (previous === undefined) delete process.env.TZ;
		else process.env.TZ = previous;
	});

	it('logs only slow requests', () => {
		const info = vi.spyOn(console, 'log').mockImplementation(() => {});
		logSlowRequest('/tv/86034', 1200, 'TMDB');
		expect(info).not.toHaveBeenCalled();
		logSlowRequest('/tv/86034', 31200, 'TMDB');
		expect(info.mock.calls[0]?.[0]).toMatch(
			stamped('[http] Langsame Anfrage /tv/86034 (31.2s, wartete auf TMDB)')
		);
	});

	it('keeps unchanged sync summaries quiet at info level', () => {
		const info = vi.spyOn(console, 'log').mockImplementation(() => {});
		const run = createRunLogger('jellyfin', 'Sync');
		run.start(720);
		run.done('720 Bibliothekstitel, 0 neue Filme, 0 neue Folgen, 0 neu auf der Watchlist', false);
		expect(info).not.toHaveBeenCalled();
	});
});
