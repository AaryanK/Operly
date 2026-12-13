"""Operly-owned adapter to the provider-neutral agent API.

The caller validates its own users, workspace and tool permissions before this
adapter receives the scoped MCP token. Never fall back after a rejected or
ambiguous request: the first request may already have performed an effect.
"""
from __future__ import annotations

import hashlib
import os
import re
from urllib.parse import urlsplit
from uuid import NAMESPACE_URL,uuid5

import httpx


def enabled():
    return os.getenv("OPERLY_DRAGONZPYDER_GENERIC_AGENT_API_ENABLED")=="1"


def endpoint():
    value=os.getenv("OPERLY_DRAGONZPYDER_GENERIC_RUN_URL","").strip()
    p=urlsplit(value)
    if (p.scheme!="https" or p.hostname!="api.dragonzpyder.xyz" or p.port not in (None,443)
            or p.path!="/v2/agents/operly/run" or p.query or p.fragment or p.username or p.password):
        raise RuntimeError("Registered generic agent endpoint unavailable")
    return value


def alias(provider,name):
    candidate=provider+"_"+re.sub(r"[.:-]","_",name)
    if re.fullmatch(r"[a-z][a-z0-9_]{1,63}",candidate):
        return candidate
    return provider+"_mcp_"+hashlib.sha256((provider+"\x00"+name).encode()).hexdigest()[:24]


def map_receipts(response,approved):
    aliases={alias("ext_operly",name):alias("operly",name) for name in approved}
    if len(aliases)!=len(approved):
        raise RuntimeError("Ambiguous delegated capability aliases")
    def safe_names(values):
        if not isinstance(values,list):
            return []
        return [aliases.get(value,value) for value in values[:80]
                if isinstance(value,str) and (not value.startswith("ext_") or value in aliases)]
    receipts=response.get("execution_receipts")
    if not isinstance(receipts,dict):
        raise RuntimeError("Generic execution receipt missing")
    return {**response,"successful_tools":safe_names(response.get("successful_tools")),
            "execution_receipts":{**receipts,"tool_names":safe_names(receipts.get("tool_names"))}}


async def run_generic(*,tenant_id,subject_id,conversation_id,run_id,prompt,bearer,approved):
    service=os.getenv("OPERLY_DRAGONZPYDER_GENERIC_AGENT_TOKEN","")
    if not enabled() or len(service)<40 or not approved or len(approved)>20:
        raise RuntimeError("Generic agent delegation unavailable")
    request_id=str(uuid5(NAMESPACE_URL,"operly-agent-run:"+str(tenant_id)+":"+str(subject_id)+":"+str(run_id)))
    payload={"request_id":request_id,"tenant_id":str(tenant_id),"subject_id":str(subject_id),
             "conversation_id":str(conversation_id),"prompt":prompt,
             "delegated_token":bearer,"tool_names":sorted(approved)}
    try:
        async with httpx.AsyncClient(timeout=110,follow_redirects=False,trust_env=False) as client:
            reply=await client.post(endpoint(),json=payload,headers={"Authorization":"Bearer "+service})
        if reply.status_code!=200 or len(reply.content)>64000:
            raise RuntimeError("Generic agent execution rejected or outcome unconfirmed")
        response=reply.json()
    except (httpx.HTTPError,ValueError):
        raise RuntimeError("Generic agent execution unavailable or outcome unconfirmed") from None
    if (not isinstance(response,dict) or response.get("request_id")!=request_id
            or response.get("status") not in ("completed","incomplete")
            or response.get("thread_checkpointed") is not True
            or not isinstance(response.get("answer"),str)):
        raise RuntimeError("Generic agent execution evidence missing")
    return map_receipts(response,approved)
