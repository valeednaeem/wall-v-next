/**
 * Central server-side Vapi Function tool registry — Phase 2 (voice-to-project
 * recovery).
 *
 * Rules (brief §11 + approval):
 * - Every tool is READ-ONLY discovery in Phase 2. No accounts, demos,
 *   invoices, quotations, payments, or projects are created here.
 * - The JSON Schema (`parameters`) is what the model sees in Vapi; the Zod
 *   `validate` is authoritative server-side. Both are kept in sync by tests.
 * - No tool accepts a user id, account id, project id, email ownership, or
 *   any other identity claim — identity arrives with Phase 3.
 * - Results never contain internal database ids, secrets, or env values.
 */
import { z } from "zod";
import { discoverAutomation, findOpportunity, listCategories } from "./discovery";
import { AVAILABILITY_EXPLANATION, AVAILABILITY_NEXT_STEP } from "./automation-catalog";
import type { VapiToolDefinition } from "./types";

const MAX_LIST = 10;
const MAX_CHARS = 300;

const shortString = z.string().trim().min(1).max(MAX_CHARS);
const shortList = z.array(z.string().trim().min(1).max(MAX_CHARS)).max(MAX_LIST);

const discoverSchema = z
  .object({
    requestType: z
      .enum(["personal", "business", "professional", "startup", "software-project", "general"])
      .optional(),
    profession: z.string().trim().max(MAX_CHARS).optional(),
    industry: z.string().trim().max(MAX_CHARS).optional(),
    businessModel: z.string().trim().max(MAX_CHARS).optional(),
    teamSize: z.string().trim().max(MAX_CHARS).optional(),
    challenges: shortList.optional(),
    currentSystems: shortList.optional(),
    goals: shortList.optional(),
  })
  .strict();

const categoriesSchema = z
  .object({
    requestType: z
      .enum(["personal", "business", "professional", "startup", "software-project", "general"])
      .optional(),
  })
  .strict();

const statusSchema = z.object({ capability: shortString }).strict();

function wrapZod<T extends z.ZodType>(schema: T) {
  return (args: unknown): { ok: true; value: Record<string, unknown> } | { ok: false; reason: string } => {
    const parsed = schema.safeParse(args ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path?.join(".") || "arguments";
      const detail = issue ? `${path}: ${issue.message}` : "invalid arguments";
      return { ok: false, reason: `Invalid arguments — ${detail}`.slice(0, 300) };
    }
    return { ok: true, value: parsed.data as Record<string, unknown> };
  };
}

/** JSON Schema shown to the model in Vapi (`function.parameters`). */
const discoverParameters = {
  type: "object",
  properties: {
    requestType: {
      type: "string",
      enum: ["personal", "business", "professional", "startup", "software-project", "general"],
      description: "What the visitor is looking for. personal=individual need, business=running a business, professional=their profession/industry work, startup=new venture, software-project=building software, general=just asking about Wall-V.",
    },
    profession: { type: "string", description: "The visitor's profession or job role, in their own words (e.g. 'dentist', 'real estate agent', 'recruiter'). Omit for personal/general requests." },
    industry: { type: "string", description: "The industry the visitor works in, in their own words (e.g. 'healthcare', 'restaurants', 'e-commerce'). Omit if not discussed." },
    businessModel: { type: "string", description: "What the business sells or does, briefly." },
    teamSize: { type: "string", description: "Team or employee size if mentioned." },
    challenges: { type: "array", items: { type: "string", maxLength: 300 }, maxItems: 10, description: "Operational problems or repetitive tasks the visitor described." },
    currentSystems: { type: "array", items: { type: "string", maxLength: 300 }, maxItems: 10, description: "Software or methods the visitor currently uses." },
    goals: { type: "array", items: { type: "string", maxLength: 300 }, maxItems: 10, description: "What the visitor wants to achieve." },
  },
  additionalProperties: false,
} as const;

const categoriesParameters = {
  type: "object",
  properties: {
    requestType: {
      type: "string",
      enum: ["personal", "business", "professional", "startup", "software-project", "general"],
      description: "Optional visitor intent, used to tailor the overview.",
    },
  },
  additionalProperties: false,
} as const;

const statusParameters = {
  type: "object",
  properties: {
    capability: { type: "string", description: "Capability id or title from a previous discovery result (e.g. 'ai-voice-agent', 'appointment-booking')." },
  },
  required: ["capability"],
  additionalProperties: false,
} as const;

export const VAPI_TOOLS: Record<string, VapiToolDefinition> = {
  list_automation_categories: {
    name: "list_automation_categories",
    description:
      "Lists the automation categories Wall-V can discuss (customer communication, sales/CRM, marketing, operations, HR, education, e-commerce, AI systems, websites/software, industry-specific). Call once early to orient yourself; do not read the whole list to the customer.",
    parameters: categoriesParameters,
    validate: wrapZod(categoriesSchema),
    readOnly: true,
    execute: (args) => JSON.stringify(listCategories(args.requestType as string | undefined)),
  },
  discover_automation: {
    name: "discover_automation",
    description:
      "Ranks the automation opportunities most relevant to this visitor's profession, industry, problems, and goals. Returns a short list (never a catalogue) with what each solves, how it works, integrations, required input, availability, and the next step — plus what discovery information is still missing. Call after learning the visitor's context, and again if their context changes.",
    parameters: discoverParameters,
    validate: wrapZod(discoverSchema),
    readOnly: true,
    execute: (args) => JSON.stringify(discoverAutomation(args as never)),
  },
  get_capability_status: {
    name: "get_capability_status",
    description:
      "Checks whether a specific capability is available now, needs configuration, needs a human team, needs an external subscription, is a custom build, or is unsupported/restricted. Use before promising anything about a capability the customer asked about.",
    parameters: statusParameters,
    validate: wrapZod(statusSchema),
    readOnly: true,
    execute: (args) => {
      const reference = String(args.capability ?? "");
      const opportunity = findOpportunity(reference);
      if (!opportunity) {
        return JSON.stringify({
          found: false,
          message: "No capability matches that reference. Call list_automation_categories or discover_automation and use an id from those results.",
        });
      }
      return JSON.stringify({
        found: true,
        id: opportunity.id,
        title: opportunity.title,
        availability: opportunity.availability,
        explanation: AVAILABILITY_EXPLANATION[opportunity.availability],
        availabilityNote: opportunity.availabilityNote,
        nextStep: AVAILABILITY_NEXT_STEP[opportunity.availability],
        customerInput: opportunity.customerInput,
      });
    },
  },
};

/** Read-only allowlist used by tests to enforce the Phase 2 freeze. */
export const READ_ONLY_TOOL_NAMES = Object.keys(VAPI_TOOLS);

export function getVapiTool(name: string): VapiToolDefinition | undefined {
  return Object.prototype.hasOwnProperty.call(VAPI_TOOLS, name) ? VAPI_TOOLS[name] : undefined;
}
