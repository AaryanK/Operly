import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";

import { AccountSettings } from "../account/AccountSettings";
import { api, ApiError } from "../api";
import { navigate } from "../app/routes";
import { PersonalProfile, WorkspaceSummary } from "../app/types";
import { OperlyMark } from "../ui/OperlyMark";
import { useThemePreference } from "../ui/theme";
import { WorkspaceOSPanel } from "./WorkspaceOSPanel";
import { readBusinessDraft } from "../public/businessSetup";

const PersonalHome = lazy(() => import("../account/PersonalHome").then((module) => ({ default: module.PersonalHome })));
const WorkspaceOperly = lazy(() => import("../workspace/WorkspaceOperly").then((module) => ({ default: module.WorkspaceOperly })));
const WorkspaceAssistantPanel = lazy(() => import("../workspace/WorkspaceAssistantPanel").then((module) => ({ default: module.WorkspaceAssistantPanel })));
const WorkflowPage = lazy(() => import("../workspace/WorkflowPage").then((module) => ({ default: module.WorkflowPage })));
const ActivityPage = lazy(() => import("../workspace/ActivityPage").then((module) => ({ default: module.ActivityPage })));
const AgentComputerPage = lazy(() => import("../workspace/AgentComputerPage").then((module) => ({ default: module.AgentComputerPage })));
const ConnectionsPage = lazy(() => import("../workspace/ConnectionsPage").then((module) => ({ default: module.ConnectionsPage })));
const CapabilitiesPage = lazy(() => import("../workspace/CapabilitiesPage").then((module) => ({ default: module.CapabilitiesPage })));
const AccessPage = lazy(() => import("../workspace/AccessPage").then((module) => ({ default: module.AccessPage })));

type Workspace = WorkspaceSummary & { current: boolean };
type AdvancedSection = "operly" | "workflows" | "activity" | "agent-computer" | "connections" | "capabilities" | "access";
type AccountSettingsTab = "account" | "appearance" | "connections" | "security" | "workspaces";

const ADVANCED_WORKSPACE_SECTIONS = new Set<AdvancedSection>([
  "operly",
  "workflows",
  "activity",
  "agent-computer",
  "connections",
  "capabilities",
  "access",
]);

function go(path: string) {
  window.location.assign(path);
}

function closeWorkspaceMenus(except?: HTMLDetailsElement | null) {
  document.querySelectorAll<HTMLDetailsElement>("details.workspace-lite-menu[open]").forEach((menu) => {
    if (menu !== except) menu.open = false;
  });
}

function closeParentMenu(target: HTMLElement) {
  const menu = target.closest("details");
  if (menu instanceof HTMLDetailsElement) menu.open = false;
}

function prepareWorkspaceMenu(target: HTMLElement) {
  const menu = target.closest("details");
  closeWorkspaceMenus(menu instanceof HTMLDetailsElement ? menu : null);
}

function routeWorkspaceId(pathname: string): string | null {
  if (!pathname.startsWith("/channels/")) return null;
  const raw = pathname.slice("/channels/".length).split("/", 1)[0];
  if (!raw || raw === "@me") return null;
  try { return decodeURIComponent(raw); } catch { return raw; }
}

function workspaceControlPath(workspaceId: string, section: AdvancedSection): string {
  return `/channels/${encodeURIComponent(workspaceId)}/${section}`;
}

function workspacePagePath(workspaceId: string, section: string): string {
  return `/channels/${encodeURIComponent(workspaceId)}/${section}`;
}

function advancedWorkspaceSection(pathname: string, workspaceId: string): AdvancedSection | null {
  const prefix = `/channels/${encodeURIComponent(workspaceId)}/`;
  if (!pathname.startsWith(prefix)) return null;
  const requested = pathname.slice(prefix.length).split("/", 1)[0] as AdvancedSection;
  return ADVANCED_WORKSPACE_SECTIONS.has(requested) ? requested : null;
}

function AdvancedWorkspacePage({ workspace, section }: { workspace: Workspace; section: AdvancedSection }) {
  switch (section) {
    case "operly": return <WorkspaceOperly workspace={workspace} />;
    case "workflows": return <WorkflowPage workspace={workspace} />;
    case "activity": return <ActivityPage workspace={workspace} />;
    case "agent-computer": return <AgentComputerPage workspace={workspace} />;
    case "connections": return <ConnectionsPage workspace={workspace} />;
    case "capabilities": return <CapabilitiesPage workspace={workspace} />;
    case "access": return <AccessPage workspace={workspace} />;
  }
}

function WorkspaceControlLink({ workspaceId, section, active, prominent = false, children }: { workspaceId: string; section: AdvancedSection; active: boolean; prominent?: boolean; children: string }) {
  const path = workspaceControlPath(workspaceId, section);
  const className = [active ? "active" : "", prominent ? "workspace-lite-button workspace-lite-button-primary" : ""].filter(Boolean).join(" ") || undefined;
  return <a className={className} href={path} onClick={(event) => { event.preventDefault(); closeParentMenu(event.currentTarget); navigate(path); }}>{children}</a>;
}

export function WorkspaceSafeApp({ pathname }: { pathname: string }) {
  const [profile, setProfile] = useState<PersonalProfile | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [accountSettingsTab, setAccountSettingsTab] = useState<AccountSettingsTab | null>(null);
  const [error, setError] = useState("");
  const { preference: themePreference, resolvedTheme, setPreference: setThemePreference } = useThemePreference();
  const selectedId = useMemo(() => routeWorkspaceId(pathname), [pathname]);
  const selected = useMemo(() => workspaces.find((workspace) => workspace.id === selectedId) || null, [selectedId, workspaces]);
  const currentWorkspace = useMemo(() => workspaces.find((workspace) => workspace.current) || null, [workspaces]);
  const advancedSection = useMemo(
    () => selected ? advancedWorkspaceSection(pathname, selected.id) : null,
    [pathname, selected],
  );
  const accountView = pathname === "/account" || pathname === "/channels" || pathname === "/app";
  const personalView = pathname === "/personal" || pathname === "/channels/@me";
  const operlyWorkspace = selected || currentWorkspace;
  const operlyPath = operlyWorkspace ? workspaceControlPath(operlyWorkspace.id, "operly") : "/personal";

  const load = useCallback(async () => {
    try {
      const [nextProfile, nextWorkspaces] = await Promise.all([
        api<PersonalProfile>("/auth/me"),
        api<Workspace[]>("/auth/workspaces"),
      ]);
      setProfile(nextProfile);
      setWorkspaces(nextWorkspaces);
      // Provider redirects can land here after a local business-preview handoff.
      // Never override an explicit workspace destination or create anything automatically.
      if (["/channels/@me", "/account"].includes(window.location.pathname) && readBusinessDraft()) go("/onboarding");
    } catch {
      go("/login");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest(".workspace-lite-menu")) closeWorkspaceMenus();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeWorkspaceMenus();
        setAccountSettingsTab(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => { closeWorkspaceMenus(); }, [pathname]);

  const switchWorkspace = useCallback(async (workspaceId: string, destination?: string) => {
    setBusy(true); setError("");
    try {
      await api("/auth/switch-workspace", { method: "POST", body: JSON.stringify({ tenant_id: workspaceId }) });
      go(destination || `/channels/${encodeURIComponent(workspaceId)}/dashboard`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not switch workspace");
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!selected || selected.current || busy) return;
    void switchWorkspace(selected.id, pathname);
  }, [busy, pathname, selected, switchWorkspace]);

  useEffect(() => {
    if (!selected?.current || accountView || personalView || advancedSection === "operly") setAssistantOpen(false);
  }, [accountView, advancedSection, personalView, selected]);

  const personal = async () => {
    setBusy(true); setError("");
    try {
      await api("/auth/personal-scope", { method: "POST" });
      go("/personal");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not switch to personal scope");
      setBusy(false);
    }
  };

  const openOperly = () => {
    if (selected?.current && !accountView && !personalView && advancedSection !== "operly") {
      setAssistantOpen((current) => !current);
      return;
    }
    navigate(operlyPath);
  };

  const openAccountSettings = (tab: AccountSettingsTab = "account") => {
    closeWorkspaceMenus();
    setAccountSettingsTab(tab);
  };

  const logout = async () => {
    if (logoutBusy) return;
    setLogoutBusy(true);
    setError("");
    try {
      await api("/auth/logout", { method: "POST" });
      go("/login");
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 401 || caught.status === 409)) {
        go("/login");
        return;
      }
      setError(caught instanceof Error ? `Could not sign out: ${caught.message}` : "Could not sign out. Please try again.");
      setLogoutBusy(false);
    }
  };

  if (loading) return <div className="workspace-lite-boot"><OperlyMark /><strong>OPERLY</strong><span>Opening your spaces…</span></div>;

  const operlyView = advancedSection === "operly" || personalView || assistantOpen;
  const showAssistant = Boolean(assistantOpen && selected?.current && !accountView && !personalView && advancedSection !== "operly");

  return <div className="workspace-lite-shell">
    <nav className="workspace-lite-rail" aria-label="Operly spaces">
      <button className={`workspace-lite-mark ${operlyView ? "active" : ""}`} onClick={openOperly} disabled={busy} title={operlyWorkspace ? `Ask Operly in ${operlyWorkspace.name}` : "Open Personal Operly"} aria-label={operlyWorkspace ? `Ask Operly in ${operlyWorkspace.name}` : "Open Personal Operly"}><OperlyMark label="Operly AI" /></button>
      <button className={`workspace-lite-mark workspace-lite-personal ${personalView ? "active" : ""}`} onClick={() => void personal()} disabled={busy} title="Personal Operly" aria-label="Switch to Personal Operly">ME</button>
      <span className="workspace-lite-divider" />
      <div className="workspace-lite-rail-list">
        {workspaces.map((workspace) => <button key={workspace.id} className={`workspace-lite-mark ${selectedId === workspace.id ? "active" : ""}`} title={workspace.name} disabled={busy} onClick={() => void switchWorkspace(workspace.id)}>{workspace.name.trim().slice(0, 2).toUpperCase()}</button>)}
        <button className="workspace-lite-mark workspace-lite-add" type="button" onClick={() => openAccountSettings("workspaces")} disabled={busy} title="Create workspace" aria-label="Create workspace">+</button>
      </div>
    </nav>
    <div className="workspace-lite-content">
      <header className="workspace-lite-topbar">
        <a className="workspace-lite-brand" href={operlyPath} onClick={(event) => { event.preventDefault(); openOperly(); }}><OperlyMark /><span>OPERLY</span></a>
        <div className="workspace-lite-topbar-actions">
          {selected && selected.current && <>
            <button className={`workspace-lite-button workspace-lite-button-primary workspace-lite-ask ${assistantOpen ? "active" : ""}`} type="button" onClick={openOperly} aria-pressed={assistantOpen}>{assistantOpen ? "Hide Operly" : "Ask Operly"}</button>
            <WorkspaceControlLink workspaceId={selected.id} section="workflows" active={advancedSection === "workflows"}>Workflows</WorkspaceControlLink>
            <WorkspaceControlLink workspaceId={selected.id} section="activity" active={advancedSection === "activity"}>Activity</WorkspaceControlLink>
            <details className="workspace-lite-menu workspace-lite-tools-menu">
              <summary onClick={(event) => prepareWorkspaceMenu(event.currentTarget)}>Tools</summary>
              <div className="workspace-lite-menu-panel">
                <div className="workspace-lite-mobile-menu-links">
                  <a href={workspacePagePath(selected.id, "dashboard")} onClick={(event) => { event.preventDefault(); closeParentMenu(event.currentTarget); navigate(workspacePagePath(selected.id, "dashboard")); }}>Workspace home</a>
                  <WorkspaceControlLink workspaceId={selected.id} section="workflows" active={advancedSection === "workflows"}>Workflows</WorkspaceControlLink>
                  <WorkspaceControlLink workspaceId={selected.id} section="activity" active={advancedSection === "activity"}>Activity</WorkspaceControlLink>
                  <a href={workspacePagePath(selected.id, "settings")} onClick={(event) => { event.preventDefault(); closeParentMenu(event.currentTarget); navigate(workspacePagePath(selected.id, "settings")); }}>Workspace settings</a>
                </div>
                <WorkspaceControlLink workspaceId={selected.id} section="agent-computer" active={advancedSection === "agent-computer"}>Computer</WorkspaceControlLink>
                <WorkspaceControlLink workspaceId={selected.id} section="connections" active={advancedSection === "connections"}>Integrations</WorkspaceControlLink>
                <WorkspaceControlLink workspaceId={selected.id} section="capabilities" active={advancedSection === "capabilities"}>All tools</WorkspaceControlLink>
                <WorkspaceControlLink workspaceId={selected.id} section="access" active={advancedSection === "access"}>AI & MCP</WorkspaceControlLink>
                <a href={workspaceControlPath(selected.id, "operly")} onClick={(event) => { event.preventDefault(); closeParentMenu(event.currentTarget); navigate(workspaceControlPath(selected.id, "operly")); }}>Open Operly full page</a>
              </div>
            </details>
          </>}
          <details className="workspace-lite-menu workspace-lite-account-menu">
            <summary onClick={(event) => prepareWorkspaceMenu(event.currentTarget)}>Account</summary>
            <div className="workspace-lite-menu-panel">
              <button type="button" onClick={(event) => { closeParentMenu(event.currentTarget); openAccountSettings("account"); }}>User settings</button>
              <a href="/onboarding">Set up a business</a>
              <button type="button" onClick={(event) => { closeParentMenu(event.currentTarget); openAccountSettings("workspaces"); }}>Create workspace</button>
              <a href="/account" onClick={(event) => { event.preventDefault(); closeParentMenu(event.currentTarget); navigate("/account"); }}>All workspaces</a>
              <button type="button" onClick={(event) => { closeParentMenu(event.currentTarget); void load(); }}>Refresh workspace list</button>
              <button type="button" onClick={(event) => { closeParentMenu(event.currentTarget); void logout(); }} disabled={logoutBusy}>{logoutBusy ? "Signing out…" : "Sign out"}</button>
            </div>
          </details>
        </div>
      </header>
      {error && <div className="workspace-lite-error">{error}</div>}
      <div className={`workspace-lite-stage ${showAssistant ? "assistant-open" : ""}`}>
        <div className="workspace-lite-primary">
          {accountView && <main className="workspace-lite-main">
            <section className="workspace-lite-heading">
              <span className="workspace-lite-kicker">YOUR OPERLY</span>
              <h1>Workspaces</h1>
              <p>{workspaces.length ? "Select a workspace to continue, or create another one." : "Create your first workspace to give a team, project, or community its own shared Operly boundary."}</p>
              <a className="workspace-lite-button workspace-lite-button-primary" href="/onboarding">Set up a business</a>
              <button className="workspace-lite-button" type="button" onClick={() => openAccountSettings("workspaces")}>Create workspace</button>
            </section>
            <div className="workspace-lite-grid">
              {workspaces.map((workspace) => <button className="workspace-lite-card" key={workspace.id} disabled={busy} onClick={() => void switchWorkspace(workspace.id)}><span className="workspace-lite-card-icon workspace-lite-initials">{workspace.name.trim().slice(0, 2).toUpperCase()}</span><span><strong>{workspace.name}</strong><small>{workspace.role}{workspace.current ? " · current session" : ""}</small></span></button>)}
              <button className="workspace-lite-card workspace-lite-create-card" type="button" disabled={busy} onClick={() => openAccountSettings("workspaces")}><span className="workspace-lite-card-icon workspace-lite-initials">+</span><span><strong>Create workspace</strong><small>Start a new shared space</small></span></button>
            </div>
          </main>}
          {personalView && <Suspense fallback={<div className="workspace-lite-boot"><OperlyMark /><strong>OPERLY</strong><span>Opening Personal Operly…</span></div>}><PersonalHome profile={profile} onOpenSettings={() => openAccountSettings("account")} /></Suspense>}
          {!accountView && !personalView && selected && selected.current && (advancedSection
            ? <div className="workspace-lite-advanced"><Suspense fallback={<div className="workspace-lite-boot"><OperlyMark /><strong>OPERLY</strong><span>Opening workspace tool…</span></div>}><AdvancedWorkspacePage workspace={selected} section={advancedSection} /></Suspense></div>
            : <WorkspaceOSPanel workspaceId={selected.id} pathname={pathname} />)}
          {!accountView && !personalView && selected && !selected.current && <div className="workspace-lite-boot"><OperlyMark /><strong>OPERLY</strong><span>Entering {selected.name}…</span></div>}
          {!accountView && !personalView && selectedId && !selected && <main className="workspace-lite-main"><h1>Workspace unavailable</h1><p>This account is not a member of the requested workspace.</p></main>}
        </div>
        {showAssistant && selected && <aside className="workspace-assistant-slot"><Suspense fallback={<div className="workspace-assistant-loading"><OperlyMark /><span>Opening Operly…</span></div>}><WorkspaceAssistantPanel workspace={selected} onClose={() => setAssistantOpen(false)} /></Suspense></aside>}
      </div>
    </div>
    {accountSettingsTab && <AccountSettings profile={profile} workspaces={workspaces} initialTab={accountSettingsTab} themePreference={themePreference} resolvedTheme={resolvedTheme} onThemePreference={setThemePreference} onClose={() => setAccountSettingsTab(null)} onRefresh={load} onWorkspace={(workspaceId) => switchWorkspace(workspaceId)} />}
  </div>;
}
