import { sqliteTable, text, integer, real, index, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * DR AZREN FINANCE — database schema.
 *
 * Conventions
 *  - Every row has a UUID `id`, `createdAt` / `updatedAt` ISO timestamps and a `userId` owner.
 *  - Money is stored in MYR as a number rounded to 2 decimal places.
 *  - Calendar dates are stored as `YYYY-MM-DD` strings (no timezone ambiguity).
 *  - `isDemo` marks rows created by the demo-data loader so they can be removed in one action.
 */

const base = {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  isDemo: integer("is_demo", { mode: "boolean" }).notNull().default(false),
};

// 1. User profile ────────────────────────────────────────────────────────────
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  currency: text("currency").notNull().default("MYR"),
  /** JSON: UserSettings (see lib/settings.ts) */
  settings: text("settings").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

// 2. Income transactions ─────────────────────────────────────────────────────
export const incomes = sqliteTable(
  "incomes",
  {
    ...base,
    description: text("description").notNull(),
    category: text("category").notNull(),
    amount: real("amount").notNull(),
    date: text("date").notNull(),
    source: text("source").notNull().default(""),
    recurring: integer("recurring", { mode: "boolean" }).notNull().default(false),
    /** monthly | weekly | yearly — only meaningful when recurring */
    recurrence: text("recurrence").notNull().default("monthly"),
    /** Set on rows auto-posted from a recurring template */
    recurringParentId: text("recurring_parent_id"),
    notes: text("notes").notNull().default(""),
  },
  (t) => [index("incomes_user_date").on(t.userId, t.date)],
);

// 3. Expense transactions ────────────────────────────────────────────────────
export const expenses = sqliteTable(
  "expenses",
  {
    ...base,
    name: text("name").notNull(),
    amount: real("amount").notNull(),
    category: text("category").notNull(),
    date: text("date").notNull(),
    paymentMethod: text("payment_method").notNull().default(""),
    merchant: text("merchant").notNull().default(""),
    notes: text("notes").notNull().default(""),
    taxDeductible: integer("tax_deductible", { mode: "boolean" }).notNull().default(false),
    taxCategoryCode: text("tax_category_code"),
    /** potential | confirmed | needs_verification */
    taxStatus: text("tax_status").notNull().default("potential"),
    recurring: integer("recurring", { mode: "boolean" }).notNull().default(false),
    recurrence: text("recurrence").notNull().default("monthly"),
    recurringParentId: text("recurring_parent_id"),
  },
  (t) => [index("expenses_user_date").on(t.userId, t.date)],
);

// 4. Financial commitments ───────────────────────────────────────────────────
export const commitments = sqliteTable(
  "commitments",
  {
    ...base,
    name: text("name").notNull(),
    category: text("category").notNull(),
    amount: real("amount").notNull(),
    /** monthly | quarterly | semiannual | annual | once | custom */
    frequency: text("frequency").notNull().default("monthly"),
    /** Period in months when frequency = custom */
    customMonths: integer("custom_months"),
    startDate: text("start_date").notNull(),
    /** Anchor due date — later due dates are derived by stepping the frequency */
    dueDate: text("due_date").notNull(),
    endDate: text("end_date"),
    paymentMethod: text("payment_method").notNull().default(""),
    reminderEnabled: integer("reminder_enabled", { mode: "boolean" }).notNull().default(true),
    reminderDays: integer("reminder_days").notNull().default(3),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    notes: text("notes").notNull().default(""),
  },
  (t) => [index("commitments_user").on(t.userId)],
);

// 5. Subscriptions ───────────────────────────────────────────────────────────
export const subscriptions = sqliteTable(
  "subscriptions",
  {
    ...base,
    name: text("name").notNull(),
    provider: text("provider").notNull().default(""),
    /** monthly | quarterly | annual */
    billingCycle: text("billing_cycle").notNull().default("monthly"),
    price: real("price").notNull(),
    /** Anchor renewal date */
    renewalDate: text("renewal_date").notNull(),
    /** When the subscription began (optional) and when it was cancelled — used for historical cash flow */
    startDate: text("start_date"),
    cancelledDate: text("cancelled_date"),
    paymentMethod: text("payment_method").notNull().default(""),
    category: text("category").notNull().default("Other"),
    /** active | paused | cancelled */
    status: text("status").notNull().default("active"),
    /** daily | weekly | monthly | rarely | unknown — self-reported, used for "unused" detection */
    usage: text("usage").notNull().default("unknown"),
    notes: text("notes").notNull().default(""),
  },
  (t) => [index("subscriptions_user").on(t.userId)],
);

/** Paid occurrences of commitments and subscriptions. */
export const payments = sqliteTable(
  "payments",
  {
    ...base,
    /** commitment | subscription */
    kind: text("kind").notNull(),
    refId: text("ref_id").notNull(),
    /** The due date of the occurrence this payment settles */
    dueDate: text("due_date").notNull(),
    paidAt: text("paid_at").notNull(),
    amount: real("amount").notNull(),
    note: text("note").notNull().default(""),
  },
  (t) => [uniqueIndex("payments_occurrence").on(t.userId, t.kind, t.refId, t.dueDate)],
);

// 6. Budgets ─────────────────────────────────────────────────────────────────
export const budgets = sqliteTable(
  "budgets",
  {
    ...base,
    category: text("category").notNull(),
    /** Monthly allocation */
    amount: real("amount").notNull(),
    notes: text("notes").notNull().default(""),
  },
  (t) => [uniqueIndex("budgets_user_category").on(t.userId, t.category)],
);

// 7. Financial goals ─────────────────────────────────────────────────────────
export const goals = sqliteTable(
  "goals",
  {
    ...base,
    name: text("name").notNull(),
    /** emergency | holiday | purchase | car | house | investment | education | other */
    type: text("type").notNull().default("other"),
    targetAmount: real("target_amount").notNull(),
    currentAmount: real("current_amount").notNull().default(0),
    targetDate: text("target_date"),
    monthlyContribution: real("monthly_contribution").notNull().default(0),
    notes: text("notes").notNull().default(""),
  },
  (t) => [index("goals_user").on(t.userId)],
);

export const goalContributions = sqliteTable(
  "goal_contributions",
  {
    ...base,
    goalId: text("goal_id").notNull(),
    amount: real("amount").notNull(),
    date: text("date").notNull(),
    note: text("note").notNull().default(""),
  },
  (t) => [index("goal_contrib_goal").on(t.userId, t.goalId)],
);

// 8. Tax categories (configurable per assessment year) ───────────────────────
export const taxCategories = sqliteTable(
  "tax_categories",
  {
    ...base,
    year: integer("year").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    /** Annual relief limit in RM; null = no fixed cap / depends on circumstances */
    limitAmount: real("limit_amount"),
    /** Relief granted automatically (no receipts needed), e.g. individual relief */
    automatic: integer("automatic", { mode: "boolean" }).notNull().default(false),
    /** Whether I have verified this limit against LHDN for this assessment year */
    verified: integer("verified", { mode: "boolean" }).notNull().default(false),
    sourceNote: text("source_note").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [uniqueIndex("tax_categories_user_year_code").on(t.userId, t.year, t.code)],
);

// 9. Tax relief records ──────────────────────────────────────────────────────
export const taxRecords = sqliteTable(
  "tax_records",
  {
    ...base,
    year: integer("year").notNull(),
    categoryCode: text("category_code").notNull(),
    description: text("description").notNull(),
    amount: real("amount").notNull(),
    date: text("date").notNull(),
    /** potential | confirmed | needs_verification */
    status: text("status").notNull().default("potential"),
    /** Linked expense (kept in sync automatically) */
    expenseId: text("expense_id"),
    notes: text("notes").notNull().default(""),
  },
  (t) => [
    index("tax_records_user_year").on(t.userId, t.year),
    uniqueIndex("tax_records_expense").on(t.expenseId),
  ],
);

// 10. Receipt documents ──────────────────────────────────────────────────────
export const receipts = sqliteTable(
  "receipts",
  {
    ...base,
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    sha256: text("sha256").notNull(),
    /** Path relative to DATA_DIR */
    storagePath: text("storage_path").notNull(),
    /** Filing period (derived from receipt date, else upload date) */
    year: integer("year").notNull(),
    month: integer("month").notNull(),
    merchant: text("merchant").notNull().default(""),
    receiptDate: text("receipt_date"),
    amount: real("amount"),
    category: text("category").notNull().default(""),
    suggestedTaxCode: text("suggested_tax_code"),
    isTaxDocument: integer("is_tax_document", { mode: "boolean" }).notNull().default(false),
    notes: text("notes").notNull().default(""),
    /** none | done | failed | unavailable */
    ocrStatus: text("ocr_status").notNull().default("none"),
    /** JSON of the raw extraction result */
    ocrData: text("ocr_data"),
    /** expense | income | tax | commitment */
    linkedType: text("linked_type"),
    linkedId: text("linked_id"),
    /** not_connected | pending | uploaded | failed */
    driveStatus: text("drive_status").notNull().default("not_connected"),
    driveFileId: text("drive_file_id"),
    driveWebViewLink: text("drive_web_view_link"),
    driveFolderPath: text("drive_folder_path"),
    driveError: text("drive_error"),
    driveUploadedAt: text("drive_uploaded_at"),
  },
  (t) => [index("receipts_user_period").on(t.userId, t.year, t.month)],
);

// 11. AI financial insights ──────────────────────────────────────────────────
export const aiInsights = sqliteTable(
  "ai_insights",
  {
    ...base,
    /** monthly_review | savings_plan | emergency_fund | debt_strategy | spending_optimization | annual_projection | affordability | budget_recommendations */
    type: text("type").notNull(),
    title: text("title").notNull(),
    /** e.g. 2026-11 for a monthly review */
    period: text("period").notNull().default(""),
    /** Markdown */
    content: text("content").notNull(),
    model: text("model").notNull().default(""),
  },
  (t) => [index("ai_insights_user").on(t.userId, t.type)],
);

export const aiConversations = sqliteTable("ai_conversations", {
  ...base,
  title: text("title").notNull(),
});

export const aiMessages = sqliteTable(
  "ai_messages",
  {
    ...base,
    conversationId: text("conversation_id").notNull(),
    /** user | assistant */
    role: text("role").notNull(),
    content: text("content").notNull(),
  },
  (t) => [index("ai_messages_conv").on(t.userId, t.conversationId)],
);

// 12. Notifications ──────────────────────────────────────────────────────────
export const notifications = sqliteTable(
  "notifications",
  {
    ...base,
    /** bill | annual | renewal | budget | unusual | review | receipt | tax | goal */
    type: text("type").notNull(),
    /** info | success | warning | critical */
    severity: text("severity").notNull().default("info"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    href: text("href").notNull().default(""),
    /** Stable key so the same event is never notified twice */
    dedupeKey: text("dedupe_key").notNull(),
    readAt: text("read_at"),
    dismissedAt: text("dismissed_at"),
  },
  (t) => [uniqueIndex("notifications_dedupe").on(t.userId, t.dedupeKey)],
);

// Custom categories ──────────────────────────────────────────────────────────
export const categories = sqliteTable(
  "categories",
  {
    ...base,
    /** expense | income | commitment | subscription */
    kind: text("kind").notNull(),
    name: text("name").notNull(),
  },
  (t) => [uniqueIndex("categories_user_kind_name").on(t.userId, t.kind, t.name)],
);

/** Server-side key/value store for integration state. Secret values are AES-256-GCM encrypted. */
export const vault = sqliteTable(
  "vault",
  {
    userId: text("user_id").notNull(),
    key: text("key").notNull(),
    value: text("value").notNull(),
    encrypted: integer("encrypted", { mode: "boolean" }).notNull().default(false),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [uniqueIndex("vault_user_key").on(t.userId, t.key)],
);

export type User = typeof users.$inferSelect;
export type Income = typeof incomes.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type Commitment = typeof commitments.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Budget = typeof budgets.$inferSelect;
export type Goal = typeof goals.$inferSelect;
export type GoalContribution = typeof goalContributions.$inferSelect;
export type TaxCategory = typeof taxCategories.$inferSelect;
export type TaxRecord = typeof taxRecords.$inferSelect;
export type Receipt = typeof receipts.$inferSelect;
export type AiInsight = typeof aiInsights.$inferSelect;
export type AiConversation = typeof aiConversations.$inferSelect;
export type AiMessage = typeof aiMessages.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Category = typeof categories.$inferSelect;
