import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { afterEach, describe, expect, it } from 'vitest';
import { dedupeWatchHistory } from './db/history.js';
import {
	persistImportedWatchInserts,
	persistImportedWatchUpdates,
	queueImportedWatch,
	rememberImportedWatch,
	type ImportedWatchRow
} from './imported-watches.js';
import { hasNearbyWatch } from './watch-insert.js';

const migrationsFolder = join(process.cwd(), 'drizzle');
const tempDirs: string[] = [];

function openImportDb() {
	const dir = mkdtempSync(join(tmpdir(), 'shelf-imported-watches-'));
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
			 VALUES (1, 'movie', 550, 'Fight Club', '[]', 'de', '2026-01-01T00:00:00.000Z')`
		)
		.run();
	dedupeWatchHistory(client);
	return { client, database };
}

function insertWatch(
	client: DatabaseSync,
	row: {
		watchedAt: string | null;
		source?: string;
		seasonNumber?: number | null;
		episodeNumber?: number | null;
	}
) {
	client
		.prepare(
			`INSERT INTO watch_history (user_id, title_id, season_number, episode_number, watched_at, source, created_at)
			 VALUES ('user-1', 1, ?, ?, ?, ?, '2026-01-01T00:00:00.000Z')`
		)
		.run(
			row.seasonNumber ?? null,
			row.episodeNumber ?? null,
			row.watchedAt,
			row.source ?? 'manual'
		);
}

function historyRows(client: DatabaseSync) {
	return client
		.prepare(
			`SELECT id, watched_at AS watchedAt, source
			 FROM watch_history
			 ORDER BY id`
		)
		.all() as { id: number; watchedAt: string | null; source: string }[];
}

function loadExisting(client: DatabaseSync): ImportedWatchRow[] {
	return client
		.prepare(`SELECT id, watched_at AS watchedAt FROM watch_history ORDER BY id`)
		.all() as ImportedWatchRow[];
}

afterEach(() => {
	for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('undated watch replacement', () => {
	it('updates a single undated movie watch instead of inserting a second row', async () => {
		const { client, database } = openImportDb();
		insertWatch(client, { watchedAt: null });
		const existing = loadExisting(client);
		const watchedAt = '2024-06-01T20:00:00.000Z';
		const decision = queueImportedWatch({
			existing,
			watchedAt,
			replaceUndated: true,
			duplicate: hasNearbyWatch(existing, watchedAt, 30)
		});
		expect(decision).toEqual({ action: 'update', id: existing[0].id });
		const updated = await persistImportedWatchUpdates(
			[{ id: existing[0].id, watchedAt, source: 'sofa' }],
			database
		);
		expect(updated).toBe(1);
		expect(historyRows(client)).toEqual([{ id: existing[0].id, watchedAt, source: 'sofa' }]);
		client.close();
	});

	it('replaces one undated row and inserts later distinct rewatches', async () => {
		const { client, database } = openImportDb();
		insertWatch(client, { watchedAt: null, seasonNumber: 1, episodeNumber: 2 });
		const existing = loadExisting(client);
		const firstAt = '2024-06-01T20:00:00.000Z';
		const secondAt = '2024-06-08T20:00:00.000Z';

		const first = queueImportedWatch({
			existing,
			watchedAt: firstAt,
			replaceUndated: true,
			duplicate: hasNearbyWatch(existing, firstAt, 30)
		});
		rememberImportedWatch(existing, first, firstAt);
		await persistImportedWatchUpdates(
			[{ id: existing[0].id, watchedAt: firstAt, source: 'trakt' }],
			database
		);

		const second = queueImportedWatch({
			existing,
			watchedAt: secondAt,
			replaceUndated: true,
			duplicate: hasNearbyWatch(existing, secondAt, 30)
		});
		expect(second).toEqual({ action: 'insert' });
		await persistImportedWatchInserts(
			[
				{
					userId: 'user-1',
					titleId: 1,
					seasonNumber: 1,
					episodeNumber: 2,
					watchedAt: secondAt,
					source: 'trakt',
					createdAt: '2026-01-02T00:00:00.000Z'
				}
			],
			database
		);

		expect(historyRows(client).map((row) => row.watchedAt)).toEqual([firstAt, secondAt]);
		client.close();
	});

	it('keeps the undated row when the replacement flag is off', async () => {
		const { client, database } = openImportDb();
		insertWatch(client, { watchedAt: null });
		const existing = loadExisting(client);
		const watchedAt = '2024-06-01T20:00:00.000Z';
		const decision = queueImportedWatch({
			existing,
			watchedAt,
			replaceUndated: false,
			duplicate: hasNearbyWatch(existing, watchedAt, 30)
		});
		expect(decision).toEqual({ action: 'insert' });
		await persistImportedWatchInserts(
			[
				{
					userId: 'user-1',
					titleId: 1,
					seasonNumber: null,
					episodeNumber: null,
					watchedAt,
					source: 'netflix',
					createdAt: '2026-01-02T00:00:00.000Z'
				}
			],
			database
		);
		expect(historyRows(client).map((row) => row.watchedAt)).toEqual([null, watchedAt]);
		client.close();
	});

	it('skips safely when the target date already exists', async () => {
		const { client, database } = openImportDb();
		insertWatch(client, { watchedAt: null });
		insertWatch(client, { watchedAt: '2024-06-01T20:00:00.000Z', source: 'jellyfin' });
		const existing = loadExisting(client);
		const watchedAt = '2024-06-01T20:00:00.000Z';
		const decision = queueImportedWatch({
			existing,
			watchedAt,
			replaceUndated: true,
			duplicate: hasNearbyWatch(existing, watchedAt, 30)
		});
		expect(decision).toEqual({ action: 'skip' });

		const undated = existing.find((row) => row.watchedAt == null);
		expect(undated).toBeTruthy();
		const updated = await persistImportedWatchUpdates(
			[{ id: undated!.id, watchedAt, source: 'sofa' }],
			database
		);
		expect(updated).toBe(0);
		expect(historyRows(client)).toEqual([
			{ id: existing[0].id, watchedAt: null, source: 'manual' },
			{ id: existing[1].id, watchedAt, source: 'jellyfin' }
		]);
		client.close();
	});
});
