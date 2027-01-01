CREATE TABLE IF NOT EXISTS `sonarr_pending_adds` (
	`tmdb_id` integer PRIMARY KEY,
	`user_id` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_sonarr_pending_adds_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
