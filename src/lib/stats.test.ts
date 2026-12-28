import { describe, expect, it } from 'vitest';
import {
	formatMonthLabel,
	formatWatchedDuration,
	monthKeysBetween,
	parseStatsSelection,
	statsHref,
	statsPeriodLabel,
	yearKeysBetween
} from './stats.js';

describe('parseStatsSelection', () => {
	it('defaults to the last 12 months in month view', () => {
		expect(parseStatsSelection(new URLSearchParams())).toEqual({ view: 'months', year: '12m' });
		expect(parseStatsSelection(new URLSearchParams('view=months&year=12m'))).toEqual({
			view: 'months',
			year: '12m'
		});
		expect(parseStatsSelection(new URLSearchParams('year=2024'))).toEqual({
			view: 'months',
			year: 2024
		});
		expect(parseStatsSelection(new URLSearchParams('view=years'))).toEqual({
			view: 'years',
			year: '12m'
		});
	});

	it('maps legacy period params onto the new view state', () => {
		expect(parseStatsSelection(new URLSearchParams('period=12m'))).toEqual({
			view: 'months',
			year: '12m'
		});
		expect(parseStatsSelection(new URLSearchParams('period=years'))).toEqual({
			view: 'years',
			year: '12m'
		});
		expect(parseStatsSelection(new URLSearchParams('period=all'))).toEqual({
			view: 'years',
			year: '12m'
		});
	});
});

describe('stats URL helpers', () => {
	it('keeps the default month view on a clean /stats URL', () => {
		expect(statsHref({ view: 'months', year: '12m' })).toBe('/stats');
		expect(statsHref({ view: 'months', year: 2024 })).toBe('/stats?view=months&year=2024');
		expect(statsHref({ view: 'years', year: '12m' })).toBe('/stats?view=years');
		expect(statsPeriodLabel({ view: 'months', year: 2025 })).toBe('Jahr 2025');
	});
});

describe('formatWatchedDuration', () => {
	it('formats minutes, hours, and days in German', () => {
		expect(formatWatchedDuration(0)).toBe('0 Min.');
		expect(formatWatchedDuration(45)).toBe('45 Min.');
		expect(formatWatchedDuration(90)).toBe('1 Std. 30 Min.');
		expect(formatWatchedDuration(120)).toBe('2 Std.');
		expect(formatWatchedDuration(1440)).toBe('1 Tag');
		expect(formatWatchedDuration(1500)).toBe('1 Tag 1 Std.');
		expect(formatWatchedDuration(2880)).toBe('2 Tage');
	});
});

describe('timeline keys', () => {
	it('fills inclusive month and year ranges', () => {
		expect(monthKeysBetween('2025-11', '2026-02')).toEqual([
			'2025-11',
			'2025-12',
			'2026-01',
			'2026-02'
		]);
		expect(yearKeysBetween(2024, 2026)).toEqual(['2024', '2025', '2026']);
		expect(formatMonthLabel('2026-01')).toMatch(/Jan/);
	});
});
