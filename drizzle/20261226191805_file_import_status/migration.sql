CREATE TABLE IF NOT EXISTS `file_import_status` (
	`user_id` text NOT NULL,
	`source` text NOT NULL,
	`last_import_at` text,
	`last_import_status` text DEFAULT 'idle' NOT NULL,
	`last_import_summary` text,
	`last_import_error` text,
	CONSTRAINT `file_import_status_pk` PRIMARY KEY(`user_id`, `source`),
	CONSTRAINT `fk_file_import_status_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT "file_import_status_source" CHECK("source" IN ('sofa', 'netflix')),
	CONSTRAINT "file_import_status_status" CHECK("last_import_status" IN ('idle', 'ok', 'error'))
);
