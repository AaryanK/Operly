/**
 * Local-only business setup proposal. This is a deterministic starter preview,
 * not an agent result, a connection grant, a CRM record, or a workspace write.
 * A draft survives the account handoff only in this browser tab.
 */
export const BUSINESS_DRAFT_KEY = "operly:business-setup-v1";
const DRAFT_LIFETIME = 30 * 60 * 1000;
export const INDUSTRIES = [
  ["appointments", "Appointments & services"],
  ["retail", "Retail & food"],
  ["professional", "Professional services"],
  ["other", "Other business"],
] as const;
export const TOOLS = ["Google Workspace", "Microsoft 365", "Booking software", "POS or accounting", "CRM / customer list", "Other tools"] as const;
export const OUTCOMES = [
  ["appointments", "Organize appointment changes"],
  ["sales", "Review daily sales"],
  ["leads", "Prepare customer follow-ups"],
  ["website", "Plan a business website"],
] as const;
export type Industry = typeof INDUSTRIES[number][0];
export type Outcome = typeof OUTCOMES[number][0];
export type BusinessTool = typeof TOOLS[number];
export type BusinessDraft = { name: string; industry: Industry; website: string; tools: BusinessTool[]; outcome: Outcome };
type StoredDraft = BusinessDraft & { savedAt: number };
type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function suggestedOutcome(industry: Industry): Outcome {
  return industry === "appointments" ? "appointments" : industry === "retail" ? "sales" : industry === "professional" ? "leads" : "website";
}

/** Explicitly synthetic rows. No names, amounts or appointments are queried. */
export function starterPreview(outcome: Outcome) {
  switch (outcome) {
    case "appointments": return {
      title: "Organize appointment changes",
      detail: "Review a booking change, find a free slot, then approve a draft reply.",
      headings: ["Example request", "Proposed next step"],
      rows: [["Move a 3:30 booking", "Offer 5:30 if free"], ["Running 20 minutes late", "Review the delay before notifying anyone"]],
      firstPrompt: "Help me organize appointment changes. Use only booking information I share or authorize, suggest available options and prepare draft replies for my review. Do not send or change bookings without my approval.",
      connection: "An existing booking calendar, only if you choose to connect it.",
    };
    case "sales": return {
      title: "Review daily sales",
      detail: "Turn a daily sales export into a simple report, flagging missing or unusual entries.",
      headings: ["Example item", "Sample amount"],
      rows: [["Morning sales", "$240"], ["Afternoon sales", "$180"], ["Example total", "$420"]],
      firstPrompt: "Help me review daily sales. Ask for a sales export or an available authorized source, calculate totals, and flag missing or unusual entries. Do not modify any records.",
      connection: "Your existing POS, spreadsheet or a file you choose to provide.",
    };
    case "leads": return {
      title: "Prepare customer follow-ups",
      detail: "Find messages that may need attention and review drafts before sending.",
      headings: ["Example customer", "Proposed next step"],
      rows: [["Customer A", "Draft a quotation reminder"], ["Customer B", "Review an unanswered enquiry"]],
      firstPrompt: "Help me prepare customer follow-ups. Use customer information I share or authorize, organize outstanding enquiries and prepare draft messages. Do not send anything without my approval.",
      connection: "Your existing inbox or customer list, only when authorized.",
    };
    case "website": return {
      title: "Plan a business website",
      detail: "Review a draft outline before deciding what to build or publish.",
      headings: ["Example section", "Proposed content"],
      rows: [["Home", "Business introduction"], ["Services", "Clear offering and pricing"], ["Contact", "Contact details you approve"]],
      firstPrompt: "Help me plan a business website. Ask what my business offers, draft an outline and identify information still needed. Do not publish a site or modify the existing website without my approval.",
      connection: "No external connection is required to begin planning.",
    };
  }
}

function validateDraft(value: unknown): BusinessDraft | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<BusinessDraft>;
  if (typeof v.name !== "string" || v.name.length > 200 || !v.name.trim() ||
      typeof v.website !== "string" || v.website.length > 300 ||
      !INDUSTRIES.some(([key]) => key === v.industry) ||
      !OUTCOMES.some(([key]) => key === v.outcome) ||
      !Array.isArray(v.tools) || v.tools.length > TOOLS.length ||
      !v.tools.every(tool => TOOLS.includes(tool)) || new Set(v.tools).size !== v.tools.length) return null;
  return { name: v.name.trim(), industry: v.industry!, website: v.website.trim(), tools: [...v.tools], outcome: v.outcome! };
}

function browserStorage(): DraftStorage | null {
  try { return window.sessionStorage; } catch { return null; }
}
export function saveBusinessDraft(draft: BusinessDraft, storage = browserStorage(), now = Date.now()): boolean {
  const valid = validateDraft(draft);
  if (!storage || !valid) return false;
  try { storage.setItem(BUSINESS_DRAFT_KEY, JSON.stringify({ ...valid, savedAt: now })); return true; }
  catch { return false; }
}
export function readBusinessDraft(storage = browserStorage(), now = Date.now()): BusinessDraft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(BUSINESS_DRAFT_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as StoredDraft;
    const draft = validateDraft(stored);
    if (draft && typeof stored.savedAt === "number" && stored.savedAt <= now && now - stored.savedAt <= DRAFT_LIFETIME) return draft;
    storage.removeItem(BUSINESS_DRAFT_KEY);
  } catch { try { storage.removeItem(BUSINESS_DRAFT_KEY); } catch { /* blocked browser storage */ } }
  return null;
}
export function clearBusinessDraft(storage = browserStorage()): void {
  try { storage?.removeItem(BUSINESS_DRAFT_KEY); } catch { /* storage disabled */ }
}
