CREATE TABLE IF NOT EXISTS `jellyfin_handled_plays` (
	`user_id` text NOT NULL,
	`title_id` integer NOT NULL,
	`season_number` integer,
	`episode_number` integer,
	`last_played_at` text,
	`handled_at` text NOT NULL,
	CONSTRAINT `fk_jellyfin_handled_plays_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_jellyfin_handled_plays_title_id_titles_id_fk` FOREIGN KEY (`title_id`) REFERENCES `titles`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `jellyfin_handled_plays_user_id` ON `jellyfin_handled_plays` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `jellyfin_handled_plays_item` ON `jellyfin_handled_plays` (`user_id`,`title_id`,COALESCE(`season_number`, -1),COALESCE(`episode_number`, -1));
