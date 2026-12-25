CREATE TABLE `__new_settings` (
	`id` integer PRIMARY KEY,
	`jellyfin_url` text,
	`sonarr_url` text,
	`radarr_url` text,
	`sonarr_quality_profile_id` integer,
	`radarr_quality_profile_id` integer,
	`sonarr_root_folder` text,
	`radarr_root_folder` text,
	`open_registration` integer DEFAULT false NOT NULL,
	`watch_duplicate_window_minutes` integer DEFAULT 30 NOT NULL,
	CONSTRAINT "settings_singleton" CHECK("id" = 1)
);
--> statement-breakpoint
INSERT INTO `__new_settings`(`id`, `jellyfin_url`, `sonarr_url`, `radarr_url`, `sonarr_quality_profile_id`, `radarr_quality_profile_id`, `sonarr_root_folder`, `radarr_root_folder`, `open_registration`, `watch_duplicate_window_minutes`) SELECT `id`, `jellyfin_url`, `sonarr_url`, `radarr_url`, `sonarr_quality_profile_id`, `radarr_quality_profile_id`, `sonarr_root_folder`, `radarr_root_folder`, `open_registration`, 30 FROM `settings`;
--> statement-breakpoint
DROP TABLE `settings`;
--> statement-breakpoint
ALTER TABLE `__new_settings` RENAME TO `settings`;
