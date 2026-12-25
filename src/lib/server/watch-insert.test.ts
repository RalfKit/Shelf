import { describe, expect, it } from 'vitest';
import {
	clampWatchDuplicateWindowMinutes,
	hasNearbyWatch,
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
