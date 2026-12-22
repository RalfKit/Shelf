import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { DATABASE_URL } from '$app/env/private';

if (!DATABASE_URL) throw new Error('DATABASE_URL ist nicht gesetzt');

mkdirSync(dirname(DATABASE_URL), { recursive: true });

const client = new DatabaseSync(DATABASE_URL);
client.exec('PRAGMA foreign_keys = ON');

export function ensureWatchHistoryTable() {
	const titlesTable = client
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (!titlesTable) return;
	client.exec(`
		CREATE TABLE IF NOT EXISTS watch_history (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
			title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
			season_number INTEGER,
			episode_number INTEGER,
			watched_at TEXT,
			source TEXT NOT NULL DEFAULT 'manual',
			created_at TEXT NOT NULL,
			CHECK (source IN ('manual', 'jellyfin', 'import'))
		)
	`);
	client.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_watched_at ON watch_history (user_id, watched_at)'
	);
	client.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_title_id ON watch_history (user_id, title_id)'
	);
}

export function ensureThemeColumn() {
	const table = client.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user'").get();
	if (!table) return;
	const columns = client.prepare('PRAGMA table_info(user)').all() as { name: string }[];
	if (columns.some((column) => column.name === 'theme')) return;
	client.exec("ALTER TABLE user ADD COLUMN theme TEXT DEFAULT 'system'");
}

ensureThemeColumn();
ensureWatchHistoryTable();

export const db = drizzle({ client });
