import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { afterEach, describe, expect, it } from 'vitest';
import { fileImportStatusView, saveFileImportStatus } from './file-import-status.js';

const migrationsFolder = join(process.cwd(), 'drizzle');
const tempDirs: string[] = [];

function openStatusDb() {
	const dir = mkdtempSync(join(tmpdir(), 'shelf-file-import-status-'));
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

afterEach(() => {
	for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('file import status persistence', () => {
	it('stores Sofa and Netflix last-import timestamps independently per user', async () => {
		const { client, database } = openStatusDb();
		expect(await fileImportStatusView('user-1', 'sofa', database)).toEqual({
			lastImportAt: null,
			lastImportStatus: 'idle',
			lastImportSummary: null,
			lastImportError: null
		});

		await saveFileImportStatus(
			'user-1',
			'sofa',
			{
				status: 'ok',
				summary: '2 Filme, 1 Folge, 0 übersprungen',
				error: null,
				at: '2026-12-26T18:00:00.000Z'
			},
			database
		);
		await saveFileImportStatus(
			'user-1',
			'netflix',
			{
				status: 'ok',
				summary: '4 Filme, 2 Folgen, 1 übersprungen, 0 nicht zugeordnet',
				error: null,
				at: '2026-12-26T19:15:00.000Z'
			},
			database
		);

		expect(await fileImportStatusView('user-1', 'sofa', database)).toEqual({
			lastImportAt: '2026-12-26T18:00:00.000Z',
			lastImportStatus: 'ok',
			lastImportSummary: '2 Filme, 1 Folge, 0 übersprungen',
			lastImportError: null
		});
		expect(await fileImportStatusView('user-1', 'netflix', database)).toEqual({
			lastImportAt: '2026-12-26T19:15:00.000Z',
			lastImportStatus: 'ok',
			lastImportSummary: '4 Filme, 2 Folgen, 1 übersprungen, 0 nicht zugeordnet',
			lastImportError: null
		});
		client.close();
	});

	it('overwrites the previous Sofa import summary and keeps the latest timestamp', async () => {
		const { client, database } = openStatusDb();
		await saveFileImportStatus(
			'user-1',
			'sofa',
			{
				status: 'ok',
				summary: '1 Film, 0 übersprungen',
				error: null,
				at: '2026-12-20T10:00:00.000Z'
			},
			database
		);
		await saveFileImportStatus(
			'user-1',
			'sofa',
			{
				status: 'error',
				summary: null,
				error: 'Der Sofa-Import ist fehlgeschlagen.',
				at: '2026-12-26T21:00:00.000Z'
			},
			database
		);

		expect(await fileImportStatusView('user-1', 'sofa', database)).toEqual({
			lastImportAt: '2026-12-26T21:00:00.000Z',
			lastImportStatus: 'error',
			lastImportSummary: null,
			lastImportError: 'Der Sofa-Import ist fehlgeschlagen.'
		});
		client.close();
	});
});
