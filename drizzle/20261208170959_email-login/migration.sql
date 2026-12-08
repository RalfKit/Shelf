CREATE TABLE `user` (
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
	`metadata_language` text DEFAULT 'de',
	CONSTRAINT "user_role" CHECK("role" IS NULL OR "role" IN ('admin', 'user'))
);
--> statement-breakpoint
CREATE TABLE `session` (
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
CREATE TABLE `account` (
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
CREATE TABLE `verification` (
	`id` text PRIMARY KEY,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `titles` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`kind` text NOT NULL,
	`tmdb_id` integer NOT NULL,
	`title` text NOT NULL,
	`original_title` text,
	`overview` text,
	`release_date` text,
	`runtime_minutes` integer,
	`poster_path` text,
	`backdrop_path` text,
	`genres` text DEFAULT '[]' NOT NULL,
	`metadata_language` text DEFAULT 'de' NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "titles_kind" CHECK("kind" IN ('movie', 'series'))
);
--> statement-breakpoint
CREATE TABLE `seasons` (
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
CREATE TABLE `episodes` (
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
CREATE TABLE `settings` (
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
CREATE TABLE `ratings` (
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
CREATE TABLE `watchlist` (
	`user_id` text NOT NULL,
	`title_id` integer NOT NULL,
	`status` text NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `watchlist_pk` PRIMARY KEY(`user_id`, `title_id`),
	CONSTRAINT `fk_watchlist_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_watchlist_title_id_titles_id_fk` FOREIGN KEY (`title_id`) REFERENCES `titles`(`id`) ON DELETE RESTRICT,
	CONSTRAINT "watchlist_status" CHECK("status" IN ('wanted', 'watching', 'watched', 'paused', 'dropped'))
);
--> statement-breakpoint
CREATE TABLE `viewings` (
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
CREATE INDEX `account_userId_idx` ON `account` (`user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `episodes_season_number` ON `episodes` (`season_id`,`episode_number`);
--> statement-breakpoint
CREATE INDEX `ratings_title_id` ON `ratings` (`title_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `seasons_title_number` ON `seasons` (`title_id`,`season_number`);
--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `titles_kind_tmdb_id` ON `titles` (`kind`,`tmdb_id`);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);
--> statement-breakpoint
CREATE INDEX `viewings_user_watched_at` ON `viewings` (`user_id`,`watched_at`);
--> statement-breakpoint
CREATE INDEX `viewings_title_id` ON `viewings` (`title_id`);
--> statement-breakpoint
CREATE INDEX `viewings_episode_id` ON `viewings` (`episode_id`);
--> statement-breakpoint
CREATE INDEX `watchlist_title_id` ON `watchlist` (`title_id`);
--> statement-breakpoint
INSERT INTO `settings` (`id`) VALUES (1);
