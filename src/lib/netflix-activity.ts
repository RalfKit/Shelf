export type DateOrder = 'dmy' | 'mdy';
export type DateOrderChoice = DateOrder | 'auto';

export type NetflixCsvRow = {
	title: string;
	date: string;
	line: number;
};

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

export function parseCsv(text: string): string[][] {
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
		if (char === ',') {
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

export function parseNetflixCsv(
	text: string
): { ok: true; rows: NetflixCsvRow[] } | { ok: false; error: string } {
	const table = parseCsv(text);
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

	const rows: NetflixCsvRow[] = [];
	for (let index = 1; index < table.length; index += 1) {
		const line = table[index];
		const title = (line[titleIndex] ?? '').trim();
		const date = (line[dateIndex] ?? '').trim();
		if (!title && !date) continue;
		rows.push({ title, date, line: index + 1 });
	}
	if (rows.length === 0) {
		return { ok: false, error: 'Die Netflix-Datei enthält keine Einträge.' };
	}
	return { ok: true, rows };
}

function csvField(value: string) {
	return `"${value.replace(/"/g, '""')}"`;
}

export function formatNetflixCsv(rows: { title: string; date: string }[]) {
	return ['Title,Date', ...rows.map((row) => `${csvField(row.title)},${csvField(row.date)}`)].join(
		'\n'
	);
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
	const match = value.trim().match(/^(\d{1,4})[/.](\d{1,2})[/.](\d{1,4})$/);
	if (!match) return null;
	return {
		first: Number(match[1]),
		second: Number(match[2]),
		third: Number(match[3]),
		separator: value.includes('.') ? '.' : '/'
	};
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
