import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { BUSINESS_DRAFT_KEY, INDUSTRIES, OUTCOMES, TOOLS, starterPreview, suggestedOutcome, saveBusinessDraft, readBusinessDraft, clearBusinessDraft } from "../src/public/businessSetup.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const get = path => readFile(resolve(root, path), "utf8");
const now = 100_000_000;
const memory = new Map();
const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: key => memory.delete(key) };
const draft = {name: "Example Shop", industry: "retail", outcome: "sales", website: "example.invalid", tools: [TOOLS[0]]};

// Proposal choices are deterministic, and proposals explicitly require review.
for (const [industry] of INDUSTRIES) {
  assert(OUTCOMES.some(([key]) => key === suggestedOutcome(industry)));
}
for (const [outcome] of OUTCOMES) {
  const result = starterPreview(outcome);
  assert(result.title && result.rows.length >= 2 && result.connection && result.firstPrompt);
  assert.match(result.firstPrompt,/Do not/);
}
assert.equal(starterPreview("sales").rows[2][1], "$420");

// Session-local draft only; roundtrip, expiration, invalid values and restricted fields.
assert.equal(saveBusinessDraft({...draft, secret: { fixture: true }}, storage, now), true);
assert.deepEqual(readBusinessDraft(storage, now + 1), draft);
assert.equal(JSON.parse(memory.get(BUSINESS_DRAFT_KEY)).secret, undefined);
assert.equal(readBusinessDraft(storage, now + 30 * 60 * 1000 + 1), null);
assert.equal(memory.size, 0);
assert.equal(saveBusinessDraft({...draft, name: "   "}, storage, now), false);
assert.equal(saveBusinessDraft({...draft, name: "x".repeat(201)}, storage, now), false);
assert.equal(saveBusinessDraft({...draft, tools: ["password"]}, storage, now), false);
assert.equal(saveBusinessDraft({...draft, tools: [TOOLS[0], TOOLS[0]]}, storage, now), false);
assert.equal(saveBusinessDraft({...draft, industry: "not-listed"}, storage, now), false);
assert.equal(saveBusinessDraft(draft, null, now), false);
assert.equal(readBusinessDraft(null, now), null);
memory.set(BUSINESS_DRAFT_KEY, "{");
assert.equal(readBusinessDraft(storage, now), null);
assert.equal(memory.size, 0);
assert.equal(saveBusinessDraft(draft, storage, now), true);
clearBusinessDraft(storage);
assert.equal(memory.size, 0);
assert.equal(saveBusinessDraft(draft, storage, now), true);
assert.equal(readBusinessDraft(storage, now - 1), null);

// Verify actual entrypoint and account handoff are wired without bypassing authority.
const [app, landing, auth, verify, shell, setup] = await Promise.all([
  get("src/app/App.tsx"), get("src/public/PublicApp.tsx"), get("src/auth/ProviderAuthPage.tsx"),
  get("src/minimal/MinimalApp.tsx"), get("src/workspace-lite/WorkspaceSafeApp.tsx"), get("src/public/BusinessSetup.tsx"),
]);
assert(app.includes('if (pathname === "/onboarding") return <BusinessSetup />;'));
assert(landing.includes('href="/onboarding">Get started'));
assert(landing.includes('href="/onboarding">Set up my business'));
assert(auth.includes("Create your Operly account") && !auth.includes("Create your Personal Operly"));
assert(auth.includes("if (next) { clearBusinessDraft(); go(next); return; }"), "Invite destination must take precedence over setup.");
assert(verify.includes('flow.intent === "business" || readBusinessDraft() ? "/onboarding"'));
assert(shell.includes('["/channels/@me", "/account"].includes(window.location.pathname) && readBusinessDraft()'));
assert(setup.includes("not a model response or a live result"));
assert(setup.includes("name: draft.name.trim()") && setup.includes('method: "POST"') && setup.includes('api<WorkspaceReceipt>("/auth/workspaces"'));
assert(setup.includes('account !== "signed-in"') && setup.includes("inFlight.current") && setup.includes("uncertain"));
assert(setup.includes("Workspace creation could not be confirmed"));
assert(setup.includes('workspacePath(created.id, "connections")'));
assert.equal((setup.match(/method: "POST"/g) || []).length, 1, "Only explicit workspace creation may write.");
assert(!setup.includes("localStorage"), "Setup draft must not persist beyond this tab.");
console.log("Business setup contracts passed: proposals, ephemeral draft, invite precedence, route, and mutation guard.");
