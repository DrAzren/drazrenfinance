CREATE TABLE `ai_conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`title` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ai_insights` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`period` text DEFAULT '' NOT NULL,
	`content` text NOT NULL,
	`model` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ai_insights_user` ON `ai_insights` (`user_id`,`type`);--> statement-breakpoint
CREATE TABLE `ai_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`conversation_id` text NOT NULL,
	`role` text NOT NULL,
	`content` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ai_messages_conv` ON `ai_messages` (`user_id`,`conversation_id`);--> statement-breakpoint
CREATE TABLE `budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`category` text NOT NULL,
	`amount` real NOT NULL,
	`notes` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budgets_user_category` ON `budgets` (`user_id`,`category`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_user_kind_name` ON `categories` (`user_id`,`kind`,`name`);--> statement-breakpoint
CREATE TABLE `commitments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`amount` real NOT NULL,
	`frequency` text DEFAULT 'monthly' NOT NULL,
	`custom_months` integer,
	`start_date` text NOT NULL,
	`due_date` text NOT NULL,
	`end_date` text,
	`payment_method` text DEFAULT '' NOT NULL,
	`reminder_enabled` integer DEFAULT true NOT NULL,
	`reminder_days` integer DEFAULT 3 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`notes` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `commitments_user` ON `commitments` (`user_id`);--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`name` text NOT NULL,
	`amount` real NOT NULL,
	`category` text NOT NULL,
	`date` text NOT NULL,
	`payment_method` text DEFAULT '' NOT NULL,
	`merchant` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`tax_deductible` integer DEFAULT false NOT NULL,
	`tax_category_code` text,
	`tax_status` text DEFAULT 'potential' NOT NULL,
	`recurring` integer DEFAULT false NOT NULL,
	`recurrence` text DEFAULT 'monthly' NOT NULL,
	`recurring_parent_id` text
);
--> statement-breakpoint
CREATE INDEX `expenses_user_date` ON `expenses` (`user_id`,`date`);--> statement-breakpoint
CREATE TABLE `goal_contributions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`goal_id` text NOT NULL,
	`amount` real NOT NULL,
	`date` text NOT NULL,
	`note` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `goal_contrib_goal` ON `goal_contributions` (`user_id`,`goal_id`);--> statement-breakpoint
CREATE TABLE `goals` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`name` text NOT NULL,
	`type` text DEFAULT 'other' NOT NULL,
	`target_amount` real NOT NULL,
	`current_amount` real DEFAULT 0 NOT NULL,
	`target_date` text,
	`monthly_contribution` real DEFAULT 0 NOT NULL,
	`notes` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `goals_user` ON `goals` (`user_id`);--> statement-breakpoint
CREATE TABLE `incomes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`description` text NOT NULL,
	`category` text NOT NULL,
	`amount` real NOT NULL,
	`date` text NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	`recurring` integer DEFAULT false NOT NULL,
	`recurrence` text DEFAULT 'monthly' NOT NULL,
	`recurring_parent_id` text,
	`notes` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `incomes_user_date` ON `incomes` (`user_id`,`date`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`type` text NOT NULL,
	`severity` text DEFAULT 'info' NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`href` text DEFAULT '' NOT NULL,
	`dedupe_key` text NOT NULL,
	`read_at` text,
	`dismissed_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_dedupe` ON `notifications` (`user_id`,`dedupe_key`);--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`kind` text NOT NULL,
	`ref_id` text NOT NULL,
	`due_date` text NOT NULL,
	`paid_at` text NOT NULL,
	`amount` real NOT NULL,
	`note` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payments_occurrence` ON `payments` (`user_id`,`kind`,`ref_id`,`due_date`);--> statement-breakpoint
CREATE TABLE `receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`original_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`storage_path` text NOT NULL,
	`year` integer NOT NULL,
	`month` integer NOT NULL,
	`merchant` text DEFAULT '' NOT NULL,
	`receipt_date` text,
	`amount` real,
	`category` text DEFAULT '' NOT NULL,
	`suggested_tax_code` text,
	`is_tax_document` integer DEFAULT false NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`ocr_status` text DEFAULT 'none' NOT NULL,
	`ocr_data` text,
	`linked_type` text,
	`linked_id` text,
	`drive_status` text DEFAULT 'not_connected' NOT NULL,
	`drive_file_id` text,
	`drive_web_view_link` text,
	`drive_folder_path` text,
	`drive_error` text,
	`drive_uploaded_at` text
);
--> statement-breakpoint
CREATE INDEX `receipts_user_period` ON `receipts` (`user_id`,`year`,`month`);--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`name` text NOT NULL,
	`provider` text DEFAULT '' NOT NULL,
	`billing_cycle` text DEFAULT 'monthly' NOT NULL,
	`price` real NOT NULL,
	`renewal_date` text NOT NULL,
	`start_date` text,
	`cancelled_date` text,
	`payment_method` text DEFAULT '' NOT NULL,
	`category` text DEFAULT 'Other' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`usage` text DEFAULT 'unknown' NOT NULL,
	`notes` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `subscriptions_user` ON `subscriptions` (`user_id`);--> statement-breakpoint
CREATE TABLE `tax_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`year` integer NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`limit_amount` real,
	`automatic` integer DEFAULT false NOT NULL,
	`verified` integer DEFAULT false NOT NULL,
	`source_note` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tax_categories_user_year_code` ON `tax_categories` (`user_id`,`year`,`code`);--> statement-breakpoint
CREATE TABLE `tax_records` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`year` integer NOT NULL,
	`category_code` text NOT NULL,
	`description` text NOT NULL,
	`amount` real NOT NULL,
	`date` text NOT NULL,
	`status` text DEFAULT 'potential' NOT NULL,
	`expense_id` text,
	`notes` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `tax_records_user_year` ON `tax_records` (`user_id`,`year`);--> statement-breakpoint
CREATE UNIQUE INDEX `tax_records_expense` ON `tax_records` (`expense_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`password_hash` text NOT NULL,
	`currency` text DEFAULT 'MYR' NOT NULL,
	`settings` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `vault` (
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`encrypted` integer DEFAULT false NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vault_user_key` ON `vault` (`user_id`,`key`);