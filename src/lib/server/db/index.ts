import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { DATABASE_URL } from '$app/env/private';

if (!DATABASE_URL) throw new Error('DATABASE_URL ist nicht gesetzt');

mkdirSync(dirname(DATABASE_URL), { recursive: true });

const client = new DatabaseSync(DATABASE_URL);
client.exec('PRAGMA journal_mode = WAL');
client.exec('PRAGMA busy_timeout = 5000');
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
			CHECK (source IN ('manual', 'jellyfin', 'import', 'trakt'))
		)
	`);
	client.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_watched_at ON watch_history (user_id, watched_at)'
	);
	client.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_title_id ON watch_history (user_id, title_id)'
	);
	ensureTraktHistorySource();
	clearJellyfinEpochDates();
	dedupeWatchHistory();
}

export function ensureTraktHistorySource() {
	const sqlText = tableSql('watch_history');
	if (!sqlText || sqlText.includes("'trakt'")) return;
	client.exec('PRAGMA foreign_keys = OFF');
	client.exec('DROP INDEX IF EXISTS watch_history_undated_unique');
	client.exec('DROP INDEX IF EXISTS watch_history_dated_unique');
	client.exec(`
		CREATE TABLE watch_history_new (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
			title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
			season_number INTEGER,
			episode_number INTEGER,
			watched_at TEXT,
			source TEXT NOT NULL DEFAULT 'manual',
			created_at TEXT NOT NULL,
			CHECK (source IN ('manual', 'jellyfin', 'import', 'trakt'))
		)
	`);
	client.exec(`
		INSERT INTO watch_history_new (id, user_id, title_id, season_number, episode_number, watched_at, source, created_at)
		SELECT id, user_id, title_id, season_number, episode_number, watched_at, source, created_at
		FROM watch_history
	`);
	client.exec('DROP TABLE watch_history');
	client.exec('ALTER TABLE watch_history_new RENAME TO watch_history');
	client.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_watched_at ON watch_history (user_id, watched_at)'
	);
	client.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_title_id ON watch_history (user_id, title_id)'
	);
	client.exec('PRAGMA foreign_keys = ON');
}

function jellyfinEpochSql(alias = '') {
	const column = (name: string) => (alias ? `${alias}.${name}` : name);
	return `
		${column('source')} = 'jellyfin'
		AND ${column('watched_at')} IS NOT NULL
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

export function clearJellyfinEpochDates() {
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
				WHERE ${jellyfinEpochSql('epoch')}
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
					WHERE ${jellyfinEpochSql()}
				)
				WHERE rn > 1
			)
		`);
		client.exec(`
			UPDATE watch_history
			SET watched_at = NULL
			WHERE ${jellyfinEpochSql()}
		`);
		client.exec('COMMIT');
	} catch (error) {
		client.exec('ROLLBACK');
		throw error;
	}
}

export function dedupeWatchHistory() {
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

function tableSql(name: string) {
	const row = client.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) as
		| { sql: string }
		| undefined;
	return row?.sql ?? null;
}

function hasColumn(table: string, column: string) {
	const columns = client.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
	return columns.some((entry) => entry.name === column);
}

export function ensureStatusSchema() {
	const userTable = client.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user'").get();
	if (userTable && !hasColumn('user', 'pause_after_days')) {
		client.exec('ALTER TABLE user ADD COLUMN pause_after_days INTEGER NOT NULL DEFAULT 14');
	}
	if (userTable && !hasColumn('user', 'hide_tracked_recommendations')) {
		client.exec('ALTER TABLE user ADD COLUMN hide_tracked_recommendations INTEGER NOT NULL DEFAULT 1');
	}
	if (userTable && !hasColumn('user', 'jellyfin_user_name')) {
		client.exec('ALTER TABLE user ADD COLUMN jellyfin_user_name TEXT');
	}

	const titlesTable = client
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (titlesTable && !hasColumn('titles', 'episode_count')) {
		client.exec('ALTER TABLE titles ADD COLUMN episode_count INTEGER');
	}

	const watchlistSql = tableSql('watchlist');
	if (!watchlistSql) return;

	if (!hasColumn('watchlist', 'manual_status')) {
		client.exec('ALTER TABLE watchlist ADD COLUMN manual_status TEXT');
	}

	if (watchlistSql.includes("'wanted'") || !watchlistSql.includes("'planned'")) {
		client.exec('PRAGMA foreign_keys = OFF');
		client.exec(`
			CREATE TABLE watchlist_new (
				user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
				title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE RESTRICT,
				status TEXT NOT NULL,
				manual_status TEXT,
				updated_at TEXT NOT NULL,
				PRIMARY KEY (user_id, title_id),
				CHECK (status IN ('planned', 'watching', 'watched', 'paused', 'dropped')),
				CHECK (manual_status IS NULL OR manual_status IN ('paused', 'dropped'))
			)
		`);
		client.exec(`
			INSERT INTO watchlist_new (user_id, title_id, status, manual_status, updated_at)
			SELECT user_id, title_id,
				CASE WHEN status = 'wanted' THEN 'planned' ELSE status END,
				CASE
					WHEN manual_status IN ('paused', 'dropped') THEN manual_status
					WHEN status IN ('paused', 'dropped') THEN status
					ELSE NULL
				END,
				updated_at
			FROM watchlist
		`);
		client.exec('DROP TABLE watchlist');
		client.exec('ALTER TABLE watchlist_new RENAME TO watchlist');
		client.exec('CREATE INDEX IF NOT EXISTS watchlist_title_id ON watchlist (title_id)');
		client.exec('PRAGMA foreign_keys = ON');
	}

	client.exec(`
		UPDATE watchlist
		SET manual_status = status
		WHERE status IN ('paused', 'dropped') AND (manual_status IS NULL OR manual_status = '')
	`);
	client.exec("UPDATE watchlist SET status = 'planned' WHERE status = 'wanted'");
}

export function ensureJellyfinSchema() {
	const titlesTable = client
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (!titlesTable) return;
	client.exec(`
		CREATE TABLE IF NOT EXISTS jellyfin_config (
			id INTEGER PRIMARY KEY,
			url TEXT,
			api_key TEXT,
			sync_interval_minutes INTEGER NOT NULL DEFAULT 15,
			allow_insecure_tls INTEGER,
			webhook_secret TEXT,
			server_id TEXT,
			server_name TEXT,
			last_sync_at TEXT,
			last_sync_status TEXT NOT NULL DEFAULT 'idle',
			last_sync_summary TEXT,
			last_sync_error TEXT,
			CHECK (id = 1),
			CHECK (last_sync_status IN ('idle', 'ok', 'error'))
		)
	`);
	client.exec(`
		CREATE TABLE IF NOT EXISTS jellyfin_library (
			media_type TEXT NOT NULL,
			tmdb_id INTEGER NOT NULL,
			jellyfin_item_id TEXT NOT NULL,
			jellyfin_server_id TEXT,
			updated_at TEXT NOT NULL,
			PRIMARY KEY (media_type, tmdb_id),
			CHECK (media_type IN ('movie', 'tv'))
		)
	`);
	client.prepare('INSERT OR IGNORE INTO jellyfin_config (id, sync_interval_minutes, last_sync_status) VALUES (1, 15, ?)').run('idle');
	if (!hasColumn('jellyfin_config', 'allow_insecure_tls')) {
		client.exec('ALTER TABLE jellyfin_config ADD COLUMN allow_insecure_tls INTEGER');
	}
}

export function ensureSonarrSchema() {
	const titlesTable = client
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (!titlesTable) return;
	if (!hasColumn('titles', 'tvdb_id')) {
		client.exec('ALTER TABLE titles ADD COLUMN tvdb_id INTEGER');
	}
	client.exec(`
		CREATE TABLE IF NOT EXISTS sonarr_config (
			id INTEGER PRIMARY KEY,
			url TEXT,
			api_key TEXT,
			allow_insecure_tls INTEGER,
			root_folder_path TEXT,
			quality_profile_id INTEGER,
			default_monitor TEXT NOT NULL DEFAULT 'all',
			search_on_add INTEGER NOT NULL DEFAULT 1,
			sync_interval_minutes INTEGER NOT NULL DEFAULT 30,
			list_token TEXT,
			last_sync_at TEXT,
			last_sync_status TEXT NOT NULL DEFAULT 'idle',
			last_sync_summary TEXT,
			last_sync_error TEXT,
			CHECK (id = 1),
			CHECK (default_monitor IN ('all', 'future', 'missing', 'firstSeason', 'none')),
			CHECK (last_sync_status IN ('idle', 'ok', 'error'))
		)
	`);
	client.exec(`
		CREATE TABLE IF NOT EXISTS sonarr_series (
			sonarr_id INTEGER PRIMARY KEY,
			tvdb_id INTEGER NOT NULL,
			tmdb_id INTEGER,
			title TEXT NOT NULL,
			title_slug TEXT NOT NULL,
			monitored INTEGER NOT NULL DEFAULT 0,
			status TEXT,
			episode_file_count INTEGER NOT NULL DEFAULT 0,
			episode_count INTEGER NOT NULL DEFAULT 0,
			path TEXT,
			updated_at TEXT NOT NULL
		)
	`);
	client.exec('CREATE INDEX IF NOT EXISTS sonarr_series_tvdb_id ON sonarr_series (tvdb_id)');
	client.exec('CREATE INDEX IF NOT EXISTS sonarr_series_tmdb_id ON sonarr_series (tmdb_id)');
	client
		.prepare(
			"INSERT OR IGNORE INTO sonarr_config (id, default_monitor, search_on_add, sync_interval_minutes, last_sync_status) VALUES (1, 'all', 1, 30, 'idle')"
		)
		.run();
}

export function ensureRadarrSchema() {
	const titlesTable = client
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (!titlesTable) return;
	client.exec(`
		CREATE TABLE IF NOT EXISTS radarr_config (
			id INTEGER PRIMARY KEY,
			url TEXT,
			api_key TEXT,
			allow_insecure_tls INTEGER,
			root_folder_path TEXT,
			quality_profile_id INTEGER,
			minimum_availability TEXT NOT NULL DEFAULT 'released',
			search_on_add INTEGER NOT NULL DEFAULT 1,
			sync_interval_minutes INTEGER NOT NULL DEFAULT 30,
			list_token TEXT,
			last_sync_at TEXT,
			last_sync_status TEXT NOT NULL DEFAULT 'idle',
			last_sync_summary TEXT,
			last_sync_error TEXT,
			CHECK (id = 1),
			CHECK (minimum_availability IN ('announced', 'inCinemas', 'released')),
			CHECK (last_sync_status IN ('idle', 'ok', 'error'))
		)
	`);
	client.exec(`
		CREATE TABLE IF NOT EXISTS radarr_movies (
			radarr_id INTEGER PRIMARY KEY,
			tmdb_id INTEGER NOT NULL,
			title TEXT NOT NULL,
			title_slug TEXT NOT NULL,
			monitored INTEGER NOT NULL DEFAULT 0,
			has_file INTEGER NOT NULL DEFAULT 0,
			status TEXT,
			path TEXT,
			updated_at TEXT NOT NULL
		)
	`);
	client.exec('CREATE INDEX IF NOT EXISTS radarr_movies_tmdb_id ON radarr_movies (tmdb_id)');
	client
		.prepare(
			"INSERT OR IGNORE INTO radarr_config (id, minimum_availability, search_on_add, sync_interval_minutes, last_sync_status) VALUES (1, 'released', 1, 30, 'idle')"
		)
		.run();
}

export function ensureTraktSchema() {
	const userTable = client.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user'").get();
	if (!userTable) return;
	client.exec(`
		CREATE TABLE IF NOT EXISTS trakt_config (
			id INTEGER PRIMARY KEY,
			client_id TEXT,
			client_secret TEXT,
			CHECK (id = 1)
		)
	`);
	client.exec(`
		CREATE TABLE IF NOT EXISTS trakt_user_auth (
			user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
			access_token TEXT NOT NULL,
			refresh_token TEXT NOT NULL,
			expires_at TEXT NOT NULL,
			trakt_username TEXT,
			redirect_uri TEXT,
			connected_at TEXT NOT NULL,
			last_import_at TEXT,
			last_import_status TEXT NOT NULL DEFAULT 'idle',
			last_import_summary TEXT,
			last_import_error TEXT
		)
	`);
	client.exec(`
		CREATE TABLE IF NOT EXISTS trakt_device_pending (
			user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
			device_code TEXT NOT NULL,
			expires_at TEXT NOT NULL,
			interval_seconds INTEGER NOT NULL DEFAULT 5
		)
	`);
	if (!hasColumn('trakt_user_auth', 'redirect_uri')) {
		client.exec('ALTER TABLE trakt_user_auth ADD COLUMN redirect_uri TEXT');
	}
	client.prepare('INSERT OR IGNORE INTO trakt_config (id) VALUES (1)').run();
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
ensureStatusSchema();
ensureJellyfinSchema();
ensureSonarrSchema();
ensureRadarrSchema();
ensureTraktSchema();

export const db = drizzle({ client });
