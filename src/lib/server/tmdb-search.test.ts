import { afterEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
	TMDB_API_KEY: 'test-tmdb-key'
}));

vi.mock('$app/env/private', () => env);

const { searchTmdbQuery } = await import('./tmdb.js');

function jsonResponse(body: unknown) {
	return new Response(JSON.stringify(body), {
		status: 200,
		headers: { 'Content-Type': 'application/json' }
	});
}

function movie(id: number, title: string, year: string, popularity = 1) {
	return {
		id,
		title,
		release_date: `${year}-01-01`,
		popularity,
		vote_count: 1
	};
}

function show(id: number, name: string, year: string, popularity = 1) {
	return {
		id,
		name,
		first_air_date: `${year}-01-01`,
		popularity,
		vote_count: 1
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('searchTmdbQuery', () => {
	it('searches movies with the title and primary release year', async () => {
		const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
			const url = new URL(String(input));
			expect(url.pathname).toBe('/3/search/movie');
			expect(url.searchParams.get('query')).toBe('Dune');
			expect(url.searchParams.get('primary_release_year')).toBe('2021');
			return jsonResponse({ results: [movie(1, 'Dune', '2021')] });
		});
		vi.stubGlobal('fetch', fetchMock);

		const found = await searchTmdbQuery('Dune (2021)', 'movie', 'de-DE');
		expect(found).toEqual({
			results: [expect.objectContaining({ id: 1, title: 'Dune', year: '2021', mediaType: 'movie' })]
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('searches TV with the title and first air year', async () => {
		const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
			const url = new URL(String(input));
			expect(url.pathname).toBe('/3/search/tv');
			expect(url.searchParams.get('query')).toBe('The Office');
			expect(url.searchParams.get('first_air_date_year')).toBe('2005');
			return jsonResponse({ results: [show(2, 'The Office', '2005')] });
		});
		vi.stubGlobal('fetch', fetchMock);

		const found = await searchTmdbQuery('The Office (2005)', 'tv', 'de-DE');
		expect('results' in found && found.results[0]?.title).toBe('The Office');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('searches movies and TV separately for Alle when a year is present', async () => {
		const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
			const url = new URL(String(input));
			expect(url.searchParams.get('query')).toBe('Dune');
			if (url.pathname === '/3/search/movie') {
				expect(url.searchParams.get('primary_release_year')).toBe('2021');
				return jsonResponse({ results: [movie(1, 'Dune', '2021', 10)] });
			}
			expect(url.pathname).toBe('/3/search/tv');
			expect(url.searchParams.get('first_air_date_year')).toBe('2021');
			return jsonResponse({ results: [show(3, 'Dune', '2021', 5)] });
		});
		vi.stubGlobal('fetch', fetchMock);

		const found = await searchTmdbQuery('Dune (2021)', 'all', 'de-DE');
		expect('results' in found && found.results.map((hit) => hit.mediaType)).toEqual([
			'movie',
			'tv'
		]);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('falls back to the title, then the original query, when year search is empty', async () => {
		const queries: string[] = [];
		const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
			const url = new URL(String(input));
			queries.push(
				`${url.searchParams.get('query')}|${url.searchParams.get('primary_release_year') ?? ''}`
			);
			if (url.searchParams.get('query') === 'Rare Title (1999)') {
				return jsonResponse({ results: [movie(9, 'Rare Title (1999)', '1999')] });
			}
			return jsonResponse({ results: [] });
		});
		vi.stubGlobal('fetch', fetchMock);

		const found = await searchTmdbQuery('Rare Title (1999)', 'movie', 'de-DE');
		expect(queries).toEqual(['Rare Title|1999', 'Rare Title|', 'Rare Title (1999)|']);
		expect('results' in found && found.results[0]?.title).toBe('Rare Title (1999)');
	});

	it('keeps a normal search when the query has no trailing year', async () => {
		const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
			const url = new URL(String(input));
			expect(url.pathname).toBe('/3/search/multi');
			expect(url.searchParams.get('query')).toBe('Dune');
			expect(url.searchParams.get('primary_release_year')).toBeNull();
			return jsonResponse({
				results: [{ ...movie(1, 'Dune', '2021'), media_type: 'movie' }]
			});
		});
		vi.stubGlobal('fetch', fetchMock);

		const found = await searchTmdbQuery('Dune', 'all', 'de-DE');
		expect('results' in found && found.results).toHaveLength(1);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
});
