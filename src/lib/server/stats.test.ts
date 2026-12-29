import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { afterEach, describe, expect, it } from 'vitest';
import { loadWatchStats } from './stats.js';

const migrationsFolder = join(process.cwd(), 'drizzle');
const tempDirs: string[] = [];
const now = new Date('2026-06-15T12:00:00.000Z');

function openStatsDb() {
	const dir = mkdtempSync(join(tmpdir(), 'shelf-stats-'));
	tempDirs.push(dir);
	const client = new DatabaseSync(join(dir, 'shelf.sqlite'));
	client.exec('PRAGMA foreign_keys = ON');
	const database = drizzle({ client });
	migrate(database, { migrationsFolder });
	client
		.prepare(
			`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
			 VALUES ('user-1', 'Ralf', 'ralf@example.com', 1, 0, 0)`
		)
		.run();
	return { client, database };
}

function insertTitle(
	client: DatabaseSync,
	row: {
		id: number;
		kind: 'movie' | 'series';
		tmdbId: number;
		title: string;
		runtimeMinutes: number | null;
		genres: string[];
	}
) {
	client
		.prepare(
			`INSERT INTO titles (id, kind, tmdb_id, title, runtime_minutes, genres, metadata_language, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, 'de', '2026-01-01T00:00:00.000Z')`
		)
		.run(row.id, row.kind, row.tmdbId, row.title, row.runtimeMinutes, JSON.stringify(row.genres));
}

function insertWatch(
	client: DatabaseSync,
	row: {
		titleId: number;
		seasonNumber?: number | null;
		episodeNumber?: number | null;
		watchedAt: string | null;
	}
) {
	client
		.prepare(
			`INSERT INTO watch_history (user_id, title_id, season_number, episode_number, watched_at, source, created_at)
			 VALUES ('user-1', ?, ?, ?, ?, 'manual', '2026-01-01T00:00:00.000Z')`
		)
		.run(row.titleId, row.seasonNumber ?? null, row.episodeNumber ?? null, row.watchedAt);
}

afterEach(() => {
	for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('loadWatchStats', () => {
	it('returns an empty snapshot when the user has no watch history', async () => {
		const { database } = openStatsDb();
		const stats = await loadWatchStats(database, 'user-1', { view: 'months', year: '12m' }, now);
		expect(stats.hasHistory).toBe(false);
		expect(stats.totals.watchCount).toBe(0);
		expect(stats.genres).toEqual([]);
		expect(stats.timeline.every((bucket) => bucket.watchCount === 0)).toBe(true);
	});

	it('counts rewatches and uses stored runtimes without inventing missing values', async () => {
		const { client, database } = openStatsDb();
		insertTitle(client, {
			id: 1,
			kind: 'movie',
			tmdbId: 11,
			title: 'Film A',
			runtimeMinutes: 120,
			genres: ['Drama', 'Krimi']
		});
		insertTitle(client, {
			id: 2,
			kind: 'movie',
			tmdbId: 12,
			title: 'Film B',
			runtimeMinutes: null,
			genres: ['Drama']
		});
		insertTitle(client, {
			id: 3,
			kind: 'series',
			tmdbId: 21,
			title: 'Serie A',
			runtimeMinutes: 45,
			genres: ['Drama']
		});
		insertWatch(client, { titleId: 1, watchedAt: '2026-05-01T20:00:00.000Z' });
		insertWatch(client, { titleId: 1, watchedAt: '2026-06-01T20:00:00.000Z' });
		insertWatch(client, { titleId: 2, watchedAt: '2026-06-02T20:00:00.000Z' });
		insertWatch(client, {
			titleId: 3,
			seasonNumber: 1,
			episodeNumber: 1,
			watchedAt: '2026-06-03T20:00:00.000Z'
		});
		insertWatch(client, {
			titleId: 3,
			seasonNumber: 1,
			episodeNumber: 1,
			watchedAt: '2026-06-04T20:00:00.000Z'
		});

		const stats = await loadWatchStats(database, 'user-1', { view: 'months', year: '12m' }, now);
		expect(stats.totals).toMatchObject({
			watchCount: 5,
			movieWatchCount: 3,
			episodeWatchCount: 2,
			uniqueTitles: 3,
			rewatchCount: 2,
			watchedMinutes: 120 + 120 + 45 + 45,
			movieMinutes: 240,
			episodeMinutes: 90,
			missingRuntimeCount: 1
		});
		expect(stats.genres[0]).toMatchObject({ name: 'Drama', watchCount: 5, minutes: 330 });
	});

	it('includes undated watches in totals and genres but not on the timeline', async () => {
		const { client, database } = openStatsDb();
		insertTitle(client, {
			id: 1,
			kind: 'movie',
			tmdbId: 11,
			title: 'Film A',
			runtimeMinutes: 100,
			genres: ['Komödie']
		});
		insertWatch(client, { titleId: 1, watchedAt: '2026-06-10T18:00:00.000Z' });
		insertWatch(client, { titleId: 1, watchedAt: null });

		const stats = await loadWatchStats(database, 'user-1', { view: 'months', year: '12m' }, now);
		expect(stats.totals.watchCount).toBe(1);
		expect(stats.totals.rewatchCount).toBe(0);
		expect(stats.totals.watchedMinutes).toBe(100);
		expect(stats.totals.undatedCount).toBe(1);
		expect(stats.totals.timelineExcludedCount).toBe(1);
		expect(stats.genres).toEqual([{ name: 'Komödie', watchCount: 1, minutes: 100 }]);

		const june = stats.timeline.find((bucket) => bucket.key === '2026-06');
		expect(june).toMatchObject({ watchCount: 1, minutes: 100 });
		expect(stats.timeline.reduce((sum, bucket) => sum + bucket.watchCount, 0)).toBe(1);

		const allYears = await loadWatchStats(database, 'user-1', { view: 'years', year: '12m' }, now);
		expect(allYears.totals.watchCount).toBe(2);
		expect(allYears.totals.rewatchCount).toBe(1);
		expect(allYears.genres).toEqual([{ name: 'Komödie', watchCount: 2, minutes: 200 }]);
	});

	it('prefers stored episode runtime over the series default', async () => {
		const { client, database } = openStatsDb();
		insertTitle(client, {
			id: 3,
			kind: 'series',
			tmdbId: 21,
			title: 'Serie A',
			runtimeMinutes: 45,
			genres: ['Sci-Fi']
		});
		client
			.prepare(
				`INSERT INTO seasons (id, title_id, tmdb_id, season_number, name)
				 VALUES (1, 3, 210, 1, 'Staffel 1')`
			)
			.run();
		client
			.prepare(
				`INSERT INTO episodes (id, season_id, tmdb_id, episode_number, title, runtime_minutes)
				 VALUES (1, 1, 211, 2, 'Folge 2', 62)`
			)
			.run();
		insertWatch(client, {
			titleId: 3,
			seasonNumber: 1,
			episodeNumber: 2,
			watchedAt: '2026-04-01T20:00:00.000Z'
		});
		insertWatch(client, {
			titleId: 3,
			seasonNumber: 1,
			episodeNumber: 3,
			watchedAt: '2026-04-02T20:00:00.000Z'
		});

		const stats = await loadWatchStats(database, 'user-1', { view: 'months', year: '12m' }, now);
		expect(stats.totals.episodeMinutes).toBe(62 + 45);
		expect(stats.totals.missingRuntimeCount).toBe(0);
	});

	it('shows every dated year in year view and keeps undated watches in the totals', async () => {
		const { client, database } = openStatsDb();
		insertTitle(client, {
			id: 1,
			kind: 'movie',
			tmdbId: 11,
			title: 'Film A',
			runtimeMinutes: 90,
			genres: ['Drama']
		});
		insertWatch(client, { titleId: 1, watchedAt: '2023-03-10T20:00:00.000Z' });
		insertWatch(client, { titleId: 1, watchedAt: '2025-01-10T20:00:00.000Z' });
		insertWatch(client, { titleId: 1, watchedAt: '2026-06-10T20:00:00.000Z' });
		insertWatch(client, { titleId: 1, watchedAt: null });

		const stats = await loadWatchStats(database, 'user-1', { view: 'years', year: '12m' }, now);
		expect(stats.timelineGrain).toBe('year');
		expect(stats.availableYears).toEqual([2023, 2025, 2026]);
		expect(stats.timeline.map((bucket) => bucket.key)).toEqual(['2023', '2024', '2025', '2026']);
		expect(stats.timeline.map((bucket) => bucket.watchCount)).toEqual([1, 0, 1, 1]);
		expect(stats.totals.watchCount).toBe(4);
		expect(stats.totals.timelineExcludedCount).toBe(1);
		expect(stats.periodLabel).toBe('Alle Jahre');
	});

	it('filters totals, genres, and months to the selected calendar year', async () => {
		const { client, database } = openStatsDb();
		insertTitle(client, {
			id: 1,
			kind: 'movie',
			tmdbId: 11,
			title: 'Film A',
			runtimeMinutes: 90,
			genres: ['Drama']
		});
		insertTitle(client, {
			id: 2,
			kind: 'movie',
			tmdbId: 12,
			title: 'Film B',
			runtimeMinutes: 110,
			genres: ['Komödie']
		});
		insertWatch(client, { titleId: 1, watchedAt: '2024-02-10T20:00:00.000Z' });
		insertWatch(client, { titleId: 2, watchedAt: '2025-08-10T20:00:00.000Z' });
		insertWatch(client, { titleId: 1, watchedAt: null });

		const stats = await loadWatchStats(database, 'user-1', { view: 'months', year: 2024 }, now);
		expect(stats.periodLabel).toBe('Jahr 2024');
		expect(stats.timelineGrain).toBe('month');
		expect(stats.timeline).toHaveLength(12);
		expect(stats.timeline.find((bucket) => bucket.key === '2024-02')).toMatchObject({
			watchCount: 1,
			minutes: 90
		});
		expect(stats.totals.watchCount).toBe(1);
		expect(stats.totals.watchedMinutes).toBe(90);
		expect(stats.genres).toEqual([{ name: 'Drama', watchCount: 1, minutes: 90 }]);
		expect(stats.totals.timelineExcludedCount).toBe(1);
	});

	it('places unix timestamps on the timeline instead of dropping them as undated', async () => {
		const { client, database } = openStatsDb();
		insertTitle(client, {
			id: 1,
			kind: 'movie',
			tmdbId: 11,
			title: 'Film A',
			runtimeMinutes: 90,
			genres: ['Drama']
		});
		insertWatch(client, { titleId: 1, watchedAt: '1717272900' });
		insertWatch(client, { titleId: 1, watchedAt: '2026-06-10T20:00:00.000Z' });

		const stats = await loadWatchStats(database, 'user-1', { view: 'years', year: '12m' }, now);
		expect(stats.availableYears).toEqual([2024, 2026]);
		expect(stats.timeline.find((bucket) => bucket.key === '2024')).toMatchObject({ watchCount: 1 });
		expect(stats.totals.timelineExcludedCount).toBe(0);
	});
});
