import { FormEvent, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api";
import { PersonalProfile, WorkspaceSummary } from "../app/types";
import { workspacePath } from "../app/routes";
import { OperlyMark } from "../ui/OperlyMark";
import {
  BusinessDraft, BusinessTool, Industry, Outcome, INDUSTRIES, OUTCOMES, TOOLS,
  clearBusinessDraft, readBusinessDraft, saveBusinessDraft, starterPreview, suggestedOutcome,
} from "./businessSetup";

type WorkspaceReceipt = { ok: boolean; workspace: WorkspaceSummary };
type AccountState = "checking" | "signed-out" | "signed-in" | "unavailable";

const EMPTY_DRAFT: BusinessDraft = { name: "", industry: "appointments", website: "", tools: [], outcome: "appointments" };

/** Business-first preview. The only write is an explicitly confirmed request
 * to the existing Operly account/workspace endpoint after real authentication.
 */
export function BusinessSetup() {
  const [initial] = useState(() => readBusinessDraft());
  const [draft, setDraft] = useState<BusinessDraft>(() => initial || EMPTY_DRAFT);
  const [preview, setPreview] = useState(Boolean(initial));
  const [account, setAccount] = useState<AccountState>("checking");
  const [created, setCreated] = useState<WorkspaceSummary | null>(null);
  const [status, setStatus] = useState("");
  const [accountError, setAccountError] = useState("");
  const [creating, setCreating] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const inFlight = useRef(false);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const ready = Boolean(draft.name.trim());
  const plan = starterPreview(draft.outcome);

  useEffect(() => {
    document.title = "Set up your business · OPERLY";
    let active = true;
    api<PersonalProfile>("/auth/me").then(() => {
      if (active) setAccount("signed-in");
    }).catch((error) => {
      if (active) setAccount(error instanceof ApiError && error.status === 401 ? "signed-out" : "unavailable");
    });
    return () => { active = false; };
  }, []);
  useEffect(() => { if (preview) previewHeading.current?.focus(); }, [preview]);

  function setIndustry(industry: Industry) {
    setDraft(current => ({ ...current, industry, outcome: suggestedOutcome(industry) }));
  }
  function toggleTool(tool: BusinessTool) {
    setDraft(current => ({ ...current, tools: current.tools.includes(tool) ? current.tools.filter(value => value !== tool) : [...current.tools, tool] }));
  }
  function showPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ready) { setPreview(true); setStatus(""); }
  }
  function continueAuth(path: "/signup" | "/login") {
    if (!ready || !preview) return;
    if (!saveBusinessDraft(draft)) {
      setAccountError("Your browser cannot keep this draft through sign-in. Copy the starter request below or open account creation separately, then return to business setup.");
      return;
    }
    window.location.assign(path);
  }
  function leave() {
    clearBusinessDraft();
    window.location.assign(account === "signed-in" ? "/account" : "/");
  }
  async function createWorkspace() {
    if (account !== "signed-in" || !ready || !preview || inFlight.current || uncertain || created) return;
    inFlight.current = true;
    setCreating(true);
    setAccountError("");
    try {
      // Reuse existing account-authorized, CSRF-protected workspace creation.
      // Only the business name is sent. Preview metadata never grants authority.
      const receipt = await api<WorkspaceReceipt>("/auth/workspaces", {
        method: "POST", body: JSON.stringify({ name: draft.name.trim() }),
      });
      if (receipt?.ok !== true || !receipt.workspace?.id || !receipt.workspace?.name) {
        throw new Error("Workspace creation receipt could not be verified.");
      }
      clearBusinessDraft();
      setCreated(receipt.workspace);
      setStatus("Workspace created. The starter task is still a preview; nothing has been connected or run.");
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setAccount("signed-out");
        setAccountError("Your session expired. Sign in again before creating a workspace.");
      } else {
        // The server may have committed before a response was lost. Do not retry automatically.
        setUncertain(true);
        setAccountError("Workspace creation could not be confirmed. Open your account to check for the workspace before trying again.");
      }
    } finally { inFlight.current = false; setCreating(false); }
  }

  return <div className="business-setup-page">
    <header className="business-setup-header">
      <a className="public-brand" href="/"><OperlyMark className="public-brand-mark" /><span><strong>OPERLY</strong><small>For businesses</small></span></a>
      <button type="button" className="secondary-button" onClick={leave}>Leave setup</button>
    </header>
    <main className="business-setup-grid">
      <section className="business-setup-card" aria-labelledby="business-setup-title">
        <p className="eyebrow">Business setup · Step {preview ? 2 : 1} of 2</p>
        <h1 id="business-setup-title">Tell us about your business.</h1>
        <p>Choose one useful task to start with. Keep the systems you already use.</p>
        <form className="business-setup-form" onSubmit={showPreview}>
          <label>Business name <span className="business-required">(required)</span><input value={draft.name} onChange={event => { setDraft(current => ({ ...current, name: event.target.value })); setPreview(false); }} required maxLength={200} disabled={creating || Boolean(created) || uncertain} placeholder="e.g. Oak Street Bakery" autoComplete="organization" /></label>
          <label>What kind of business?<select value={draft.industry} disabled={creating || Boolean(created) || uncertain} onChange={event => { setIndustry(event.target.value as Industry); setPreview(false); }}>{INDUSTRIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Existing website (optional)<input value={draft.website} disabled={creating || Boolean(created) || uncertain} maxLength={300} onChange={event => setDraft(current => ({ ...current, website: event.target.value }))} placeholder="e.g. yourbusiness.com" autoComplete="url" /></label>
          <fieldset><legend>What do you already use? (optional)</legend><p>Select tools only to shape the setup conversation. This does not connect them.</p><div className="business-setup-tools">{TOOLS.map(tool => <label key={tool}><input type="checkbox" checked={draft.tools.includes(tool)} disabled={creating || Boolean(created) || uncertain} onChange={() => toggleTool(tool)} />{tool}</label>)}</div></fieldset>
          <label>What should we help with first?<select value={draft.outcome} disabled={creating || Boolean(created) || uncertain} onChange={event => { setDraft(current => ({ ...current, outcome: event.target.value as Outcome })); setPreview(false); }}>{OUTCOMES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <button type="submit" className="primary-button" disabled={!ready || creating || Boolean(created) || uncertain}>{preview ? "Refresh starter preview" : "Preview my first task"}</button>
          <p className="business-privacy-copy">No website is opened, no tools are connected, and no business records are sent for this preview. On continuing to sign in, a draft is kept in this tab for up to 30 minutes; leaving setup clears it.</p>
        </form>
      </section>
      <section className="business-setup-card business-setup-result" aria-labelledby="business-preview-title">
        <p className="eyebrow">Preview · Sample data</p>
        <h2 id="business-preview-title" ref={previewHeading} tabIndex={-1}>{preview ? plan.title : "See what your first task could look like"}</h2>
        {!preview ? <p>Enter your business name and choose a starter task to see an example. No sign-in or connection is required to preview it.</p> : <>
          <p>{plan.detail} This is an illustrative starter, not a model response or a live result.</p>
          <div className="business-preview-table"><table aria-label="Illustrative sample data"><caption>Example only · no live business data</caption><thead><tr>{plan.headings.map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead><tbody>{plan.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody></table></div>
          <p><strong>Optional connection:</strong> {plan.connection}</p>
          {draft.tools.length > 0 && <p><strong>Your selected tools:</strong> {draft.tools.join(", ")}. Availability and authorization must be checked in your workspace.</p>}
          {draft.website.trim() && <p>Your website is noted in this draft only; it has not been fetched or modified.</p>}
          <label className="business-setup-request">Starter request to copy into your business assistant<textarea readOnly value={plan.firstPrompt} rows={5} /></label>
          <p>Nothing runs automatically. After opening a workspace, paste the request into Ask Operly and provide or authorize the information you want to use.</p>
          {!created && <div className="business-setup-actions">
            {account === "checking" && <p role="status">Checking your sign-in…</p>}
            {account === "signed-in" && <><button type="button" className="primary-button" disabled={creating || uncertain} onClick={() => void createWorkspace()}>{creating ? "Creating workspace…" : "Create my business workspace"}</button><a className="secondary-button" href="/account" onClick={() => clearBusinessDraft()}>Open existing workspaces instead</a><p>Creating a workspace is a real account action. No starter task or connection is created.</p></>}
            {account === "signed-out" && <><button type="button" className="primary-button" onClick={() => continueAuth("/signup")}>Create account and continue</button><button type="button" className="secondary-button" onClick={() => continueAuth("/login")}>Sign in and continue</button></>}
            {account === "unavailable" && <><p role="status">Account status could not be confirmed. The preview remains available.</p><button type="button" className="secondary-button" onClick={() => continueAuth("/login")}>Open sign-in</button></>}
          </div>}
          {created && <div className="business-setup-actions"><h3>{created.name} is ready to open</h3><a className="primary-button" href={workspacePath(created.id)}>Open workspace</a><a className="secondary-button" href={workspacePath(created.id, "connections")}>Review optional connections</a><p>Neither link automatically connects an app or starts a task.</p></div>}
          {status && <p role="status">{status}</p>}
          {accountError && <div className="minimal-error" role="alert">{accountError}{uncertain && <a href="/account" onClick={() => clearBusinessDraft()}> Check your workspaces</a>}</div>}
        </>}
      </section>
    </main>
    <footer className="business-setup-footer"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><span>© 2026 OPERLY</span></footer>
  </div>;
}
