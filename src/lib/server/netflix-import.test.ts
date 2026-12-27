import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatNetflixCsv, parseNetflixCsv } from '#lib/netflix-activity.js';

const env = vi.hoisted(() => ({
	DATABASE_URL: '/tmp/shelf-netflix-import-test.sqlite',
	BETTER_AUTH_SECRET: 'vitest-placeholder-secret-not-used-in-unit-tests',
	BETTER_AUTH_URL: 'http://localhost:5173',
	TMDB_API_KEY: ''
}));
const tmdb = vi.hoisted(() => ({
	getSeasonEpisodes: vi.fn(),
	getTitle: vi.fn(),
	searchTmdb: vi.fn(),
	tmdbLanguage: vi.fn((value: string) => (value === 'en' ? 'en-US' : 'de-DE'))
}));

vi.mock('$app/env/private', () => env);
vi.mock('./tmdb.js', () => tmdb);

const { db } = await import('./db/index.js');
const { user } = await import('./db/schema.js');
const { runNetflixImport } = await import('./netflix-import.js');

const userId = 'netflix-prefill-user';

function showHit(id: number, title: string) {
	return {
		id,
		mediaType: 'tv' as const,
		title,
		originalTitle: title,
		year: '2024',
		overview: '',
		posterUrl: null,
		popularity: 10,
		voteCount: 10
	};
}

async function ensureUser() {
	await db
		.insert(user)
		.values({
			id: userId,
			name: 'Ralf',
			email: 'netflix-prefill@example.com',
			emailVerified: true
		})
		.onConflictDoNothing();
}

function parsedRows(csv: string) {
	const parsed = parseNetflixCsv(csv);
	if (!parsed.ok) throw new Error(parsed.error);
	return parsed.rows;
}

beforeEach(async () => {
	vi.clearAllMocks();
	await ensureUser();
	tmdb.getTitle.mockResolvedValue({
		ok: true,
		title: {
			mediaType: 'tv',
			tmdbId: 220542,
			title: 'Blue Box',
			originalTitle: 'Blue Box',
			overview: null,
			releaseDate: null,
			year: '2024',
			runtimeMinutes: null,
			tmdbStatus: null,
			posterPath: null,
			backdropPath: null,
			genres: [],
			seasonCount: 4,
			episodeCount: 12,
			seasons: [
				{ seasonNumber: 1, name: null, episodeCount: 3, year: null, posterPath: null },
				{ seasonNumber: 2, name: null, episodeCount: 3, year: null, posterPath: null },
				{ seasonNumber: 3, name: null, episodeCount: 3, year: null, posterPath: null },
				{ seasonNumber: 4, name: null, episodeCount: 3, year: null, posterPath: null }
			],
			cast: [],
			videos: [],
			collection: null,
			similar: []
		}
	});
	tmdb.getSeasonEpisodes.mockResolvedValue({
		ok: true,
		episodes: [{ episodeNumber: 1, name: ' voellig anderer titel xyz' }]
	});
});

describe('Netflix unmatched show prefill', () => {
	it('pre-fills TMDB_ID, Type, and Season when the show matched but the episode did not', async () => {
		tmdb.searchTmdb.mockResolvedValue({ results: [showHit(220542, 'Blue Box')] });
		const result = await runNetflixImport(
			userId,
			parsedRows('Title,Date\n"Blue Box: Staffel 4: Unbekannte Folge","2026-01-15"\n'),
			'dmy',
			false
		);

		expect(result.errors).toEqual([]);
		expect(result.unmatchedRows).toEqual([
			expect.objectContaining({
				title: 'Blue Box: Staffel 4: Unbekannte Folge',
				tmdbId: '220542',
				type: 'tv',
				season: '4'
			})
		]);
		expect(formatNetflixCsv(result.unmatchedRows)).toContain(
			'"Blue Box: Staffel 4: Unbekannte Folge","2026-01-15","220542","tv","4",'
		);
	});

	it('leaves TMDB_ID blank when the show search is ambiguous or unmatched', async () => {
		tmdb.searchTmdb.mockResolvedValue({
			results: [showHit(1, 'Blue Box'), showHit(2, 'Blue Box')]
		});
		const ambiguous = await runNetflixImport(
			userId,
			parsedRows('Title,Date\n"Blue Box: Staffel 4: Unbekannte Folge","2026-01-15"\n'),
			'dmy',
			false
		);
		expect(ambiguous.unmatchedRows[0]).toMatchObject({ tmdbId: '', type: '', season: '' });

		tmdb.searchTmdb.mockResolvedValue({ results: [showHit(99, 'Andere Serie')] });
		const unmatched = await runNetflixImport(
			userId,
			parsedRows('Title,Date\n"Blue Box: Staffel 4: Unbekannte Folge","2026-01-16"\n'),
			'dmy',
			false
		);
		expect(unmatched.unmatchedRows[0]).toMatchObject({ tmdbId: '', type: '', season: '' });
	});

	it('labels rows with an unreadable date as Datum ungültig', async () => {
		const result = await runNetflixImport(
			userId,
			parsedRows('Title,Date\n"Blue Box: Staffel 4: Unbekannte Folge","kein-datum"\n'),
			'dmy',
			false
		);
		expect(result.unmatched).toEqual(['Blue Box: Staffel 4: Unbekannte Folge (Datum ungültig)']);
		expect(tmdb.searchTmdb).not.toHaveBeenCalled();
	});

	it('skips rows before fromDate and imports the fromDate day and later rows', async () => {
		tmdb.searchTmdb.mockResolvedValue({ results: [showHit(220542, 'Blue Box')] });
		tmdb.getSeasonEpisodes.mockResolvedValue({
			ok: true,
			episodes: [{ episodeNumber: 1, name: 'Unbekannte Folge' }]
		});
		const result = await runNetflixImport(
			userId,
			parsedRows(
				[
					'Title,Date',
					'"Blue Box: Staffel 4: Unbekannte Folge","2026-01-14"',
					'"Blue Box: Staffel 4: Unbekannte Folge","2026-01-15"',
					'"Blue Box: Staffel 4: Unbekannte Folge","2026-01-16"'
				].join('\n')
			),
			'dmy',
			false,
			'2026-01-15'
		);

		expect(result.errors).toEqual([]);
		expect(result.unmatchedRows).toEqual([]);
		expect(result.summary).toContain('vor 15.01.2026 ignoriert');
		expect(tmdb.searchTmdb).toHaveBeenCalled();
		const searchedDates = result.summary;
		expect(searchedDates).toMatch(/2 Folgen/);
	});

	it('preserves a user-provided TMDB_ID on unmatched rows', async () => {
		tmdb.getSeasonEpisodes.mockResolvedValue({ ok: true, episodes: [] });
		const result = await runNetflixImport(
			userId,
			parsedRows(
				'Title,Date,TMDB_ID,Type,Season,Episode\n"Blue Box: Staffel 4: Unbekannte Folge","2026-01-15",220542,tv,4,\n'
			),
			'dmy',
			false
		);
		expect(result.errors).toEqual([]);
		expect(result.unmatchedRows[0]).toMatchObject({
			tmdbId: '220542',
			type: 'tv',
			season: '4'
		});
		expect(tmdb.searchTmdb).not.toHaveBeenCalled();
	});
});

afterAll(async () => {
	await db.delete(user).where(eq(user.id, userId));
});
