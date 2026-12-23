import { describe, expect, it } from 'vitest';
import { shouldSkipWatchInsert } from './watch-insert.js';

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
