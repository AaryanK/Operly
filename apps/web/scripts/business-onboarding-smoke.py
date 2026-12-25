"""Exercise the built SPA in Chromium with synthetic account/API fixtures.

This is a browser-rendered frontend contract, not evidence of real OAuth,
workspace creation, connector authorization, or business task execution.
Run after npm run build; optionally set CHROMIUM_EXECUTABLE_PATH.
"""
from __future__ import annotations

import json
import mimetypes
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from uuid import uuid4

from playwright.sync_api import sync_playwright, expect

DIST = Path(__file__).resolve().parents[1] / "dist"
DRAFT_KEY = "operly:business-setup-v1"
WORKSPACE_ID = "synthetic-workspace-1"


class StaticHandler(BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):
        pass

    def do_GET(self):
        path = urlparse(self.path).path
        target = DIST / path.lstrip("/") if path.startswith("/assets/") or path.endswith(".png") else DIST / "index.html"
        if not target.is_file() or not target.resolve().is_relative_to(DIST.resolve()):
            self.send_error(404)
            return
        payload = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(str(target))[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


def run():
    server = ThreadingHTTPServer(("127.0.0.1", 0), StaticHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    # Browser-only fixture; generated per run and never sent to a remote host.
    fixture_credential = str(uuid4())

    def fixture(context, *, signed_in=False, create_response=201):
        state = {"signed_in": signed_in, "posts": [], "requests": []}

        def handle(route):
            request = route.request
            path = urlparse(request.url).path
            state["requests"].append((request.method, path))
            if request.method == "POST":
                state["posts"].append((path, request.post_data_json))
            if path == "/api/auth/bootstrap":
                route.fulfill(json={"google_client_id": None, "dragonzpyder_sso_available": False})
            elif path == "/api/auth/me":
                if state["signed_in"]:
                    route.fulfill(json={"id": "synthetic-user", "display_name": "Synthetic Owner", "email": "owner@example.invalid"})
                else:
                    route.fulfill(status=401, json={"detail": "not authenticated"})
            elif path == "/api/auth/login" and request.method == "POST":
                state["signed_in"] = True
                route.fulfill(json={"ok": True})
            elif path == "/api/auth/signup" and request.method == "POST":
                route.fulfill(status=201, json={"email": request.post_data_json["email"], "challenge_id": "synthetic-challenge"})
            elif path == "/api/auth/verify-email" and request.method == "POST":
                state["signed_in"] = True
                route.fulfill(json={"ok": True})
            elif path == "/api/workspace-os/invitation/accept" and request.method == "POST":
                route.fulfill(json={"ok": True, "workspace_id": "invited-workspace", "workspace_name": "Invited team", "role": "member", "next": "/channels/invited-workspace"})
            elif path == "/api/auth/workspaces" and request.method == "GET":
                route.fulfill(status=200 if state["signed_in"] else 401, json=[] if state["signed_in"] else {"detail": "not authenticated"})
            elif path == "/api/auth/workspaces" and request.method == "POST":
                if create_response == 201:
                    route.fulfill(status=201, json={"ok": True, "workspace": {"id": WORKSPACE_ID, "name": request.post_data_json["name"], "role": "owner"}})
                else:
                    route.fulfill(status=create_response, json={"detail": "synthetic service error"})
            else:
                route.fulfill(status=404, json={"detail": "unexpected fixture endpoint"})
        context.route("**/api/**", handle)
        # Any remote host would be outside the fixture; abort it.
        context.route("https://**/*", lambda route: route.abort())
        return state

    def fill_preview(page, name="Sample Bakery"):
        page.get_by_label("Business name").fill(name)
        page.get_by_label("What kind of business?").select_option("retail")
        page.get_by_label("Existing website").fill("sample.example.invalid")
        page.get_by_role("checkbox", name="Google Workspace").check()
        page.get_by_role("button", name="Preview my first task").click()
        expect(page.get_by_role("heading", name="Review daily sales")).to_be_visible()
        expect(page.get_by_role("table", name="Illustrative sample data")).to_contain_text("$420")
        expect(page.get_by_text("This is an illustrative starter, not a model response or a live result.", exact=False)).to_be_visible()
        expect(page.get_by_text("it has not been fetched or modified.", exact=False)).to_be_visible()

    try:
        with sync_playwright() as playwright:
            executable = os.environ.get("CHROMIUM_EXECUTABLE_PATH")
            browser = playwright.chromium.launch(executable_path=executable, args=["--no-sandbox", "--disable-dev-shm-usage"]) if executable else playwright.chromium.launch()
            try:
                context = browser.new_context(viewport={"width": 390, "height": 844})
                state = fixture(context)
                page = context.new_page()
                page.goto(base)
                page.get_by_role("link", name="Get started", exact=True).click()
                expect(page).to_have_url(base + "/onboarding")
                expect(page.get_by_role("heading", name="Tell us about your business.")).to_be_visible()
                assert page.get_by_role("button", name="Preview my first task").is_disabled()
                fill_preview(page)
                expect(page.get_by_role("button", name="Sign in and continue")).to_be_visible()
                assert state["posts"] == []
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                assert page.evaluate("(key) => sessionStorage.getItem(key)", DRAFT_KEY) is None
                # Explicit auth handoff and real route transition; account response is a fixture.
                page.get_by_role("button", name="Sign in and continue").click()
                expect(page).to_have_url(base + "/login")
                page.get_by_label("Email", exact=True).fill("owner@example.invalid")
                page.get_by_label("Password", exact=True).fill(fixture_credential)
                page.get_by_role("button", name="Sign in", exact=True).click()
                expect(page).to_have_url(base + "/onboarding")
                expect(page.get_by_role("heading", name="Review daily sales")).to_be_visible()
                expect(page.get_by_label("Business name")).to_have_value("Sample Bakery")
                expect(page.get_by_role("button", name="Create my business workspace")).to_be_visible()
                assert state["posts"] == [("/api/auth/login", {"email": "owner@example.invalid", "password": fixture_credential})]
                page.get_by_role("button", name="Create my business workspace").click()
                expect(page.get_by_role("heading", name="Sample Bakery is ready to open")).to_be_visible()
                expect(page.get_by_role("link", name="Open workspace")).to_have_attribute("href", f"/channels/{WORKSPACE_ID}")
                expect(page.get_by_role("link", name="Review optional connections")).to_have_attribute("href", f"/channels/{WORKSPACE_ID}/connections")
                assert state["posts"][-1] == ("/api/auth/workspaces", {"name": "Sample Bakery"})
                assert len(state["posts"]) == 2
                assert page.evaluate("(key) => sessionStorage.getItem(key)", DRAFT_KEY) is None
                context.close()

                # Uncertain writes are not automatically retried; the UI gives a truthful recovery path.
                context = browser.new_context(viewport={"width": 320, "height": 800})
                state = fixture(context, signed_in=True, create_response=503)
                page = context.new_page()
                page.goto(base + "/onboarding")
                fill_preview(page, "Recovery Sample")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                page.get_by_role("button", name="Create my business workspace").click()
                expect(page.get_by_role("alert")).to_contain_text("Workspace creation could not be confirmed")
                expect(page.get_by_role("button", name="Create my business workspace")).to_be_disabled()
                expect(page.get_by_role("link", name="Check your workspaces")).to_be_visible()
                assert state["posts"] == [("/api/auth/workspaces", {"name": "Recovery Sample"})]
                context.close()

                # Verify a fresh account page retains business-first wording and the preview link.
                context = browser.new_context(viewport={"width": 1280, "height": 900})
                fixture(context)
                page = context.new_page()
                page.goto(base + "/signup")
                expect(page.get_by_role("heading", name="Create your Operly account")).to_be_visible()
                expect(page.get_by_role("link", name="Preview your first business task before signing up")).to_have_attribute("href", "/onboarding")
                page.get_by_label("Name", exact=True).fill("Synthetic Owner")
                page.get_by_label("Email", exact=True).fill("owner@example.invalid")
                page.get_by_label("Password", exact=True).fill(fixture_credential)
                page.get_by_label("Confirm password", exact=True).fill(fixture_credential)
                page.get_by_role("button", name="Create account", exact=True).click()
                expect(page).to_have_url(base + "/verify-email")
                page.get_by_label("Verification code").fill("123456")
                page.get_by_role("button", name="Verify email", exact=True).click()
                expect(page).to_have_url(base + "/onboarding")
                fill_preview(page)
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                expect(page.get_by_role("button", name="Create my business workspace")).to_be_visible()
                context.close()

                # A pending invitation has priority over any locally staged business draft.
                context = browser.new_context()
                state = fixture(context)
                page = context.new_page()
                page.goto(base + "/onboarding")
                fill_preview(page)
                page.get_by_role("button", name="Sign in and continue").click()
                page.goto(base + "/login#invite=fixture-invite")
                expect(page.get_by_text("Sign in to accept your workspace invitation.")).to_be_visible()
                page.get_by_label("Email", exact=True).fill("owner@example.invalid")
                page.get_by_label("Password", exact=True).fill(fixture_credential)
                page.get_by_role("button", name="Sign in", exact=True).click()
                expect(page).to_have_url(base + "/channels/invited-workspace")
                assert state["posts"] == [("/api/auth/login", {"email": "owner@example.invalid", "password": fixture_credential}), ("/api/workspace-os/invitation/accept", {"token": "fixture-invite"})]
                assert page.evaluate("(key) => sessionStorage.getItem(key)", DRAFT_KEY) is None
                context.close()
                print("Business onboarding browser smoke passed: landing, preview, three viewport widths, login/email verification, invite precedence, explicit workspace request and uncertain-write recovery.")
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    run()
