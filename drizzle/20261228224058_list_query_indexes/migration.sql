CREATE INDEX `watch_history_user_source` ON `watch_history` (`user_id`,`source`);--> statement-breakpoint
CREATE INDEX `watchlist_user_updated_at` ON `watchlist` (`user_id`,`updated_at`);