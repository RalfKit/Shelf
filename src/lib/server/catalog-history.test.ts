import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { afterEach, describe, expect, it } from 'vitest';
import {
	listWatchHistoryPage,
	listWatchHistorySources,
	listWatchHistoryTabCounts,
	type HistoryCursor
} from './history-page.js';

const migrationsFolder = join(process.cwd(), 'drizzle');
const tempDirs: string[] = [];
const sameDay = '2026-12-12T00:00:00';

function openHistoryDb() {
	const dir = mkdtempSync(join(tmpdir(), 'shelf-history-'));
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
	client
		.prepare(
			`INSERT INTO titles (id, kind, tmdb_id, title, genres, metadata_language, updated_at)
			 VALUES (1, 'series', 42, 'Beispielserie', '[]', 'de', '2026-01-01T00:00:00.000Z')`
		)
		.run();
	return { client, database };
}

function insertEpisode(
	client: DatabaseSync,
	row: { seasonNumber: number; episodeNumber: number; watchedAt?: string }
) {
	client
		.prepare(
			`INSERT INTO watch_history (user_id, title_id, season_number, episode_number, watched_at, source, created_at)
			 VALUES ('user-1', 1, ?, ?, ?, 'netflix', '2026-01-01T00:00:00.000Z')`
		)
		.run(row.seasonNumber, row.episodeNumber, row.watchedAt ?? sameDay);
}

function cursorFrom(entry: {
	id: number;
	watchedAt: string | null;
	seasonNumber: number | null;
	episodeNumber: number | null;
}): HistoryCursor {
	return {
		id: entry.id,
		watchedAt: entry.watchedAt,
		seasonNumber: entry.seasonNumber,
		episodeNumber: entry.episodeNumber
	};
}

afterEach(() => {
	for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('listWatchHistoryPage', () => {
	it('orders same-day episodes with the highest season and episode first', async () => {
		const { client, database } = openHistoryDb();
		insertEpisode(client, { seasonNumber: 1, episodeNumber: 4 });
		insertEpisode(client, { seasonNumber: 1, episodeNumber: 3 });
		insertEpisode(client, { seasonNumber: 1, episodeNumber: 2 });
		insertEpisode(client, { seasonNumber: 1, episodeNumber: 1 });

		const page = await listWatchHistoryPage(database, 'user-1', { limit: 10 });
		expect(page.items.map((entry) => entry.episodeNumber)).toEqual([4, 3, 2, 1]);
	});

	it('paginates equal watchedAt timestamps without skipping or duplicating rows', async () => {
		const { client, database } = openHistoryDb();
		insertEpisode(client, { seasonNumber: 1, episodeNumber: 4 });
		insertEpisode(client, { seasonNumber: 1, episodeNumber: 3 });
		insertEpisode(client, { seasonNumber: 1, episodeNumber: 2 });
		insertEpisode(client, { seasonNumber: 1, episodeNumber: 1 });
		insertEpisode(client, {
			seasonNumber: 1,
			episodeNumber: 5,
			watchedAt: '2026-12-13T00:00:00'
		});

		const first = await listWatchHistoryPage(database, 'user-1', { limit: 2 });
		expect(first.items.map((entry) => `S${entry.seasonNumber}E${entry.episodeNumber}`)).toEqual([
			'S1E5',
			'S1E4'
		]);
		expect(first.hasMore).toBe(true);

		const second = await listWatchHistoryPage(database, 'user-1', {
			limit: 2,
			cursor: cursorFrom(first.items[1]!)
		});
		expect(second.items.map((entry) => entry.episodeNumber)).toEqual([3, 2]);
		expect(second.hasMore).toBe(true);

		const third = await listWatchHistoryPage(database, 'user-1', {
			limit: 2,
			cursor: cursorFrom(second.items[1]!)
		});
		expect(third.items.map((entry) => entry.episodeNumber)).toEqual([1]);
		expect(third.hasMore).toBe(false);

		const ids = [...first.items, ...second.items, ...third.items].map((entry) => entry.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids).toHaveLength(5);
	});

	it('filters by source and paginates undated rows separately', async () => {
		const { client, database } = openHistoryDb();
		insertEpisode(client, { seasonNumber: 1, episodeNumber: 1 });
		client
			.prepare(
				`INSERT INTO watch_history (user_id, title_id, season_number, episode_number, watched_at, source, created_at)
				 VALUES ('user-1', 1, 1, 2, ?, 'jellyfin', '2026-01-01T00:00:00.000Z')`
			)
			.run(sameDay);
		client
			.prepare(
				`INSERT INTO watch_history (user_id, title_id, season_number, episode_number, watched_at, source, created_at)
				 VALUES ('user-1', 1, 1, 3, NULL, 'sofa', '2026-01-01T00:00:00.000Z')`
			)
			.run();
		client
			.prepare(
				`INSERT INTO watch_history (user_id, title_id, season_number, episode_number, watched_at, source, created_at)
				 VALUES ('user-1', 1, 1, 4, NULL, 'sofa', '2026-01-01T00:00:00.000Z')`
			)
			.run();

		const netflix = await listWatchHistoryPage(database, 'user-1', {
			limit: 10,
			source: 'netflix'
		});
		expect(netflix.items.map((entry) => entry.episodeNumber)).toEqual([1]);
		expect(netflix.totalCount).toBe(1);

		const undated = await listWatchHistoryPage(database, 'user-1', {
			limit: 1,
			tab: 'undated'
		});
		expect(undated.items).toHaveLength(1);
		expect(undated.hasMore).toBe(true);
		expect(undated.items[0]?.watchedAt).toBeNull();

		const rest = await listWatchHistoryPage(database, 'user-1', {
			limit: 1,
			tab: 'undated',
			cursor: cursorFrom(undated.items[0]!)
		});
		expect(rest.items).toHaveLength(1);
		expect(rest.hasMore).toBe(false);
		expect(rest.items[0]?.id).not.toBe(undated.items[0]?.id);

		const counts = await listWatchHistoryTabCounts(database, 'user-1');
		expect(counts).toEqual({ datedCount: 2, undatedCount: 2 });
		expect(await listWatchHistorySources(database, 'user-1', 'dated')).toEqual([
			'jellyfin',
			'netflix'
		]);
		expect(await listWatchHistorySources(database, 'user-1', 'undated')).toEqual(['sofa']);
	});
});
