import { describe, expect, it } from 'vitest';
import {
	detectDateOrder,
	matchEpisode,
	netflixWatchedAt,
	formatNetflixCsv,
	parseNetflixCsv,
	parseNetflixDate,
	parseNetflixTitle,
	pickTitleMatch,
	repeatedShowPrefixes,
	resolveDateOrder
} from './netflix-activity.js';
import { normalizeHistoryWatchedAt } from './media.js';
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

	it('round-trips unmatched rows through a quoted Title,Date CSV', () => {
		const csv = formatNetflixCsv([
			{ title: 'Hello, World', date: '12/12/26' },
			{ title: 'Say "Hi"', date: '13/12/26' }
		]);
		expect(csv.startsWith('Title,Date\n')).toBe(true);
		const parsed = parseNetflixCsv(csv);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.rows.map((row) => ({ title: row.title, date: row.date }))).toEqual([
			{ title: 'Hello, World', date: '12/12/26' },
			{ title: 'Say "Hi"', date: '13/12/26' }
		]);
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

	it('stores day-only watches at local midnight', () => {
		expect(netflixWatchedAt('2026-12-12')).toBe('2026-12-12T00:00:00');
		expect(normalizeHistoryWatchedAt('2026-12-12T00:00:00')).toBe('2026-12-12T00:00:00');
	});
});

describe('localized Netflix titles', () => {
	it('parses German Staffel rows from the sample export', () => {
		expect(parseNetflixTitle('Blue Box: Staffel 1: Trotzdem')).toMatchObject({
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
		expect(parseNetflixTitle('Mission: Impossible')).toMatchObject({
			kind: 'maybe',
			title: 'Mission: Impossible',
			showTitle: 'Mission',
			episodeTitle: 'Impossible'
		});
	});

	it('parses ordinal seasons, Ausgabe, Roman parts, and episode numbers', () => {
		expect(parseNetflixTitle('Dark: 2nd Staffel: Lies')).toMatchObject({
			kind: 'episode',
			seasonNumber: 2
		});
		expect(
			parseNetflixTitle('Love, Death & Robots: Ausgabe 4: Die Nacht der Mini-Toten')
		).toMatchObject({
			kind: 'episode',
			seasonNumber: 4
		});
		expect(parseNetflixTitle('Lupin: Teil I: Kapitel 1')).toMatchObject({
			kind: 'episode',
			seasonNumber: 1
		});
		expect(parseNetflixTitle('Show: Staffel 1: Folge V')).toMatchObject({
			kind: 'episode',
			episodeNumber: 5
		});
		expect(parseNetflixTitle('Show: Staffel 1: Kapitel 5')).toMatchObject({
			kind: 'episode',
			episodeNumber: 5
		});
		expect(parseNetflixTitle('Show: Staffel 1: Kapitel neun: Huckepack')).toMatchObject({
			kind: 'episode',
			episodeNumber: 9,
			episodeTitle: 'Huckepack'
		});
	});

	it('parses repeated show-title season segments and 2-segment episodes', () => {
		expect(parseNetflixTitle('Ted: Ted – Staffel 1: Der Mann ohne Hals')).toMatchObject({
			kind: 'episode',
			showTitle: 'Ted',
			seasonNumber: 1
		});
		expect(
			parseNetflixTitle('Stranger Things: Stranger Things 4: Kapitel neun: Huckepack')
		).toMatchObject({
			kind: 'episode',
			seasonNumber: 4,
			episodeNumber: 9
		});
		expect(parseNetflixTitle('Sword Art Online: Sword Art Online II: Folge 1')).toMatchObject({
			kind: 'episode',
			seasonNumber: 2
		});
		expect(parseNetflixTitle('GIGN: Folge 6')).toMatchObject({
			kind: 'episode',
			showTitle: 'GIGN',
			seasonNumber: 1,
			episodeNumber: 6
		});
		expect(parseNetflixTitle('Edens Zero: Jemand, der voller Liebe ist')).toMatchObject({
			kind: 'maybe',
			showTitle: 'Edens Zero',
			episodeTitle: 'Jemand, der voller Liebe ist'
		});
		expect(
			repeatedShowPrefixes([
				'Edens Zero: Jemand, der voller Liebe ist',
				'Edens Zero: Ein anderer Titel'
			]).has('edens zero')
		).toBe(true);
	});

	it('matches titles and episodes after normalization', () => {
		expect(pickTitleMatch('Blue Box', [{ id: 1, title: 'Blue Box' }])).toMatchObject({
			status: 'matched'
		});
		expect(
			pickTitleMatch('Travelers – Die Reisenden', [
				{ id: 2, title: 'Travelers', originalTitle: 'Travelers' }
			])
		).toMatchObject({ status: 'matched' });
		expect(
			matchEpisode('Trotzdem', null, [
				{ episodeNumber: 1, names: ['Trotzdem', 'Nevertheless'] },
				{ episodeNumber: 2, names: ['Achterbahn'] }
			])
		).toMatchObject({ status: 'matched', episode: { episodeNumber: 1 } });
	});

	it('does not treat short substrings as episode matches', () => {
		expect(
			matchEpisode('Ordnung', null, [
				{ episodeNumber: 1, names: ['Die Illusion der Ordnung'] },
				{ episodeNumber: 2, names: ['Ordnung'] }
			])
		).toMatchObject({ status: 'matched', episode: { episodeNumber: 2 } });
		expect(matchEpisode('Der', null, [{ episodeNumber: 1, names: ['Der Anfang'] }])).toMatchObject({
			status: 'unmatched'
		});
	});
});

describe('Netflix day-only dedup', () => {
	it('skips the same calendar day and nearby timestamps, but keeps another day', () => {
		const existing = [{ watchedAt: '2026-12-12T20:15:00.000Z' }];
		expect(shouldSkipNetflixWatch(existing, '2026-12-12', '2026-12-12T00:00:00', 30)).toBe(true);
		expect(shouldSkipNetflixWatch(existing, '2026-12-13', '2026-12-13T00:00:00', 30)).toBe(false);
		expect(
			shouldSkipNetflixWatch(
				[{ watchedAt: '2026-12-12T00:10:00' }],
				'2026-12-12',
				'2026-12-12T00:00:00',
				30
			)
		).toBe(true);
	});
});
