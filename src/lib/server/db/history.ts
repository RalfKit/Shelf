import type { DatabaseSync } from 'node:sqlite';

function epochWatchDateSql(alias = '') {
	const column = (name: string) => (alias ? `${alias}.${name}` : name);
	return `
		${column('watched_at')} IS NOT NULL
		AND (
			${column('watched_at')} <= '1970-01-02T00:00:00Z'
			OR ${column('watched_at')} GLOB '0001-*'
			OR (
				${column('watched_at')} NOT GLOB '*[^0-9]*'
				AND CAST(${column('watched_at')} AS INTEGER) <= 86400
			)
		)
	`;
}

export function clearJellyfinEpochDates(client: DatabaseSync) {
	const table = client
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'watch_history'")
		.get();
	if (!table) return;
	client.exec('BEGIN');
	try {
		client.exec(`
			DELETE FROM watch_history
			WHERE id IN (
				SELECT epoch.id
				FROM watch_history AS epoch
				WHERE ${epochWatchDateSql('epoch')}
					AND EXISTS (
						SELECT 1
						FROM watch_history AS undated
						WHERE undated.watched_at IS NULL
							AND undated.user_id = epoch.user_id
							AND undated.title_id = epoch.title_id
							AND COALESCE(undated.season_number, -1) = COALESCE(epoch.season_number, -1)
							AND COALESCE(undated.episode_number, -1) = COALESCE(epoch.episode_number, -1)
					)
			)
		`);
		client.exec(`
			DELETE FROM watch_history
			WHERE id IN (
				SELECT id FROM (
					SELECT id,
						ROW_NUMBER() OVER (
							PARTITION BY user_id, title_id, COALESCE(season_number, -1), COALESCE(episode_number, -1)
							ORDER BY id
						) AS rn
					FROM watch_history
					WHERE ${epochWatchDateSql()}
				)
				WHERE rn > 1
			)
		`);
		client.exec(`
			UPDATE watch_history
			SET watched_at = NULL
			WHERE ${epochWatchDateSql()}
		`);
		client.exec('COMMIT');
	} catch (error) {
		client.exec('ROLLBACK');
		throw error;
	}
}

export function dedupeWatchHistory(client: DatabaseSync) {
	const table = client
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'watch_history'")
		.get();
	if (!table) return;
	client.exec(`
		DELETE FROM watch_history
		WHERE id IN (
			SELECT id FROM (
				SELECT id,
					ROW_NUMBER() OVER (
						PARTITION BY user_id, title_id, COALESCE(season_number, -1), COALESCE(episode_number, -1)
						ORDER BY id
					) AS rn
				FROM watch_history
				WHERE watched_at IS NULL
			)
			WHERE rn > 1
		)
	`);
	client.exec(`
		DELETE FROM watch_history
		WHERE id IN (
			SELECT id FROM (
				SELECT id,
					ROW_NUMBER() OVER (
						PARTITION BY user_id, title_id, COALESCE(season_number, -1), COALESCE(episode_number, -1), watched_at
						ORDER BY id
					) AS rn
				FROM watch_history
				WHERE watched_at IS NOT NULL
			)
			WHERE rn > 1
		)
	`);
	client.exec(`
		CREATE UNIQUE INDEX IF NOT EXISTS watch_history_undated_unique
		ON watch_history (
			user_id,
			title_id,
			COALESCE(season_number, -1),
			COALESCE(episode_number, -1)
		)
		WHERE watched_at IS NULL
	`);
	client.exec(`
		CREATE UNIQUE INDEX IF NOT EXISTS watch_history_dated_unique
		ON watch_history (
			user_id,
			title_id,
			COALESCE(season_number, -1),
			COALESCE(episode_number, -1),
			watched_at
		)
		WHERE watched_at IS NOT NULL
	`);
}
