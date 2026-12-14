/**
 * Rule-based suggestion of a tax relief category from an expense's wording.
 * This only ever produces a *potential* match for the user to review — it never confirms eligibility.
 */

export type TaxSuggestion = { code: string; reason: string };

const RULES: { code: string; reason: string; match: RegExp }[] = [
  { code: "sports", reason: "Looks like sports equipment, facility or gym spending", match: /\b(gym|fitness|badminton|futsal|football|swimming|swim|golf|tennis|pickleball|yoga|pilates|racquet|racket|marathon|run registration|sports?|decathlon|court (fee|rental))\b/i },
  { code: "childcare", reason: "Looks like childcare or kindergarten fees", match: /\b(tadika|taska|kindergarten|nursery|childcare|child care|daycare|day care|preschool|transit)\b/i },
  { code: "parents_medical", reason: "Looks like medical or care spending for a parent", match: /\b(mother|father|parent|ibu|bapa|ayah|mak|grandparent|nenek|datuk)\b.*\b(medical|treatment|hospital|clinic|physio|dental|carer|nursing|check-?up)\b|\b(medical|treatment|hospital|physio|carer|nursing)\b.*\b(mother|father|parent|ibu|bapa|ayah|mak)\b/i },
  { code: "medical_education_insurance", reason: "Looks like a medical or education insurance premium", match: /\b(medical card|medical insurance|health insurance|education (insurance|policy)|hospitalisation plan)\b/i },
  { code: "life_insurance", reason: "Looks like a life insurance or takaful premium", match: /\b(life insurance|takaful|life policy)\b/i },
  { code: "prs", reason: "Looks like a Private Retirement Scheme contribution", match: /\b(prs|private retirement|deferred annuity)\b/i },
  { code: "sspn", reason: "Looks like an SSPN deposit", match: /\b(sspn|simpanan pendidikan)\b/i },
  { code: "epf", reason: "Looks like an EPF contribution", match: /\b(epf|kwsp)\b/i },
  { code: "socso", reason: "Looks like a SOCSO or EIS contribution", match: /\b(socso|perkeso|eis)\b/i },
  { code: "medical", reason: "Looks like a medical, dental, vaccination or check-up expense", match: /\b(medical|check-?up|screening|vaccin|dental|dentist|scaling|fertility|ivf|mental health|psychiat|psycholog|hospital|specialist|glucometer|blood pressure monitor)\b/i },
  { code: "education_self", reason: "Looks like course or tuition fees for your own study", match: /\b(masters?|phd|doctorate|degree|diploma|semester fees?|tuition fees?|course fees?|upskilling|certification|professional exam)\b/i },
  { code: "tourism", reason: "Looks like an entrance fee to a tourist attraction or cultural programme", match: /\b(entrance fee|admission|zoo|aquaria|museum|theme park|national park|cultural (show|programme)|arts? (festival|programme))\b/i },
  { code: "ev_green", reason: "Looks like EV charging or home green equipment", match: /\b(ev charg|charging (station|facility)|wallbox|compost|food waste)\b/i },
  { code: "lifestyle", reason: "Looks like books, a computer, smartphone, tablet or internet subscription", match: /\b(books?|textbooks?|journal|magazine|newspaper|kinokuniya|popular bookstore|mph|laptop|macbook|computer|ipad|tablet|smartphone|iphone|android phone|internet|broadband|unifi|maxis fibre|time fibre)\b/i },
  { code: "breastfeeding", reason: "Looks like breastfeeding equipment", match: /\b(breast ?pump|breastfeeding|nursing (pump|kit))\b/i },
];

const NOT_TREATMENT = /\b(parking|car ?park|toll|valet|caf[eé]|cafeteria|canteen|food court)\b/i;

const CATEGORY_HINTS: Record<string, { code: string; reason: string }> = {
  Healthcare: { code: "medical", reason: "Healthcare spending can fall under medical relief depending on the treatment" },
  Education: { code: "education_self", reason: "Education fees for your own approved course may qualify" },
  Insurance: { code: "life_insurance", reason: "Insurance premiums may qualify depending on the policy type" },
};

/**
 * Suggests a relief category that exists for the expense's year.
 * @param available codes of the categories configured for that assessment year
 */
export function suggestTaxCategory(
  input: { name: string; merchant?: string; category?: string; notes?: string },
  available: string[],
): TaxSuggestion | null {
  const text = `${input.name} ${input.merchant ?? ""} ${input.notes ?? ""}`;
  for (const rule of RULES) {
    // "Hospital parking" or a hospital café bill is not a medical expense.
    if ((rule.code === "medical" || rule.code === "parents_medical") && NOT_TREATMENT.test(text)) continue;
    if (rule.match.test(text) && available.includes(rule.code)) return { code: rule.code, reason: rule.reason };
  }
  const hint = input.category ? CATEGORY_HINTS[input.category] : undefined;
  if (hint && available.includes(hint.code)) return hint;
  return null;
}
