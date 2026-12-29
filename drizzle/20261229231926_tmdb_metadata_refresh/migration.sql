ALTER TABLE `settings` ADD `tmdb_refresh_active_days` integer DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `tmdb_refresh_ended_days` integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `tmdb_refresh_other_days` integer DEFAULT 45 NOT NULL;--> statement-breakpoint
ALTER TABLE `titles` ADD `metadata_refreshed_at` text;