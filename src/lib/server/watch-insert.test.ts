import { describe, expect, it } from 'vitest';
import {
	clampWatchDuplicateWindowMinutes,
	decideImportedWatch,
	hasNearbyWatch,
	importSummaryWithUndatedUpdates,
	shouldSkipWatchInsert,
	watchTimestampsWithinWindow
} from './watch-insert.js';

describe('shouldSkipWatchInsert', () => {
	it('skips a second undated watch for the same item', () => {
		expect(shouldSkipWatchInsert([{ watchedAt: null }], null)).toBe(true);
		expect(shouldSkipWatchInsert([{ watchedAt: '2024-06-01T00:00:00.000Z' }], null)).toBe(false);
	});

	it('skips a dated watch only when the same timestamp already exists', () => {
		const existing = [{ watchedAt: '2024-06-01T00:00:00.000Z' }, { watchedAt: null }];
		expect(shouldSkipWatchInsert(existing, '2024-06-01T00:00:00.000Z')).toBe(true);
		expect(shouldSkipWatchInsert(existing, '2024-06-02T00:00:00.000Z')).toBe(false);
	});
});

describe('watch duplicate window', () => {
	it('treats timestamps inside the configured window as the same watch', () => {
		expect(
			watchTimestampsWithinWindow('2024-06-01T20:00:00.000Z', '2024-06-01T20:17:00.000Z', 30)
		).toBe(true);
		expect(
			watchTimestampsWithinWindow('2024-06-01T20:00:00.000Z', '2024-06-01T20:31:00.000Z', 30)
		).toBe(false);
	});

	it('keeps older rewatches that fall outside the window', () => {
		const existing = [{ watchedAt: '2024-06-02T20:00:00.000Z' }];
		expect(hasNearbyWatch(existing, '2024-06-01T20:00:00.000Z', 30)).toBe(false);
		expect(hasNearbyWatch(existing, '2024-06-02T20:10:00.000Z', 30)).toBe(true);
	});

	it('falls back to the default window for invalid values', () => {
		expect(clampWatchDuplicateWindowMinutes(30)).toBe(30);
		expect(clampWatchDuplicateWindowMinutes(-1)).toBe(30);
		expect(clampWatchDuplicateWindowMinutes(12.5)).toBe(30);
	});
});

describe('decideImportedWatch', () => {
	const undated = [{ id: 1, watchedAt: null }];

	it('updates a single undated watch when the flag is on', () => {
		expect(
			decideImportedWatch({
				existing: undated,
				watchedAt: '2024-06-01T20:00:00.000Z',
				replaceUndated: true,
				duplicate: false
			})
		).toEqual({ action: 'update', id: 1 });
	});

	it('inserts a dated watch beside an undated row when the flag is off', () => {
		expect(
			decideImportedWatch({
				existing: undated,
				watchedAt: '2024-06-01T20:00:00.000Z',
				replaceUndated: false,
				duplicate: false
			})
		).toEqual({ action: 'insert' });
	});

	it('replaces only the first undated row and inserts later rewatches', () => {
		const existing = [{ id: 1, watchedAt: null as string | null }];
		const first = decideImportedWatch({
			existing,
			watchedAt: '2024-06-01T20:00:00.000Z',
			replaceUndated: true,
			duplicate: false
		});
		expect(first).toEqual({ action: 'update', id: 1 });
		existing[0].watchedAt = '2024-06-01T20:00:00.000Z';
		expect(
			decideImportedWatch({
				existing,
				watchedAt: '2024-06-08T20:00:00.000Z',
				replaceUndated: true,
				duplicate: false
			})
		).toEqual({ action: 'insert' });
	});

	it('skips when the target date already exists, even if an undated row is present', () => {
		expect(
			decideImportedWatch({
				existing: [
					{ id: 1, watchedAt: null },
					{ id: 2, watchedAt: '2024-06-01T20:00:00.000Z' }
				],
				watchedAt: '2024-06-01T20:00:00.000Z',
				replaceUndated: true,
				duplicate: true
			})
		).toEqual({ action: 'skip' });
		expect(
			decideImportedWatch({
				existing: [
					{ id: 1, watchedAt: null },
					{ id: 2, watchedAt: '2024-06-01T20:00:00.000Z' }
				],
				watchedAt: '2024-06-01T20:00:00.000Z',
				replaceUndated: true,
				duplicate: false
			})
		).toEqual({ action: 'skip' });
	});

	it('appends the undated update count to the import summary', () => {
		expect(importSummaryWithUndatedUpdates('2 Filme, 0 übersprungen', 0)).toBe(
			'2 Filme, 0 übersprungen'
		);
		expect(importSummaryWithUndatedUpdates('2 Filme, 0 übersprungen', 3)).toBe(
			'2 Filme, 0 übersprungen, 3 ohne Datum aktualisiert'
		);
	});
});
