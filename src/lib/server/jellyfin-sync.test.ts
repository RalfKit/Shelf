import { describe, expect, it } from 'vitest';
import {
	alreadyImportedWatch,
	jellyfinPlayAlreadyHandled,
	nearbyJellyfinWatch,
	shouldAdvanceJellyfinHandledPlay
} from './watch-insert.js';

describe('jellyfin duplicate window', () => {
	it('treats LastPlayedDate updates inside the window as the same watch', () => {
		const existing = [{ watchedAt: '2024-06-01T20:00:00.000Z' }];
		expect(alreadyImportedWatch(existing, '2024-06-01T20:12:00.000Z', 30)).toBe(true);
		expect(alreadyImportedWatch(existing, '2024-06-01T20:31:00.000Z', 30)).toBe(false);
	});

	it('picks the later nearby jellyfin row so the end timestamp can replace the earlier one', () => {
		const match = nearbyJellyfinWatch(
			[
				{ id: 1, source: 'jellyfin', watchedAt: '2024-06-01T20:00:00.000Z' },
				{ id: 2, source: 'trakt', watchedAt: '2024-06-01T20:05:00.000Z' },
				{ id: 3, source: 'jellyfin', watchedAt: '2024-06-01T20:10:00.000Z' }
			],
			'2024-06-01T20:17:00.000Z',
			30
		);
		expect(match).toEqual({
			id: 3,
			source: 'jellyfin',
			watchedAt: '2024-06-01T20:10:00.000Z'
		});
	});
});

describe('deleted jellyfin history', () => {
	it('does not treat a missing handled play as already imported', () => {
		expect(jellyfinPlayAlreadyHandled(null, '2024-06-01T20:00:00.000Z', 30)).toBe(false);
	});

	it('skips a deleted jellyfin play even when the remaining manual time is outside the window', () => {
		const remaining = [{ watchedAt: '2024-06-01T22:00:00.000Z' }];
		expect(alreadyImportedWatch(remaining, '2024-06-01T20:00:00.000Z', 30)).toBe(false);
		expect(
			jellyfinPlayAlreadyHandled(
				{ lastPlayedAt: '2024-06-01T20:00:00.000Z' },
				'2024-06-01T20:00:00.000Z',
				30
			)
		).toBe(true);
	});

	it('keeps a deleted jellyfin play skipped until LastPlayedDate moves past the window', () => {
		const handled = { lastPlayedAt: '2024-06-01T20:00:00.000Z' };
		expect(jellyfinPlayAlreadyHandled(handled, '2024-06-01T20:00:00.000Z', 30)).toBe(true);
		expect(jellyfinPlayAlreadyHandled(handled, '2024-06-01T20:12:00.000Z', 30)).toBe(true);
		expect(jellyfinPlayAlreadyHandled(handled, '2024-06-01T20:31:00.000Z', 30)).toBe(false);
	});

	it('still skips a deleted undated jellyfin play', () => {
		expect(jellyfinPlayAlreadyHandled({ lastPlayedAt: null }, null, 30)).toBe(true);
		expect(jellyfinPlayAlreadyHandled({ lastPlayedAt: null }, '2024-06-01T20:00:00.000Z', 30)).toBe(
			false
		);
	});

	it('advances the handled timestamp only for a newer play', () => {
		expect(
			shouldAdvanceJellyfinHandledPlay('2024-06-01T20:00:00.000Z', '2024-06-01T20:00:00.000Z')
		).toBe(false);
		expect(
			shouldAdvanceJellyfinHandledPlay('2024-06-01T20:00:00.000Z', '2024-06-01T21:00:00.000Z')
		).toBe(true);
		expect(
			shouldAdvanceJellyfinHandledPlay('2024-06-01T21:00:00.000Z', '2024-06-01T20:00:00.000Z')
		).toBe(false);
	});
});
