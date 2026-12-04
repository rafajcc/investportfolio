CREATE TABLE `assets` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`asset_type` text NOT NULL,
	`ticker` text,
	`isin` text,
	`market` text,
	`country` text,
	`quote_currency` text DEFAULT 'EUR' NOT NULL,
	`sector` text,
	`industry` text,
	`is_manual_valuation` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "assets_type_check" CHECK("assets"."asset_type" in ('stock', 'etf', 'mutual_fund', 'bond', 'cash', 'pension', 'deposit', 'physical_gold', 'real_estate', 'other')),
	CONSTRAINT "assets_manual_valuation_check" CHECK("assets"."is_manual_valuation" in (0, 1)),
	CONSTRAINT "assets_active_check" CHECK("assets"."is_active" in (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assets_isin_unique` ON `assets` (`isin`);--> statement-breakpoint
CREATE INDEX `idx_assets_type` ON `assets` (`asset_type`);--> statement-breakpoint
CREATE INDEX `idx_assets_ticker` ON `assets` (`ticker`);--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text,
	`metadata` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_audit_entity` ON `audit_log` (`entity_type`,`entity_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `financial_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`name` text NOT NULL,
	`institution` text,
	`account_type` text DEFAULT 'broker' NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`external_ref` text,
	`is_archived` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "financial_accounts_type_check" CHECK("financial_accounts"."account_type" in ('broker', 'bank', 'cash', 'pension', 'other')),
	CONSTRAINT "financial_accounts_archived_check" CHECK("financial_accounts"."is_archived" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `idx_accounts_portfolio` ON `financial_accounts` (`portfolio_id`);--> statement-breakpoint
CREATE TABLE `portfolios` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`name` text NOT NULL,
	`base_currency` text DEFAULT 'EUR' NOT NULL,
	`fiscal_year_start` text DEFAULT '01-01' NOT NULL,
	`is_archived` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "portfolios_archived_check" CHECK("portfolios"."is_archived" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `idx_portfolios_owner` ON `portfolios` (`owner_user_id`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`account_id` text NOT NULL,
	`asset_id` text,
	`type` text NOT NULL,
	`trade_date` text NOT NULL,
	`settlement_date` text,
	`quantity` text,
	`unit_price` text,
	`gross_amount` text DEFAULT '0' NOT NULL,
	`commission` text DEFAULT '0' NOT NULL,
	`taxes` text DEFAULT '0' NOT NULL,
	`withholding_tax` text DEFAULT '0' NOT NULL,
	`cash_effect` text NOT NULL,
	`currency` text NOT NULL,
	`fx_rate_to_base` text DEFAULT '1' NOT NULL,
	`fx_rate_date` text NOT NULL,
	`fx_target_currency` text,
	`fx_target_amount` text,
	`fx_rate` text,
	`base_currency` text NOT NULL,
	`note` text,
	`external_ref` text,
	`correction_of` text,
	`created_at` text NOT NULL,
	`created_by` text,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "transactions_type_check" CHECK("transactions"."type" in ('BUY', 'SELL', 'DIVIDEND', 'DEPOSIT', 'WITHDRAWAL', 'FEE', 'TAX', 'FX_CONVERSION', 'ADJUSTMENT'))
);
--> statement-breakpoint
CREATE INDEX `idx_tx_portfolio_date` ON `transactions` (`portfolio_id`,`trade_date`,`id`);--> statement-breakpoint
CREATE INDEX `idx_tx_account_date` ON `transactions` (`account_id`,`trade_date`,`id`);--> statement-breakpoint
CREATE INDEX `idx_tx_asset_date` ON `transactions` (`asset_id`,`trade_date`,`id`);--> statement-breakpoint
CREATE INDEX `idx_tx_correction` ON `transactions` (`correction_of`);--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_external_ref_unique` ON `transactions` (`portfolio_id`,`external_ref`);