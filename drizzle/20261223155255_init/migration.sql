CREATE TABLE IF NOT EXISTS `account` (
	`id` text PRIMARY KEY,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_account_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `episodes` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`season_id` integer NOT NULL,
	`tmdb_id` integer NOT NULL UNIQUE,
	`episode_number` integer NOT NULL,
	`title` text NOT NULL,
	`overview` text,
	`air_date` text,
	`runtime_minutes` integer,
	`still_path` text,
	CONSTRAINT `fk_episodes_season_id_seasons_id_fk` FOREIGN KEY (`season_id`) REFERENCES `seasons`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `jellyfin_config` (
	`id` integer PRIMARY KEY,
	`url` text,
	`api_key` text,
	`sync_interval_minutes` integer DEFAULT 15 NOT NULL,
	`allow_insecure_tls` integer,
	`webhook_secret` text,
	`server_id` text,
	`server_name` text,
	`last_sync_at` text,
	`last_sync_status` text DEFAULT 'idle' NOT NULL,
	`last_sync_summary` text,
	`last_sync_error` text,
	CONSTRAINT "jellyfin_config_singleton" CHECK("id" = 1),
	CONSTRAINT "jellyfin_config_status" CHECK("last_sync_status" IN ('idle', 'ok', 'error'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `jellyfin_library` (
	`media_type` text NOT NULL,
	`tmdb_id` integer NOT NULL,
	`jellyfin_item_id` text NOT NULL,
	`jellyfin_server_id` text,
	`updated_at` text NOT NULL,
	CONSTRAINT `jellyfin_library_pk` PRIMARY KEY(`media_type`, `tmdb_id`),
	CONSTRAINT "jellyfin_library_media_type" CHECK("media_type" IN ('movie', 'tv'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `radarr_config` (
	`id` integer PRIMARY KEY,
	`url` text,
	`api_key` text,
	`allow_insecure_tls` integer,
	`root_folder_path` text,
	`quality_profile_id` integer,
	`minimum_availability` text DEFAULT 'released' NOT NULL,
	`search_on_add` integer DEFAULT true NOT NULL,
	`sync_interval_minutes` integer DEFAULT 30 NOT NULL,
	`list_token` text,
	`last_sync_at` text,
	`last_sync_status` text DEFAULT 'idle' NOT NULL,
	`last_sync_summary` text,
	`last_sync_error` text,
	CONSTRAINT "radarr_config_singleton" CHECK("id" = 1),
	CONSTRAINT "radarr_config_availability" CHECK("minimum_availability" IN ('announced', 'inCinemas', 'released')),
	CONSTRAINT "radarr_config_status" CHECK("last_sync_status" IN ('idle', 'ok', 'error'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `radarr_movies` (
	`radarr_id` integer PRIMARY KEY,
	`tmdb_id` integer NOT NULL,
	`title` text NOT NULL,
	`title_slug` text NOT NULL,
	`monitored` integer DEFAULT false NOT NULL,
	`has_file` integer DEFAULT false NOT NULL,
	`status` text,
	`path` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ratings` (
	`user_id` text NOT NULL,
	`title_id` integer NOT NULL,
	`score` integer NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `ratings_pk` PRIMARY KEY(`user_id`, `title_id`),
	CONSTRAINT `fk_ratings_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_ratings_title_id_titles_id_fk` FOREIGN KEY (`title_id`) REFERENCES `titles`(`id`) ON DELETE RESTRICT,
	CONSTRAINT "ratings_score" CHECK("score" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `seasons` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`title_id` integer NOT NULL,
	`tmdb_id` integer NOT NULL UNIQUE,
	`season_number` integer NOT NULL,
	`name` text,
	`overview` text,
	`air_date` text,
	CONSTRAINT `fk_seasons_title_id_titles_id_fk` FOREIGN KEY (`title_id`) REFERENCES `titles`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `session` (
	`id` text PRIMARY KEY,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL UNIQUE,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	`impersonated_by` text,
	CONSTRAINT `fk_session_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `settings` (
	`id` integer PRIMARY KEY,
	`jellyfin_url` text,
	`sonarr_url` text,
	`radarr_url` text,
	`sonarr_quality_profile_id` integer,
	`radarr_quality_profile_id` integer,
	`sonarr_root_folder` text,
	`radarr_root_folder` text,
	`open_registration` integer DEFAULT false NOT NULL,
	CONSTRAINT "settings_singleton" CHECK("id" = 1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `sonarr_config` (
	`id` integer PRIMARY KEY,
	`url` text,
	`api_key` text,
	`allow_insecure_tls` integer,
	`root_folder_path` text,
	`quality_profile_id` integer,
	`default_monitor` text DEFAULT 'all' NOT NULL,
	`search_on_add` integer DEFAULT true NOT NULL,
	`sync_interval_minutes` integer DEFAULT 30 NOT NULL,
	`list_token` text,
	`last_sync_at` text,
	`last_sync_status` text DEFAULT 'idle' NOT NULL,
	`last_sync_summary` text,
	`last_sync_error` text,
	CONSTRAINT "sonarr_config_singleton" CHECK("id" = 1),
	CONSTRAINT "sonarr_config_monitor" CHECK("default_monitor" IN ('all', 'future', 'missing', 'firstSeason', 'none')),
	CONSTRAINT "sonarr_config_status" CHECK("last_sync_status" IN ('idle', 'ok', 'error'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `sonarr_series` (
	`sonarr_id` integer PRIMARY KEY,
	`tvdb_id` integer NOT NULL,
	`tmdb_id` integer,
	`title` text NOT NULL,
	`title_slug` text NOT NULL,
	`monitored` integer DEFAULT false NOT NULL,
	`status` text,
	`episode_file_count` integer DEFAULT 0 NOT NULL,
	`episode_count` integer DEFAULT 0 NOT NULL,
	`path` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `titles` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`kind` text NOT NULL,
	`tmdb_id` integer NOT NULL,
	`title` text NOT NULL,
	`original_title` text,
	`overview` text,
	`release_date` text,
	`runtime_minutes` integer,
	`episode_count` integer,
	`tvdb_id` integer,
	`poster_path` text,
	`backdrop_path` text,
	`genres` text DEFAULT '[]' NOT NULL,
	`metadata_language` text DEFAULT 'de' NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "titles_kind" CHECK("kind" IN ('movie', 'series'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `trakt_config` (
	`id` integer PRIMARY KEY,
	`client_id` text,
	`client_secret` text,
	CONSTRAINT "trakt_config_singleton" CHECK("id" = 1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `trakt_device_pending` (
	`user_id` text PRIMARY KEY,
	`device_code` text NOT NULL,
	`expires_at` text NOT NULL,
	`interval_seconds` integer DEFAULT 5 NOT NULL,
	CONSTRAINT `fk_trakt_device_pending_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `trakt_user_auth` (
	`user_id` text PRIMARY KEY,
	`access_token` text NOT NULL,
	`refresh_token` text NOT NULL,
	`expires_at` text NOT NULL,
	`trakt_username` text,
	`redirect_uri` text,
	`connected_at` text NOT NULL,
	`last_import_at` text,
	`last_import_status` text DEFAULT 'idle' NOT NULL,
	`last_import_summary` text,
	`last_import_error` text,
	CONSTRAINT `fk_trakt_user_auth_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `user` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`email` text NOT NULL UNIQUE,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`role` text,
	`banned` integer DEFAULT false,
	`ban_reason` text,
	`ban_expires` integer,
	`jellyfin_user_id` text UNIQUE,
	`jellyfin_user_name` text,
	`metadata_language` text DEFAULT 'de',
	`theme` text DEFAULT 'system',
	`pause_after_days` integer DEFAULT 14 NOT NULL,
	`hide_tracked_recommendations` integer DEFAULT true NOT NULL,
	CONSTRAINT "user_role" CHECK("role" IS NULL OR "role" IN ('admin', 'user'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `verification` (
	`id` text PRIMARY KEY,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `viewings` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`user_id` text NOT NULL,
	`title_id` integer,
	`episode_id` integer,
	`watched_at` text,
	`watched_at_kind` text NOT NULL,
	`source` text NOT NULL,
	`reported_to_jellyfin` integer DEFAULT false NOT NULL,
	`jellyfin_event_id` text UNIQUE,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_viewings_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_viewings_title_id_titles_id_fk` FOREIGN KEY (`title_id`) REFERENCES `titles`(`id`) ON DELETE RESTRICT,
	CONSTRAINT `fk_viewings_episode_id_episodes_id_fk` FOREIGN KEY (`episode_id`) REFERENCES `episodes`(`id`) ON DELETE RESTRICT,
	CONSTRAINT "viewings_one_target" CHECK(("title_id" IS NULL) <> ("episode_id" IS NULL)),
	CONSTRAINT "viewings_unknown_date" CHECK("watched_at_kind" != 'unknown' OR "watched_at" IS NULL),
	CONSTRAINT "viewings_watched_at_kind" CHECK("watched_at_kind" IN ('now', 'release', 'custom', 'unknown')),
	CONSTRAINT "viewings_source" CHECK("source" IN ('jellyfin', 'manual'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `watch_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`user_id` text NOT NULL,
	`title_id` integer NOT NULL,
	`season_number` integer,
	`episode_number` integer,
	`watched_at` text,
	`source` text DEFAULT 'manual' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_watch_history_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_watch_history_title_id_titles_id_fk` FOREIGN KEY (`title_id`) REFERENCES `titles`(`id`) ON DELETE CASCADE,
	CONSTRAINT "watch_history_source" CHECK("source" IN ('manual', 'jellyfin', 'import', 'trakt'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `watchlist` (
	`user_id` text NOT NULL,
	`title_id` integer NOT NULL,
	`status` text NOT NULL,
	`manual_status` text,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `watchlist_pk` PRIMARY KEY(`user_id`, `title_id`),
	CONSTRAINT `fk_watchlist_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_watchlist_title_id_titles_id_fk` FOREIGN KEY (`title_id`) REFERENCES `titles`(`id`) ON DELETE RESTRICT,
	CONSTRAINT "watchlist_status" CHECK("status" IN ('planned', 'watching', 'watched', 'paused', 'dropped')),
	CONSTRAINT "watchlist_manual_status" CHECK("manual_status" IS NULL OR "manual_status" IN ('paused', 'dropped'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `account_userId_idx` ON `account` (`user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `episodes_season_number` ON `episodes` (`season_id`,`episode_number`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `radarr_movies_tmdb_id` ON `radarr_movies` (`tmdb_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ratings_title_id` ON `ratings` (`title_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `seasons_title_number` ON `seasons` (`title_id`,`season_number`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `session_userId_idx` ON `session` (`user_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `sonarr_series_tvdb_id` ON `sonarr_series` (`tvdb_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `sonarr_series_tmdb_id` ON `sonarr_series` (`tmdb_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `titles_kind_tmdb_id` ON `titles` (`kind`,`tmdb_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `verification_identifier_idx` ON `verification` (`identifier`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `viewings_user_watched_at` ON `viewings` (`user_id`,`watched_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `viewings_title_id` ON `viewings` (`title_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `viewings_episode_id` ON `viewings` (`episode_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `watch_history_user_watched_at` ON `watch_history` (`user_id`,`watched_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `watch_history_user_title_id` ON `watch_history` (`user_id`,`title_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `watchlist_title_id` ON `watchlist` (`title_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`id`) VALUES (1);
