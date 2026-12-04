CREATE TABLE `asset_valuations` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`asset_id` text NOT NULL,
	`valuation_date` text NOT NULL,
	`unit_price` text NOT NULL,
	`currency` text NOT NULL,
	`fx_rate_to_base` text DEFAULT '1' NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `asset_valuations_unique` ON `asset_valuations` (`portfolio_id`,`asset_id`,`valuation_date`);--> statement-breakpoint
CREATE INDEX `idx_valuations_portfolio_date` ON `asset_valuations` (`portfolio_id`,`valuation_date`);