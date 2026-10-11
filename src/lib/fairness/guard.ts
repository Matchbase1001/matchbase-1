/**
 * Guards against discriminatory screening criteria. Employers cannot create
 * requirements or questions that filter on protected characteristics or
 * obvious proxies. This is a safety net, not a substitute for legal review.
 */

const PROTECTED_PATTERNS: { pattern: RegExp; topic: string }[] = [
  // "Aged care" and "Working with Children Check" are legitimate job requirements, so patterns are specific.
  { pattern: /\b(age|years old|date of birth|dob|birth ?year|youthful|young person|older workers?|under \d{2}s?|over \d{2}s?|retirees?)\b/i, topic: "age" },
  { pattern: /\b(gender|sex|male|female|man|woman|men|women|pronouns?)\b/i, topic: "sex or gender" },
  { pattern: /\b(race|racial|ethnic(ity)?|skin|colou?r of skin|caucasian|asian|african|aboriginal|indigenous status)\b/i, topic: "race or ethnicity" },
  { pattern: /\b(religio(n|us)|faith|church|mosque|temple|christian|muslim|jewish|hindu|buddhist|sikh)\b/i, topic: "religion" },
  { pattern: /\b(sexual orientation|gay|lesbian|straight|bisexual|lgbt\w*)\b/i, topic: "sexual orientation" },
  { pattern: /\b(disabilit(y|ies)|disabled|medical condition|health condition|pregnan(t|cy))\b/i, topic: "disability, health or pregnancy" },
  { pattern: /\b(marital|married|single parent|have children|has children|number of children|family status|carer status)\b/i, topic: "marital or family status" },
  { pattern: /\b(nationality|citizen(ship)? of|country of birth|born in|native speaker|accent)\b/i, topic: "nationality or national origin" },
  { pattern: /\b(photo|photograph|appearance|attractive|height|weight)\b/i, topic: "physical appearance" },
  { pattern: /\b(union member(ship)?|political)\b/i, topic: "political or union affiliation" },
];

export interface FairnessIssue {
  topic: string;
  message: string;
}

export function checkCriterionText(text: string): FairnessIssue[] {
  const issues: FairnessIssue[] = [];
  for (const { pattern, topic } of PROTECTED_PATTERNS) {
    if (pattern.test(text)) {
      issues.push({
        topic,
        message:
          topic === "nationality or national origin"
            ? "Screen for lawful work authorisation for this role instead of nationality or citizenship."
            : `Criteria based on ${topic} are not permitted. Use job-related requirements instead.`,
      });
    }
  }
  return issues;
}

/** Attribute keys that must never be used for matching. */
export const FORBIDDEN_ATTRIBUTE_FRAGMENTS = ["age", "gender", "sex", "race", "ethnic", "religion", "orientation", "disability", "marital", "nationality", "photo", "appearance", "pregnan", "birth"];

export function isForbiddenAttribute(key: string): boolean {
  const k = key.toLowerCase();
  return FORBIDDEN_ATTRIBUTE_FRAGMENTS.some((f) => k.includes(f));
}
