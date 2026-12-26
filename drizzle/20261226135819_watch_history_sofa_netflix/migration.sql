PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_watch_history` (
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
	CONSTRAINT "watch_history_source" CHECK("source" IN ('manual', 'jellyfin', 'import', 'trakt', 'sofa', 'netflix'))
);
--> statement-breakpoint
INSERT INTO `__new_watch_history`(`id`, `user_id`, `title_id`, `season_number`, `episode_number`, `watched_at`, `source`, `created_at`) SELECT `id`, `user_id`, `title_id`, `season_number`, `episode_number`, `watched_at`, `source`, `created_at` FROM `watch_history`;--> statement-breakpoint
DROP TABLE `watch_history`;--> statement-breakpoint
ALTER TABLE `__new_watch_history` RENAME TO `watch_history`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `watch_history_user_watched_at` ON `watch_history` (`user_id`,`watched_at`);--> statement-breakpoint
CREATE INDEX `watch_history_user_title_id` ON `watch_history` (`user_id`,`title_id`);