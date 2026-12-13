/** Per-user preferences stored as JSON on the user profile. */
export type NotificationPrefs = {
  bills: boolean;
  annual: boolean;
  renewals: boolean;
  budgets: boolean;
  unusual: boolean;
  monthlyReview: boolean;
  missingReceipts: boolean;
  tax: boolean;
  goals: boolean;
  /** Also raise a browser notification for new alerts while the app is open */
  browser: boolean;
  /** Days before a due date to start reminding */
  billLeadDays: number;
  renewalLeadDays: number;
  annualLeadDays: number;
  /** Only chase a missing receipt for expenses at or above this amount (RM) */
  missingReceiptMin: number;
};

export type UserSettings = {
  theme: "dark" | "light";
  /** Savings held outside the goals tracked in the app (RM) */
  otherSavings: number;
  /** Emergency-fund target, in months of essential outflow */
  emergencyFundMonths: number;
  /** Assessment year selected in the Tax Manager */
  taxYear: number;
  /** Manually ticked tax-preparation checklist items, by assessment year */
  taxChecklist: Record<string, string[]>;
  notifications: NotificationPrefs;
};

export const DEFAULT_SETTINGS: UserSettings = {
  theme: "dark",
  otherSavings: 0,
  emergencyFundMonths: 6,
  taxYear: new Date().getFullYear(),
  taxChecklist: {},
  notifications: {
    bills: true,
    annual: true,
    renewals: true,
    budgets: true,
    unusual: true,
    monthlyReview: true,
    missingReceipts: true,
    tax: true,
    goals: true,
    browser: false,
    billLeadDays: 5,
    renewalLeadDays: 7,
    annualLeadDays: 30,
    missingReceiptMin: 100,
  },
};

export function parseSettings(raw: string | null | undefined): UserSettings {
  let parsed: Partial<UserSettings> = {};
  try {
    parsed = raw ? (JSON.parse(raw) as Partial<UserSettings>) : {};
  } catch {
    parsed = {};
  }
  return {
    ...DEFAULT_SETTINGS,
    ...parsed,
    notifications: { ...DEFAULT_SETTINGS.notifications, ...(parsed.notifications ?? {}) },
  };
}
