CREATE TABLE `fx_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`from_currency` text NOT NULL,
	`to_currency` text NOT NULL,
	`rate` text NOT NULL,
	`rate_date` text NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "fx_rates_currency_check" CHECK("fx_rates"."from_currency" <> "fx_rates"."to_currency"),
	CONSTRAINT "fx_rates_source_check" CHECK("fx_rates"."source" = 'manual')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fx_rates_unique` ON `fx_rates` (`portfolio_id`,`from_currency`,`to_currency`,`rate_date`);--> statement-breakpoint
CREATE INDEX `idx_fx_rates_portfolio_pair` ON `fx_rates` (`portfolio_id`,`from_currency`,`to_currency`,`rate_date`);--> statement-breakpoint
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
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "asset_valuations_kind_check" CHECK("__new_asset_valuations"."valuation_kind" in ('unit', 'total')),
	CONSTRAINT "asset_valuations_value_check" CHECK((
        ("__new_asset_valuations"."valuation_kind" = 'unit' AND "__new_asset_valuations"."unit_price" IS NOT NULL AND "__new_asset_valuations"."total_value" IS NULL)
        OR ("__new_asset_valuations"."valuation_kind" = 'total' AND "__new_asset_valuations"."total_value" IS NOT NULL AND "__new_asset_valuations"."unit_price" IS NULL)
      ))
);
--> statement-breakpoint
INSERT INTO `__new_asset_valuations`("id", "portfolio_id", "asset_id", "valuation_date", "valuation_kind", "unit_price", "total_value", "currency", "fx_rate_to_base", "note", "created_at", "updated_at") SELECT "id", "portfolio_id", "asset_id", "valuation_date", 'unit', "unit_price", NULL, "currency", "fx_rate_to_base", "note", "created_at", "updated_at" FROM `asset_valuations`;--> statement-breakpoint
DROP TABLE `asset_valuations`;--> statement-breakpoint
ALTER TABLE `__new_asset_valuations` RENAME TO `asset_valuations`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `asset_valuations_unique` ON `asset_valuations` (`portfolio_id`,`asset_id`,`valuation_date`);--> statement-breakpoint
CREATE INDEX `idx_valuations_portfolio_date` ON `asset_valuations` (`portfolio_id`,`valuation_date`);