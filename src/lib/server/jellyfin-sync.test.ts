import { describe, expect, it } from 'vitest';
import { alreadyImportedWatch, nearbyJellyfinWatch } from './watch-insert.js';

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
