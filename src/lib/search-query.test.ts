import { describe, expect, it } from 'vitest';
import { parseTrailingSearchYear } from './search-query.js';

const now = new Date('2026-12-29T00:00:00Z');

describe('parseTrailingSearchYear', () => {
	it('reads a trailing four-digit year in parentheses', () => {
		expect(parseTrailingSearchYear('Dune (2021)', now)).toEqual({ title: 'Dune', year: '2021' });
		expect(parseTrailingSearchYear('The Office (2005)', now)).toEqual({
			title: 'The Office',
			year: '2005'
		});
		expect(parseTrailingSearchYear('Dune(2021)', now)).toEqual({ title: 'Dune', year: '2021' });
		expect(parseTrailingSearchYear('  Dune (2021)  ', now)).toEqual({
			title: 'Dune',
			year: '2021'
		});
	});

	it('accepts years from 1870 through next year', () => {
		expect(parseTrailingSearchYear('Film (1870)', now)).toEqual({ title: 'Film', year: '1870' });
		expect(parseTrailingSearchYear('Film (2027)', now)).toEqual({ title: 'Film', year: '2027' });
	});

	it('ignores years outside the plausible range and other parentheses', () => {
		expect(parseTrailingSearchYear('Film (1869)', now)).toBeNull();
		expect(parseTrailingSearchYear('Film (2028)', now)).toBeNull();
		expect(parseTrailingSearchYear('Film (21)', now)).toBeNull();
		expect(parseTrailingSearchYear('Film (2021) Remastered', now)).toBeNull();
		expect(parseTrailingSearchYear("Movie (Director's Cut)", now)).toBeNull();
		expect(parseTrailingSearchYear('2001: A Space Odyssey', now)).toBeNull();
		expect(parseTrailingSearchYear('(2021)', now)).toBeNull();
		expect(parseTrailingSearchYear('Dune', now)).toBeNull();
	});
});
