import { describe, expect, it } from 'vitest';
import {
	detectDateOrder,
	matchEpisode,
	parseNetflixCsv,
	parseNetflixDate,
	parseNetflixTitle,
	pickTitleMatch,
	resolveDateOrder
} from './netflix-activity.js';
import { shouldSkipNetflixWatch } from './server/watch-insert.js';

const sampleCsv = `\uFEFFTitle,Date\r\n"Blue Box: Staffel 1: Trotzdem","12/12/26"\r\n"Blue Box: Staffel 1: Achterbahn","12/12/26"\r\n"Blue Box: Staffel 1: Rotieren","12/12/26"\r\n"Blue Box: Staffel 1: Inota!","12/12/26"\r\n`;

describe('parseNetflixCsv', () => {
	it('reads BOM, quotes, and CRLF from a Viewing Activity export', () => {
		const parsed = parseNetflixCsv(sampleCsv);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.rows).toHaveLength(4);
		expect(parsed.rows[0]).toEqual({
			title: 'Blue Box: Staffel 1: Trotzdem',
			date: '12/12/26',
			line: 2
		});
	});

	it('keeps quoted commas and escaped quotes', () => {
		const parsed = parseNetflixCsv(
			'Title,Date\n"Hello, World","01/02/26"\n"Say ""Hi""","03/02/26"\n'
		);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.rows.map((row) => row.title)).toEqual(['Hello, World', 'Say "Hi"']);
	});
});

describe('Netflix date detection', () => {
	it('detects DMY when a day is greater than 12', () => {
		expect(detectDateOrder(['13/12/26', '12/12/26'])).toMatchObject({ order: 'dmy' });
		expect(parseNetflixDate('13/12/26', 'dmy')).toBe('2026-12-13');
	});

	it('detects MDY when a second number is greater than 12', () => {
		expect(detectDateOrder(['12/13/26', '12/12/26'])).toMatchObject({ order: 'mdy' });
		expect(parseNetflixDate('12/13/26', 'mdy')).toBe('2026-12-13');
	});

	it('treats dotted dates as DMY and ISO dates as calendar days', () => {
		expect(parseNetflixDate('12.12.26', 'mdy')).toBe('2026-12-12');
		expect(parseNetflixDate('12.12.2026', 'mdy')).toBe('2026-12-12');
		expect(parseNetflixDate('2026-12-12', 'mdy')).toBe('2026-12-12');
	});

	it('falls back to DMY when every slash date is ambiguous', () => {
		expect(detectDateOrder(['12/12/26'])).toMatchObject({ ambiguous: true, order: null });
		expect(resolveDateOrder(['12/12/26'], 'auto')).toEqual({ ok: true, order: 'dmy' });
	});
});

describe('localized Netflix titles', () => {
	it('parses German Staffel rows from the sample export', () => {
		expect(parseNetflixTitle('Blue Box: Staffel 1: Trotzdem')).toEqual({
			kind: 'episode',
			showTitle: 'Blue Box',
			seasonNumber: 1,
			episodeTitle: 'Trotzdem',
			episodeNumber: null
		});
	});

	it('parses other season labels and keeps colon movie titles intact', () => {
		expect(parseNetflixTitle('Dark: Season 2: Lies')).toMatchObject({
			kind: 'episode',
			showTitle: 'Dark',
			seasonNumber: 2,
			episodeTitle: 'Lies'
		});
		expect(parseNetflixTitle('La Casa de Papel: Temporada 1: Efectuar lo acordado')).toMatchObject({
			kind: 'episode',
			seasonNumber: 1
		});
		expect(parseNetflixTitle('Lupin: Partie 2: Chapitre 1')).toMatchObject({
			kind: 'episode',
			seasonNumber: 2
		});
		expect(parseNetflixTitle('Show: Miniserie: Folge 1: Start')).toMatchObject({
			kind: 'episode',
			seasonNumber: 1,
			episodeNumber: 1,
			episodeTitle: 'Start'
		});
		expect(parseNetflixTitle('Mission: Impossible')).toEqual({
			kind: 'movie',
			title: 'Mission: Impossible'
		});
	});

	it('matches titles and episodes after normalization', () => {
		expect(pickTitleMatch('Blue Box', [{ id: 1, title: 'Blue Box' }])).toMatchObject({
			status: 'matched'
		});
		expect(
			matchEpisode('Trotzdem', null, [
				{ episodeNumber: 1, name: 'Trotzdem' },
				{ episodeNumber: 2, name: 'Achterbahn' }
			])
		).toMatchObject({ status: 'matched', episode: { episodeNumber: 1 } });
	});
});

describe('Netflix day-only dedup', () => {
	it('skips the same calendar day and nearby timestamps, but keeps another day', () => {
		const existing = [{ watchedAt: '2026-12-12T20:15:00.000Z' }];
		expect(shouldSkipNetflixWatch(existing, '2026-12-12', '2026-12-12T12:00:00.000Z', 30)).toBe(
			true
		);
		expect(shouldSkipNetflixWatch(existing, '2026-12-13', '2026-12-13T12:00:00.000Z', 30)).toBe(
			false
		);
		expect(
			shouldSkipNetflixWatch(
				[{ watchedAt: '2026-12-12T12:10:00.000Z' }],
				'2026-12-12',
				'2026-12-12T12:00:00.000Z',
				30
			)
		).toBe(true);
	});
});
