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
				'sonarr_config',
				'radarr_config',
				'trakt_config',
				'__drizzle_migrations'
			])
		);
		expect(client.prepare('SELECT 1 AS ok').get()).toEqual({ ok: 1 });
		const columns = client.prepare('PRAGMA table_info(settings)').all() as { name: string }[];
		expect(columns.some((column) => column.name === 'watch_duplicate_window_minutes')).toBe(true);
		client.close();
	});

	it('applies cleanly to a database that already has the pushed schema', () => {
		const path = tempDbPath();
		const seeded = new DatabaseSync(path);
		migrate(drizzle({ client: seeded }), { migrationsFolder });
		seeded.exec('DROP TABLE __drizzle_migrations');
		seeded.close();

		const client = new DatabaseSync(path);
		expect(() => migrate(drizzle({ client }), { migrationsFolder })).not.toThrow();
		expect(tableNames(client)).toEqual(
			expect.arrayContaining(['user', 'titles', 'watch_history', '__drizzle_migrations'])
		);
		expect(client.prepare('SELECT 1 AS ok').get()).toEqual({ ok: 1 });
		client.close();
	});
});
