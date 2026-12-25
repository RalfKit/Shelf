import { describe, expect, it } from 'vitest';
import {
	formatMonthLabel,
	formatWatchedDuration,
	monthKeysBetween,
	parseStatsPeriod,
	yearKeysBetween
} from './stats.js';

describe('parseStatsPeriod', () => {
	it('defaults unknown values to the last 12 months', () => {
		expect(parseStatsPeriod(null)).toBe('12m');
		expect(parseStatsPeriod('week')).toBe('12m');
		expect(parseStatsPeriod('years')).toBe('years');
		expect(parseStatsPeriod('all')).toBe('all');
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
