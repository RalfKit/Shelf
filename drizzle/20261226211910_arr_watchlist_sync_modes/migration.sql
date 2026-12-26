PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_user` (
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
	`sonarr_watchlist_sync` text DEFAULT 'none' NOT NULL,
	`radarr_watchlist_sync` text DEFAULT 'none' NOT NULL,
	CONSTRAINT "user_role" CHECK("role" IS NULL OR "role" IN ('admin', 'user')),
	CONSTRAINT "user_sonarr_watchlist_sync" CHECK("sonarr_watchlist_sync" IN ('none', 'once', 'always')),
	CONSTRAINT "user_radarr_watchlist_sync" CHECK("radarr_watchlist_sync" IN ('none', 'once', 'always'))
);
--> statement-breakpoint
INSERT INTO `__new_user`(`id`, `name`, `email`, `email_verified`, `image`, `created_at`, `updated_at`, `role`, `banned`, `ban_reason`, `ban_expires`, `jellyfin_user_id`, `jellyfin_user_name`, `metadata_language`, `theme`, `pause_after_days`, `hide_tracked_recommendations`) SELECT `id`, `name`, `email`, `email_verified`, `image`, `created_at`, `updated_at`, `role`, `banned`, `ban_reason`, `ban_expires`, `jellyfin_user_id`, `jellyfin_user_name`, `metadata_language`, `theme`, `pause_after_days`, `hide_tracked_recommendations` FROM `user`;--> statement-breakpoint
DROP TABLE `user`;--> statement-breakpoint
ALTER TABLE `__new_user` RENAME TO `user`;--> statement-breakpoint
PRAGMA foreign_keys=ON;