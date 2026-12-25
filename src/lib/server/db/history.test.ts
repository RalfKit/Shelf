import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { clearJellyfinEpochDates, dedupeWatchHistory } from './history.js';

function openHistoryDb() {
	const client = new DatabaseSync(':memory:');
	client.exec(`
		CREATE TABLE watch_history (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id TEXT NOT NULL,
			title_id INTEGER NOT NULL,
			season_number INTEGER,
			episode_number INTEGER,
			watched_at TEXT,
			source TEXT NOT NULL,
			created_at TEXT NOT NULL
		)
	`);
	return client;
}

function insertWatch(
	client: DatabaseSync,
	row: {
		userId?: string;
		titleId?: number;
		seasonNumber?: number | null;
		episodeNumber?: number | null;
		watchedAt: string | null;
		source: string;
	}
) {
	client
		.prepare(
			`INSERT INTO watch_history (user_id, title_id, season_number, episode_number, watched_at, source, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`
		)
		.run(
			row.userId ?? 'user-1',
			row.titleId ?? 1,
			row.seasonNumber ?? null,
			row.episodeNumber ?? null,
			row.watchedAt,
			row.source,
			'2024-06-01T00:00:00.000Z'
		);
}

function historyRows(client: DatabaseSync) {
	return client
		.prepare('SELECT source, watched_at AS watchedAt FROM watch_history ORDER BY id')
		.all() as { source: string; watchedAt: string | null }[];
}

describe('clearJellyfinEpochDates', () => {
	it('drops epoch rows that collide with an undated watch and clears leftover epoch dates', () => {
		const client = openHistoryDb();
		insertWatch(client, { watchedAt: null, source: 'trakt' });
		insertWatch(client, { watchedAt: '1970-01-01T00:00:00.000Z', source: 'jellyfin' });
		insertWatch(client, {
			titleId: 2,
			watchedAt: '0001-01-01T00:00:00.000Z',
			source: 'jellyfin'
		});
		insertWatch(client, {
			titleId: 3,
			watchedAt: '0',
			source: 'trakt'
		});

		clearJellyfinEpochDates(client);
		clearJellyfinEpochDates(client);

		expect(historyRows(client)).toEqual([
			{ source: 'trakt', watchedAt: null },
			{ source: 'jellyfin', watchedAt: null },
			{ source: 'trakt', watchedAt: null }
		]);
	});
});

describe('dedupeWatchHistory', () => {
	it('keeps one undated and one identical dated row, then stays idempotent', () => {
		const client = openHistoryDb();
		insertWatch(client, { watchedAt: null, source: 'jellyfin' });
		insertWatch(client, { watchedAt: null, source: 'trakt' });
		insertWatch(client, { watchedAt: '2024-06-01T20:00:00.000Z', source: 'jellyfin' });
		insertWatch(client, { watchedAt: '2024-06-01T20:00:00.000Z', source: 'trakt' });
		insertWatch(client, { watchedAt: '2024-06-02T20:00:00.000Z', source: 'manual' });

		clearJellyfinEpochDates(client);
		dedupeWatchHistory(client);
		dedupeWatchHistory(client);

		expect(historyRows(client)).toEqual([
			{ source: 'jellyfin', watchedAt: null },
			{ source: 'jellyfin', watchedAt: '2024-06-01T20:00:00.000Z' },
			{ source: 'manual', watchedAt: '2024-06-02T20:00:00.000Z' }
		]);
	});

	it('merges nearby jellyfin duplicates and keeps the later timestamp', () => {
		const client = openHistoryDb();
		insertWatch(client, {
			seasonNumber: 1,
			episodeNumber: 2,
			watchedAt: '2024-06-01T20:00:00.000Z',
			source: 'jellyfin'
		});
		insertWatch(client, {
			seasonNumber: 1,
			episodeNumber: 2,
			watchedAt: '2024-06-01T20:12:00.000Z',
			source: 'jellyfin'
		});
		insertWatch(client, {
			seasonNumber: 1,
			episodeNumber: 2,
			watchedAt: null,
			source: 'trakt'
		});
		insertWatch(client, {
			seasonNumber: 1,
			episodeNumber: 3,
			watchedAt: '2024-06-01T20:00:00.000Z',
			source: 'jellyfin'
		});
		insertWatch(client, {
			seasonNumber: 1,
			episodeNumber: 3,
			watchedAt: '2024-06-01T21:00:00.000Z',
			source: 'jellyfin'
		});

		dedupeWatchHistory(client, 30);
		dedupeWatchHistory(client, 30);

		expect(historyRows(client)).toEqual([
			{ source: 'jellyfin', watchedAt: '2024-06-01T20:12:00.000Z' },
			{ source: 'trakt', watchedAt: null },
			{ source: 'jellyfin', watchedAt: '2024-06-01T20:00:00.000Z' },
			{ source: 'jellyfin', watchedAt: '2024-06-01T21:00:00.000Z' }
		]);
	});
});
