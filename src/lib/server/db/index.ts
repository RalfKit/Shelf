import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { building } from '$app/env';
import { drizzle, type NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { DATABASE_URL } from '$app/env/private';
import {
	clearJellyfinEpochDates as clearEpochDates,
	dedupeWatchHistory as dedupeHistory
} from './history.js';
import {
	clampWatchDuplicateWindowMinutes,
	defaultWatchDuplicateWindowMinutes
} from '../watch-insert.js';

type Database = NodeSQLiteDatabase;

let client: DatabaseSync | null = null;
let database: Database | null = null;
let ready = false;

function migrationsFolder() {
	const folder = join(process.cwd(), 'drizzle');
	if (!existsSync(folder)) throw new Error(`Migrationsordner fehlt: ${folder}`);
	return folder;
}

function applyMigrations(sqlite: DatabaseSync, orm: Database) {
	sqlite.exec('PRAGMA foreign_keys = OFF');
	try {
		migrate(orm, { migrationsFolder: migrationsFolder() });
	} finally {
		sqlite.exec('PRAGMA foreign_keys = ON');
	}
	sqlite.prepare('INSERT OR IGNORE INTO settings (id) VALUES (1)').run();
}

function initialize() {
	if (ready) return;
	const url = building ? ':memory:' : DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL ist nicht gesetzt');
	if (url !== ':memory:') mkdirSync(dirname(url), { recursive: true });

	client = new DatabaseSync(url);
	client.exec('PRAGMA journal_mode = WAL');
	client.exec('PRAGMA busy_timeout = 5000');
	client.exec('PRAGMA foreign_keys = ON');
	database = drizzle({ client });
	applyMigrations(client, database);
	ready = true;

	ensureThemeColumn();
	ensureSettingsSchema();
	ensureWatchHistoryTable();
	ensureStatusSchema();
	ensureWatchlistAddedAtColumn();
	ensureArrWatchlistSyncSchema();
	ensureTmdbStatusColumn();
	ensureEpisodesCachedAtColumn();
	ensureTmdbRefreshSchema();
	ensureJellyfinSchema();
	ensureSonarrSchema();
	ensureRadarrSchema();
	ensureTraktSchema();
	ensureFileImportSchema();
}

function sqlite() {
	if (!ready) initialize();
	return client!;
}

export function pingDatabase() {
	sqlite().prepare('SELECT 1').get();
}

export function ensureWatchHistoryTable() {
	const dbClient = sqlite();
	const titlesTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (!titlesTable) return;
	dbClient.exec(`
		CREATE TABLE IF NOT EXISTS watch_history (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
			title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
			season_number INTEGER,
			episode_number INTEGER,
			watched_at TEXT,
			source TEXT NOT NULL DEFAULT 'manual',
			created_at TEXT NOT NULL,
			CHECK (source IN ('manual', 'jellyfin', 'import', 'trakt', 'sofa', 'netflix'))
		)
	`);
	dbClient.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_watched_at ON watch_history (user_id, watched_at)'
	);
	dbClient.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_title_id ON watch_history (user_id, title_id)'
	);
	dbClient.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_source ON watch_history (user_id, source)'
	);
	ensureTraktHistorySource();
	ensureSofaNetflixHistorySource();
	clearJellyfinEpochDates();
	dedupeWatchHistory();
}

export function ensureTraktHistorySource() {
	const dbClient = sqlite();
	const sqlText = tableSql('watch_history');
	if (!sqlText || sqlText.includes("'trakt'")) return;
	dbClient.exec('PRAGMA foreign_keys = OFF');
	dbClient.exec('DROP INDEX IF EXISTS watch_history_undated_unique');
	dbClient.exec('DROP INDEX IF EXISTS watch_history_dated_unique');
	dbClient.exec(`
		CREATE TABLE watch_history_new (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
			title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
			season_number INTEGER,
			episode_number INTEGER,
			watched_at TEXT,
			source TEXT NOT NULL DEFAULT 'manual',
			created_at TEXT NOT NULL,
			CHECK (source IN ('manual', 'jellyfin', 'import', 'trakt', 'sofa', 'netflix'))
		)
	`);
	dbClient.exec(`
		INSERT INTO watch_history_new (id, user_id, title_id, season_number, episode_number, watched_at, source, created_at)
		SELECT id, user_id, title_id, season_number, episode_number, watched_at, source, created_at
		FROM watch_history
	`);
	dbClient.exec('DROP TABLE watch_history');
	dbClient.exec('ALTER TABLE watch_history_new RENAME TO watch_history');
	dbClient.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_watched_at ON watch_history (user_id, watched_at)'
	);
	dbClient.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_title_id ON watch_history (user_id, title_id)'
	);
	dbClient.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_source ON watch_history (user_id, source)'
	);
	dbClient.exec('PRAGMA foreign_keys = ON');
}

export function ensureSofaNetflixHistorySource() {
	const dbClient = sqlite();
	const sqlText = tableSql('watch_history');
	if (!sqlText || (sqlText.includes("'sofa'") && sqlText.includes("'netflix'"))) return;
	dbClient.exec('PRAGMA foreign_keys = OFF');
	dbClient.exec('DROP INDEX IF EXISTS watch_history_undated_unique');
	dbClient.exec('DROP INDEX IF EXISTS watch_history_dated_unique');
	dbClient.exec(`
		CREATE TABLE watch_history_new (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
			title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
			season_number INTEGER,
			episode_number INTEGER,
			watched_at TEXT,
			source TEXT NOT NULL DEFAULT 'manual',
			created_at TEXT NOT NULL,
			CHECK (source IN ('manual', 'jellyfin', 'import', 'trakt', 'sofa', 'netflix'))
		)
	`);
	dbClient.exec(`
		INSERT INTO watch_history_new (id, user_id, title_id, season_number, episode_number, watched_at, source, created_at)
		SELECT id, user_id, title_id, season_number, episode_number, watched_at, source, created_at
		FROM watch_history
	`);
	dbClient.exec('DROP TABLE watch_history');
	dbClient.exec('ALTER TABLE watch_history_new RENAME TO watch_history');
	dbClient.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_watched_at ON watch_history (user_id, watched_at)'
	);
	dbClient.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_title_id ON watch_history (user_id, title_id)'
	);
	dbClient.exec(
		'CREATE INDEX IF NOT EXISTS watch_history_user_source ON watch_history (user_id, source)'
	);
	dbClient.exec('PRAGMA foreign_keys = ON');
}

export function clearJellyfinEpochDates(target: DatabaseSync = sqlite()) {
	clearEpochDates(target);
}

function watchDuplicateWindowMinutes(target: DatabaseSync) {
	const table = target
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'settings'")
		.get();
	if (!table) return defaultWatchDuplicateWindowMinutes;
	const columns = target.prepare('PRAGMA table_info(settings)').all() as { name: string }[];
	if (!columns.some((column) => column.name === 'watch_duplicate_window_minutes')) {
		return defaultWatchDuplicateWindowMinutes;
	}
	const row = target
		.prepare('SELECT watch_duplicate_window_minutes AS minutes FROM settings WHERE id = 1')
		.get() as { minutes: number } | undefined;
	return clampWatchDuplicateWindowMinutes(row?.minutes);
}

export function dedupeWatchHistory(target: DatabaseSync = sqlite()) {
	dedupeHistory(target, watchDuplicateWindowMinutes(target));
}

export function ensureSettingsSchema() {
	const dbClient = sqlite();
	const table = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'settings'")
		.get();
	if (!table) return;
	if (!hasColumn('settings', 'watch_duplicate_window_minutes')) {
		dbClient.exec(
			'ALTER TABLE settings ADD COLUMN watch_duplicate_window_minutes INTEGER NOT NULL DEFAULT 30'
		);
	}
	if (!hasColumn('settings', 'tmdb_refresh_active_days')) {
		dbClient.exec(
			'ALTER TABLE settings ADD COLUMN tmdb_refresh_active_days INTEGER NOT NULL DEFAULT 14'
		);
	}
	if (!hasColumn('settings', 'tmdb_refresh_ended_days')) {
		dbClient.exec(
			'ALTER TABLE settings ADD COLUMN tmdb_refresh_ended_days INTEGER NOT NULL DEFAULT 90'
		);
	}
	if (!hasColumn('settings', 'tmdb_refresh_other_days')) {
		dbClient.exec(
			'ALTER TABLE settings ADD COLUMN tmdb_refresh_other_days INTEGER NOT NULL DEFAULT 45'
		);
	}
}

export function ensureTmdbRefreshSchema() {
	const dbClient = sqlite();
	const titlesTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (titlesTable && !hasColumn('titles', 'metadata_refreshed_at')) {
		dbClient.exec('ALTER TABLE titles ADD COLUMN metadata_refreshed_at TEXT');
	}
	ensureSettingsSchema();
}

function tableSql(name: string) {
	const row = sqlite()
		.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
		.get(name) as { sql: string } | undefined;
	return row?.sql ?? null;
}

function hasColumn(table: string, column: string) {
	const columns = sqlite().prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
	return columns.some((entry) => entry.name === column);
}

export function ensureWatchlistAddedAtColumn() {
	const dbClient = sqlite();
	const watchlistTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'watchlist'")
		.get();
	if (!watchlistTable) return;
	if (!hasColumn('watchlist', 'added_at')) {
		dbClient.exec('ALTER TABLE watchlist ADD COLUMN added_at TEXT');
	}
	dbClient.exec(`
		UPDATE watchlist
		SET added_at = updated_at
		WHERE added_at IS NULL OR added_at = ''
	`);
}

export function ensureStatusSchema() {
	const dbClient = sqlite();
	const userTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user'")
		.get();
	if (userTable && !hasColumn('user', 'pause_after_days')) {
		dbClient.exec('ALTER TABLE user ADD COLUMN pause_after_days INTEGER NOT NULL DEFAULT 14');
	}
	if (userTable && !hasColumn('user', 'hide_tracked_recommendations')) {
		dbClient.exec(
			'ALTER TABLE user ADD COLUMN hide_tracked_recommendations INTEGER NOT NULL DEFAULT 1'
		);
	}
	if (userTable && !hasColumn('user', 'jellyfin_user_name')) {
		dbClient.exec('ALTER TABLE user ADD COLUMN jellyfin_user_name TEXT');
	}

	const titlesTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (titlesTable && !hasColumn('titles', 'episode_count')) {
		dbClient.exec('ALTER TABLE titles ADD COLUMN episode_count INTEGER');
	}

	const watchlistSql = tableSql('watchlist');
	if (!watchlistSql) return;

	if (!hasColumn('watchlist', 'manual_status')) {
		dbClient.exec('ALTER TABLE watchlist ADD COLUMN manual_status TEXT');
	}

	ensureWatchlistAddedAtColumn();
	dbClient.exec(
		'CREATE INDEX IF NOT EXISTS watchlist_user_updated_at ON watchlist (user_id, updated_at)'
	);

	if (watchlistSql.includes("'wanted'") || !watchlistSql.includes("'planned'")) {
		dbClient.exec('PRAGMA foreign_keys = OFF');
		dbClient.exec(`
			CREATE TABLE watchlist_new (
				user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
				title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE RESTRICT,
				status TEXT NOT NULL,
				manual_status TEXT,
				added_at TEXT NOT NULL,
				updated_at TEXT NOT NULL,
				PRIMARY KEY (user_id, title_id),
				CHECK (status IN ('planned', 'watching', 'watched', 'paused', 'dropped')),
				CHECK (manual_status IS NULL OR manual_status IN ('paused', 'dropped'))
			)
		`);
		dbClient.exec(`
			INSERT INTO watchlist_new (user_id, title_id, status, manual_status, added_at, updated_at)
			SELECT user_id, title_id,
				CASE WHEN status = 'wanted' THEN 'planned' ELSE status END,
				CASE
					WHEN manual_status IN ('paused', 'dropped') THEN manual_status
					WHEN status IN ('paused', 'dropped') THEN status
					ELSE NULL
				END,
				COALESCE(NULLIF(added_at, ''), updated_at),
				updated_at
			FROM watchlist
		`);
		dbClient.exec('DROP TABLE watchlist');
		dbClient.exec('ALTER TABLE watchlist_new RENAME TO watchlist');
		dbClient.exec('CREATE INDEX IF NOT EXISTS watchlist_title_id ON watchlist (title_id)');
		dbClient.exec(
			'CREATE INDEX IF NOT EXISTS watchlist_user_updated_at ON watchlist (user_id, updated_at)'
		);
		dbClient.exec('PRAGMA foreign_keys = ON');
	}

	dbClient.exec(`
		UPDATE watchlist
		SET manual_status = status
		WHERE status IN ('paused', 'dropped') AND (manual_status IS NULL OR manual_status = '')
	`);
	dbClient.exec("UPDATE watchlist SET status = 'planned' WHERE status = 'wanted'");
}

export function ensureArrWatchlistSyncSchema() {
	const dbClient = sqlite();
	const userTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user'")
		.get();
	if (!userTable) return;
	if (!hasColumn('user', 'sonarr_watchlist_sync')) {
		dbClient.exec(
			"ALTER TABLE user ADD COLUMN sonarr_watchlist_sync TEXT NOT NULL DEFAULT 'none' CHECK (sonarr_watchlist_sync IN ('none', 'once', 'always'))"
		);
	}
	if (!hasColumn('user', 'radarr_watchlist_sync')) {
		dbClient.exec(
			"ALTER TABLE user ADD COLUMN radarr_watchlist_sync TEXT NOT NULL DEFAULT 'none' CHECK (radarr_watchlist_sync IN ('none', 'once', 'always'))"
		);
	}
}

export function ensureJellyfinSchema() {
	const dbClient = sqlite();
	const titlesTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (!titlesTable) return;
	dbClient.exec(`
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
	dbClient.exec(`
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
	dbClient.exec(`
		CREATE TABLE IF NOT EXISTS jellyfin_handled_plays (
			user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
			title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
			season_number INTEGER,
			episode_number INTEGER,
			last_played_at TEXT,
			handled_at TEXT NOT NULL
		)
	`);
	dbClient.exec(
		'CREATE INDEX IF NOT EXISTS jellyfin_handled_plays_user_id ON jellyfin_handled_plays (user_id)'
	);
	dbClient.exec(`
		CREATE UNIQUE INDEX IF NOT EXISTS jellyfin_handled_plays_item
		ON jellyfin_handled_plays (
			user_id,
			title_id,
			COALESCE(season_number, -1),
			COALESCE(episode_number, -1)
		)
	`);
	dbClient
		.prepare(
			'INSERT OR IGNORE INTO jellyfin_config (id, sync_interval_minutes, last_sync_status) VALUES (1, 15, ?)'
		)
		.run('idle');
	if (!hasColumn('jellyfin_config', 'allow_insecure_tls')) {
		dbClient.exec('ALTER TABLE jellyfin_config ADD COLUMN allow_insecure_tls INTEGER');
	}
}

export function ensureSonarrSchema() {
	const dbClient = sqlite();
	const titlesTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (!titlesTable) return;
	if (!hasColumn('titles', 'tvdb_id')) {
		dbClient.exec('ALTER TABLE titles ADD COLUMN tvdb_id INTEGER');
	}
	dbClient.exec(`
		CREATE TABLE IF NOT EXISTS sonarr_config (
			id INTEGER PRIMARY KEY,
			url TEXT,
			api_key TEXT,
			allow_insecure_tls INTEGER,
			root_folder_path TEXT,
			quality_profile_id INTEGER,
			default_monitor TEXT NOT NULL DEFAULT 'all',
			watchlist_remove_action TEXT NOT NULL DEFAULT 'none',
			watched_action TEXT NOT NULL DEFAULT 'none',
			search_on_add INTEGER NOT NULL DEFAULT 1,
			sync_interval_minutes INTEGER NOT NULL DEFAULT 30,
			list_token TEXT,
			last_sync_at TEXT,
			last_sync_status TEXT NOT NULL DEFAULT 'idle',
			last_sync_summary TEXT,
			last_sync_error TEXT,
			CHECK (id = 1),
			CHECK (default_monitor IN ('all', 'future', 'missing', 'firstSeason', 'none')),
			CHECK (watchlist_remove_action IN ('none', 'unmonitor', 'delete')),
			CHECK (watched_action IN ('none', 'unmonitor')),
			CHECK (last_sync_status IN ('idle', 'ok', 'error'))
		)
	`);
	dbClient.exec(`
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
	dbClient.exec('CREATE INDEX IF NOT EXISTS sonarr_series_tvdb_id ON sonarr_series (tvdb_id)');
	dbClient.exec('CREATE INDEX IF NOT EXISTS sonarr_series_tmdb_id ON sonarr_series (tmdb_id)');
	if (!hasColumn('sonarr_config', 'watchlist_remove_action')) {
		dbClient.exec(
			"ALTER TABLE sonarr_config ADD COLUMN watchlist_remove_action TEXT NOT NULL DEFAULT 'none'"
		);
	}
	if (!hasColumn('sonarr_config', 'watched_action')) {
		dbClient.exec(
			"ALTER TABLE sonarr_config ADD COLUMN watched_action TEXT NOT NULL DEFAULT 'none'"
		);
	}
	dbClient
		.prepare(
			"INSERT OR IGNORE INTO sonarr_config (id, default_monitor, search_on_add, sync_interval_minutes, last_sync_status) VALUES (1, 'all', 1, 30, 'idle')"
		)
		.run();
	dbClient.exec(`
		CREATE TABLE IF NOT EXISTS sonarr_pending_adds (
			tmdb_id INTEGER PRIMARY KEY,
			user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
			created_at TEXT NOT NULL
		)
	`);
}

export function ensureRadarrSchema() {
	const dbClient = sqlite();
	const titlesTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (!titlesTable) return;
	dbClient.exec(`
		CREATE TABLE IF NOT EXISTS radarr_config (
			id INTEGER PRIMARY KEY,
			url TEXT,
			api_key TEXT,
			allow_insecure_tls INTEGER,
			root_folder_path TEXT,
			quality_profile_id INTEGER,
			minimum_availability TEXT NOT NULL DEFAULT 'released',
			watchlist_remove_action TEXT NOT NULL DEFAULT 'none',
			watched_action TEXT NOT NULL DEFAULT 'none',
			search_on_add INTEGER NOT NULL DEFAULT 1,
			sync_interval_minutes INTEGER NOT NULL DEFAULT 30,
			list_token TEXT,
			last_sync_at TEXT,
			last_sync_status TEXT NOT NULL DEFAULT 'idle',
			last_sync_summary TEXT,
			last_sync_error TEXT,
			CHECK (id = 1),
			CHECK (minimum_availability IN ('announced', 'inCinemas', 'released')),
			CHECK (watchlist_remove_action IN ('none', 'unmonitor', 'delete')),
			CHECK (watched_action IN ('none', 'unmonitor')),
			CHECK (last_sync_status IN ('idle', 'ok', 'error'))
		)
	`);
	dbClient.exec(`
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
	dbClient.exec('CREATE INDEX IF NOT EXISTS radarr_movies_tmdb_id ON radarr_movies (tmdb_id)');
	if (!hasColumn('radarr_config', 'watchlist_remove_action')) {
		dbClient.exec(
			"ALTER TABLE radarr_config ADD COLUMN watchlist_remove_action TEXT NOT NULL DEFAULT 'none'"
		);
	}
	if (!hasColumn('radarr_config', 'watched_action')) {
		dbClient.exec(
			"ALTER TABLE radarr_config ADD COLUMN watched_action TEXT NOT NULL DEFAULT 'none'"
		);
	}
	dbClient
		.prepare(
			"INSERT OR IGNORE INTO radarr_config (id, minimum_availability, search_on_add, sync_interval_minutes, last_sync_status) VALUES (1, 'released', 1, 30, 'idle')"
		)
		.run();
}

export function ensureTraktSchema() {
	const dbClient = sqlite();
	const userTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user'")
		.get();
	if (!userTable) return;
	dbClient.exec(`
		CREATE TABLE IF NOT EXISTS trakt_config (
			id INTEGER PRIMARY KEY,
			client_id TEXT,
			client_secret TEXT,
			CHECK (id = 1)
		)
	`);
	dbClient.exec(`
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
	dbClient.exec(`
		CREATE TABLE IF NOT EXISTS trakt_device_pending (
			user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
			device_code TEXT NOT NULL,
			expires_at TEXT NOT NULL,
			interval_seconds INTEGER NOT NULL DEFAULT 5
		)
	`);
	if (!hasColumn('trakt_user_auth', 'redirect_uri')) {
		dbClient.exec('ALTER TABLE trakt_user_auth ADD COLUMN redirect_uri TEXT');
	}
	dbClient.prepare('INSERT OR IGNORE INTO trakt_config (id) VALUES (1)').run();
}

export function ensureFileImportSchema() {
	const dbClient = sqlite();
	const userTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user'")
		.get();
	if (!userTable) return;
	dbClient.exec(`
		CREATE TABLE IF NOT EXISTS file_import_status (
			user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
			source TEXT NOT NULL,
			last_import_at TEXT,
			last_import_status TEXT NOT NULL DEFAULT 'idle',
			last_import_summary TEXT,
			last_import_error TEXT,
			PRIMARY KEY (user_id, source),
			CHECK (source IN ('sofa', 'netflix')),
			CHECK (last_import_status IN ('idle', 'ok', 'error'))
		)
	`);
}

export function ensureTmdbStatusColumn() {
	const dbClient = sqlite();
	const titlesTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (!titlesTable || hasColumn('titles', 'tmdb_status')) return;
	dbClient.exec('ALTER TABLE titles ADD COLUMN tmdb_status TEXT');
}

export function ensureEpisodesCachedAtColumn() {
	const dbClient = sqlite();
	const titlesTable = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'titles'")
		.get();
	if (!titlesTable || hasColumn('titles', 'episodes_cached_at')) return;
	dbClient.exec('ALTER TABLE titles ADD COLUMN episodes_cached_at TEXT');
}

export function ensureThemeColumn() {
	const dbClient = sqlite();
	const table = dbClient
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user'")
		.get();
	if (!table) return;
	const columns = dbClient.prepare('PRAGMA table_info(user)').all() as { name: string }[];
	if (columns.some((column) => column.name === 'theme')) return;
	dbClient.exec("ALTER TABLE user ADD COLUMN theme TEXT DEFAULT 'system'");
}

export const db = new Proxy({} as Database, {
	get(_target, prop, receiver) {
		if (!ready) initialize();
		const value = Reflect.get(database!, prop, receiver);
		return typeof value === 'function' ? value.bind(database) : value;
	}
});
