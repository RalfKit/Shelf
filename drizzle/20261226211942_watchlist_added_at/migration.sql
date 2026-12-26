PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_watchlist` (
	`user_id` text NOT NULL,
	`title_id` integer NOT NULL,
	`status` text NOT NULL,
	`manual_status` text,
	`added_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `watchlist_pk` PRIMARY KEY(`user_id`, `title_id`),
	CONSTRAINT `fk_watchlist_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_watchlist_title_id_titles_id_fk` FOREIGN KEY (`title_id`) REFERENCES `titles`(`id`) ON DELETE RESTRICT,
	CONSTRAINT "watchlist_status" CHECK("status" IN ('planned', 'watching', 'watched', 'paused', 'dropped')),
	CONSTRAINT "watchlist_manual_status" CHECK("manual_status" IS NULL OR "manual_status" IN ('paused', 'dropped'))
);
--> statement-breakpoint
INSERT INTO `__new_watchlist`(`user_id`, `title_id`, `status`, `manual_status`, `added_at`, `updated_at`) SELECT `user_id`, `title_id`, `status`, `manual_status`, `updated_at`, `updated_at` FROM `watchlist`;--> statement-breakpoint
DROP TABLE `watchlist`;--> statement-breakpoint
ALTER TABLE `__new_watchlist` RENAME TO `watchlist`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `watchlist_title_id` ON `watchlist` (`title_id`);--> statement-breakpoint
UPDATE `watchlist` SET `added_at` = `updated_at` WHERE `added_at` IS NULL OR `added_at` = '';