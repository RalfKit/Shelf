PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_radarr_config` (
	`id` integer PRIMARY KEY,
	`url` text,
	`api_key` text,
	`allow_insecure_tls` integer,
	`root_folder_path` text,
	`quality_profile_id` integer,
	`minimum_availability` text DEFAULT 'released' NOT NULL,
	`watchlist_remove_action` text DEFAULT 'none' NOT NULL,
	`watched_action` text DEFAULT 'none' NOT NULL,
	`search_on_add` integer DEFAULT true NOT NULL,
	`sync_interval_minutes` integer DEFAULT 30 NOT NULL,
	`list_token` text,
	`last_sync_at` text,
	`last_sync_status` text DEFAULT 'idle' NOT NULL,
	`last_sync_summary` text,
	`last_sync_error` text,
	CONSTRAINT "radarr_config_singleton" CHECK("id" = 1),
	CONSTRAINT "radarr_config_availability" CHECK("minimum_availability" IN ('announced', 'inCinemas', 'released')),
	CONSTRAINT "radarr_config_watchlist_remove" CHECK("watchlist_remove_action" IN ('none', 'unmonitor', 'delete')),
	CONSTRAINT "radarr_config_watched_action" CHECK("watched_action" IN ('none', 'unmonitor')),
	CONSTRAINT "radarr_config_status" CHECK("last_sync_status" IN ('idle', 'ok', 'error'))
);
--> statement-breakpoint
INSERT INTO `__new_radarr_config`(`id`, `url`, `api_key`, `allow_insecure_tls`, `root_folder_path`, `quality_profile_id`, `minimum_availability`, `watchlist_remove_action`, `search_on_add`, `sync_interval_minutes`, `list_token`, `last_sync_at`, `last_sync_status`, `last_sync_summary`, `last_sync_error`) SELECT `id`, `url`, `api_key`, `allow_insecure_tls`, `root_folder_path`, `quality_profile_id`, `minimum_availability`, `watchlist_remove_action`, `search_on_add`, `sync_interval_minutes`, `list_token`, `last_sync_at`, `last_sync_status`, `last_sync_summary`, `last_sync_error` FROM `radarr_config`;--> statement-breakpoint
DROP TABLE `radarr_config`;--> statement-breakpoint
ALTER TABLE `__new_radarr_config` RENAME TO `radarr_config`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_sonarr_config` (
	`id` integer PRIMARY KEY,
	`url` text,
	`api_key` text,
	`allow_insecure_tls` integer,
	`root_folder_path` text,
	`quality_profile_id` integer,
	`default_monitor` text DEFAULT 'all' NOT NULL,
	`watchlist_remove_action` text DEFAULT 'none' NOT NULL,
	`watched_action` text DEFAULT 'none' NOT NULL,
	`search_on_add` integer DEFAULT true NOT NULL,
	`sync_interval_minutes` integer DEFAULT 30 NOT NULL,
	`list_token` text,
	`last_sync_at` text,
	`last_sync_status` text DEFAULT 'idle' NOT NULL,
	`last_sync_summary` text,
	`last_sync_error` text,
	CONSTRAINT "sonarr_config_singleton" CHECK("id" = 1),
	CONSTRAINT "sonarr_config_monitor" CHECK("default_monitor" IN ('all', 'future', 'missing', 'firstSeason', 'none')),
	CONSTRAINT "sonarr_config_watchlist_remove" CHECK("watchlist_remove_action" IN ('none', 'unmonitor', 'delete')),
	CONSTRAINT "sonarr_config_watched_action" CHECK("watched_action" IN ('none', 'unmonitor')),
	CONSTRAINT "sonarr_config_status" CHECK("last_sync_status" IN ('idle', 'ok', 'error'))
);
--> statement-breakpoint
INSERT INTO `__new_sonarr_config`(`id`, `url`, `api_key`, `allow_insecure_tls`, `root_folder_path`, `quality_profile_id`, `default_monitor`, `watchlist_remove_action`, `search_on_add`, `sync_interval_minutes`, `list_token`, `last_sync_at`, `last_sync_status`, `last_sync_summary`, `last_sync_error`) SELECT `id`, `url`, `api_key`, `allow_insecure_tls`, `root_folder_path`, `quality_profile_id`, `default_monitor`, `watchlist_remove_action`, `search_on_add`, `sync_interval_minutes`, `list_token`, `last_sync_at`, `last_sync_status`, `last_sync_summary`, `last_sync_error` FROM `sonarr_config`;--> statement-breakpoint
DROP TABLE `sonarr_config`;--> statement-breakpoint
ALTER TABLE `__new_sonarr_config` RENAME TO `sonarr_config`;--> statement-breakpoint
PRAGMA foreign_keys=ON;