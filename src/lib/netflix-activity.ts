export type DateOrder = 'dmy' | 'mdy';
export type DateOrderChoice = DateOrder | 'auto';
export type NetflixMediaType = 'movie' | 'tv';

export type NetflixCsvRow = {
	title: string;
	date: string;
	line: number;
	tmdbId: number | null;
	tmdbType: NetflixMediaType | null;
	type: NetflixMediaType | null;
	season: number | null;
	episode: number | null;
	episodes: number[];
	episodeRaw: string;
	episodeInvalid: boolean;
};

export type NetflixUnmatchedRow = {
	title: string;
	date: string;
	tmdbId?: string;
	type?: string;
	season?: string;
	episode?: string;
};

export type NetflixDirectMatchPlan =
	| { mode: 'search' }
	| { mode: 'movie'; tmdbId: number }
	| { mode: 'tv-episode'; tmdbId: number; season: number; episodes: number[] }
	| { mode: 'tv-season'; tmdbId: number; season: number; episodeTitle: string }
	| { mode: 'tv-series'; tmdbId: number };

export type NetflixTitleParse =
	| { kind: 'movie'; title: string }
	| {
			kind: 'episode';
			showTitle: string;
			showTitles: string[];
			seasonNumber: number | null;
			episodeTitle: string;
			episodeNumber: number | null;
			special: boolean;
	  }
	| {
			kind: 'maybe';
			title: string;
			showTitle: string;
			showTitles: string[];
			episodeTitle: string;
			episodeNumber: number | null;
			special: boolean;
	  };

export type TitleCandidate = {
	id: number;
	title: string;
	originalTitle?: string | null;
	year?: string | null;
	popularity?: number;
	voteCount?: number;
};

export type EpisodeCandidate = {
	episodeNumber: number;
	name?: string;
	names?: string[];
};

const romanValues: Record<string, number> = {
	i: 1,
	ii: 2,
	iii: 3,
	iv: 4,
	v: 5,
	vi: 6,
	vii: 7,
	viii: 8,
	ix: 9,
	x: 10,
	xi: 11,
	xii: 12,
	xiii: 13,
	xiv: 14,
	xv: 15,
	xvi: 16,
	xvii: 17,
	xviii: 18,
	xix: 19,
	xx: 20
};

const germanNumbers: Record<string, number> = {
	eins: 1,
	ein: 1,
	eine: 1,
	zwei: 2,
	drei: 3,
	vier: 4,
	fünf: 5,
	funf: 5,
	sechs: 6,
	sieben: 7,
	acht: 8,
	neun: 9,
	zehn: 10,
	elf: 11,
	zwölf: 12,
	zwolf: 12,
	dreizehn: 13,
	vierzehn: 14,
	fünfzehn: 15,
	funfzehn: 15,
	sechzehn: 16,
	siebzehn: 17,
	achtzehn: 18,
	neunzehn: 19,
	zwanzig: 20
};

const seasonWord =
	'(?:staffel|season|temporada|saison|stagione|seizoen|säsong|kausi|ausgabe|buch|book|collection|teil|part|parte|partie|capítulo|capitulo|volume|band|volumen|vol\\.?)';
const limitedSegment =
	/^(?:miniserie|mini-serie|mini serie|miniseries|limited series|serie limitada|mini-série|mini série)$/i;
const episodeWord =
	'(?:folge|episode|episodio|épisode|capitulo|capítulo|kapitel|chapter|aflevering|odcinek|teil|part)';
const specialHint = /\b(?:special|specials|sonderfolge|ova|special episode)\b/i;
const clearlyEpisode =
	/^(?:folge|episode|episodio|épisode|capítulo|capitulo|kapitel|chapter|pilotfolge|pilot)\b/i;

export function stripBom(value: string) {
	return value.charCodeAt(0) === 0xfeff ? value.slice(1) : value;
}

export function parseCsv(text: string, delimiter = ','): string[][] {
	const input = stripBom(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;

	for (let index = 0; index < input.length; index += 1) {
		const char = input[index];
		if (quoted) {
			if (char === '"') {
				if (input[index + 1] === '"') {
					field += '"';
					index += 1;
				} else {
					quoted = false;
				}
			} else {
				field += char;
			}
			continue;
		}
		if (char === '"') {
			quoted = true;
			continue;
		}
		if (char === delimiter) {
			row.push(field);
			field = '';
			continue;
		}
		if (char === '\n') {
			row.push(field);
			if (row.some((value) => value.trim().length > 0)) rows.push(row);
			row = [];
			field = '';
			continue;
		}
		field += char;
	}
	row.push(field);
	if (row.some((value) => value.trim().length > 0)) rows.push(row);
	return rows;
}

function headerHasTitleAndDate(header: string[]) {
	const cells = header.map((cell) => cell.trim().toLowerCase());
	return cells.includes('title') && cells.includes('date');
}

function parseNetflixTable(text: string) {
	const commaTable = parseCsv(text, ',');
	if (commaTable.length > 0 && headerHasTitleAndDate(commaTable[0])) return commaTable;
	const semicolonTable = parseCsv(text, ';');
	if (semicolonTable.length > 0 && headerHasTitleAndDate(semicolonTable[0])) return semicolonTable;
	return commaTable;
}

function headerIndex(header: string[], names: string[]) {
	return header.findIndex((cell) => names.includes(cell));
}

function optionalCell(line: string[], index: number) {
	return index < 0 ? '' : (line[index] ?? '').trim();
}

export function parseTmdbReference(
	value: string
): { id: number; type: NetflixMediaType | null } | null {
	const trimmed = value.trim();
	if (!trimmed) return null;
	if (/^\d+$/.test(trimmed)) {
		const id = Number(trimmed);
		return Number.isInteger(id) && id > 0 ? { id, type: null } : null;
	}
	const match =
		trimmed.match(/(?:https?:\/\/)?(?:www\.)?themoviedb\.org\/(movie|tv)\/(\d+)/i) ??
		trimmed.match(/^(movie|tv)\/(\d+)(?:\b|$)/i);
	if (!match) return null;
	const id = Number(match[2]);
	if (!Number.isInteger(id) || id <= 0) return null;
	return { id, type: match[1].toLowerCase() as NetflixMediaType };
}

export function parseNetflixMediaType(value: string): NetflixMediaType | null {
	const normalized = value.trim().toLowerCase();
	if (!normalized) return null;
	if (normalized === 'movie' || normalized === 'film') return 'movie';
	if (normalized === 'tv' || normalized === 'series' || normalized === 'serie') return 'tv';
	return null;
}

export function parseOptionalIndex(value: string, options?: { allowZero?: boolean }) {
	const trimmed = value.trim();
	if (!trimmed) return null;
	if (!/^\d+$/.test(trimmed)) return null;
	const parsed = Number(trimmed);
	if (!Number.isInteger(parsed)) return null;
	if (parsed === 0) return options?.allowZero ? 0 : null;
	return parsed > 0 ? parsed : null;
}

function parseEpisodeToken(value: string) {
	return parseOptionalIndex(value, { allowZero: true });
}

function uniqueEpisodeNumbers(values: number[]) {
	const seen = new Set<number>();
	const unique: number[] = [];
	for (const value of values) {
		if (seen.has(value)) continue;
		seen.add(value);
		unique.push(value);
	}
	return unique;
}

export function parseNetflixEpisodeList(value: string): number[] | null {
	const trimmed = value.trim();
	if (!trimmed) return [];

	const range = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
	if (range) {
		const start = parseEpisodeToken(range[1]);
		const end = parseEpisodeToken(range[2]);
		if (start === null || end === null || end < start) return null;
		const episodes: number[] = [];
		for (let episode = start; episode <= end; episode += 1) episodes.push(episode);
		return episodes;
	}

	const parts = /[+|,]/.test(trimmed) ? trimmed.split(/\s*[+|,]\s*/) : trimmed.split(/\s+/);
	if (parts.length === 0 || parts.some((part) => part.trim() === '')) return null;
	const episodes: number[] = [];
	for (const part of parts) {
		const episode = parseEpisodeToken(part);
		if (episode === null) return null;
		episodes.push(episode);
	}
	return uniqueEpisodeNumbers(episodes);
}

export function formatNetflixEpisodeList(episodes: number[]) {
	return episodes.join('+');
}

export function resolvedNetflixMediaType(
	row: Pick<NetflixCsvRow, 'type' | 'tmdbType' | 'season' | 'episode' | 'episodes'>
): NetflixMediaType | null {
	if (row.season !== null || row.episode !== null || row.episodes.length > 0) return 'tv';
	if (row.type) return row.type;
	if (row.tmdbType) return row.tmdbType;
	return null;
}

export function netflixEpisodeTitle(title: string) {
	const parts = title
		.split(': ')
		.map((part) => part.trim())
		.filter(Boolean);
	return parts.at(-1) ?? title.trim();
}

export function netflixDirectMatchPlan(row: NetflixCsvRow): NetflixDirectMatchPlan {
	if (row.tmdbId === null) return { mode: 'search' };
	const mediaType = resolvedNetflixMediaType(row);
	if (mediaType === 'movie') return { mode: 'movie', tmdbId: row.tmdbId };
	if (row.season !== null && row.episodes.length > 0) {
		return { mode: 'tv-episode', tmdbId: row.tmdbId, season: row.season, episodes: row.episodes };
	}
	if (row.season !== null) {
		return {
			mode: 'tv-season',
			tmdbId: row.tmdbId,
			season: row.season,
			episodeTitle: netflixEpisodeTitle(row.title)
		};
	}
	if (mediaType === 'tv') return { mode: 'tv-series', tmdbId: row.tmdbId };
	const parsed = parseNetflixTitle(row.title);
	if (parsed.kind === 'episode' || parsed.kind === 'maybe') {
		return { mode: 'tv-series', tmdbId: row.tmdbId };
	}
	return { mode: 'movie', tmdbId: row.tmdbId };
}

export function parseNetflixCsv(
	text: string
): { ok: true; rows: NetflixCsvRow[] } | { ok: false; error: string } {
	const table = parseNetflixTable(text);
	if (table.length === 0) {
		return { ok: false, error: 'Die Netflix-Datei ist leer.' };
	}
	const header = table[0].map((cell) => cell.trim().toLowerCase());
	const titleIndex = header.indexOf('title');
	const dateIndex = header.indexOf('date');
	if (titleIndex < 0 || dateIndex < 0) {
		return {
			ok: false,
			error: 'Die Netflix-Datei braucht die Spalten Title und Date.'
		};
	}
	const tmdbIndex = headerIndex(header, ['tmdb_id', 'tmdbid']);
	const typeIndex = headerIndex(header, ['type']);
	const seasonIndex = headerIndex(header, ['season']);
	const episodeIndex = headerIndex(header, ['episode']);

	const rows: NetflixCsvRow[] = [];
	for (let index = 1; index < table.length; index += 1) {
		const line = table[index];
		const title = (line[titleIndex] ?? '').trim();
		const date = (line[dateIndex] ?? '').trim();
		if (!title && !date) continue;
		const tmdb = parseTmdbReference(optionalCell(line, tmdbIndex));
		const type = parseNetflixMediaType(optionalCell(line, typeIndex));
		const episodeRaw = optionalCell(line, episodeIndex);
		const parsedEpisodes = parseNetflixEpisodeList(episodeRaw);
		const episodes = parsedEpisodes ?? [];
		rows.push({
			title,
			date,
			line: index + 1,
			tmdbId: tmdb?.id ?? null,
			tmdbType: tmdb?.type ?? null,
			type,
			season: parseOptionalIndex(optionalCell(line, seasonIndex), { allowZero: true }),
			episode: episodes[0] ?? null,
			episodes,
			episodeRaw,
			episodeInvalid: episodeRaw.length > 0 && parsedEpisodes === null
		});
	}
	if (rows.length === 0) {
		return { ok: false, error: 'Die Netflix-Datei enthält keine Einträge.' };
	}
	return { ok: true, rows };
}

function csvField(value: string) {
	return `"${value.replace(/"/g, '""')}"`;
}

export function netflixCsvExportDate(value: string, order: DateOrder = 'dmy') {
	const trimmed = value.trim();
	if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
	return (
		parseNetflixDate(trimmed, order) ??
		parseNetflixDate(trimmed, order === 'dmy' ? 'mdy' : 'dmy') ??
		trimmed
	);
}

function csvOptionalField(value: string | undefined) {
	const trimmed = value?.trim() ?? '';
	return trimmed ? csvField(trimmed) : '';
}

export function formatNetflixCsv(rows: NetflixUnmatchedRow[]) {
	return [
		'Title,Date,TMDB_ID,Type,Season,Episode',
		...rows.map((row) =>
			[
				csvField(row.title),
				csvField(netflixCsvExportDate(row.date)),
				csvOptionalField(row.tmdbId),
				csvOptionalField(row.type),
				csvOptionalField(row.season),
				csvOptionalField(row.episode)
			].join(',')
		)
	].join('\n');
}

export function applyRecognizedNetflixShow(
	row: NetflixCsvRow,
	recognized: { tmdbId: number; type: NetflixMediaType; season: number | null } | null
): NetflixCsvRow {
	if (!recognized && row.tmdbId === null) return row;
	const tmdbId = row.tmdbId ?? recognized?.tmdbId ?? null;
	const type = row.type ?? recognized?.type ?? row.tmdbType;
	return {
		...row,
		tmdbId,
		type,
		tmdbType: row.tmdbType ?? type,
		season: row.season ?? recognized?.season ?? null
	};
}

export function unmatchedNetflixRow(
	row: Pick<
		NetflixCsvRow,
		| 'title'
		| 'date'
		| 'tmdbId'
		| 'type'
		| 'tmdbType'
		| 'season'
		| 'episode'
		| 'episodes'
		| 'episodeRaw'
	>,
	order: DateOrder
): NetflixUnmatchedRow {
	return {
		title: row.title,
		date: netflixCsvExportDate(row.date, order),
		tmdbId: row.tmdbId !== null ? String(row.tmdbId) : '',
		type: row.type ?? row.tmdbType ?? '',
		season: row.season !== null ? String(row.season) : '',
		episode:
			row.episodeRaw.trim() ||
			(row.episodes.length > 0
				? formatNetflixEpisodeList(row.episodes)
				: row.episode !== null
					? String(row.episode)
					: '')
	};
}

function expandYear(year: number) {
	if (year >= 100) return year;
	return 2000 + year;
}

function isoDay(year: number, month: number, day: number) {
	if (month < 1 || month > 12 || day < 1 || day > 31) return null;
	const date = new Date(Date.UTC(year, month - 1, day));
	if (
		date.getUTCFullYear() !== year ||
		date.getUTCMonth() !== month - 1 ||
		date.getUTCDate() !== day
	) {
		return null;
	}
	return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function slashOrDotParts(value: string) {
	const match = value.trim().match(/^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})$/);
	if (!match) return null;
	const separator = value.includes('.') ? '.' : value.includes('-') ? '-' : '/';
	return {
		first: Number(match[1]),
		second: Number(match[2]),
		third: Number(match[3]),
		separator
	};
}

export function parseNetflixFromDate(value: string | null | undefined) {
	const trimmed = value?.trim() ?? '';
	if (!trimmed) return { ok: true as const, fromDate: null };
	if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || parseNetflixDate(trimmed, 'dmy') !== trimmed) {
		return { ok: false as const, error: 'Das Startdatum muss im Format JJJJ-MM-TT sein.' };
	}
	return { ok: true as const, fromDate: trimmed };
}

export function formatGermanDay(isoDayValue: string) {
	const match = isoDayValue.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	if (!match) return isoDayValue;
	return `${match[3]}.${match[2]}.${match[1]}`;
}

export function detectDateOrder(dates: string[]): {
	order: DateOrder | null;
	ambiguous: boolean;
	conflict: boolean;
} {
	let sawDmy = false;
	let sawMdy = false;
	for (const value of dates) {
		const trimmed = value.trim();
		if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) continue;
		const parts = slashOrDotParts(trimmed);
		if (!parts) continue;
		if (parts.separator === '.') {
			sawDmy = true;
			continue;
		}
		if (parts.first > 31) continue;
		if (parts.first > 12) sawDmy = true;
		if (parts.second > 12) sawMdy = true;
	}
	if (sawDmy && sawMdy) return { order: null, ambiguous: false, conflict: true };
	if (sawDmy) return { order: 'dmy', ambiguous: false, conflict: false };
	if (sawMdy) return { order: 'mdy', ambiguous: false, conflict: false };
	return { order: null, ambiguous: true, conflict: false };
}

export function parseNetflixDate(value: string, order: DateOrder): string | null {
	const trimmed = value.trim();
	const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	if (iso) return isoDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));

	const parts = slashOrDotParts(trimmed);
	if (!parts) return null;
	if (parts.first > 31) {
		return isoDay(parts.first, parts.second, parts.third);
	}
	const resolvedYear = expandYear(parts.third);
	if (parts.separator === '.' || order === 'dmy') {
		return isoDay(resolvedYear, parts.second, parts.first);
	}
	return isoDay(resolvedYear, parts.first, parts.second);
}

export function resolveDateOrder(
	dates: string[],
	choice: DateOrderChoice
): { ok: true; order: DateOrder } | { ok: false; error: string } {
	if (choice === 'dmy' || choice === 'mdy') return { ok: true, order: choice };
	const detected = detectDateOrder(dates);
	if (detected.conflict) {
		return {
			ok: false,
			error:
				'Die Datumsangaben widersprechen sich. Bitte Tag/Monat oder Monat/Tag ausdrücklich wählen.'
		};
	}
	if (detected.order) return { ok: true, order: detected.order };
	return { ok: true, order: 'dmy' };
}

export function netflixWatchedAt(day: string) {
	return `${day}T00:00:00`;
}

export function parseNumberToken(value: string) {
	const trimmed = value.trim().toLowerCase();
	if (/^\d+$/.test(trimmed)) return Number(trimmed);
	if (romanValues[trimmed]) return romanValues[trimmed];
	if (germanNumbers[trimmed]) return germanNumbers[trimmed];
	return null;
}

function ordinalSeason(value: string) {
	const match = value.trim().match(new RegExp(`^(\\d+)(?:st|nd|rd|th)\\s+${seasonWord}$`, 'i'));
	return match ? Number(match[1]) : null;
}

function numberedSeason(value: string) {
	const match = value
		.trim()
		.match(new RegExp(`^${seasonWord}\\s+([\\divxlcdm]+|[\\p{L}]+)$`, 'iu'));
	if (!match) return null;
	return parseNumberToken(match[1]);
}

function trailingSeasonNumber(segment: string) {
	const match = segment.trim().match(/^(.*?)(?:\s+|:\s*)(\d+|[ivxlcdm]+)$/i);
	if (!match || !match[1].trim()) return null;
	return { base: match[1].trim(), seasonNumber: parseNumberToken(match[2]) };
}

function repeatedShowSeason(showTitle: string, segment: string) {
	const show = normalizeMediaTitle(showTitle);
	const value = segment.trim();
	if (!show) return null;
	if (normalizeMediaTitle(value).startsWith(show)) {
		const rest = value
			.slice(showTitle.length)
			.replace(/^[\s:–-]+/, '')
			.trim();
		if (!rest) return null;
		const numbered = numberedSeason(rest) ?? ordinalSeason(rest);
		if (numbered) return numbered;
		return parseNumberToken(rest);
	}
	const trailing = trailingSeasonNumber(value);
	if (!trailing?.seasonNumber) return null;
	const base = normalizeMediaTitle(trailing.base);
	if (show.includes(base) || base.includes(show)) return trailing.seasonNumber;
	return null;
}

function parseSeasonSegment(
	value: string,
	showTitle: string
): { seasonNumber: number | null } | null {
	const numbered =
		numberedSeason(value) ?? ordinalSeason(value) ?? repeatedShowSeason(showTitle, value);
	if (numbered) return { seasonNumber: numbered };
	if (limitedSegment.test(value.trim())) return { seasonNumber: 1 };
	return null;
}

export function parseEpisodeNumber(value: string) {
	const trimmed = value.trim();
	const match = trimmed.match(
		new RegExp(`^${episodeWord}\\s+([\\divxlcdm]+|[\\p{L}]+)(?:\\s*[:.\\-–]\\s*(.+))?$`, 'iu')
	);
	if (!match) return { episodeNumber: null as number | null, episodeTitle: trimmed };
	const episodeNumber = parseNumberToken(match[1]);
	if (episodeNumber === null) return { episodeNumber: null, episodeTitle: trimmed };
	return {
		episodeNumber,
		episodeTitle: (match[2] ?? trimmed).trim()
	};
}

export function looksLikeEpisodeTitle(value: string) {
	const trimmed = value.trim();
	return clearlyEpisode.test(trimmed) || parseEpisodeNumber(trimmed).episodeNumber !== null;
}

function colonParts(title: string) {
	return title
		.split(': ')
		.map((part) => part.trim())
		.filter(Boolean);
}

function showTitleCandidates(parts: string[]) {
	const titles = [parts.join(': ')];
	if (parts.length > 1) titles.push(parts[parts.length - 1], parts[0]);
	return [...new Set(titles.filter(Boolean))];
}

export function parseNetflixTitle(raw: string): NetflixTitleParse {
	const title = raw.trim();
	const parts = colonParts(title);
	if (parts.length >= 3) {
		for (let index = 1; index < parts.length - 1; index += 1) {
			const showTitle = parts.slice(0, index).join(': ');
			const season =
				parseSeasonSegment(parts[index], showTitle) ?? parseSeasonSegment(parts[index], parts[0]);
			if (!season) continue;
			const episode = parseEpisodeNumber(parts.slice(index + 1).join(': '));
			return {
				kind: 'episode',
				showTitle,
				showTitles: showTitleCandidates(parts.slice(0, index)),
				seasonNumber: season.seasonNumber,
				episodeTitle: episode.episodeTitle,
				episodeNumber: episode.episodeNumber,
				special: specialHint.test(title)
			};
		}
		const episode = parseEpisodeNumber(parts[parts.length - 1]);
		return {
			kind: 'maybe',
			title,
			showTitle: parts[0],
			showTitles: showTitleCandidates(parts.slice(0, -1)),
			episodeTitle: episode.episodeNumber !== null ? episode.episodeTitle : parts[parts.length - 1],
			episodeNumber: episode.episodeNumber,
			special: specialHint.test(title)
		};
	}
	if (parts.length >= 2) {
		const episodeTitle = parts.slice(1).join(': ');
		const episode = parseEpisodeNumber(parts[parts.length - 1]);
		const showTitle = parts.slice(0, -1).join(': ');
		const parsedEpisode = {
			showTitle,
			showTitles: showTitleCandidates(parts.slice(0, -1)),
			episodeTitle: episode.episodeNumber !== null ? episode.episodeTitle : episodeTitle,
			episodeNumber: episode.episodeNumber,
			special: specialHint.test(title)
		};
		if (looksLikeEpisodeTitle(parts[parts.length - 1])) {
			return { kind: 'episode', seasonNumber: 1, ...parsedEpisode };
		}
		return { kind: 'maybe', title, ...parsedEpisode };
	}
	return { kind: 'movie', title };
}

export function repeatedShowPrefixes(titles: string[]) {
	const counts = new Map<string, number>();
	for (const title of titles) {
		const parts = colonParts(title);
		if (parts.length < 2) continue;
		const prefix = parts.slice(0, -1).join(': ').toLowerCase();
		counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
	}
	return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([prefix]) => prefix));
}

export function normalizeMediaTitle(value: string) {
	return value
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/&/g, ' and ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

function titleNeedles(query: string) {
	const needles = [normalizeMediaTitle(query)];
	const stripped = query.split(/\s+[–-]\s+/)[0] ?? query;
	if (stripped !== query) needles.push(normalizeMediaTitle(stripped));
	return [...new Set(needles.filter(Boolean))];
}

function candidateNames(hit: TitleCandidate) {
	return [hit.title, hit.originalTitle ?? ''].flatMap((name) => titleNeedles(name)).filter(Boolean);
}

function rankCandidates(hits: TitleCandidate[]) {
	return [...hits].sort(
		(left, right) =>
			(right.popularity ?? 0) - (left.popularity ?? 0) ||
			(right.voteCount ?? 0) - (left.voteCount ?? 0)
	);
}

function clearlyDominant(hits: TitleCandidate[]) {
	const ranked = rankCandidates(hits);
	if (ranked.length < 2) return ranked[0] ?? null;
	const [best, next] = ranked;
	const bestScore = (best.popularity ?? 0) + (best.voteCount ?? 0);
	const nextScore = (next.popularity ?? 0) + (next.voteCount ?? 0);
	return bestScore >= Math.max(1, nextScore * 2) ? best : null;
}

export function pickTitleMatch(
	query: string,
	hits: TitleCandidate[],
	options?: { mediaType?: 'movie' | 'tv' }
) {
	const needles = titleNeedles(query);
	if (needles.length === 0) return { status: 'unmatched' as const };
	const unique = new Map<number, TitleCandidate>();
	for (const hit of hits) unique.set(hit.id, hit);
	const candidates = [...unique.values()];
	const exact = candidates.filter((hit) =>
		candidateNames(hit).some((name) => needles.includes(name))
	);
	if (exact.length === 1) return { status: 'matched' as const, hit: exact[0] };
	if (exact.length > 1) {
		if (options?.mediaType === 'movie') {
			const dominant = clearlyDominant(exact);
			if (dominant) return { status: 'matched' as const, hit: dominant };
		}
		return { status: 'ambiguous' as const, hits: rankCandidates(exact) };
	}
	return { status: 'unmatched' as const };
}

function episodeNames(episode: EpisodeCandidate) {
	const names = [...(episode.names ?? []), episode.name ?? ''].filter(Boolean);
	return names.length > 0 ? names : [`Folge ${episode.episodeNumber}`];
}

function stripEpisodeSuffix(value: string) {
	return value.replace(/\s*[([]\s*(?:nr\.?\s*)?\d+\s*[)\]]\s*$/i, '').trim();
}

function partialEpisodeMatch(needle: string, name: string) {
	if (needle.length < 5 || name.length < 5) return false;
	const shorter = Math.min(needle.length, name.length);
	const longer = Math.max(needle.length, name.length);
	if (shorter / longer < 0.5) return false;
	return name.includes(needle) || needle.includes(name);
}

export function matchEpisode(
	episodeTitle: string,
	episodeNumber: number | null,
	episodes: EpisodeCandidate[]
) {
	if (episodeNumber !== null) {
		const numbered = episodes.find((episode) => episode.episodeNumber === episodeNumber);
		if (numbered) return { status: 'matched' as const, episode: numbered };
	}
	const needle = normalizeMediaTitle(stripEpisodeSuffix(episodeTitle));
	if (!needle) return { status: 'unmatched' as const };
	const exact = episodes.filter((episode) =>
		episodeNames(episode).some((name) => normalizeMediaTitle(stripEpisodeSuffix(name)) === needle)
	);
	if (exact.length === 1) return { status: 'matched' as const, episode: exact[0] };
	if (exact.length > 1) return { status: 'ambiguous' as const };
	const partial = episodes.filter((episode) =>
		episodeNames(episode).some((name) =>
			partialEpisodeMatch(needle, normalizeMediaTitle(stripEpisodeSuffix(name)))
		)
	);
	if (partial.length === 1) return { status: 'matched' as const, episode: partial[0] };
	if (partial.length > 1) return { status: 'ambiguous' as const };
	return { status: 'unmatched' as const };
}
