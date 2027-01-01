import { sql } from 'drizzle-orm';
import {
	check,
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';

export const titleKinds = ['movie', 'series'] as const;
export const watchStatuses = ['planned', 'watching', 'watched', 'paused', 'dropped'] as const;
export const manualStatuses = ['paused', 'dropped'] as const;
export const watchedAtKinds = ['now', 'release', 'custom', 'unknown'] as const;
export const viewSources = ['jellyfin', 'manual'] as const;
export const historySources = ['manual', 'jellyfin', 'import', 'trakt', 'sofa', 'netflix'] as const;
export const traktImportStatuses = ['idle', 'ok', 'error'] as const;
export const fileImportSources = ['sofa', 'netflix'] as const;
export type FileImportSource = (typeof fileImportSources)[number];
export const fileImportStatuses = ['idle', 'ok', 'error'] as const;
export const userRoles = ['admin', 'user'] as const;
export const arrWatchlistSyncModes = ['none', 'once', 'always'] as const;
export type ArrWatchlistSyncMode = (typeof arrWatchlistSyncModes)[number];

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;
const timestamp = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

export const user = sqliteTable(
	'user',
	{
		id: text('id').primaryKey(),
		name: text('name').notNull(),
		email: text('email').notNull().unique(),
		emailVerified: integer('email_verified', { mode: 'boolean' }).default(false).notNull(),
		image: text('image'),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(timestamp).notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(timestamp)
			.$onUpdate(() => new Date())
			.notNull(),
		role: text('role'),
		banned: integer('banned', { mode: 'boolean' }).default(false),
		banReason: text('ban_reason'),
		banExpires: integer('ban_expires', { mode: 'timestamp_ms' }),
		jellyfinUserId: text('jellyfin_user_id').unique(),
		jellyfinUserName: text('jellyfin_user_name'),
		metadataLanguage: text('metadata_language').default('de'),
		theme: text('theme').default('system'),
		pauseAfterDays: integer('pause_after_days').notNull().default(14),
		hideTrackedRecommendations: integer('hide_tracked_recommendations', { mode: 'boolean' })
			.notNull()
			.default(true),
		sonarrWatchlistSync: text('sonarr_watchlist_sync', { enum: arrWatchlistSyncModes })
			.notNull()
			.default('none'),
		radarrWatchlistSync: text('radarr_watchlist_sync', { enum: arrWatchlistSyncModes })
			.notNull()
			.default('none')
	},
	(table) => [
		check('user_role', sql`${table.role} IS NULL OR ${table.role} IN ('admin', 'user')`),
		check(
			'user_sonarr_watchlist_sync',
			sql`${table.sonarrWatchlistSync} IN ('none', 'once', 'always')`
		),
		check(
			'user_radarr_watchlist_sync',
			sql`${table.radarrWatchlistSync} IN ('none', 'once', 'always')`
		)
	]
);

export const session = sqliteTable(
	'session',
	{
		id: text('id').primaryKey(),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
		token: text('token').notNull().unique(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(timestamp).notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.$onUpdate(() => new Date())
			.notNull(),
		ipAddress: text('ip_address'),
		userAgent: text('user_agent'),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		impersonatedBy: text('impersonated_by')
	},
	(table) => [index('session_userId_idx').on(table.userId)]
);

export const account = sqliteTable(
	'account',
	{
		id: text('id').primaryKey(),
		accountId: text('account_id').notNull(),
		providerId: text('provider_id').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		accessToken: text('access_token'),
		refreshToken: text('refresh_token'),
		idToken: text('id_token'),
		accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
		refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
		scope: text('scope'),
		password: text('password'),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(timestamp).notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.$onUpdate(() => new Date())
			.notNull()
	},
	(table) => [index('account_userId_idx').on(table.userId)]
);

export const verification = sqliteTable(
	'verification',
	{
		id: text('id').primaryKey(),
		identifier: text('identifier').notNull(),
		value: text('value').notNull(),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(timestamp).notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(timestamp)
			.$onUpdate(() => new Date())
			.notNull()
	},
	(table) => [index('verification_identifier_idx').on(table.identifier)]
);

export const titles = sqliteTable(
	'titles',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		kind: text('kind', { enum: titleKinds }).notNull(),
		tmdbId: integer('tmdb_id').notNull(),
		title: text('title').notNull(),
		originalTitle: text('original_title'),
		overview: text('overview'),
		releaseDate: text('release_date'),
		runtimeMinutes: integer('runtime_minutes'),
		tmdbStatus: text('tmdb_status'),
		episodeCount: integer('episode_count'),
		episodesCachedAt: text('episodes_cached_at'),
		tvdbId: integer('tvdb_id'),
		posterPath: text('poster_path'),
		backdropPath: text('backdrop_path'),
		genres: text('genres', { mode: 'json' })
			.$type<string[]>()
			.notNull()
			.default(sql`'[]'`),
		metadataLanguage: text('metadata_language').notNull().default('de'),
		metadataRefreshedAt: text('metadata_refreshed_at'),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [
		uniqueIndex('titles_kind_tmdb_id').on(table.kind, table.tmdbId),
		check('titles_kind', sql`${table.kind} IN ('movie', 'series')`)
	]
);

export const seasons = sqliteTable(
	'seasons',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		titleId: integer('title_id')
			.notNull()
			.references(() => titles.id, { onDelete: 'cascade' }),
		tmdbId: integer('tmdb_id').notNull().unique(),
		seasonNumber: integer('season_number').notNull(),
		name: text('name'),
		overview: text('overview'),
		airDate: text('air_date')
	},
	(table) => [uniqueIndex('seasons_title_number').on(table.titleId, table.seasonNumber)]
);

export const episodes = sqliteTable(
	'episodes',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		seasonId: integer('season_id')
			.notNull()
			.references(() => seasons.id, { onDelete: 'cascade' }),
		tmdbId: integer('tmdb_id').notNull().unique(),
		episodeNumber: integer('episode_number').notNull(),
		title: text('title').notNull(),
		overview: text('overview'),
		airDate: text('air_date'),
		runtimeMinutes: integer('runtime_minutes'),
		stillPath: text('still_path')
	},
	(table) => [uniqueIndex('episodes_season_number').on(table.seasonId, table.episodeNumber)]
);

export const watchlist = sqliteTable(
	'watchlist',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		titleId: integer('title_id')
			.notNull()
			.references(() => titles.id, { onDelete: 'restrict' }),
		status: text('status', { enum: watchStatuses }).notNull(),
		manualStatus: text('manual_status', { enum: manualStatuses }),
		addedAt: text('added_at').notNull().default(now),
		updatedAt: text('updated_at').notNull().default(now)
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.titleId] }),
		index('watchlist_title_id').on(table.titleId),
		index('watchlist_user_updated_at').on(table.userId, table.updatedAt),
		check(
			'watchlist_status',
			sql`${table.status} IN ('planned', 'watching', 'watched', 'paused', 'dropped')`
		),
		check(
			'watchlist_manual_status',
			sql`${table.manualStatus} IS NULL OR ${table.manualStatus} IN ('paused', 'dropped')`
		)
	]
);

export const viewings = sqliteTable(
	'viewings',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		titleId: integer('title_id').references(() => titles.id, { onDelete: 'restrict' }),
		episodeId: integer('episode_id').references(() => episodes.id, { onDelete: 'restrict' }),
		watchedAt: text('watched_at'),
		watchedAtKind: text('watched_at_kind', { enum: watchedAtKinds }).notNull(),
		source: text('source', { enum: viewSources }).notNull(),
		reportedToJellyfin: integer('reported_to_jellyfin', { mode: 'boolean' })
			.notNull()
			.default(false),
		jellyfinEventId: text('jellyfin_event_id').unique(),
		createdAt: text('created_at').notNull().default(now)
	},
	(table) => [
		check('viewings_one_target', sql`(${table.titleId} IS NULL) <> (${table.episodeId} IS NULL)`),
		check(
			'viewings_unknown_date',
			sql`${table.watchedAtKind} != 'unknown' OR ${table.watchedAt} IS NULL`
		),
		check(
			'viewings_watched_at_kind',
			sql`${table.watchedAtKind} IN ('now', 'release', 'custom', 'unknown')`
		),
		check('viewings_source', sql`${table.source} IN ('jellyfin', 'manual')`),
		index('viewings_user_watched_at').on(table.userId, table.watchedAt),
		index('viewings_title_id').on(table.titleId),
		index('viewings_episode_id').on(table.episodeId)
	]
);

export const watchHistory = sqliteTable(
	'watch_history',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		titleId: integer('title_id')
			.notNull()
			.references(() => titles.id, { onDelete: 'cascade' }),
		seasonNumber: integer('season_number'),
		episodeNumber: integer('episode_number'),
		watchedAt: text('watched_at'),
		source: text('source', { enum: historySources }).notNull().default('manual'),
		createdAt: text('created_at').notNull().default(now)
	},
	(table) => [
		check(
			'watch_history_source',
			sql`${table.source} IN ('manual', 'jellyfin', 'import', 'trakt', 'sofa', 'netflix')`
		),
		index('watch_history_user_watched_at').on(table.userId, table.watchedAt),
		index('watch_history_user_title_id').on(table.userId, table.titleId),
		index('watch_history_user_source').on(table.userId, table.source)
	]
);

export const ratings = sqliteTable(
	'ratings',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		titleId: integer('title_id')
			.notNull()
			.references(() => titles.id, { onDelete: 'restrict' }),
		score: integer('score').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.titleId] }),
		check('ratings_score', sql`${table.score} BETWEEN 1 AND 10`),
		index('ratings_title_id').on(table.titleId)
	]
);

export const settings = sqliteTable(
	'settings',
	{
		id: integer('id').primaryKey(),
		jellyfinUrl: text('jellyfin_url'),
		sonarrUrl: text('sonarr_url'),
		radarrUrl: text('radarr_url'),
		sonarrQualityProfileId: integer('sonarr_quality_profile_id'),
		radarrQualityProfileId: integer('radarr_quality_profile_id'),
		sonarrRootFolder: text('sonarr_root_folder'),
		radarrRootFolder: text('radarr_root_folder'),
		openRegistration: integer('open_registration', { mode: 'boolean' }).notNull().default(false),
		watchDuplicateWindowMinutes: integer('watch_duplicate_window_minutes').notNull().default(30),
		tmdbRefreshActiveDays: integer('tmdb_refresh_active_days').notNull().default(14),
		tmdbRefreshEndedDays: integer('tmdb_refresh_ended_days').notNull().default(90),
		tmdbRefreshOtherDays: integer('tmdb_refresh_other_days').notNull().default(45)
	},
	(table) => [check('settings_singleton', sql`${table.id} = 1`)]
);

export const jellyfinSyncStatuses = ['idle', 'ok', 'error'] as const;

export const jellyfinConfig = sqliteTable(
	'jellyfin_config',
	{
		id: integer('id').primaryKey(),
		url: text('url'),
		apiKey: text('api_key'),
		syncIntervalMinutes: integer('sync_interval_minutes').notNull().default(15),
		allowInsecureTls: integer('allow_insecure_tls', { mode: 'boolean' }),
		webhookSecret: text('webhook_secret'),
		serverId: text('server_id'),
		serverName: text('server_name'),
		lastSyncAt: text('last_sync_at'),
		lastSyncStatus: text('last_sync_status', { enum: jellyfinSyncStatuses })
			.notNull()
			.default('idle'),
		lastSyncSummary: text('last_sync_summary'),
		lastSyncError: text('last_sync_error')
	},
	(table) => [
		check('jellyfin_config_singleton', sql`${table.id} = 1`),
		check('jellyfin_config_status', sql`${table.lastSyncStatus} IN ('idle', 'ok', 'error')`)
	]
);

export const jellyfinLibrary = sqliteTable(
	'jellyfin_library',
	{
		mediaType: text('media_type', { enum: ['movie', 'tv'] }).notNull(),
		tmdbId: integer('tmdb_id').notNull(),
		jellyfinItemId: text('jellyfin_item_id').notNull(),
		jellyfinServerId: text('jellyfin_server_id'),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [
		primaryKey({ columns: [table.mediaType, table.tmdbId] }),
		check('jellyfin_library_media_type', sql`${table.mediaType} IN ('movie', 'tv')`)
	]
);

export const jellyfinHandledPlays = sqliteTable(
	'jellyfin_handled_plays',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		titleId: integer('title_id')
			.notNull()
			.references(() => titles.id, { onDelete: 'cascade' }),
		seasonNumber: integer('season_number'),
		episodeNumber: integer('episode_number'),
		lastPlayedAt: text('last_played_at'),
		handledAt: text('handled_at').notNull()
	},
	(table) => [index('jellyfin_handled_plays_user_id').on(table.userId)]
);

export const sonarrMonitorModes = ['all', 'future', 'missing', 'firstSeason', 'none'] as const;
export const sonarrSyncStatuses = ['idle', 'ok', 'error'] as const;
export const arrWatchlistRemoveActions = ['none', 'unmonitor', 'delete'] as const;
export const arrWatchedActions = ['none', 'unmonitor'] as const;

export const sonarrConfig = sqliteTable(
	'sonarr_config',
	{
		id: integer('id').primaryKey(),
		url: text('url'),
		apiKey: text('api_key'),
		allowInsecureTls: integer('allow_insecure_tls', { mode: 'boolean' }),
		rootFolderPath: text('root_folder_path'),
		qualityProfileId: integer('quality_profile_id'),
		defaultMonitor: text('default_monitor', { enum: sonarrMonitorModes }).notNull().default('all'),
		watchlistRemoveAction: text('watchlist_remove_action', { enum: arrWatchlistRemoveActions })
			.notNull()
			.default('none'),
		watchedAction: text('watched_action', { enum: arrWatchedActions }).notNull().default('none'),
		searchOnAdd: integer('search_on_add', { mode: 'boolean' }).notNull().default(true),
		syncIntervalMinutes: integer('sync_interval_minutes').notNull().default(30),
		listToken: text('list_token'),
		lastSyncAt: text('last_sync_at'),
		lastSyncStatus: text('last_sync_status', { enum: sonarrSyncStatuses })
			.notNull()
			.default('idle'),
		lastSyncSummary: text('last_sync_summary'),
		lastSyncError: text('last_sync_error')
	},
	(table) => [
		check('sonarr_config_singleton', sql`${table.id} = 1`),
		check(
			'sonarr_config_monitor',
			sql`${table.defaultMonitor} IN ('all', 'future', 'missing', 'firstSeason', 'none')`
		),
		check(
			'sonarr_config_watchlist_remove',
			sql`${table.watchlistRemoveAction} IN ('none', 'unmonitor', 'delete')`
		),
		check('sonarr_config_watched_action', sql`${table.watchedAction} IN ('none', 'unmonitor')`),
		check('sonarr_config_status', sql`${table.lastSyncStatus} IN ('idle', 'ok', 'error')`)
	]
);

export const sonarrSeries = sqliteTable(
	'sonarr_series',
	{
		sonarrId: integer('sonarr_id').primaryKey(),
		tvdbId: integer('tvdb_id').notNull(),
		tmdbId: integer('tmdb_id'),
		title: text('title').notNull(),
		titleSlug: text('title_slug').notNull(),
		monitored: integer('monitored', { mode: 'boolean' }).notNull().default(false),
		status: text('status'),
		episodeFileCount: integer('episode_file_count').notNull().default(0),
		episodeCount: integer('episode_count').notNull().default(0),
		path: text('path'),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [
		index('sonarr_series_tvdb_id').on(table.tvdbId),
		index('sonarr_series_tmdb_id').on(table.tmdbId)
	]
);

export const radarrAvailabilityModes = ['announced', 'inCinemas', 'released'] as const;
export const radarrSyncStatuses = ['idle', 'ok', 'error'] as const;

export const radarrConfig = sqliteTable(
	'radarr_config',
	{
		id: integer('id').primaryKey(),
		url: text('url'),
		apiKey: text('api_key'),
		allowInsecureTls: integer('allow_insecure_tls', { mode: 'boolean' }),
		rootFolderPath: text('root_folder_path'),
		qualityProfileId: integer('quality_profile_id'),
		minimumAvailability: text('minimum_availability', { enum: radarrAvailabilityModes })
			.notNull()
			.default('released'),
		watchlistRemoveAction: text('watchlist_remove_action', { enum: arrWatchlistRemoveActions })
			.notNull()
			.default('none'),
		watchedAction: text('watched_action', { enum: arrWatchedActions }).notNull().default('none'),
		searchOnAdd: integer('search_on_add', { mode: 'boolean' }).notNull().default(true),
		syncIntervalMinutes: integer('sync_interval_minutes').notNull().default(30),
		listToken: text('list_token'),
		lastSyncAt: text('last_sync_at'),
		lastSyncStatus: text('last_sync_status', { enum: radarrSyncStatuses })
			.notNull()
			.default('idle'),
		lastSyncSummary: text('last_sync_summary'),
		lastSyncError: text('last_sync_error')
	},
	(table) => [
		check('radarr_config_singleton', sql`${table.id} = 1`),
		check(
			'radarr_config_availability',
			sql`${table.minimumAvailability} IN ('announced', 'inCinemas', 'released')`
		),
		check(
			'radarr_config_watchlist_remove',
			sql`${table.watchlistRemoveAction} IN ('none', 'unmonitor', 'delete')`
		),
		check('radarr_config_watched_action', sql`${table.watchedAction} IN ('none', 'unmonitor')`),
		check('radarr_config_status', sql`${table.lastSyncStatus} IN ('idle', 'ok', 'error')`)
	]
);

export const radarrMovies = sqliteTable(
	'radarr_movies',
	{
		radarrId: integer('radarr_id').primaryKey(),
		tmdbId: integer('tmdb_id').notNull(),
		title: text('title').notNull(),
		titleSlug: text('title_slug').notNull(),
		monitored: integer('monitored', { mode: 'boolean' }).notNull().default(false),
		hasFile: integer('has_file', { mode: 'boolean' }).notNull().default(false),
		status: text('status'),
		path: text('path'),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [index('radarr_movies_tmdb_id').on(table.tmdbId)]
);

export const traktConfig = sqliteTable(
	'trakt_config',
	{
		id: integer('id').primaryKey(),
		clientId: text('client_id'),
		clientSecret: text('client_secret')
	},
	(table) => [check('trakt_config_singleton', sql`${table.id} = 1`)]
);

export const traktUserAuth = sqliteTable('trakt_user_auth', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	accessToken: text('access_token').notNull(),
	refreshToken: text('refresh_token').notNull(),
	expiresAt: text('expires_at').notNull(),
	traktUsername: text('trakt_username'),
	redirectUri: text('redirect_uri'),
	connectedAt: text('connected_at').notNull(),
	lastImportAt: text('last_import_at'),
	lastImportStatus: text('last_import_status', { enum: traktImportStatuses })
		.notNull()
		.default('idle'),
	lastImportSummary: text('last_import_summary'),
	lastImportError: text('last_import_error')
});

export const traktDevicePending = sqliteTable('trakt_device_pending', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	deviceCode: text('device_code').notNull(),
	expiresAt: text('expires_at').notNull(),
	intervalSeconds: integer('interval_seconds').notNull().default(5)
});

export const fileImportStatus = sqliteTable(
	'file_import_status',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		source: text('source', { enum: fileImportSources }).notNull(),
		lastImportAt: text('last_import_at'),
		lastImportStatus: text('last_import_status', { enum: fileImportStatuses })
			.notNull()
			.default('idle'),
		lastImportSummary: text('last_import_summary'),
		lastImportError: text('last_import_error')
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.source] }),
		check('file_import_status_source', sql`${table.source} IN ('sofa', 'netflix')`),
		check('file_import_status_status', sql`${table.lastImportStatus} IN ('idle', 'ok', 'error')`)
	]
);

export const sonarrPendingAdds = sqliteTable('sonarr_pending_adds', {
	tmdbId: integer('tmdb_id').primaryKey(),
	userId: text('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	createdAt: text('created_at').notNull().default(now)
});
