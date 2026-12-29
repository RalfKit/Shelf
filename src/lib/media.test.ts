import { describe, expect, it } from 'vitest';
import { jellyfinPlayedAt } from './server/jellyfin.js';
import {
	episodeHasAired,
	historySourceBadgeClass,
	historySourceLabel,
	isHistorySource,
	normalizeHistoryWatchedAt,
	tmdbSrcset,
	tmdbStatusLabel
} from './media.js';

describe('normalizeHistoryWatchedAt', () => {
	it('keeps a real ISO timestamp', () => {
		expect(normalizeHistoryWatchedAt('2024-06-01T20:15:00.000Z')).toBe('2024-06-01T20:15:00.000Z');
	});

	it('treats empty, epoch-near, and unparsable values as unknown', () => {
		expect(normalizeHistoryWatchedAt(null)).toBeNull();
		expect(normalizeHistoryWatchedAt('')).toBeNull();
		expect(normalizeHistoryWatchedAt('   ')).toBeNull();
		expect(normalizeHistoryWatchedAt('1970-01-01T00:00:00.000Z')).toBeNull();
		expect(normalizeHistoryWatchedAt('1970-01-02T00:00:00Z')).toBeNull();
		expect(normalizeHistoryWatchedAt('0001-01-01T00:00:00Z')).toBeNull();
		expect(normalizeHistoryWatchedAt('not-a-date')).toBeNull();
	});

	it('treats unix seconds and milliseconds on or before the cutoff as unknown', () => {
		expect(normalizeHistoryWatchedAt('0')).toBeNull();
		expect(normalizeHistoryWatchedAt('86400')).toBeNull();
		expect(normalizeHistoryWatchedAt('1717272900')).toBe('1717272900');
		expect(normalizeHistoryWatchedAt('1717272900000')).toBe('1717272900000');
	});
});

describe('historySourceLabel', () => {
	it('zeigt Importquellen auf Deutsch an', () => {
		expect(historySourceLabel('import')).toBe('Import');
		expect(historySourceLabel('sofa')).toBe('Sofa');
		expect(historySourceLabel('netflix')).toBe('Netflix');
		expect(historySourceLabel('trakt')).toBe('Trakt');
		expect(historySourceLabel('jellyfin')).toBe('Jellyfin');
		expect(historySourceLabel('manual')).toBe('Manuell');
	});
});

describe('historySourceBadgeClass', () => {
	it('uses branded tints for import sources and a neutral badge otherwise', () => {
		expect(historySourceBadgeClass('netflix')).toContain('history-source-netflix');
		expect(historySourceBadgeClass('jellyfin')).toContain('history-source-jellyfin');
		expect(historySourceBadgeClass('sofa')).toContain('history-source-sofa');
		expect(historySourceBadgeClass('trakt')).toContain('history-source-trakt');
		expect(historySourceBadgeClass('manual')).toBe('badge badge-ghost badge-sm');
	});
});

describe('tmdbSrcset', () => {
	it('builds a width-based srcset for TMDB posters', () => {
		expect(tmdbSrcset('/poster.jpg', ['w185', 'w342'])).toBe(
			'https://image.tmdb.org/t/p/w185/poster.jpg 185w, https://image.tmdb.org/t/p/w342/poster.jpg 342w'
		);
		expect(tmdbSrcset(null, ['w185', 'w342'])).toBeNull();
	});
});

describe('isHistorySource', () => {
	it('accepts the stored history sources', () => {
		expect(isHistorySource('jellyfin')).toBe(true);
		expect(isHistorySource('sofa')).toBe(true);
		expect(isHistorySource('netflix')).toBe(true);
		expect(isHistorySource('trakt')).toBe(true);
		expect(isHistorySource('manual')).toBe(true);
		expect(isHistorySource('import')).toBe(true);
		expect(isHistorySource('other')).toBe(false);
	});
});

describe('tmdbStatusLabel', () => {
	it('maps TMDB release states to German labels', () => {
		expect(tmdbStatusLabel('Returning Series')).toBe('laufend');
		expect(tmdbStatusLabel('Ended')).toBe('abgeschlossen');
		expect(tmdbStatusLabel('Canceled')).toBe('abgesetzt');
		expect(tmdbStatusLabel('In Production')).toBe('in Produktion');
		expect(tmdbStatusLabel('Planned')).toBe('geplant');
		expect(tmdbStatusLabel('Released')).toBe('veröffentlicht');
		expect(tmdbStatusLabel('Post Production')).toBe('Postproduktion');
		expect(tmdbStatusLabel('Rumored')).toBe('Gerücht');
		expect(tmdbStatusLabel('Pilot')).toBe('Pilot');
	});

	it('keeps unknown values and hides empty ones', () => {
		expect(tmdbStatusLabel('Something New')).toBe('Something New');
		expect(tmdbStatusLabel('  ')).toBeNull();
		expect(tmdbStatusLabel(null)).toBeNull();
	});
});

describe('jellyfinPlayedAt', () => {
	it('keeps a real Jellyfin last-played timestamp', () => {
		expect(jellyfinPlayedAt('2024-06-01T20:15:00.000Z')).toBe('2024-06-01T20:15:00.000Z');
	});

	it('counts an episode as aired only when air_date is today or earlier', () => {
		const today = new Date(2026, 11, 29, 15, 0, 0);
		expect(episodeHasAired('2026-12-29', today)).toBe(true);
		expect(episodeHasAired('2026-12-28', today)).toBe(true);
		expect(episodeHasAired('2026-12-30', today)).toBe(false);
		expect(episodeHasAired(null, today)).toBe(false);
		expect(episodeHasAired('', today)).toBe(false);
	});

	it('drops Jellyfin placeholder dates at or before 1970-01-02', () => {
		expect(jellyfinPlayedAt(undefined)).toBeNull();
		expect(jellyfinPlayedAt('')).toBeNull();
		expect(jellyfinPlayedAt('1970-01-01T00:00:00.0000000Z')).toBeNull();
		expect(jellyfinPlayedAt('0001-01-01T00:00:00.0000000Z')).toBeNull();
		expect(jellyfinPlayedAt('0')).toBeNull();
	});
});
