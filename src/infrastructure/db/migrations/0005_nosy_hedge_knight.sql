CREATE TABLE `asset_fundamentals` (
	`id` text PRIMARY KEY NOT NULL,
	`asset_id` text NOT NULL,
	`source` text NOT NULL,
	`as_of` text NOT NULL,
	`fetched_at` text NOT NULL,
	`currency` text NOT NULL,
	`pe_ratio` text,
	`week52_low` text,
	`week52_high` text,
	`previous_close` text,
	`change` text,
	`change_percent` text,
	`market_cap` text,
	`eps` text,
	`note` text,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `asset_fundamentals_asset_source_unique` ON `asset_fundamentals` (`asset_id`,`source`);--> statement-breakpoint
CREATE INDEX `idx_asset_fundamentals_asset` ON `asset_fundamentals` (`asset_id`);--> statement-breakpoint
CREATE TABLE `asset_prices` (
	`id` text PRIMARY KEY NOT NULL,
	`asset_id` text NOT NULL,
	`source` text NOT NULL,
	`price_date` text NOT NULL,
	`open` text,
	`high` text,
	`low` text,
	`close` text NOT NULL,
	`adjusted_close` text,
	`volume` text,
	`currency` text NOT NULL,
	`fetched_at` text NOT NULL,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `asset_prices_asset_source_date_unique` ON `asset_prices` (`asset_id`,`source`,`price_date`);--> statement-breakpoint
CREATE INDEX `idx_asset_prices_asset_date` ON `asset_prices` (`asset_id`,`price_date`);--> statement-breakpoint
CREATE TABLE `market_dividends` (
	`id` text PRIMARY KEY NOT NULL,
	`asset_id` text NOT NULL,
	`source` text NOT NULL,
	`ex_date` text,
	`pay_date` text,
	`amount` text NOT NULL,
	`currency` text NOT NULL,
	`frequency` text,
	`status` text DEFAULT 'announced' NOT NULL,
	`fetched_at` text NOT NULL,
	`note` text,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "market_dividends_status_check" CHECK("market_dividends"."status" in ('announced', 'expected'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_dividends_asset_source_ex_unique` ON `market_dividends` (`asset_id`,`source`,`ex_date`);--> statement-breakpoint
CREATE INDEX `idx_market_dividends_asset` ON `market_dividends` (`asset_id`,`ex_date`);--> statement-breakpoint
CREATE TABLE `market_fx_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`from_currency` text NOT NULL,
	`to_currency` text NOT NULL,
	`rate` text NOT NULL,
	`rate_date` text NOT NULL,
	`source` text NOT NULL,
	`quality` text NOT NULL,
	`fetched_at` text NOT NULL,
	`note` text,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "market_fx_rates_currency_check" CHECK("market_fx_rates"."from_currency" <> "market_fx_rates"."to_currency")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_fx_rates_unique` ON `market_fx_rates` (`portfolio_id`,`from_currency`,`to_currency`,`rate_date`,`source`);--> statement-breakpoint
CREATE INDEX `idx_market_fx_rates_pair_date` ON `market_fx_rates` (`portfolio_id`,`from_currency`,`to_currency`,`rate_date`);--> statement-breakpoint
CREATE TABLE `market_quotes` (
	`id` text PRIMARY KEY NOT NULL,
	`asset_id` text NOT NULL,
	`source` text NOT NULL,
	`price` text NOT NULL,
	`currency` text NOT NULL,
	`as_of` text NOT NULL,
	`fetched_at` text NOT NULL,
	`quality` text NOT NULL,
	`previous_close` text,
	`change` text,
	`change_percent` text,
	`week52_low` text,
	`week52_high` text,
	`market_state` text,
	`note` text,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_quotes_asset_source_unique` ON `market_quotes` (`asset_id`,`source`);--> statement-breakpoint
CREATE INDEX `idx_market_quotes_asset` ON `market_quotes` (`asset_id`,`fetched_at`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_asset_valuations` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`asset_id` text NOT NULL,
	`valuation_date` text NOT NULL,
	`valuation_kind` text DEFAULT 'unit' NOT NULL,
	`unit_price` text,
	`total_value` text,
	`currency` text NOT NULL,
	`fx_rate_to_base` text DEFAULT '1' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "asset_valuations_kind_check" CHECK("__new_asset_valuations"."valuation_kind" in ('unit', 'total')),
	CONSTRAINT "asset_valuations_source_check" CHECK("__new_asset_valuations"."source" in ('manual', 'market')),
	CONSTRAINT "asset_valuations_value_check" CHECK((
        ("__new_asset_valuations"."valuation_kind" = 'unit' AND "__new_asset_valuations"."unit_price" IS NOT NULL AND "__new_asset_valuations"."total_value" IS NULL)
        OR ("__new_asset_valuations"."valuation_kind" = 'total' AND "__new_asset_valuations"."total_value" IS NOT NULL AND "__new_asset_valuations"."unit_price" IS NULL)
      ))
);
--> statement-breakpoint
INSERT INTO `__new_asset_valuations`("id", "portfolio_id", "asset_id", "valuation_date", "valuation_kind", "unit_price", "total_value", "currency", "fx_rate_to_base", "source", "note", "created_at", "updated_at") SELECT "id", "portfolio_id", "asset_id", "valuation_date", "valuation_kind", "unit_price", "total_value", "currency", "fx_rate_to_base", 'manual', "note", "created_at", "updated_at" FROM `asset_valuations`;--> statement-breakpoint
DROP TABLE `asset_valuations`;--> statement-breakpoint
ALTER TABLE `__new_asset_valuations` RENAME TO `asset_valuations`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `asset_valuations_unique` ON `asset_valuations` (`portfolio_id`,`asset_id`,`valuation_date`);--> statement-breakpoint
CREATE INDEX `idx_valuations_portfolio_date` ON `asset_valuations` (`portfolio_id`,`valuation_date`);