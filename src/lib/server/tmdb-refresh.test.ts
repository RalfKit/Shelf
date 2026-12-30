import { describe, expect, it, vi } from 'vitest';
import type { TmdbRefreshCandidate } from './tmdb-refresh.js';

vi.mock('$app/env/private', () => ({
	DATABASE_URL: '/tmp/shelf-vitest-tmdb-refresh.sqlite',
	BETTER_AUTH_SECRET: 'vitest-placeholder-secret-not-used-in-unit-tests',
	BETTER_AUTH_URL: 'http://localhost:5173',
	TMDB_API_KEY: '',
	JELLYFIN_URL: '',
	JELLYFIN_API_KEY: '',
	JELLYFIN_ALLOW_INSECURE_TLS: '',
	SONARR_URL: '',
	SONARR_API_KEY: '',
	SONARR_ALLOW_INSECURE_TLS: '',
	RADARR_URL: '',
	RADARR_API_KEY: '',
	RADARR_ALLOW_INSECURE_TLS: '',
	TRAKT_CLIENT_ID: ''
}));
vi.mock('$app/env', () => ({ building: false }));

const { dueTmdbRefreshTitles, isTmdbRefreshDue, tmdbRefreshBucket, tmdbRefreshIntervalDays } =
	await import('./tmdb-refresh.js');

const intervals = { activeDays: 14, endedDays: 90, otherDays: 45 };
const now = new Date('2026-12-29T12:00:00.000Z');

function candidate(
	partial: Partial<TmdbRefreshCandidate> & Pick<TmdbRefreshCandidate, 'id' | 'kind'>
): TmdbRefreshCandidate {
	return {
		tmdbId: partial.id,
		tmdbStatus: null,
		metadataLanguage: 'de',
		metadataRefreshedAt: null,
		title: `Titel ${partial.id}`,
		posterPath: null,
		episodeCount: null,
		...partial
	};
}

describe('tmdb refresh due selection', () => {
	it('maps TMDB statuses onto the configured interval buckets', () => {
		expect(tmdbRefreshBucket('series', 'Returning Series')).toBe('active');
		expect(tmdbRefreshBucket('series', 'In Production')).toBe('active');
		expect(tmdbRefreshBucket('series', 'Ended')).toBe('ended');
		expect(tmdbRefreshBucket('series', 'Canceled')).toBe('ended');
		expect(tmdbRefreshBucket('movie', 'Released')).toBe('ended');
		expect(tmdbRefreshBucket('movie', 'In Production')).toBe('other');
		expect(tmdbRefreshBucket('series', 'Planned')).toBe('other');
		expect(tmdbRefreshBucket('series', null)).toBe('other');
		expect(tmdbRefreshIntervalDays('series', 'Returning Series', intervals)).toBe(14);
		expect(tmdbRefreshIntervalDays('movie', 'Released', intervals)).toBe(90);
		expect(tmdbRefreshIntervalDays('movie', 'Post Production', intervals)).toBe(45);
	});

	it('treats missing timestamps as due and respects the interval', () => {
		expect(isTmdbRefreshDue(null, 14, now)).toBe(true);
		expect(isTmdbRefreshDue('2026-12-20T12:00:00.000Z', 14, now)).toBe(false);
		expect(isTmdbRefreshDue('2026-12-15T12:00:00.000Z', 14, now)).toBe(true);
		expect(isTmdbRefreshDue('2026-01-01T00:00:00.000Z', 0, now)).toBe(false);
	});

	it('returns the oldest due titles first and skips titles that are still fresh', () => {
		const due = dueTmdbRefreshTitles(
			[
				candidate({
					id: 1,
					kind: 'series',
					tmdbStatus: 'Returning Series',
					metadataRefreshedAt: '2026-12-20T12:00:00.000Z'
				}),
				candidate({
					id: 2,
					kind: 'series',
					tmdbStatus: 'Ended',
					metadataRefreshedAt: '2026-09-01T12:00:00.000Z'
				}),
				candidate({
					id: 3,
					kind: 'movie',
					tmdbStatus: 'Released',
					metadataRefreshedAt: '2026-12-01T12:00:00.000Z'
				}),
				candidate({
					id: 4,
					kind: 'series',
					tmdbStatus: 'Returning Series',
					metadataRefreshedAt: '2026-12-01T12:00:00.000Z'
				}),
				candidate({
					id: 5,
					kind: 'movie',
					tmdbStatus: 'In Production',
					metadataRefreshedAt: null
				})
			],
			intervals,
			now,
			3
		);

		expect(due.map((row) => row.id)).toEqual([5, 2, 4]);
	});
});
