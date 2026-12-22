import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { DATABASE_URL } from '$app/env/private';

if (!DATABASE_URL) throw new Error('DATABASE_URL ist nicht gesetzt');

mkdirSync(dirname(DATABASE_URL), { recursive: true });

const client = new DatabaseSync(DATABASE_URL);
client.exec('PRAGMA foreign_keys = ON');

export function ensureThemeColumn() {
	const table = client.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user'").get();
	if (!table) return;
	const columns = client.prepare('PRAGMA table_info(user)').all() as { name: string }[];
	if (columns.some((column) => column.name === 'theme')) return;
	client.exec("ALTER TABLE user ADD COLUMN theme TEXT DEFAULT 'system'");
}

ensureThemeColumn();

export const db = drizzle({ client });
