/**
 * Vapi Function tool types — Phase 2 (voice-to-project recovery).
 *
 * Contract reference: https://docs.vapi.ai/tools/custom-tools
 * A `tool-calls` delivery must be answered with HTTP 200 and one entry per
 * `toolCallId`, each carrying a flat string `result` (success) or `error`
 * (failure) — never both, never an object.
 */

/** Availability states from the brief §14 recommendation framework. */
export type AvailabilityState =
  | "operational"
  | "requires-configuration"
  | "requires-human"
  | "requires-external-subscription"
  | "custom-development"
  | "unsupported-restricted";

/** Visitor intent classes from brief §4. */
export type VisitorRequestType =
  | "personal"
  | "business"
  | "professional"
  | "startup"
  | "software-project"
  | "general";

export interface AutomationCategory {
  id: string; // "A" .. "J"
  key: string;
  name: string;
  description: string;
}

export interface AutomationOpportunity {
  id: string;
  title: string;
  /** Problem this automation solves (brief §14.1). */
  problem: string;
  /** How the automation would work, in plain language (brief §14.2). */
  howItWorks: string;
  /** Systems it may integrate with (brief §14.3). */
  integrations: string[];
  /** What customer input is required (brief §14.4). */
  customerInput: string[];
  /** Availability now vs custom implementation (brief §14.5). */
  availability: AvailabilityState;
  availabilityNote: string;
  /** Category ids (A–J) this opportunity belongs to. */
  categories: string[];
  /** Industry keys (see INDUSTRY_ALIASES) or "general". */
  industries: string[];
  /** Profession keys (see PROFESSION_ALIASES) or "general". */
  professions: string[];
  /** Ranking keywords matched against challenges/goals/current systems. */
  keywords: string[];
  /** Which visitor intents this suits; defaults applied when omitted. */
  requestTypes?: VisitorRequestType[];
  /** Link into the existing CAPABILITY_REGISTRY where one exists. */
  capabilityId?: string;
}

/** One ranked recommendation returned by the discover_automation tool. */
export interface AutomationRecommendation {
  id: string;
  title: string;
  problem: string;
  howItWorks: string;
  integrations: string[];
  customerInput: string[];
  availability: AvailabilityState;
  availabilityNote: string;
  nextStep: string;
  categories: string[];
  whyRecommended: string[];
}

export interface DiscoveryInput {
  requestType?: VisitorRequestType;
  profession?: string;
  industry?: string;
  businessModel?: string;
  teamSize?: string;
  challenges?: string[];
  currentSystems?: string[];
  goals?: string[];
}

export interface DiscoveryResult {
  requestType: VisitorRequestType;
  normalizedIndustry: string | null;
  normalizedProfession: string | null;
  recommendations: AutomationRecommendation[];
  /** What the consultant still needs to ask (brief §6 missing info). */
  missingDiscovery: string[];
  disclaimer: string;
}

/** A single Function tool bound to a server-side executor. */
export interface VapiToolDefinition {
  name: string;
  description: string;
  /** OpenAI-style JSON Schema shown to the model (Vapi `function.parameters`). */
  parameters: Record<string, unknown>;
  /** Server-side validator — authoritative; the JSON Schema is advisory. */
  validate: (args: unknown) => { ok: true; value: Record<string, unknown> } | { ok: false; reason: string };
  execute: (args: Record<string, unknown>) => Promise<string> | string;
  /** Phase 2 tools are read-only discovery; keep it that way. */
  readOnly: true;
}

/** Result of executing one tool call before it is wrapped for Vapi. */
export interface ToolExecutionOutcome {
  toolCallId: string;
  name: string;
  ok: boolean;
  kind: "ok" | "unknown_tool" | "validation_error" | "timeout" | "error";
  /** Flat string — becomes `result` (ok) or `error` (failure). */
  value: string;
}
