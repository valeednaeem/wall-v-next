/**
 * Automation discovery engine — Phase 2 (voice-to-project recovery).
 *
 * Pure, deterministic ranking used by the `discover_automation` Vapi Function
 * tool. Takes what the visitor said (profession, industry, challenges, goals,
 * current systems, intent) and returns a small set of relevant opportunities
 * with the brief §14 communication fields — never an indiscriminate list.
 */
import {
  AUTOMATION_CATEGORIES,
  AUTOMATION_OPPORTUNITIES,
  AVAILABILITY_NEXT_STEP,
  normalizeIndustry,
  normalizeProfession,
} from "./automation-catalog";
import type {
  AutomationOpportunity,
  AutomationRecommendation,
  DiscoveryInput,
  DiscoveryResult,
  VisitorRequestType,
} from "./types";

const MAX_RECOMMENDATIONS = 5;

const VALID_REQUEST_TYPES: VisitorRequestType[] = [
  "personal", "business", "professional", "startup", "software-project", "general",
];

export function coerceRequestType(raw?: string): VisitorRequestType {
  const value = raw?.trim().toLowerCase();
  if (value && (VALID_REQUEST_TYPES as string[]).includes(value)) {
    return value as VisitorRequestType;
  }
  return "general";
}

function normalizeText(values: unknown[]): string {
  return values
    .flat()
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.toLowerCase())
    .join(" · ");
}

function intentAllows(opportunity: AutomationOpportunity, requestType: VisitorRequestType): boolean {
  const allowed = opportunity.requestTypes ?? ["business", "professional", "startup", "software-project", "general"];
  return allowed.includes(requestType);
}

interface ScoredOpportunity {
  opportunity: AutomationOpportunity;
  score: number;
  reasons: string[];
}

function scoreOpportunity(
  opportunity: AutomationOpportunity,
  input: DiscoveryInput,
  requestType: VisitorRequestType,
  industry: string | null,
  profession: string | null
): ScoredOpportunity {
  let score = 0;
  const reasons: string[] = [];

  // Industry / profession fit — the core of dynamic discovery (brief §5).
  if (industry) {
    if (opportunity.industries.includes(industry)) {
      score += 5;
      reasons.push(`relevant to the ${industry.replace(/-/g, " ")} industry`);
    } else if (opportunity.industries.includes("general")) {
      score += 1;
    }
  }
  if (profession) {
    if (opportunity.professions.includes(profession)) {
      score += 5;
      reasons.push(`common for ${profession.replace(/-/g, " ")} work`);
    } else if (opportunity.professions.includes("general")) {
      score += 1;
    }
  }

  // Keyword match against what the visitor actually said.
  const said = normalizeText([input.challenges, input.goals, input.currentSystems]);
  if (said) {
    for (const keyword of opportunity.keywords) {
      if (said.includes(keyword.toLowerCase())) {
        score += 3;
        reasons.push(`matches: "${keyword}"`);
        break; // one keyword hit is enough; avoid keyword stuffing the score
      }
    }
  }

  // Intent fit.
  if ((opportunity.requestTypes ?? []).includes(requestType)) {
    score += 2;
    if (requestType !== "general") reasons.push(`fits a ${requestType.replace(/-/g, " ")} request`);
  }

  // Business model / team size hints.
  const business = input.businessModel?.toLowerCase() || "";
  if (business && opportunity.problem.toLowerCase().includes(business.split(" ")[0])) {
    score += 1;
  }

  // Small tiebreak: ready-to-demo options surface first among equals.
  if (opportunity.availability === "operational") score += 1;

  return { opportunity, score, reasons };
}

function toRecommendation(scored: ScoredOpportunity): AutomationRecommendation {
  const { opportunity, reasons } = scored;
  return {
    id: opportunity.id,
    title: opportunity.title,
    problem: opportunity.problem,
    howItWorks: opportunity.howItWorks,
    integrations: opportunity.integrations,
    customerInput: opportunity.customerInput,
    availability: opportunity.availability,
    availabilityNote: opportunity.availabilityNote,
    nextStep: AVAILABILITY_NEXT_STEP[opportunity.availability],
    categories: opportunity.categories,
    whyRecommended: reasons.length > 0 ? reasons : ["generally applicable to the request"],
  };
}

function collectMissingDiscovery(input: DiscoveryInput, requestType: VisitorRequestType): string[] {
  const missing: string[] = [];
  const businessLike = requestType !== "personal";
  if (!input.industry?.trim() && businessLike) missing.push("industry");
  if (!input.profession?.trim() && businessLike) missing.push("profession");
  if (!input.challenges?.length) missing.push("biggest operational problem");
  if (!input.goals?.length) missing.push("desired outcome");
  if (!input.currentSystems?.length) missing.push("systems currently in use");
  return missing;
}

/**
 * Rank automation opportunities for a visitor. Personal requests never receive
 * business-only recommendations, and the result always says what discovery is
 * still missing so the consultant can ask the next natural question.
 */
export function discoverAutomation(input: DiscoveryInput): DiscoveryResult {
  const requestType = coerceRequestType(String(input.requestType ?? ""));
  const normalizedIndustry = normalizeIndustry(input.industry);
  const normalizedProfession = normalizeProfession(input.profession);

  const candidates = AUTOMATION_OPPORTUNITIES.filter((o) => intentAllows(o, requestType));

  const scored = candidates
    .map((o) => scoreOpportunity(o, input, requestType, normalizedIndustry, normalizedProfession))
    .filter((s) => s.score >= 4) // below this it is noise, not a recommendation
    .sort((a, b) => b.score - a.score || a.opportunity.id.localeCompare(b.opportunity.id));

  const recommendations = scored.slice(0, MAX_RECOMMENDATIONS).map(toRecommendation);

  // Degenerate case: no signal at all — offer a small, honest starter set so
  // the conversation can continue instead of returning nothing.
  if (recommendations.length === 0) {
    const fallback = AUTOMATION_OPPORTUNITIES.filter(
      (o) => intentAllows(o, requestType) && o.availability === "operational"
    ).slice(0, 3);
    for (const opportunity of fallback) {
      recommendations.push(
        toRecommendation({ opportunity, score: 0, reasons: ["a common starting point — ask what takes most of their time"] })
      );
    }
  }

  return {
    requestType,
    normalizedIndustry,
    normalizedProfession,
    recommendations,
    missingDiscovery: collectMissingDiscovery(input, requestType),
    disclaimer:
      "Recommendations are discovery guidance, not a commitment. Availability is stated per item; " +
      "regulated professional decisions are out of scope.",
  };
}

export function listCategories(requestType?: string): {
  categories: { id: string; name: string; description: string }[];
  requestType: VisitorRequestType;
} {
  const coerced = coerceRequestType(requestType);
  return {
    categories: AUTOMATION_CATEGORIES.map(({ id, name, description }) => ({ id, name, description })),
    requestType: coerced,
  };
}

/** Look up one capability by id or fuzzy title (for get_capability_status). */
export function findOpportunity(reference: string): AutomationOpportunity | null {
  const needle = reference.trim().toLowerCase();
  if (!needle) return null;
  return (
    AUTOMATION_OPPORTUNITIES.find((o) => o.id === needle) ||
    AUTOMATION_OPPORTUNITIES.find((o) => o.title.toLowerCase() === needle) ||
    AUTOMATION_OPPORTUNITIES.find(
      (o) => o.id.includes(needle) || o.title.toLowerCase().includes(needle)
    ) ||
    null
  );
}
