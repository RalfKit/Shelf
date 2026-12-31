import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

const tempDir = mkdtempSync(join(tmpdir(), 'shelf-title-page-'));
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
const { user } = await import('./db/schema.js');
const { loadTitlePage } = await import('./title-page.js');

afterEach(() => {
	vi.unstubAllGlobals();
});

afterAll(() => {
	rmSync(tempDir, { recursive: true, force: true });
});

const arifuretaSeasons = [
	{ season_number: 0, episode_count: 48, name: 'Specials' },
	{ season_number: 1, episode_count: 13, name: 'Staffel 1' },
	{ season_number: 2, episode_count: 12, name: 'Staffel 2' },
	{ season_number: 3, episode_count: 16, name: 'Staffel 3' }
];

function json(body: unknown) {
	return new Response(JSON.stringify(body), {
		status: 200,
		headers: { 'Content-Type': 'application/json' }
	});
}

function titleBody() {
	return {
		id: 86034,
		name: "Arifureta: From Commonplace to World's Strongest",
		original_name: 'ありふれた職業で世界最強',
		first_air_date: '2019-07-08',
		status: 'Ended',
		number_of_seasons: 3,
		number_of_episodes: 41,
		episode_run_time: [24],
		seasons: arifuretaSeasons,
		translations: { translations: [] }
	};
}

describe('series detail page load', () => {
	it('renders Arifureta without waiting for TMDB season requests', async () => {
		await db.insert(user).values({
			id: 'detail-user',
			name: 'Ralf',
			email: 'detail@example.com',
			emailVerified: true
		});

		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: RequestInfo | URL) => {
				const url = new URL(String(input));
				if (url.pathname.includes('/season/')) {
					await new Promise(() => undefined);
				}
				return json(titleBody());
			})
		);

		const event = {
			locals: { user: { id: 'detail-user' } },
			params: { id: '86034' }
		} as unknown as Parameters<typeof loadTitlePage>[0];

		const started = Date.now();
		const page = await loadTitlePage(event, 'tv');
		const elapsed = Date.now() - started;

		expect(page.title?.tmdbId).toBe(86034);
		expect(page.title?.seasons).toHaveLength(4);
		expect(elapsed).toBeLessThan(500);

		const reloadStarted = Date.now();
		await loadTitlePage(event, 'tv');
		expect(Date.now() - reloadStarted).toBeLessThan(500);
	});
});
