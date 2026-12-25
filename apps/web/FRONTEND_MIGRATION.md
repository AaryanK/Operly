# Canonical React frontend

Operly has one frontend implementation:

- `apps/web/src/` — Vite/React, owner of public, authentication, legal, admin, Personal Operly, and workspace routes.
- `apps/web/public/` — static assets copied by Vite into the production build. It is not a second renderer.

The legacy `apps/web/static/` compatibility frontend has been retired and removed.

## Route ownership

React owns:

- `/` — public landing page.
- `/login`, `/signup`, `/join` — authentication and workspace-invite entry.
- `/verify-email`, `/forgot-password`, `/reset-password`, `/onboarding` — account lifecycle.
- `/privacy`, `/terms` — legal pages.
- `/admin` — platform administration.
- `/channels/@me` — Personal Operly.
- `/channels/:workspace/**` — workspace product surfaces.
- unknown frontend routes — React 404 surface.

FastAPI serves API routes first and otherwise returns the built React shell. Vite-generated files under `apps/web/dist` are served directly when requested.

## Architecture rule

**One route, one renderer, one visual system.**

Do not add a second static application, DOM mutation bridge, hidden-click router, or parallel authenticated shell. New frontend work belongs under `apps/web/src/`.

## Authentication parity preserved in React

The React public surface preserves the previous authentication contracts:

- password sign-in and sign-up;
- Google sign-in;
- Discord sign-in;
- email verification by code or link;
- verification resend;
- forgot/reset password by code or link;
- workspace invitation inspection and acceptance;
- Personal vs workspace post-authentication routing;
- onboarding handoff.

## Scope truthfulness

Authenticated account/workspace navigation remains coupled to backend scope changes:

- `POST /api/auth/personal-scope` before entering Personal Operly when required;
- `POST /api/auth/switch-workspace` before entering another workspace.

## Production serving

The Docker build compiles `apps/web/dist` in a Node build stage. FastAPI serves that single build for every frontend route. There is no `/static` compatibility mount and no runtime dependency on source frontend files.

The repository logo source lives in `apps/web/public/operly-logo.png`; the production image optimizes it into the built bundle.


## Business-first onboarding (proposed implementation, not deployed acceptance)

The public landing links now open the existing `/onboarding` SPA route, where
`src/public/BusinessSetup.tsx` asks the owner about business name, industry,
optional existing website and tools, and a first desired outcome. The four
starter previews in `src/public/businessSetup.ts` are deterministic examples:
no AI/model invocation, website fetch, provider call, connection grant, or
business data write occurs while previewing. Optional connections are never
required. The editable business fields are local to the preview, and only a
bounded tab-local draft persists for 30 minutes when the owner explicitly
chooses to continue through an account flow. Drafts are cleared when leaving
setup, on expiry or successful workspace creation; no passwords, OAuth tokens,
or new business authority are stored.

The existing `ProviderAuthPage.tsx`, email verification in
`MinimalApp.tsx`, and authenticated shell in `WorkspaceSafeApp.tsx` preserve
that draft handoff when supported by the same browser tab. An actual pending
workspace invitation retains its existing destination. Direct `/signup`
describes an Operly account followed by business setup rather than creation of
a Personal Operly. Cross-tab/new-device draft recovery is deliberately not
implemented.

A signed-in user can explicitly create a workspace using the existing
CSRF-protected `POST /api/auth/workspaces`, sending only the validated
business name. A receipt with a workspace identity is required before offering
links to that workspace or its optional Connections page. The authenticated Account menu also exposes business setup for existing accounts. Any uncertain
creation response blocks another automatic request and sends the owner to the
account workspace list to check whether it committed. An already existing
workspace can instead be opened from the account. The starter request is
copyable text only: no process claims live inference, scheduling, CRM access,
site building, or approval execution. Operly's service-side tenancy and
DragonZpyder's identity/harness remain unchanged.

### Changed paths and verification

- `src/app/App.tsx` owns the existing `/onboarding` route in the canonical SPA.
- `src/public/PublicApp.tsx` makes entrypoints and examples business-oriented
  and identifies the illustrative landing card as a preview, not live execution.
- `src/public/BusinessSetup.tsx` and `src/public/businessSetup.ts` implement
  the local proposal, expiration/clear rules, and explicit existing workspace
  endpoint handoff.
- `src/auth/ProviderAuthPage.tsx`, `src/minimal/MinimalApp.tsx` and
  `src/workspace-lite/WorkspaceSafeApp.tsx` resume setup after applicable
  authentication without overriding invited workspace destinations; the provider form now gives
  password fields and their visibility controls separate accessible labels.
- `src/ui/public-surfaces.css` adds responsive, focus-visible, labeled setup
  controls and sample tables without changing global account authority.
- `scripts/business-onboarding-contract.mjs`, `package.json` and
  `../../.github/workflows/workspace-frontend.yml` run the pure proposal,
  draft, route and mutation-boundary contracts. The workflow path filters
  include the affected public, authentication, routing and styling files.
- `scripts/viewport_smoke.py` updates its public route headline expectations.
- `scripts/business-onboarding-smoke.py` exercises the built React SPA in
  Chromium with synthetic API fixtures: landing, preview, account handoff,
  workspace creation request, mobile overflow, email verification, invitation precedence and uncertain-write recovery.
  It is a frontend integration test, not a verified production account or
  provider test. Run `npm run build`, install Python Playwright and Chromium,
  then `python apps/web/scripts/business-onboarding-smoke.py` from the repo root;
  optionally set `CHROMIUM_EXECUTABLE_PATH` to a locally installed compatible
  Chromium. CI runs this fixture test.

No real provider OAuth registration, live workspace creation, tenant data
mutation, model task execution, or deployment was performed for this slice.
