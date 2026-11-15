/**
 * Discovery engine tests — Phase 2 automation discovery (brief §5, §14).
 *
 * Guards: categories A–J, profession/industry-specific ranking, personal
 * intent never receiving business-only opportunities, business/startup/
 * software-project conversation paths, challenge→opportunity ranking,
 * missing-discovery prompts, availability honesty (incl. restricted
 * refusals), normalization, and no internal data in any output.
 */
import {
  AUTOMATION_CATEGORIES,
  AUTOMATION_OPPORTUNITIES,
  AVAILABILITY_EXPLANATION,
  AVAILABILITY_NEXT_STEP,
} from "@/lib/vapi-tools/automation-catalog";
import {
  coerceRequestType,
  discoverAutomation,
  findOpportunity,
  listCategories,
} from "@/lib/vapi-tools/discovery";
import type { AvailabilityState, DiscoveryInput } from "@/lib/vapi-tools/types";

// ─── Categories A–J ─────────────────────────────────────────────────────────

describe("automation categories", () => {
  it("defines all ten categories A–J with unique ids", () => {
    expect(AUTOMATION_CATEGORIES).toHaveLength(10);
    const ids = AUTOMATION_CATEGORIES.map((c) => c.id);
    expect(ids).toEqual(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]);
    expect(new Set(ids).size).toBe(10);
    for (const category of AUTOMATION_CATEGORIES) {
      expect(category.name.length).toBeGreaterThan(0);
      expect(category.description.length).toBeGreaterThan(0);
    }
  });

  it("covers the brief's service areas across categories", () => {
    const blob = AUTOMATION_CATEGORIES.map((c) => `${c.name} ${c.description}`).join(" ").toLowerCase();
    for (const keyword of [
      "customer", "voice", "sales", "crm", "marketing", "lead", "hr", "recruitment",
      "education", "e-commerce", "finance", "document", "internal", "report",
      "knowledge", "website", "software",
    ]) {
      expect(blob).toContain(keyword);
    }
  });

  it("listCategories returns all categories and coerces requestType", () => {
    const listed = listCategories("startup");
    expect(listed.categories).toHaveLength(10);
    expect(listed.requestType).toBe("startup");
    expect(listCategories("nonsense").requestType).toBe("general");
    expect(listCategories(undefined).requestType).toBe("general");
  });
});

// ─── Catalog integrity ──────────────────────────────────────────────────────

describe("catalog integrity", () => {
  it("every opportunity has grounded availability with explanation and next step", () => {
    const validStates: AvailabilityState[] = [
      "operational", "requires-configuration", "requires-human",
      "requires-external-subscription", "custom-development", "unsupported-restricted",
    ];
    expect(AUTOMATION_OPPORTUNITIES.length).toBeGreaterThanOrEqual(40);
    for (const opportunity of AUTOMATION_OPPORTUNITIES) {
      expect(validStates).toContain(opportunity.availability);
      expect(AVAILABILITY_EXPLANATION[opportunity.availability]).toBeTruthy();
      expect(AVAILABILITY_NEXT_STEP[opportunity.availability]).toBeTruthy();
      expect(opportunity.problem.length).toBeGreaterThan(0);
      expect(opportunity.howItWorks.length).toBeGreaterThan(0);
      expect(opportunity.categories.length).toBeGreaterThan(0);
      expect(opportunity.keywords.length).toBeGreaterThan(0);
      // Categories referenced must exist in A–J.
      for (const categoryId of opportunity.categories) {
        expect(AUTOMATION_CATEGORIES.map((c) => c.id)).toContain(categoryId);
      }
      // Availability honesty: only operational items may claim to be live now.
      if (opportunity.availability === "operational") {
        expect(opportunity.availabilityNote.toLowerCase()).toMatch(/live|exist|operational|pattern/i);
      }
    }
  });

  it("covers all six availability states including the honest refusal", () => {
    const states = new Set(AUTOMATION_OPPORTUNITIES.map((o) => o.availability));
    expect(states).toEqual(
      new Set([
        "operational", "requires-configuration", "requires-human",
        "requires-external-subscription", "custom-development", "unsupported-restricted",
      ])
    );
  });
});

// ─── Profession / industry-specific discovery ───────────────────────────────

describe("profession-specific discovery", () => {
  it("surfaces real-estate opportunities for a realtor", () => {
    const result = discoverAutomation({
      requestType: "professional",
      profession: "realtor",
      industry: "Real Estate",
      challenges: ["property inquiries at all hours", "viewing scheduling is manual"],
      goals: ["qualify buyers automatically"],
    });
    expect(result.normalizedProfession).toBe("realtor");
    expect(result.normalizedIndustry).toBe("real-estate");
    const ids = result.recommendations.map((r) => r.id);
    expect(ids).toContain("realestate-lead-qualification");
    expect(result.recommendations.length).toBeGreaterThan(0);
    expect(result.recommendations.length).toBeLessThanOrEqual(5);
  });

  it("surfaces healthcare opportunities for a doctor", () => {
    const result = discoverAutomation({
      requestType: "professional",
      profession: "doctor",
      industry: "healthcare",
      challenges: ["appointment calls overwhelm the front desk"],
      goals: ["reduce admin workload"],
    });
    const ids = result.recommendations.map((r) => r.id);
    expect(ids).toContain("healthcare-admin-automation");
    const hit = result.recommendations.find((r) => r.id === "healthcare-admin-automation");
    expect(hit?.whyRecommended.join(" ")).toMatch(/healthcare|doctor/);
    // Non-clinical honesty note preserved.
    expect(hit?.availabilityNote.toLowerCase()).toMatch(/non-clinical|human oversight/);
  });

  it("surfaces recruitment opportunities for a recruiter", () => {
    const result = discoverAutomation({
      requestType: "professional",
      profession: "recruiter",
      industry: "recruitment",
      challenges: ["candidate intake is manual"],
      goals: ["engage candidates faster"],
    });
    const ids = result.recommendations.map((r) => r.id);
    expect(ids).toContain("recruitment-candidate-intake");
  });

  it("surfaces accounting opportunities for an accountant", () => {
    const result = discoverAutomation({
      requestType: "business",
      profession: "accountant",
      industry: "accounting",
      challenges: ["chasing client documents", "invoice clients late"],
      goals: ["automate payment reminders"],
    });
    const ids = result.recommendations.map((r) => r.id);
    expect(ids).toContain("accounting-document-invoicing");
  });

  it("surfaces restaurant opportunities for a restaurant owner", () => {
    const result = discoverAutomation({
      requestType: "business",
      profession: "restaurant owner",
      industry: "restaurants",
      challenges: ["the phone rings non-stop during service with reservations"],
      goals: ["automate bookings"],
    });
    const ids = result.recommendations.map((r) => r.id);
    expect(ids).toContain("restaurant-reservations-orders");
  });
});

// ─── Challenge-driven ranking ───────────────────────────────────────────────

describe("challenge-driven ranking", () => {
  it("ranks invoice workflows near the top for invoice-chasing challenges", () => {
    const result = discoverAutomation({
      requestType: "business",
      industry: "consulting",
      challenges: ["chasing unpaid invoices every week"],
      goals: ["get paid faster"],
    });
    const ids = result.recommendations.map((r) => r.id);
    expect(ids).toContain("invoice-workflows");
    expect(ids.indexOf("invoice-workflows")).toBeLessThan(3);
  });

  it("ranks cart recovery for abandoned-cart challenges", () => {
    const result = discoverAutomation({
      requestType: "business",
      industry: "e-commerce",
      challenges: ["shoppers abandon their carts and never come back"],
      goals: ["recover lost sales"],
    });
    const ids = result.recommendations.map((r) => r.id);
    expect(ids).toContain("cart-recovery");
    expect(ids.indexOf("cart-recovery")).toBeLessThan(3);
  });

  it("returns at most five recommendations", () => {
    const result = discoverAutomation({
      requestType: "business",
      industry: "ecommerce",
      profession: "ecommerce manager",
      challenges: ["orders", "inventory", "support tickets", "reporting", "follow up"],
      goals: ["automate everything"],
      currentSystems: ["shopify", "crm", "helpdesk"],
    });
    expect(result.recommendations.length).toBeLessThanOrEqual(5);
    expect(result.recommendations.length).toBeGreaterThan(0);
  });
});

// ─── Intent paths (brief §4) ────────────────────────────────────────────────

describe("conversation intent paths", () => {
  it("personal intent never receives business-only opportunities", () => {
    const result = discoverAutomation({
      requestType: "personal",
      challenges: ["I need a personal website"],
      goals: ["put my portfolio online"],
    });
    expect(result.requestType).toBe("personal");
    expect(result.recommendations.length).toBeGreaterThan(0);
    // Every recommendation must explicitly allow the personal intent.
    for (const recommendation of result.recommendations) {
      const opportunity = AUTOMATION_OPPORTUNITIES.find((o) => o.id === recommendation.id);
      expect(opportunity?.requestTypes ?? []).toContain("personal");
    }
    // Business-only fixtures must never appear.
    const ids = result.recommendations.map((r) => r.id);
    expect(ids).not.toContain("crm-automation");
    expect(ids).not.toContain("invoice-workflows");
  });

  it("personal intent does not demand industry/profession discovery", () => {
    const result = discoverAutomation({ requestType: "personal", goals: ["a portfolio site"] });
    expect(result.missingDiscovery).not.toContain("industry");
    expect(result.missingDiscovery).not.toContain("profession");
  });

  it("business path asks for profession and industry when missing", () => {
    const result = discoverAutomation({ requestType: "business", challenges: ["too much manual work"] });
    expect(result.missingDiscovery).toContain("industry");
    expect(result.missingDiscovery).toContain("profession");
    expect(result.missingDiscovery).toContain("desired outcome");
    expect(result.missingDiscovery).toContain("systems currently in use");
    // The challenge was given, so it is NOT an open question.
    expect(result.missingDiscovery).not.toContain("biggest operational problem");
  });

  it("startup path returns startup-appropriate recommendations", () => {
    const result = discoverAutomation({
      requestType: "startup",
      industry: "saas",
      challenges: ["we need to build an mvp quickly"],
      goals: ["launch our saas product"],
    });
    expect(result.requestType).toBe("startup");
    const ids = result.recommendations.map((r) => r.id);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const opportunity = AUTOMATION_OPPORTUNITIES.find((o) => o.id === id);
      expect(opportunity?.requestTypes ?? []).toContain("startup");
    }
  });

  it("software-project path surfaces buildable software capabilities", () => {
    const result = discoverAutomation({
      requestType: "software-project",
      challenges: ["we need a customer portal for our clients"],
      goals: ["custom software"],
      currentSystems: ["spreadsheets"],
    });
    expect(result.requestType).toBe("software-project");
    const ids = result.recommendations.map((r) => r.id);
    expect(ids.length).toBeGreaterThan(0);
    // Portal / web-app style capabilities are software-project appropriate.
    const opportunityIds = AUTOMATION_OPPORTUNITIES.filter(
      (o) => (o.requestTypes ?? []).includes("software-project")
    ).map((o) => o.id);
    for (const id of ids) expect(opportunityIds).toContain(id);
  });

  it("coerceRequestType maps valid values and defaults everything else", () => {
    expect(coerceRequestType("personal")).toBe("personal");
    expect(coerceRequestType("Business")).toBe("business");
    expect(coerceRequestType("professional")).toBe("professional");
    expect(coerceRequestType("startup")).toBe("startup");
    expect(coerceRequestType("software-project")).toBe("software-project");
    expect(coerceRequestType("")).toBe("general");
    expect(coerceRequestType(undefined)).toBe("general");
    expect(coerceRequestType("attacker-controlled")).toBe("general");
  });
});

// ─── Missing discovery (brief §6) ───────────────────────────────────────────

describe("missingDiscovery", () => {
  it("lists every open question for a bare business request", () => {
    const result = discoverAutomation({ requestType: "business" });
    expect(result.missingDiscovery).toEqual([
      "industry",
      "profession",
      "biggest operational problem",
      "desired outcome",
      "systems currently in use",
    ]);
  });

  it("is empty when full discovery context is provided", () => {
    const result = discoverAutomation({
      requestType: "business",
      industry: "healthcare",
      profession: "dentist",
      challenges: ["appointment calls"],
      goals: ["fewer missed bookings"],
      currentSystems: ["paper diary"],
    });
    expect(result.missingDiscovery).toEqual([]);
    expect(result.recommendations.length).toBeGreaterThan(0);
  });
});

// ─── Capability status lookup ───────────────────────────────────────────────

describe("findOpportunity (get_capability_status backing)", () => {
  it("finds by exact id, exact title, and fuzzy substring", () => {
    expect(findOpportunity("ai-voice-agent")?.id).toBe("ai-voice-agent");
    expect(findOpportunity("AI Voice Agent")?.id).toBe("ai-voice-agent");
    expect(findOpportunity("voice")?.id).toBe("ai-voice-agent");
  });

  it("returns null for unknown or empty references", () => {
    expect(findOpportunity("totally-unknown-capability")).toBeNull();
    expect(findOpportunity("")).toBeNull();
    expect(findOpportunity("   ")).toBeNull();
  });

  it("exposes the restricted capability so the agent can decline honestly", () => {
    const restricted = findOpportunity("regulated-decisions");
    expect(restricted?.availability).toBe("unsupported-restricted");
  });
});

// ─── Regulated decisions (honest refusal) ──────────────────────────────────

describe("regulated professional decisions", () => {
  it("is discoverable and marked unsupported-restricted", () => {
    const result = discoverAutomation({
      requestType: "personal",
      goals: ["I need a medical diagnosis from AI"],
      challenges: ["diagnosis"],
    });
    const hit = result.recommendations.find((r) => r.id === "regulated-decisions");
    // May or may not rank into the top 5 depending on score, but the
    // capability must exist with the restricted state and be findable.
    expect(findOpportunity("regulated-decisions")?.availability).toBe("unsupported-restricted");
    if (hit) {
      expect(hit.availability).toBe("unsupported-restricted");
      expect(hit.nextStep).toMatch(/not offered/i);
    }
  });
});

// ─── Output hygiene ─────────────────────────────────────────────────────────

describe("output hygiene", () => {
  it("never contains internal database identifiers or driver internals", () => {
    const inputs: DiscoveryInput[] = [
      { requestType: "business", industry: "healthcare", profession: "doctor", challenges: ["appointments"] },
      { requestType: "personal", goals: ["a website"] },
      { requestType: "startup", industry: "saas", challenges: ["mvp"] },
      { requestType: "general" },
    ];
    for (const input of inputs) {
      const serialized = JSON.stringify(discoverAutomation(input));
      expect(serialized).not.toMatch(/"_id"/);
      expect(serialized).not.toContain("ObjectId");
      expect(serialized).not.toContain("mongodb");
      expect(serialized).not.toContain("process.env");
      expect(serialized).not.toMatch(/mongoose/i);
    }
  });

  it("every recommendation carries the brief §14 communication fields", () => {
    const result = discoverAutomation({
      requestType: "business",
      industry: "restaurants",
      profession: "restaurant owner",
      challenges: ["reservations"],
      goals: ["automate bookings"],
    });
    for (const recommendation of result.recommendations) {
      expect(recommendation.problem.length).toBeGreaterThan(0);
      expect(recommendation.howItWorks.length).toBeGreaterThan(0);
      expect(Array.isArray(recommendation.integrations)).toBe(true);
      expect(Array.isArray(recommendation.customerInput)).toBe(true);
      expect(recommendation.availabilityNote.length).toBeGreaterThan(0);
      expect(recommendation.nextStep.length).toBeGreaterThan(0);
      expect(recommendation.whyRecommended.length).toBeGreaterThan(0);
      expect(Array.isArray(recommendation.categories)).toBe(true);
    }
    expect(result.disclaimer).toMatch(/not a commitment/i);
  });
});
