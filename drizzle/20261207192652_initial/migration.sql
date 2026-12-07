CREATE TABLE `accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`jellyfin_user_id` text NOT NULL UNIQUE,
	`name` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY,
	`account_id` integer NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_sessions_account_id_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE CASCADE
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
	`metadata_language` text DEFAULT 'de' NOT NULL,
	`jellyfin_url` text,
	`sonarr_url` text,
	`radarr_url` text,
	`sonarr_quality_profile_id` integer,
	`radarr_quality_profile_id` integer,
	`sonarr_root_folder` text,
	`radarr_root_folder` text,
	CONSTRAINT "settings_singleton" CHECK("id" = 1)
);
--> statement-breakpoint
CREATE TABLE `ratings` (
	`account_id` integer NOT NULL,
	`title_id` integer NOT NULL,
	`score` integer NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `ratings_pk` PRIMARY KEY(`account_id`, `title_id`),
	CONSTRAINT `fk_ratings_account_id_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_ratings_title_id_titles_id_fk` FOREIGN KEY (`title_id`) REFERENCES `titles`(`id`) ON DELETE RESTRICT,
	CONSTRAINT "ratings_score" CHECK("score" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE TABLE `watchlist` (
	`account_id` integer NOT NULL,
	`title_id` integer NOT NULL,
	`status` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `watchlist_pk` PRIMARY KEY(`account_id`, `title_id`),
	CONSTRAINT `fk_watchlist_account_id_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_watchlist_title_id_titles_id_fk` FOREIGN KEY (`title_id`) REFERENCES `titles`(`id`) ON DELETE RESTRICT,
	CONSTRAINT "watchlist_status" CHECK("status" IN ('wanted', 'watching', 'watched', 'paused', 'dropped'))
);
--> statement-breakpoint
CREATE TABLE `viewings` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`account_id` integer NOT NULL,
	`title_id` integer,
	`episode_id` integer,
	`watched_at` text,
	`watched_at_kind` text NOT NULL,
	`source` text NOT NULL,
	`reported_to_jellyfin` integer DEFAULT false NOT NULL,
	`jellyfin_event_id` text UNIQUE,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_viewings_account_id_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_viewings_title_id_titles_id_fk` FOREIGN KEY (`title_id`) REFERENCES `titles`(`id`) ON DELETE RESTRICT,
	CONSTRAINT `fk_viewings_episode_id_episodes_id_fk` FOREIGN KEY (`episode_id`) REFERENCES `episodes`(`id`) ON DELETE RESTRICT,
	CONSTRAINT "viewings_one_target" CHECK(("title_id" IS NULL) <> ("episode_id" IS NULL)),
	CONSTRAINT "viewings_unknown_date" CHECK("watched_at_kind" != 'unknown' OR "watched_at" IS NULL),
	CONSTRAINT "viewings_watched_at_kind" CHECK("watched_at_kind" IN ('now', 'release', 'custom', 'unknown')),
	CONSTRAINT "viewings_source" CHECK("source" IN ('jellyfin', 'manual'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `episodes_season_number` ON `episodes` (`season_id`,`episode_number`);--> statement-breakpoint
CREATE INDEX `ratings_title_id` ON `ratings` (`title_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `seasons_title_number` ON `seasons` (`title_id`,`season_number`);--> statement-breakpoint
CREATE INDEX `sessions_account_id` ON `sessions` (`account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `titles_kind_tmdb_id` ON `titles` (`kind`,`tmdb_id`);--> statement-breakpoint
CREATE INDEX `viewings_account_watched_at` ON `viewings` (`account_id`,`watched_at`);--> statement-breakpoint
CREATE INDEX `viewings_title_id` ON `viewings` (`title_id`);--> statement-breakpoint
CREATE INDEX `viewings_episode_id` ON `viewings` (`episode_id`);--> statement-breakpoint
CREATE INDEX `watchlist_title_id` ON `watchlist` (`title_id`);
--> statement-breakpoint
INSERT INTO `settings` (`id`, `metadata_language`) VALUES (1, 'de');
