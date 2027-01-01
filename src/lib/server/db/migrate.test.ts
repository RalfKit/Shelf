import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { afterEach, describe, expect, it } from 'vitest';

const migrationsFolder = join(process.cwd(), 'drizzle');
const tempDirs: string[] = [];

function tempDbPath() {
	const dir = mkdtempSync(join(tmpdir(), 'shelf-migrate-'));
	tempDirs.push(dir);
	return join(dir, 'shelf.sqlite');
}

function tableNames(client: DatabaseSync) {
	return (
		client
			.prepare(
				"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
			)
			.all() as { name: string }[]
	).map((row) => row.name);
}

afterEach(() => {
	for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('baseline migrations', () => {
	it('creates the current schema on a fresh SQLite file', () => {
		const client = new DatabaseSync(tempDbPath());
		migrate(drizzle({ client }), { migrationsFolder });

		expect(tableNames(client)).toEqual(
			expect.arrayContaining([
				'user',
				'session',
				'titles',
				'watch_history',
				'watchlist',
				'settings',
				'jellyfin_config',
				'jellyfin_handled_plays',
				'sonarr_config',
				'sonarr_pending_adds',
				'radarr_config',
				'trakt_config',
				'file_import_status',
				'__drizzle_migrations'
			])
		);
		expect(client.prepare('SELECT 1 AS ok').get()).toEqual({ ok: 1 });
		const titleColumns = client.prepare('PRAGMA table_info(titles)').all() as { name: string }[];
		expect(titleColumns.some((column) => column.name === 'tmdb_status')).toBe(true);
		expect(titleColumns.some((column) => column.name === 'episodes_cached_at')).toBe(true);
		expect(titleColumns.some((column) => column.name === 'metadata_refreshed_at')).toBe(true);
		const settingsColumns = client.prepare('PRAGMA table_info(settings)').all() as {
			name: string;
		}[];
		expect(settingsColumns.some((column) => column.name === 'watch_duplicate_window_minutes')).toBe(
			true
		);
		expect(settingsColumns.some((column) => column.name === 'tmdb_refresh_active_days')).toBe(true);
		expect(settingsColumns.some((column) => column.name === 'tmdb_refresh_ended_days')).toBe(true);
		expect(settingsColumns.some((column) => column.name === 'tmdb_refresh_other_days')).toBe(true);
		const radarrColumns = client.prepare('PRAGMA table_info(radarr_config)').all() as {
			name: string;
		}[];
		const sonarrColumns = client.prepare('PRAGMA table_info(sonarr_config)').all() as {
			name: string;
		}[];
		expect(radarrColumns.some((column) => column.name === 'watchlist_remove_action')).toBe(true);
		expect(sonarrColumns.some((column) => column.name === 'watchlist_remove_action')).toBe(true);
		expect(radarrColumns.some((column) => column.name === 'watched_action')).toBe(true);
		expect(sonarrColumns.some((column) => column.name === 'watched_action')).toBe(true);
		const watchlistColumns = client.prepare('PRAGMA table_info(watchlist)').all() as {
			name: string;
		}[];
		expect(watchlistColumns.some((column) => column.name === 'added_at')).toBe(true);
		const userColumns = client.prepare('PRAGMA table_info(user)').all() as { name: string }[];
		expect(userColumns.some((column) => column.name === 'sonarr_watchlist_sync')).toBe(true);
		expect(userColumns.some((column) => column.name === 'radarr_watchlist_sync')).toBe(true);
		const indexes = client.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as {
			name: string;
		}[];
		expect(indexes.some((index) => index.name === 'watchlist_user_updated_at')).toBe(true);
		expect(indexes.some((index) => index.name === 'watch_history_user_source')).toBe(true);
		client.close();
	});

	it('applies cleanly to a database that already has the pushed schema', () => {
		const path = tempDbPath();
		const seeded = new DatabaseSync(path);
		migrate(drizzle({ client: seeded }), { migrationsFolder });
		seeded.exec('DROP TABLE __drizzle_migrations');
		const titleColumns = seeded.prepare('PRAGMA table_info(titles)').all() as { name: string }[];
		if (titleColumns.some((column) => column.name === 'tmdb_status')) {
			seeded.exec('ALTER TABLE titles DROP COLUMN tmdb_status');
		}
		if (titleColumns.some((column) => column.name === 'episodes_cached_at')) {
			seeded.exec('ALTER TABLE titles DROP COLUMN episodes_cached_at');
		}
		if (titleColumns.some((column) => column.name === 'metadata_refreshed_at')) {
			seeded.exec('ALTER TABLE titles DROP COLUMN metadata_refreshed_at');
		}
		seeded.close();

		const client = new DatabaseSync(path);
		expect(() => migrate(drizzle({ client }), { migrationsFolder })).not.toThrow();
		expect(tableNames(client)).toEqual(
			expect.arrayContaining(['user', 'titles', 'watch_history', '__drizzle_migrations'])
		);
		expect(client.prepare('SELECT 1 AS ok').get()).toEqual({ ok: 1 });
		client.close();
	});

	it('adds tmdb_status to existing title rows without rewriting them', () => {
		const path = tempDbPath();
		const seeded = new DatabaseSync(path);
		migrate(drizzle({ client: seeded }), { migrationsFolder });
		seeded.exec('ALTER TABLE titles DROP COLUMN tmdb_status');
		seeded.exec('ALTER TABLE titles DROP COLUMN episodes_cached_at');
		seeded.exec('ALTER TABLE titles DROP COLUMN metadata_refreshed_at');
		seeded.exec('ALTER TABLE settings DROP COLUMN tmdb_refresh_active_days');
		seeded.exec('ALTER TABLE settings DROP COLUMN tmdb_refresh_ended_days');
		seeded.exec('ALTER TABLE settings DROP COLUMN tmdb_refresh_other_days');
		seeded.exec(
			`DELETE FROM __drizzle_migrations
			 WHERE id >= (
				SELECT id FROM __drizzle_migrations WHERE name = '20261225130403_tough_polaris'
			 )`
		);
		seeded
			.prepare(
				`INSERT INTO titles (kind, tmdb_id, title, genres, metadata_language, updated_at)
				 VALUES ('movie', 550, 'Fight Club', '[]', 'de', '2026-01-01T00:00:00.000Z')`
			)
			.run();
		seeded.close();

		const client = new DatabaseSync(path);
		expect(() => migrate(drizzle({ client }), { migrationsFolder })).not.toThrow();
		const titleColumns = client.prepare('PRAGMA table_info(titles)').all() as { name: string }[];
		expect(titleColumns.some((column) => column.name === 'tmdb_status')).toBe(true);
		expect(
			client.prepare('SELECT title, tmdb_status FROM titles WHERE tmdb_id = 550').get()
		).toEqual({
			title: 'Fight Club',
			tmdb_status: null
		});
		client.close();
	});

	it('backfills watchlist added_at from updated_at for existing rows', () => {
		const path = tempDbPath();
		const seeded = new DatabaseSync(path);
		migrate(drizzle({ client: seeded }), { migrationsFolder });
		seeded.exec('PRAGMA foreign_keys = OFF');
		seeded.exec(`
			CREATE TABLE watchlist_legacy (
				user_id TEXT NOT NULL,
				title_id INTEGER NOT NULL,
				status TEXT NOT NULL,
				manual_status TEXT,
				updated_at TEXT NOT NULL,
				PRIMARY KEY (user_id, title_id)
			)
		`);
		seeded.exec('DROP TABLE watchlist');
		seeded.exec('ALTER TABLE watchlist_legacy RENAME TO watchlist');
		seeded.exec(
			`DELETE FROM __drizzle_migrations
			 WHERE name = '20261226213729_watchlist_added_at'`
		);
		seeded
			.prepare(
				`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
				 VALUES ('user-1', 'Ralf', 'ralf@example.com', 1, 0, 0)`
			)
			.run();
		seeded
			.prepare(
				`INSERT INTO titles (id, kind, tmdb_id, title, genres, metadata_language, updated_at)
				 VALUES (1, 'movie', 550, 'Fight Club', '[]', 'de', '2026-01-01T00:00:00.000Z')`
			)
			.run();
		seeded
			.prepare(
				`INSERT INTO watchlist (user_id, title_id, status, updated_at)
				 VALUES ('user-1', 1, 'planned', '2026-02-03T04:05:06.000Z')`
			)
			.run();
		seeded.close();

		const client = new DatabaseSync(path);
		expect(() => migrate(drizzle({ client }), { migrationsFolder })).not.toThrow();
		expect(
			client.prepare('SELECT added_at, updated_at FROM watchlist WHERE title_id = 1').get()
		).toEqual({
			added_at: '2026-02-03T04:05:06.000Z',
			updated_at: '2026-02-03T04:05:06.000Z'
		});
		client.close();
	});
});
