/**
 * Starting set of Malaysian individual tax relief categories per year of assessment (YA).
 *
 * These are DEFAULTS ONLY. Every category is stored per user and per year in the database, is fully
 * editable in the Tax Manager, and starts as "not verified" until confirmed against LHDN guidance.
 *
 * Basis (compiled December 2026):
 *  - YA 2025: LHDN published relief table.
 *  - YA 2026: Finance Act 2025 (Budget 2026) changes applied to the YA 2025 table.
 *  - YA 2027: Budget 2027 / Finance Bill 2026 proposals — not confirmed as gazetted when compiled.
 */

export type TaxCategoryDefault = {
  code: string;
  name: string;
  description: string;
  limitAmount: number | null;
  automatic: boolean;
  sourceNote: string;
};

const SRC_2025 = "Default from the LHDN YA 2025 relief table. Verify before filing.";
const SRC_2026 = "Default from the YA 2025 table with Finance Act 2025 (Budget 2026) changes. LHDN's YA 2026 table was not yet published when compiled — verify before filing.";
const SRC_2027 = "Default based on Budget 2027 / Finance Bill 2026 proposals, not confirmed as gazetted when compiled — verify before relying on it.";

function base(year: number): TaxCategoryDefault[] {
  const y26 = year >= 2026;
  const y27 = year >= 2027;
  const src = y27 ? SRC_2027 : y26 ? SRC_2026 : SRC_2025;
  const list: (TaxCategoryDefault | null)[] = [
    {
      code: "individual",
      name: "Individual and dependent relatives",
      description: "Granted automatically to every resident individual. No receipts required.",
      limitAmount: y27 ? 12000 : 9000,
      automatic: true,
      sourceNote: src,
    },
    {
      code: "parents_medical",
      name: "Parents' medical, special needs and carer expenses",
      description: y27
        ? "Medical treatment, dental, special needs and care expenses for parents and grandparents. Includes a sub-limit for full medical examination (RM1,000)."
        : "Medical treatment, dental, special needs and carer expenses for parents and grandparents. Includes a sub-limit for full medical examination (RM1,000).",
      limitAmount: 8000,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "education_self",
      name: "Education fees (self)",
      description: y27
        ? "Course fees from certificate to PhD level in any field. Sub-limits: upskilling / TVET courses RM3,000; non-work courses or children's enrichment classes RM2,000."
        : "Fees for approved courses: Masters/PhD in any field; other levels in law, accounting, Islamic finance, technical, vocational, industrial, scientific or technology. Upskilling / self-enhancement courses sub-limit RM2,000.",
      limitAmount: 7000,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "medical",
      name: "Medical expenses (self, spouse, child)",
      description:
        `Serious diseases, fertility treatment, vaccination (sub-limit RM1,000), dental (RM1,000), full medical check-up / mental health / self-monitoring devices (RM1,000), and child learning-disability assessment and intervention (sub-limit RM${y26 ? "10,000" : "6,000"}).` +
        (y27 ? " From YA 2027 also postnatal care (up to RM3,000) and breastfeeding equipment (up to RM1,000)." : ""),
      limitAmount: 10000,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "lifestyle",
      name: "Lifestyle expenses",
      description: y27
        ? "Books and publications, personal computer / smartphone / tablet, internet subscription, AI software or app subscriptions, and pet adoption, vaccination and neutering."
        : "Books and publications, personal computer / smartphone / tablet (not for business use), internet subscription, and skill-improvement courses.",
      limitAmount: 2500,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "sports",
      name: "Sports equipment and activities",
      description:
        "Sports equipment, facility rental or entrance fees, competition registration fees, gym membership and sports training — for self, spouse, child or parents." +
        (y27 ? " Includes sports shoes up to RM300." : ""),
      limitAmount: 1000,
      automatic: false,
      sourceNote: src,
    },
    y26
      ? {
          code: "tourism",
          name: "Domestic tourism and cultural programmes",
          description: "Entrance fees to tourist attractions and cultural or arts programmes in Malaysia.",
          limitAmount: 1000,
          automatic: false,
          sourceNote: src,
        }
      : null,
    {
      code: "medical_education_insurance",
      name: "Medical and education insurance",
      description: "Premiums for medical insurance and education insurance (combined limit) for self, spouse or child.",
      limitAmount: 4000,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "life_insurance",
      name: "Life insurance / takaful",
      description:
        "Life insurance premiums, family takaful contributions and voluntary EPF contributions." +
        (y26 ? " From YA 2026 also covers policies on a child's life." : ""),
      limitAmount: 3000,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "epf",
      name: "EPF contributions",
      description: "Mandatory contributions to EPF or another approved scheme. Usually shown on your EA form — no separate receipt.",
      limitAmount: 4000,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "prs",
      name: "PRS and deferred annuity",
      description: "Contributions to a Private Retirement Scheme or deferred annuity premiums.",
      limitAmount: 3000,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "socso",
      name: "SOCSO / EIS contributions",
      description: y27
        ? "Contributions to SOCSO (PERKESO) and EIS, including mandatory Lindung Kendiri contributions. An additional RM150 is proposed for voluntary schemes."
        : "Contributions to SOCSO (PERKESO) and the Employment Insurance System.",
      limitAmount: 350,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "childcare",
      name: "Childcare and kindergarten fees",
      description: y26
        ? "Fees paid to a registered childcare centre or kindergarten (child aged 6 or below), or a registered care centre such as after-school care (child aged 12 or below). One limit regardless of number of children."
        : "Fees paid to a registered childcare centre or kindergarten for a child aged 6 or below. One limit regardless of number of children.",
      limitAmount: 3000,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "sspn",
      name: "SSPN education savings (net deposit)",
      description: "Net deposits into Skim Simpanan Pendidikan Nasional during the year (deposits minus withdrawals).",
      limitAmount: 8000,
      automatic: false,
      sourceNote: src,
    },
    y27
      ? null
      : {
          code: "breastfeeding",
          name: "Breastfeeding equipment",
          description: "For a child aged 2 or below. Claimable once every two years of assessment.",
          limitAmount: 1000,
          automatic: false,
          sourceNote: src,
        },
    {
      code: "spouse",
      name: "Spouse / alimony to former wife",
      description: "Spouse with no income or electing joint assessment, or alimony payments to a former wife.",
      limitAmount: 4000,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "children",
      name: "Child relief",
      description:
        "RM2,000 per unmarried child under 18; RM2,000 or RM8,000 per child aged 18+ in full-time education depending on level; RM8,000 per disabled child (plus RM8,000 if in higher education). Record the total you are entitled to — the limit depends on your children.",
      limitAmount: null,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "disabled_equipment",
      name: "Basic supporting equipment for the disabled",
      description: "Supporting equipment for a disabled self, spouse, child or parent.",
      limitAmount: 6000,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "ev_green",
      name: "EV charging and home green equipment",
      description: y26
        ? "EV charging facility (installation, rental, purchase or subscription), domestic food-waste composting machine, and from YA 2026 a food-waste grinder or home CCTV. Not for business use; some items are claimable once only."
        : "EV charging facility (installation, rental, purchase or subscription) and domestic food-waste composting machine. Not for business use.",
      limitAmount: 2500,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "housing_loan_interest",
      name: "Housing loan interest (first home)",
      description:
        "Interest on a loan for a first residential property with a sale and purchase agreement dated 1 Jan 2025 – 31 Dec 2027. RM7,000 for a price up to RM500,000; RM5,000 for RM500,001–RM750,000. Adjust the limit to your case.",
      limitAmount: 7000,
      automatic: false,
      sourceNote: src,
    },
    {
      code: "other",
      name: "Other eligible reliefs",
      description: "Any other relief you are entitled to, for example disabled individual (RM7,000) or disabled spouse (RM6,000).",
      limitAmount: null,
      automatic: false,
      sourceNote: src,
    },
  ];
  return list.filter((c): c is TaxCategoryDefault => c !== null);
}

export function defaultTaxCategories(year: number): TaxCategoryDefault[] {
  return base(year);
}

/** Years seeded for a new account. */
export function defaultTaxYears(currentYear: number): number[] {
  return [currentYear - 1, currentYear, currentYear + 1];
}
