import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const titleKinds = ['movie', 'series'] as const;
export const watchStatuses = ['wanted', 'watching', 'watched', 'paused', 'dropped'] as const;
export const watchedAtKinds = ['now', 'release', 'custom', 'unknown'] as const;
export const viewSources = ['jellyfin', 'manual'] as const;

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

export const accounts = sqliteTable('accounts', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	jellyfinUserId: text('jellyfin_user_id').notNull().unique(),
	name: text('name').notNull(),
	createdAt: text('created_at').notNull().default(now)
});

export const sessions = sqliteTable(
	'sessions',
	{
		id: text('id').primaryKey(),
		accountId: integer('account_id')
			.notNull()
			.references(() => accounts.id, { onDelete: 'cascade' }),
		expiresAt: text('expires_at').notNull(),
		createdAt: text('created_at').notNull().default(now)
	},
	(table) => [index('sessions_account_id').on(table.accountId)]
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
		posterPath: text('poster_path'),
		backdropPath: text('backdrop_path'),
		genres: text('genres', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
		metadataLanguage: text('metadata_language').notNull().default('de'),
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
		accountId: integer('account_id')
			.notNull()
			.references(() => accounts.id, { onDelete: 'cascade' }),
		titleId: integer('title_id')
			.notNull()
			.references(() => titles.id, { onDelete: 'restrict' }),
		status: text('status', { enum: watchStatuses }).notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [
		primaryKey({ columns: [table.accountId, table.titleId] }),
		index('watchlist_title_id').on(table.titleId),
		check(
			'watchlist_status',
			sql`${table.status} IN ('wanted', 'watching', 'watched', 'paused', 'dropped')`
		)
	]
);

export const viewings = sqliteTable(
	'viewings',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		accountId: integer('account_id')
			.notNull()
			.references(() => accounts.id, { onDelete: 'cascade' }),
		titleId: integer('title_id').references(() => titles.id, { onDelete: 'restrict' }),
		episodeId: integer('episode_id').references(() => episodes.id, { onDelete: 'restrict' }),
		watchedAt: text('watched_at'),
		watchedAtKind: text('watched_at_kind', { enum: watchedAtKinds }).notNull(),
		source: text('source', { enum: viewSources }).notNull(),
		reportedToJellyfin: integer('reported_to_jellyfin', { mode: 'boolean' }).notNull().default(false),
		jellyfinEventId: text('jellyfin_event_id').unique(),
		createdAt: text('created_at').notNull().default(now)
	},
	(table) => [
		check('viewings_one_target', sql`(${table.titleId} IS NULL) <> (${table.episodeId} IS NULL)`),
		check('viewings_unknown_date', sql`${table.watchedAtKind} != 'unknown' OR ${table.watchedAt} IS NULL`),
		check(
			'viewings_watched_at_kind',
			sql`${table.watchedAtKind} IN ('now', 'release', 'custom', 'unknown')`
		),
		check('viewings_source', sql`${table.source} IN ('jellyfin', 'manual')`),
		index('viewings_account_watched_at').on(table.accountId, table.watchedAt),
		index('viewings_title_id').on(table.titleId),
		index('viewings_episode_id').on(table.episodeId)
	]
);

export const ratings = sqliteTable(
	'ratings',
	{
		accountId: integer('account_id')
			.notNull()
			.references(() => accounts.id, { onDelete: 'cascade' }),
		titleId: integer('title_id')
			.notNull()
			.references(() => titles.id, { onDelete: 'restrict' }),
		score: integer('score').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [
		primaryKey({ columns: [table.accountId, table.titleId] }),
		check('ratings_score', sql`${table.score} BETWEEN 1 AND 10`),
		index('ratings_title_id').on(table.titleId)
	]
);

export const settings = sqliteTable(
	'settings',
	{
		id: integer('id').primaryKey(),
		metadataLanguage: text('metadata_language').notNull().default('de'),
		jellyfinUrl: text('jellyfin_url'),
		sonarrUrl: text('sonarr_url'),
		radarrUrl: text('radarr_url'),
		sonarrQualityProfileId: integer('sonarr_quality_profile_id'),
		radarrQualityProfileId: integer('radarr_quality_profile_id'),
		sonarrRootFolder: text('sonarr_root_folder'),
		radarrRootFolder: text('radarr_root_folder')
	},
	(table) => [check('settings_singleton', sql`${table.id} = 1`)]
);
