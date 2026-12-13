"""Opt-in Operly Personal → DragonZpyder harness delegation.

User identity comes exclusively from an already validated Operly AuthSession.
Only short-lived, capability-limited MCP credentials cross the service boundary;
no browser cookies, OAuth provider secrets, or user tokens are stored in prompts.
"""
from __future__ import annotations

import os
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from packages.mcp.first_party import issue_personal_delegation
from packages.security.execution_context import ExecutionContext

RUN_PATH = "/internal/agents/operly/personal/run"


class DragonZpyderPersonalUnavailable(RuntimeError):
    def __init__(self, message: str, *, public_code: str = "DRAGONZPYDER_PERSONAL_UNAVAILABLE"):
        super().__init__(message)
        # This code never originates from model prose or a user-supplied tool.
        self.public_code = public_code


@dataclass(frozen=True)
class PersonalAgentResult:
    message: str
    capability_calls: tuple[str, ...]
    run_id: str
    dispatch: str = "dragonzpyder_personal_mcp"
    objective_kind: str = "personal_goal"
    error_code: str | None = None
    execution_receipts: dict | None = None

    def as_dict(self) -> dict:
        return {
            "message": self.message,
            "run_id": self.run_id,
            "dispatch": self.dispatch,
            "objective_kind": self.objective_kind,
            "error_code": self.error_code,
            "capability_calls": list(self.capability_calls),
            "execution_receipts": self.execution_receipts or {
                "tool_names": [], "failed_tool_count": 0,
                "artifact_readback_count": 0,
                "status": "unknown", "objective_verified": False,
            },
            "approval_id": None,
            "objective_verified": False,  # Tool completion is not objective verification.
        }


def sanitize_execution_receipts(response: dict) -> dict:
    """Allow only finite tool-name/count evidence from signed first-party calls."""
    # The harness is a trusted first-party backend, but its output is still
    # validated and capped before it reaches the browser. No tool arguments,
    # provider payloads, content or private paths are included.
    raw_receipts = response.get("execution_receipts")
    receipts = raw_receipts if isinstance(raw_receipts, dict) else {}
    raw_names = receipts.get("tool_names")
    receipt_names = []
    if isinstance(raw_names, list):
        receipt_names = [
            name for name in raw_names[:40]
            if isinstance(name, str) and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_-]{0,79}", name)
        ]
    def bounded_count(key: str, ceiling: int) -> int:
        value = receipts.get(key, 0)
        return min(value, ceiling) if type(value) is int and value >= 0 else 0

    safe_receipts = {
        "tool_names": receipt_names,
        "failed_tool_count": bounded_count("failed_tool_count", 100),
        "artifact_readback_count": bounded_count("artifact_readback_count", 30),
        "status": response["status"],
        "objective_verified": False,
    }
    return safe_receipts


def classify_harness_http_error(reply: httpx.Response) -> str:
    """Only two small, authored codes are eligible for browser propagation."""
    code = "DRAGONZPYDER_PERSONAL_UNAVAILABLE"
    if reply.status_code == 503 and len(reply.content) <= 2048:
        try:
            value = reply.json()
            detail = value.get("detail", {}) if isinstance(value, dict) else {}
            candidate = detail.get("code") if isinstance(detail, dict) else None
            if candidate in ("INFERENCE_LIMIT_REACHED", "INFERENCE_PROVIDER_UNAVAILABLE"):
                code = candidate
        except (ValueError, AttributeError, TypeError):
            pass
    return code


def _endpoint() -> str:
    raw = os.getenv("OPERLY_DRAGONZPYDER_PERSONAL_RUN_URL", "").strip()
    parsed = urlsplit(raw)
    public = (parsed.scheme == "https" and
              parsed.hostname == "api.dragonzpyder.xyz" and parsed.port in (None, 443))
    private = (parsed.scheme == "http" and parsed.hostname is not None and
               parsed.hostname.endswith(".railway.internal")
               and parsed.port in (None, 8080))
    if (not (public or private) or parsed.path != RUN_PATH or
            parsed.username or parsed.password or parsed.query or parsed.fragment):
        raise DragonZpyderPersonalUnavailable("Approved DragonZpyder endpoint not configured")
    return raw


async def run_personal_harness(
    db: AsyncSession, *, context: ExecutionContext, session_id: str,
    conversation_id: str, run_id: str, message: str,
) -> PersonalAgentResult:
    if not context.is_personal or not context.user_id or not session_id:
        raise DragonZpyderPersonalUnavailable("Live Personal authority is required")
    from packages.agent_runtime.generic_agent_api import enabled as generic_enabled
    generic=generic_enabled()
    endpoint = None if generic else _endpoint()
    token = os.getenv("OPERLY_DRAGONZPYDER_PERSONAL_AGENT_TOKEN", "")
    service_proof = os.getenv("OPERLY_DRAGONZPYDER_MCP_SERVICE_SECRET", "")
    if (not generic and len(token) < 40) or len(service_proof) < 40:
        raise DragonZpyderPersonalUnavailable("Private delegation secrets are missing")
    base = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
    bearer, approved = await issue_personal_delegation(
        db, session_id=session_id, user_id=context.user_id,
        conversation_id=conversation_id, query=message,
        resource=base + "/mcp",
    )
    body = {
        "scope_kind": "personal",
        "user_id": context.user_id,
        "session_id": session_id,
        "conversation_id": conversation_id,
        "prompt": message,
        "mcp_access_token": bearer,
        "approved_tool_names": sorted(approved),
    }
    if generic:
        from packages.agent_runtime.generic_agent_api import run_generic
        try:
            response=await run_generic(tenant_id="personal",subject_id=context.user_id,
                conversation_id=conversation_id,run_id=run_id,prompt=message,
                bearer=bearer,approved=approved)
        except (RuntimeError,ValueError) as error:
            raise DragonZpyderPersonalUnavailable("Generic harness unavailable or outcome unconfirmed") from error
        return PersonalAgentResult(message=response["answer"][:16000],
            capability_calls=tuple(name for name in response["successful_tools"] if name.startswith("operly_"))[:40],
            run_id=run_id,error_code=None if response["status"]=="completed" else "agent_incomplete",
            execution_receipts=sanitize_execution_receipts(response))
    try:
        async with httpx.AsyncClient(
            timeout=100, follow_redirects=False, trust_env=False,
        ) as http:
            reply = await http.post(
                endpoint, json=body,
                headers={
                    "Authorization": "Bearer " + token,
                    "X-Operly-Agent-Service": service_proof,
                },
            )
        if reply.status_code != 200 or len(reply.content) > 64_000:
            code = classify_harness_http_error(reply)
            raise DragonZpyderPersonalUnavailable(
                "DragonZpyder rejected Personal execution", public_code=code,
            )
        response = reply.json()
    except (httpx.HTTPError, ValueError) as error:
        raise DragonZpyderPersonalUnavailable("DragonZpyder Personal harness unavailable") from error
    if (not isinstance(response, dict) or
            response.get("status") not in ("completed", "incomplete") or
            not isinstance(response.get("answer"), str)):
        raise DragonZpyderPersonalUnavailable("Invalid Personal harness response")
    safe_receipts = sanitize_execution_receipts(response)
    names = response.get("successful_tools", [])
    if not isinstance(names, list):
        names = []
    return PersonalAgentResult(
        message=response["answer"][:16000],
        capability_calls=tuple(
            item for item in names if isinstance(item, str) and item.startswith("operly_")
        )[:40],
        run_id=run_id,
        error_code=None if response["status"] == "completed" else "agent_incomplete",
        execution_receipts=safe_receipts,
    )
