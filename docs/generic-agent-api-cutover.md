# Provider-neutral agent API cutover

Operly owns Personal and Workspace authorization and issues short-lived MCP
delegations. This opt-in adapter uses DragonZpyder's generic agent API rather
than an Operly-specific route. The existing service-proof validator accepts
the fixed provider-neutral header as an alias, not a bypass.

Required configuration after the corresponding DragonZpyder PR is deployed:
- Register caller ID operly with exact MCP endpoint, independent inbound
  service token, delegation_proof=true and conversation_checkpoints=true.
- Configure the outbound proof to match Operly's existing MCP service proof.
- Set OPERLY_DRAGONZPYDER_GENERIC_RUN_URL to the generic endpoint and
  OPERLY_DRAGONZPYDER_GENERIC_AGENT_TOKEN to the matching inbound token.
- Enable OPERLY_DRAGONZPYDER_GENERIC_AGENT_API_ENABLED only after staging
  verifies Personal/Workspace membership, tool effects, revocation, receipts,
  and existing conversation history migration.

This is a code migration candidate, not a production cutover. The old
checkpoint namespace differs; history migration is still required. Do not
automatically fall back to legacy execution after any uncertain outcome.
The existing business workflow driver remains separate until its migration
is qualified; it must not dispatch the same work through both engines.
