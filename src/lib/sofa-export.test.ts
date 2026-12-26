import { describe, expect, it } from 'vitest';
import { hasNearbyWatch } from './server/watch-insert.js';
import {
	parseSofaExport,
	shouldUpgradeLibraryStatus,
	sofaLibraryWatchStatus,
	sofaStarsToShelfScore,
	sofaVersionError
} from './sofa-export.js';

const validExport = {
	version: 1,
	exportedAt: '2026-12-12T10:00:00.000Z',
	user: { name: 'Ralf', email: 'ralf@example.com' },
	library: [
		{
			tmdbId: 1,
			title: 'Film',
			year: 2020,
			type: 'movie',
			status: 'watchlist',
			addedAt: '2026-01-01T00:00:00.000Z'
		}
	],
	movieWatches: [{ tmdbId: 1, title: 'Film', year: 2020, watchedAt: '2026-12-12T20:00:00.000Z' }],
	episodeWatches: [
		{
			showTmdbId: 2,
			showTitle: 'Serie',
			showYear: 2021,
			seasonNumber: 1,
			episodeNumber: 3,
			episodeName: 'Folge',
			watchedAt: '2026-12-12T21:00:00.000Z'
		}
	],
	ratings: [
		{ tmdbId: 1, title: 'Film', year: 2020, type: 'movie', rating: 4, ratedAt: '2026-12-12' }
	]
};

describe('parseSofaExport', () => {
	it('accepts a version 1 export', () => {
		const parsed = parseSofaExport(JSON.stringify(validExport));
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.data.library).toHaveLength(1);
		expect(parsed.data.movieWatches).toHaveLength(1);
		expect(parsed.data.episodeWatches[0]?.episodeNumber).toBe(3);
	});

	it('rejects a missing or unsupported version', () => {
		expect(parseSofaExport({ ...validExport, version: undefined })).toEqual({
			ok: false,
			error: sofaVersionError
		});
		expect(parseSofaExport({ ...validExport, version: 2 })).toEqual({
			ok: false,
			error: sofaVersionError
		});
		expect(parseSofaExport({ ...validExport, version: '1' })).toEqual({
			ok: false,
			error: sofaVersionError
		});
	});
});

describe('sofa ratings and library status', () => {
	it('maps whole stars to the 1-10 Shelf scale and skips unrated zeros', () => {
		expect(sofaStarsToShelfScore(0)).toBeNull();
		expect(sofaStarsToShelfScore(1)).toBe(2);
		expect(sofaStarsToShelfScore(5)).toBe(10);
		expect(sofaStarsToShelfScore(6)).toBeNull();
	});

	it('does not downgrade an existing better status', () => {
		expect(sofaLibraryWatchStatus('watchlist')).toBe('planned');
		expect(shouldUpgradeLibraryStatus('watched', 'planned', null)).toBe(false);
		expect(shouldUpgradeLibraryStatus('planned', 'watched', null)).toBe(true);
		expect(shouldUpgradeLibraryStatus('watching', 'watched', 'paused')).toBe(false);
	});
});

describe('sofa watch dedup', () => {
	it('skips watches inside the duplicate window and keeps later rewatches', () => {
		const existing = [{ watchedAt: '2026-12-12T20:00:00.000Z' }];
		expect(hasNearbyWatch(existing, '2026-12-12T20:20:00.000Z', 30)).toBe(true);
		expect(hasNearbyWatch(existing, '2026-12-13T20:00:00.000Z', 30)).toBe(false);
	});
});
