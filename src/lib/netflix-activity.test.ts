import { describe, expect, it } from 'vitest';
import {
	detectDateOrder,
	matchEpisode,
	netflixDirectMatchPlan,
	netflixEpisodeTitle,
	netflixWatchedAt,
	formatNetflixCsv,
	unmatchedNetflixRow,
	parseNetflixCsv,
	parseNetflixDate,
	applyRecognizedNetflixShow,
	parseNetflixEpisodeList,
	parseNetflixMediaType,
	parseNetflixTitle,
	parseTmdbReference,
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
			line: 2,
			tmdbId: null,
			tmdbType: null,
			type: null,
			season: null,
			episode: null,
			episodes: [],
			episodeRaw: '',
			episodeInvalid: false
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

	it('round-trips unmatched rows through a quoted helper-column CSV', () => {
		const csv = formatNetflixCsv([
			{ title: 'Hello, World', date: '12/12/26' },
			{ title: 'Say "Hi"', date: '13/12/26' }
		]);
		expect(csv.startsWith('Title,Date,TMDB_ID,Type,Season,Episode\n')).toBe(true);
		expect(csv).toContain('"Hello, World","2026-12-12",,,,');
		const parsed = parseNetflixCsv(csv);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.rows.map((row) => ({ title: row.title, date: row.date }))).toEqual([
			{ title: 'Hello, World', date: '2026-12-12' },
			{ title: 'Say "Hi"', date: '2026-12-13' }
		]);
	});

	it('exports unmatched rows with ISO dates and empty helper columns', () => {
		const csv = formatNetflixCsv([{ title: 'Show: Named Arc: Pilot', date: '01/15/26' }]);
		expect(csv).toBe(
			'Title,Date,TMDB_ID,Type,Season,Episode\n"Show: Named Arc: Pilot","2026-01-15",,,,'
		);
	});

	it('keeps standard 2-column Netflix CSVs backwards compatible', () => {
		const parsed = parseNetflixCsv('Title,Date\n"Inception","2026-12-12"\n');
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.rows[0]).toMatchObject({
			title: 'Inception',
			date: '2026-12-12',
			tmdbId: null,
			season: null,
			episode: null
		});
	});

	it('parses ISO dates, DD.MM.YYYY, semicolon files, and optional helper columns', () => {
		expect(parseNetflixDate('2026-01-15', 'mdy')).toBe('2026-01-15');
		expect(parseNetflixDate('15.01.2026', 'mdy')).toBe('2026-01-15');

		const semicolon = parseNetflixCsv(
			'Title;Date;TMDB_ID;Type;Season;Episode\n"Hello, World";15.01.2026;27205;Film;;\n'
		);
		expect(semicolon.ok).toBe(true);
		if (!semicolon.ok) return;
		expect(semicolon.rows[0]).toMatchObject({
			title: 'Hello, World',
			date: '15.01.2026',
			tmdbId: 27205,
			type: 'movie'
		});

		const hinted = parseNetflixCsv(
			[
				'title,date,tmdb_id,type,season,episode',
				'"Show: Named Arc: Pilot","2026-01-15","https://www.themoviedb.org/tv/1399-game-of-thrones",,2,',
				'"Inception","2026-01-16","https://www.themoviedb.org/movie/27205-inception",,,',
				'"Show: Named Arc: Next","2026-01-17",1399,serie,2,3',
				'"Special","2026-01-18",1399,tv,0,1'
			].join('\n')
		);
		expect(hinted.ok).toBe(true);
		if (!hinted.ok) return;
		expect(hinted.rows[0]).toMatchObject({
			tmdbId: 1399,
			tmdbType: 'tv',
			type: null,
			season: 2,
			episode: null
		});
		expect(hinted.rows[1]).toMatchObject({ tmdbId: 27205, tmdbType: 'movie' });
		expect(hinted.rows[2]).toMatchObject({
			tmdbId: 1399,
			type: 'tv',
			season: 2,
			episode: 3,
			episodes: [3]
		});
		expect(hinted.rows[3]).toMatchObject({ season: 0, episode: 1, episodes: [1] });

		const combined = parseNetflixCsv(
			'Title,Date,TMDB_ID,Type,Season,Episode\n"Show: Combined","2026-01-15",1399,tv,1,"1+2"\n'
		);
		expect(combined.ok).toBe(true);
		if (!combined.ok) return;
		expect(combined.rows[0]).toMatchObject({
			tmdbId: 1399,
			season: 1,
			episode: 1,
			episodes: [1, 2],
			episodeRaw: '1+2'
		});
	});
});

describe('parseNetflixEpisodeList', () => {
	it('parses combined episodes, spaced lists, ranges, and duplicates', () => {
		expect(parseNetflixEpisodeList('1')).toEqual([1]);
		expect(parseNetflixEpisodeList('1+2')).toEqual([1, 2]);
		expect(parseNetflixEpisodeList('1 + 2 + 3')).toEqual([1, 2, 3]);
		expect(parseNetflixEpisodeList('1 2')).toEqual([1, 2]);
		expect(parseNetflixEpisodeList('1|2')).toEqual([1, 2]);
		expect(parseNetflixEpisodeList('1,2')).toEqual([1, 2]);
		expect(parseNetflixEpisodeList('1-3')).toEqual([1, 2, 3]);
		expect(parseNetflixEpisodeList('1+2+2')).toEqual([1, 2]);
		expect(parseNetflixEpisodeList('0+1')).toEqual([0, 1]);
		expect(parseNetflixEpisodeList('')).toEqual([]);
	});

	it('rejects invalid episode strings', () => {
		expect(parseNetflixEpisodeList('abc')).toBeNull();
		expect(parseNetflixEpisodeList('1+')).toBeNull();
		expect(parseNetflixEpisodeList('1++2')).toBeNull();
		expect(parseNetflixEpisodeList('3-1')).toBeNull();
		expect(parseNetflixEpisodeList('1.5')).toBeNull();
		expect(parseNetflixEpisodeList('Folge 1')).toBeNull();
	});
});

describe('Netflix TMDB helper matching', () => {
	it('extracts TMDB IDs and types from numbers and URLs', () => {
		expect(parseTmdbReference('1399')).toEqual({ id: 1399, type: null });
		expect(parseTmdbReference('https://www.themoviedb.org/tv/1399-game-of-thrones')).toEqual({
			id: 1399,
			type: 'tv'
		});
		expect(parseTmdbReference('https://www.themoviedb.org/movie/27205-inception')).toEqual({
			id: 27205,
			type: 'movie'
		});
		expect(parseNetflixMediaType('Series')).toBe('tv');
		expect(parseNetflixMediaType('Film')).toBe('movie');
	});

	it('plans direct matches for TMDB_ID, season, and episode hints', () => {
		const base = {
			title: 'Show: Named Arc: Pilot',
			date: '2026-01-15',
			line: 2,
			tmdbType: null,
			type: null,
			episode: null,
			episodes: [] as number[],
			episodeRaw: '',
			episodeInvalid: false
		};
		expect(netflixDirectMatchPlan({ ...base, tmdbId: null, season: null })).toEqual({
			mode: 'search'
		});
		expect(
			netflixDirectMatchPlan({
				...base,
				title: 'Inception',
				tmdbId: 27205,
				tmdbType: 'movie',
				season: null
			})
		).toEqual({ mode: 'movie', tmdbId: 27205 });
		expect(
			netflixDirectMatchPlan({
				...base,
				tmdbId: 1399,
				tmdbType: 'tv',
				season: 2,
				episode: 3,
				episodes: [3]
			})
		).toEqual({ mode: 'tv-episode', tmdbId: 1399, season: 2, episodes: [3] });
		expect(
			netflixDirectMatchPlan({
				...base,
				tmdbId: 1399,
				tmdbType: 'tv',
				season: 2,
				episode: 1,
				episodes: [1, 2]
			})
		).toEqual({ mode: 'tv-episode', tmdbId: 1399, season: 2, episodes: [1, 2] });
		expect(
			netflixDirectMatchPlan({ ...base, tmdbId: 1399, tmdbType: 'tv', season: 2, episode: null })
		).toEqual({
			mode: 'tv-season',
			tmdbId: 1399,
			season: 2,
			episodeTitle: 'Pilot'
		});
		expect(
			netflixDirectMatchPlan({ ...base, tmdbId: 1399, tmdbType: 'tv', season: null, episode: null })
		).toEqual({ mode: 'tv-series', tmdbId: 1399 });
	});

	it('matches an episode title inside one named season', () => {
		expect(netflixEpisodeTitle('Show: Named Arc: Pilot')).toBe('Pilot');
		expect(netflixEpisodeTitle('Standalone Title')).toBe('Standalone Title');
		expect(
			matchEpisode(netflixEpisodeTitle('Show: Named Arc: Pilot'), null, [
				{ episodeNumber: 1, names: ['Pilot', 'Pilotfolge'] },
				{ episodeNumber: 2, names: ['Next'] }
			])
		).toMatchObject({ status: 'matched', episode: { episodeNumber: 1 } });
	});

	it('pre-fills recognized show fields on unmatched CSV rows', () => {
		const row = applyRecognizedNetflixShow(
			{
				title: 'Blue Box: Staffel 4: Unbekannte Folge',
				date: '2026-01-15',
				line: 2,
				tmdbId: null,
				tmdbType: null,
				type: null,
				season: null,
				episode: null,
				episodes: [],
				episodeRaw: '',
				episodeInvalid: false
			},
			{ tmdbId: 220542, type: 'tv', season: 4 }
		);
		expect(formatNetflixCsv([unmatchedNetflixRow(row, 'dmy')])).toContain(
			'"Blue Box: Staffel 4: Unbekannte Folge","2026-01-15","220542","tv","4",'
		);
		expect(
			applyRecognizedNetflixShow(
				{
					title: 'Blue Box: Staffel 4: Unbekannte Folge',
					date: '2026-01-15',
					line: 2,
					tmdbId: null,
					tmdbType: null,
					type: null,
					season: null,
					episode: null,
					episodes: [],
					episodeRaw: '',
					episodeInvalid: false
				},
				null
			)
		).toMatchObject({ tmdbId: null, type: null, season: null });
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

	it('parses hyphenated 2-digit-year dates like slash dates', () => {
		expect(detectDateOrder(['11-27-26', '11-12-26'])).toMatchObject({ order: 'mdy' });
		expect(parseNetflixDate('11-27-26', 'mdy')).toBe('2026-11-27');
		expect(detectDateOrder(['27-11-26', '12-11-26'])).toMatchObject({ order: 'dmy' });
		expect(parseNetflixDate('05-12-26', 'dmy')).toBe('2026-12-05');
		expect(parseNetflixDate('05-12-26', 'mdy')).toBe('2026-05-12');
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
