/** Shared reference data. Safe to import on both client and server. */

export const APP_NAME = "DR AZREN FINANCE";
export const CURRENCY = "MYR";
export const TIMEZONE = "Asia/Kuala_Lumpur";

export const EXPENSE_CATEGORY_GROUPS: { group: string; categories: string[] }[] = [
  {
    group: "Personal",
    categories: [
      "Food & Beverage",
      "Groceries",
      "Shopping",
      "Transportation",
      "Petrol",
      "Toll & Parking",
      "Entertainment",
      "Travel",
      "Healthcare",
      "Education",
      "Family",
      "Children's Expenses",
      "Personal Care",
      "Others",
    ],
  },
  {
    group: "Financial",
    categories: ["Loan Payments", "Credit Card Payments", "Insurance", "Investments", "Savings", "Bank Charges"],
  },
];

export const EXPENSE_CATEGORIES = EXPENSE_CATEGORY_GROUPS.flatMap((g) => g.categories);

/** Expense categories that move money into assets rather than consuming it. */
export const WEALTH_BUILDING_CATEGORIES = ["Investments", "Savings"];

export const INCOME_CATEGORIES = [
  "Salary",
  "Clinic Income",
  "Professional Consultation",
  "Speaking Engagements",
  "Book Royalties",
  "Business Income",
  "Investment Income",
  "Other Income",
];

export const COMMITMENT_CATEGORIES = [
  "House Installment",
  "Car Installment",
  "Personal Loan",
  "Credit Card",
  "Insurance",
  "Medical Card",
  "Internet",
  "Mobile Phone",
  "Electricity",
  "Water",
  "School Fees",
  "Childcare",
  "Software Subscriptions",
  "Cloud Storage",
  "Gym Membership",
  "Professional Memberships",
  "Road Tax & Car Insurance",
  "Zakat & Donations",
  "Other",
];

/** Commitment categories treated as debt servicing for the debt-to-income ratio. */
export const DEBT_CATEGORIES = ["House Installment", "Car Installment", "Personal Loan", "Credit Card"];
export const INSURANCE_CATEGORIES = ["Insurance", "Medical Card", "Road Tax & Car Insurance"];

export const SUBSCRIPTION_CATEGORIES = [
  "AI Tools",
  "Software",
  "Design",
  "Cloud Storage",
  "Streaming Video",
  "Music",
  "News & Reading",
  "Productivity",
  "Health & Fitness",
  "Gaming",
  "Other",
];

export const PAYMENT_METHODS = [
  "Credit Card",
  "Debit Card",
  "Online Banking (FPX)",
  "DuitNow / QR",
  "E-Wallet",
  "Cash",
  "Auto Debit",
  "Cheque",
  "Other",
];

export const FREQUENCIES = [
  { value: "monthly", label: "Monthly", months: 1 },
  { value: "quarterly", label: "Quarterly", months: 3 },
  { value: "semiannual", label: "Every 6 months", months: 6 },
  { value: "annual", label: "Annually", months: 12 },
  { value: "once", label: "One-time payment", months: 0 },
  { value: "custom", label: "Custom recurring period", months: 0 },
] as const;
export type Frequency = (typeof FREQUENCIES)[number]["value"];

export const BILLING_CYCLES = [
  { value: "monthly", label: "Monthly", months: 1 },
  { value: "quarterly", label: "Quarterly", months: 3 },
  { value: "annual", label: "Annual", months: 12 },
] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number]["value"];

export const SUBSCRIPTION_USAGE = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "A few times a month" },
  { value: "rarely", label: "Rarely / never" },
  { value: "unknown", label: "Not sure" },
] as const;

export const RECURRENCES = [
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
] as const;

export const GOAL_TYPES = [
  { value: "emergency", label: "Emergency fund" },
  { value: "holiday", label: "Holiday savings" },
  { value: "purchase", label: "Purchase (e.g. new laptop)" },
  { value: "car", label: "New car" },
  { value: "house", label: "House deposit" },
  { value: "investment", label: "Investment target" },
  { value: "education", label: "Children's education fund" },
  { value: "other", label: "Other" },
] as const;

export const TAX_STATUSES = [
  { value: "potential", label: "Potentially eligible" },
  { value: "confirmed", label: "Confirmed eligible" },
  { value: "needs_verification", label: "Needs verification" },
] as const;
export type TaxStatus = (typeof TAX_STATUSES)[number]["value"];

export const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: "LayoutDashboard" },
  { href: "/transactions", label: "Transactions", icon: "ArrowLeftRight" },
  { href: "/commitments", label: "Commitments", icon: "CalendarClock" },
  { href: "/subscriptions", label: "Subscriptions", icon: "Repeat" },
  { href: "/budgets", label: "Budgets", icon: "PieChart" },
  { href: "/tax", label: "Tax Manager", icon: "Landmark" },
  { href: "/receipts", label: "Receipt Vault", icon: "ReceiptText" },
  { href: "/goals", label: "Financial Goals", icon: "Target" },
  { href: "/advisor", label: "AI Advisor", icon: "Sparkles" },
  { href: "/reports", label: "Reports", icon: "FileBarChart" },
  { href: "/settings", label: "Settings", icon: "Settings" },
] as const;

export const TAX_DISCLAIMER =
  "Tax relief categories and limits shown here are for organising your records only. Final eligibility depends on current LHDN (Inland Revenue Board of Malaysia) regulations for the relevant year of assessment and on your supporting documentation. Verify every limit against the official LHDN guidance before filing.";

export const ADVICE_DISCLAIMER =
  "Educational guidance based on the data recorded in this app — not licensed financial advice and not a guarantee of any financial outcome.";
