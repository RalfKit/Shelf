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
			seasonNumber: number | null;
			episodeTitle: string;
			episodeNumber: number | null;
	  };

export type TitleCandidate = {
	id: number;
	title: string;
	year?: string | null;
};

export type EpisodeCandidate = {
	episodeNumber: number;
	name: string;
};

const seasonSegment =
	/^(?:staffel|season|temporada|saison|stagione|seizoen|säsong|kausi)\s*(\d+)$/i;
const partSegment = /^(?:teil|part|parte|partie|capítulo|capitulo)\s*(\d+)$/i;
const volumeSegment = /^(?:volume|band|volumen|vol\.?)\s*(\d+)$/i;
const limitedSegment =
	/^(?:miniserie|mini-serie|mini serie|miniseries|limited series|serie limitada|mini-série|mini série)$/i;
const episodeNumberPrefix =
	/^(?:folge|episode|episodio|épisode|capitulo|capítulo|aflevering|odcinek)\s*(\d+)(?:\s*[:.\-–]\s*(.+))?$/i;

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
	return `${day}T12:00:00.000Z`;
}

function parseSeasonSegment(value: string): { seasonNumber: number | null } | null {
	const numbered =
		value.match(seasonSegment) ?? value.match(partSegment) ?? value.match(volumeSegment);
	if (numbered) return { seasonNumber: Number(numbered[1]) };
	if (limitedSegment.test(value.trim())) return { seasonNumber: 1 };
	return null;
}

function parseEpisodeNumber(value: string) {
	const match = value.trim().match(episodeNumberPrefix);
	if (!match) return { episodeNumber: null as number | null, episodeTitle: value.trim() };
	return {
		episodeNumber: Number(match[1]),
		episodeTitle: (match[2] ?? value).trim()
	};
}

export function parseNetflixTitle(raw: string): NetflixTitleParse {
	const title = raw.trim();
	const parts = title
		.split(': ')
		.map((part) => part.trim())
		.filter(Boolean);
	if (parts.length >= 3) {
		for (let index = 1; index < parts.length - 1; index += 1) {
			const season = parseSeasonSegment(parts[index]);
			if (!season) continue;
			const episode = parseEpisodeNumber(parts.slice(index + 1).join(': '));
			return {
				kind: 'episode',
				showTitle: parts.slice(0, index).join(': '),
				seasonNumber: season.seasonNumber,
				episodeTitle: episode.episodeTitle,
				episodeNumber: episode.episodeNumber
			};
		}
	}
	return { kind: 'movie', title };
}

export function normalizeMediaTitle(value: string) {
	return value
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/&/g, ' and ')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

export function pickTitleMatch(query: string, hits: TitleCandidate[]) {
	const needle = normalizeMediaTitle(query);
	if (!needle) return { status: 'unmatched' as const };
	const unique = new Map<number, TitleCandidate>();
	for (const hit of hits) unique.set(hit.id, hit);
	const candidates = [...unique.values()];
	const exact = candidates.filter((hit) => normalizeMediaTitle(hit.title) === needle);
	if (exact.length === 1) return { status: 'matched' as const, hit: exact[0] };
	if (exact.length > 1) return { status: 'ambiguous' as const, hits: exact };
	return { status: 'unmatched' as const };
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
	const needle = normalizeMediaTitle(episodeTitle);
	if (!needle) return { status: 'unmatched' as const };
	const exact = episodes.filter((episode) => normalizeMediaTitle(episode.name) === needle);
	if (exact.length === 1) return { status: 'matched' as const, episode: exact[0] };
	if (exact.length > 1) return { status: 'ambiguous' as const };
	if (needle.length < 3) return { status: 'unmatched' as const };
	const partial = episodes.filter((episode) => {
		const name = normalizeMediaTitle(episode.name);
		return name.includes(needle) || needle.includes(name);
	});
	if (partial.length === 1) return { status: 'matched' as const, episode: partial[0] };
	if (partial.length > 1) return { status: 'ambiguous' as const };
	return { status: 'unmatched' as const };
}
