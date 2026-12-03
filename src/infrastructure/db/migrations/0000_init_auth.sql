CREATE TABLE `auth_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`ip_hash` text NOT NULL,
	`attempted_at` text NOT NULL,
	`success` integer NOT NULL,
	CONSTRAINT "auth_attempts_success_check" CHECK("auth_attempts"."success" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `idx_auth_attempts_ip` ON `auth_attempts` (`ip_hash`,`attempted_at`);--> statement-breakpoint
CREATE TABLE `auth_backup_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`used_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_backup_codes_code_hash_unique` ON `auth_backup_codes` (`code_hash`);--> statement-breakpoint
CREATE INDEX `idx_backup_codes_user` ON `auth_backup_codes` (`user_id`,`used_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`display_name` text,
	`base_currency` text DEFAULT 'EUR' NOT NULL,
	`locale` text DEFAULT 'en-IE' NOT NULL,
	`timezone` text DEFAULT 'Europe/Dublin' NOT NULL,
	`session_version` integer DEFAULT 1 NOT NULL,
	`last_login_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);