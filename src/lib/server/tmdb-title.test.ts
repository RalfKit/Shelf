import { afterEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
	TMDB_API_KEY: 'test-tmdb-key'
}));

vi.mock('$app/env/private', () => env);

const { getTitle, preferredTmdbTitle } = await import('./tmdb.js');

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', ...headers }
	});
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('preferredTmdbTitle', () => {
	it('keeps a German translation when TMDB has one', () => {
		expect(
			preferredTmdbTitle({
				mediaType: 'tv',
				language: 'de-DE',
				localized: 'Der falsche Alchemist',
				original: 'ニセモノの錬金術師',
				translations: [
					{ iso_639_1: 'de', data: { name: 'Der falsche Alchemist' } },
					{ iso_639_1: 'en', iso_3166_1: 'US', data: { name: 'The Fake Alchemist' } }
				]
			})
		).toBe('Der falsche Alchemist');
	});

	it('prefers the English title when the configured language is missing', () => {
		expect(
			preferredTmdbTitle({
				mediaType: 'tv',
				language: 'de-DE',
				localized: 'ニセモノの錬金術師',
				original: 'ニセモノの錬金術師',
				translations: [{ iso_639_1: 'en', iso_3166_1: 'US', data: { name: 'The Fake Alchemist' } }]
			})
		).toBe('The Fake Alchemist');
	});

	it('falls back to the original title when English is also missing', () => {
		expect(
			preferredTmdbTitle({
				mediaType: 'tv',
				language: 'de-DE',
				localized: 'ニセモノの錬金術師',
				original: 'ニセモノの錬金術師',
				translations: []
			})
		).toBe('ニセモノの錬金術師');
	});
});

describe('getTitle language fallback', () => {
	it('stores the English title when German is missing', async () => {
		const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
			const url = new URL(String(input));
			expect(url.pathname).toBe('/3/tv/325800');
			expect(url.searchParams.get('language')).toBe('de-DE');
			expect(url.searchParams.get('append_to_response')).toBe('translations');
			return jsonResponse({
				id: 325800,
				name: 'ニセモノの錬金術師',
				original_name: 'ニセモノの錬金術師',
				status: 'Returning Series',
				translations: {
					translations: [
						{ iso_639_1: 'en', iso_3166_1: 'US', data: { name: 'The Fake Alchemist' } }
					]
				}
			});
		});
		vi.stubGlobal('fetch', fetchMock);

		const result = await getTitle('tv', 325800, 'de-DE');
		expect(result).toEqual({
			ok: true,
			title: expect.objectContaining({
				tmdbId: 325800,
				title: 'The Fake Alchemist',
				originalTitle: 'ニセモノの錬金術師'
			})
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('requests en-US when translations do not include English', async () => {
		const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
			const url = new URL(String(input));
			if (url.searchParams.get('language') === 'en-US') {
				return jsonResponse({
					id: 325800,
					name: 'The Fake Alchemist',
					original_name: 'ニセモノの錬金術師'
				});
			}
			return jsonResponse({
				id: 325800,
				name: 'ニセモノの錬金術師',
				original_name: 'ニセモノの錬金術師',
				translations: { translations: [] }
			});
		});
		vi.stubGlobal('fetch', fetchMock);

		const result = await getTitle('tv', 325800, 'de-DE');
		expect(result.ok && result.title.title).toBe('The Fake Alchemist');
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});
});
