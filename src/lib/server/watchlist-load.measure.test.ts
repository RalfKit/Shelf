import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

const tempDir = mkdtempSync(join(tmpdir(), 'shelf-watchlist-measure-'));
const env = vi.hoisted(() => ({
	DATABASE_URL: '',
	BETTER_AUTH_SECRET: 'vitest-placeholder-secret-not-used-in-unit-tests',
	BETTER_AUTH_URL: 'http://localhost:5173',
	TMDB_API_KEY: 'measure-key',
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
env.DATABASE_URL = join(tempDir, 'shelf.sqlite');

vi.mock('$app/env/private', () => env);
vi.mock('$app/env', () => ({ building: false }));

const { db } = await import('./db/index.js');
const { titles, user, watchlist } = await import('./db/schema.js');
const { listWatchlist } = await import('./catalog.js');

afterAll(() => {
	rmSync(tempDir, { recursive: true, force: true });
});

describe('watchlist load measurement', () => {
	it('loads a large watchlist', async () => {
		const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
			await new Promise((resolve) => setTimeout(resolve, 25));
			const url = String(input);
			if (url.includes('/season/')) {
				return new Response(
					JSON.stringify({
						id: 1,
						episodes: [
							{ id: 11, episode_number: 1, name: 'E1', air_date: '2020-01-01' },
							{ id: 12, episode_number: 2, name: 'E2', air_date: '2020-01-08' }
						]
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				);
			}
			return new Response(
				JSON.stringify({
					id: 1,
					name: 'Serie',
					number_of_episodes: 2,
					seasons: [{ id: 1, season_number: 1, episode_count: 2, name: 'Staffel 1' }]
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			);
		});
		vi.stubGlobal('fetch', fetchMock);

		await db.insert(user).values({
			id: 'measure-user',
			name: 'Ralf',
			email: 'measure@example.com',
			emailVerified: true
		});

		const now = '2026-12-01T00:00:00.000Z';
		const titleRows = [];
		for (let i = 1; i <= 2000; i += 1) {
			const series = i <= 800;
			titleRows.push({
				kind: series ? ('series' as const) : ('movie' as const),
				tmdbId: series ? 10_000 + i : 20_000 + i,
				title: series ? `Serie ${i}` : `Film ${i}`,
				episodeCount: series ? 2 : null,
				genres: [],
				metadataLanguage: 'de',
				updatedAt: now
			});
		}
		for (let index = 0; index < titleRows.length; index += 100) {
			await db.insert(titles).values(titleRows.slice(index, index + 100));
		}
		const stored = await db.select({ id: titles.id }).from(titles);
		const watchRows = stored.map((row) => ({
			userId: 'measure-user',
			titleId: row.id,
			status: 'planned' as const,
			addedAt: now,
			updatedAt: now
		}));
		for (let index = 0; index < watchRows.length; index += 100) {
			await db.insert(watchlist).values(watchRows.slice(index, index + 100));
		}

		const started = Date.now();
		const rows = await listWatchlist('measure-user');
		const elapsed = Date.now() - started;
		console.log(
			JSON.stringify({
				elapsedMs: elapsed,
				rows: rows.length,
				tmdbCalls: fetchMock.mock.calls.length
			})
		);
		expect(rows).toHaveLength(2000);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(elapsed).toBeLessThan(2000);
	}, 180_000);
});
