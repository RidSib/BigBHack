from __future__ import annotations

import json
import os
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from app.fab16.auth import resolve_request_auth
from app.fab16.social_analytics import (
    get_social_analytics_report,
    log_fab16_event,
    sync_social_analytics_to_clickhouse,
)

from app.fab16.models import (
    CompetitorAnalyzeRequest,
    JudgeContentRequest,
    PatchDecisionRequest,
    TriageDecisionRequest,
    UpdateIdentityRequest,
    UpsertChannelRequest,
    UpsertPillarRequest,
    UpsertScheduleItemRequest,
    WikiInstructRequest,
)
from app.fab16.services import (
    compile_brand_context,
    delete_schedule_item,
    export_brand_artifact,
    generate_scheduled_batch,
    generate_scheduled_content,
    get_all_brands,
    get_brand_or_raise,
    list_generated_content,
    propose_learning_patch,
    query_knowledge_graph,
    refresh_brand_competitors,
    resolve_triage_finding,
    resolve_wiki_patch,
    run_brand_judge,
    run_competitor_analysis,
    run_wiki_instruction,
    run_wiki_lint,
    update_brand_identity,
    upsert_channel,
    upsert_pillar,
    upsert_schedule_item,
)

fab16_mcp_router = APIRouter(tags=["fab16-mcp"])
MCP_PROTOCOL_VERSION = "2025-03-26"

MCP_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_brands",
        "description": "List all Fab16 Brand Brains with live section statuses and counts.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "get_brand_full",
        "description": "Fetch the complete Brand Brain JSON (identity tokens, wiki pages, competitors, strategy, calendar schedule, generated drafts).",
        "inputSchema": {"type": "object", "properties": {"brand_id": {"type": "string"}}, "required": ["brand_id"]},
    },
    {
        "name": "get_brand_context",
        "description": "Compile task- and channel-scoped brand context (tokens, voice DNA, anti-patterns, relevant wiki pages, exemplars) for an agent.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "task": {"type": "string"},
                "channel": {"type": "string", "enum": ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit", "article"]},
            },
            "required": ["brand_id"],
        },
    },
    {
        "name": "update_brand_identity",
        "description": "Edit brand identity fields (name, tagline, positioning, colors, voice, motion_sonic, anti_patterns). Flags dependent drafts stale and syncs live UI.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "name": {"type": "string"},
                "tagline": {"type": "string"},
                "positioning": {"type": "string"},
                "colors": {"type": "array", "items": {"type": "object"}},
                "voice": {"type": "object"},
                "motion_sonic": {"type": "object"},
                "anti_patterns": {"type": "array", "items": {"type": "object"}},
            },
            "required": ["brand_id"],
        },
    },
    {
        "name": "resolve_triage_finding",
        "description": "Approve ('keep') or quarantine ('quarantine') a Taste Triage finding.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "triage_id": {"type": "string"},
                "decision": {"type": "string", "enum": ["keep", "quarantine"]},
            },
            "required": ["brand_id", "triage_id", "decision"],
        },
    },
    {
        "name": "analyze_competitors",
        "description": "Run live Tavily competitor & content-opening analysis for any topic/URL, or refresh and store competitor intelligence on an existing brand_id.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "url": {"type": "string"},
                "brand_id": {"type": "string", "description": "Optional: if provided, saves results into this brand and wiki:competitor-intel."},
            },
            "required": ["query"],
        },
    },
    {
        "name": "read_wiki_page",
        "description": "Read a specific LLM Wiki page by ID (e.g. wiki:voice-and-language, wiki:competitor-intel) or slug.",
        "inputSchema": {
            "type": "object",
            "properties": {"brand_id": {"type": "string"}, "wiki_id": {"type": "string"}},
            "required": ["brand_id", "wiki_id"],
        },
    },
    {
        "name": "update_wiki_page",
        "description": "Update a Brand Wiki page via natural language ('apply' directly or 'propose' a human-reviewable diff).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "instruction": {"type": "string"},
                "target_wiki_id": {"type": "string"},
                "mode": {"type": "string", "enum": ["propose", "apply"], "default": "propose"},
            },
            "required": ["brand_id", "instruction"],
        },
    },
    {
        "name": "lint_brand_wiki",
        "description": "Audit the Brand Brain for internal contradictions and queue reviewable Wiki Patch Proposals.",
        "inputSchema": {"type": "object", "properties": {"brand_id": {"type": "string"}}, "required": ["brand_id"]},
    },
    {
        "name": "resolve_wiki_patch",
        "description": "Approve or reject a pending Wiki Patch Proposal.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "patch_id": {"type": "string"},
                "decision": {"type": "string", "enum": ["approve", "reject"]},
            },
            "required": ["brand_id", "patch_id", "decision"],
        },
    },
    {
        "name": "record_brand_learning",
        "description": "Submit a newly discovered taste rule or preference as a human-reviewable Wiki Patch Proposal.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "title": {"type": "string"},
                "addition_md": {"type": "string"},
                "target_wiki_id": {"type": "string", "default": "wiki:voice-and-language"},
            },
            "required": ["brand_id", "title", "addition_md"],
        },
    },
    {
        "name": "upsert_pillar",
        "description": "Create or edit a strategic Content Pillar.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "id": {"type": "string"},
                "name": {"type": "string"},
                "thesis": {"type": "string"},
                "proof_style": {"type": "string"},
                "tags": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["brand_id", "name", "thesis"],
        },
    },
    {
        "name": "upsert_channel",
        "description": "Create or edit a Channel Playbook (cadence, posture, format rules, communities).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "channel": {"type": "string", "enum": ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit", "article"]},
                "label": {"type": "string"},
                "cadence": {"type": "string"},
                "posture": {"type": "string"},
                "suggested_communities": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["brand_id", "channel", "label"],
        },
    },
    {
        "name": "list_schedule",
        "description": "List scheduled calendar content items, optionally filtered by week (1-4), channel, status, or tag.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "week": {"type": "integer"},
                "channel": {"type": "string"},
                "status": {"type": "string"},
                "tag": {"type": "string"},
            },
            "required": ["brand_id"],
        },
    },
    {
        "name": "upsert_schedule_item",
        "description": "Create or edit a scheduled content item on the brand calendar (week 1-4, month_day 1-28, linked wiki pages, tags).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "id": {"type": "string"},
                "week": {"type": "integer", "default": 1},
                "day_label": {"type": "string", "default": "Wed"},
                "month_day": {"type": "integer"},
                "channel": {"type": "string", "enum": ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit", "article"]},
                "title": {"type": "string"},
                "hook": {"type": "string"},
                "generation_prompt": {"type": "string"},
                "tone": {"type": "string"},
                "target_subreddit": {"type": "string"},
                "competitive_edge": {"type": "string"},
                "tags": {"type": "array", "items": {"type": "string"}},
                "wiki_links": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["brand_id", "channel", "title", "generation_prompt"],
        },
    },
    {
        "name": "delete_schedule_item",
        "description": "Delete a scheduled item from the brand calendar.",
        "inputSchema": {
            "type": "object",
            "properties": {"brand_id": {"type": "string"}, "item_id": {"type": "string"}},
            "required": ["brand_id", "item_id"],
        },
    },
    {
        "name": "generate_content_item",
        "description": "Generate one scheduled item (brand-checked text draft or VectorReel launch).",
        "inputSchema": {
            "type": "object",
            "properties": {"brand_id": {"type": "string"}, "item_id": {"type": "string"}},
            "required": ["brand_id", "item_id"],
        },
    },
    {
        "name": "generate_content_batch",
        "description": "Run multiple scheduled content generations in parallel (by explicit item_ids, week number, or 'all').",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "item_ids": {"type": "array", "items": {"type": "string"}},
                "week": {"type": "integer", "description": "Optional: generate all items in this week (1-4)."},
                "scope": {"type": "string", "enum": ["selected", "week", "month", "all"]},
            },
            "required": ["brand_id"],
        },
    },
    {
        "name": "list_generated_content",
        "description": "List all generated text drafts (X, Reddit, LinkedIn, Articles) and VectorReels for a brand.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "channel": {"type": "string"},
            },
            "required": ["brand_id"],
        },
    },
    {
        "name": "query_knowledge_graph",
        "description": "Query the interlocking Brand Knowledge Graph (nodes, edges, tags, backlinks), optionally filtered by tag or node_id.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "tag": {"type": "string"},
                "node_id": {"type": "string"},
            },
            "required": ["brand_id"],
        },
    },
    {
        "name": "judge_brand_fit",
        "description": "Run the Two-Layer Brand Taste Judge on any copy/script with deterministic checks, Gemini 4 Neon taste score, escalation level, and rewrite.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "content": {"type": "string"},
                "channel": {"type": "string", "enum": ["vectorreel", "ig_carousel", "x_thread", "linkedin", "reddit", "article"]},
                "include_rewrite": {"type": "boolean", "default": True},
            },
            "required": ["brand_id", "content"],
        },
    },
    {
        "name": "sync_social_analytics",
        "description": "Pull latest YouTube and Instagram account insights, published posts, and retention curves from Zernio and snapshot into ClickHouse Cloud.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string", "description": "Optional fallback brand_id for unattributed posts."},
            },
        },
    },
    {
        "name": "get_social_analytics",
        "description": "Query ClickHouse Cloud for YouTube and Instagram performance, tracked posts, creative DNA attribution, retention curves, and Fab16 activity.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "brand_id": {"type": "string"},
                "platform": {"type": "string", "enum": ["youtube", "instagram"]},
                "days": {"type": "integer", "default": 30},
            },
        },
    },
]


async def _dispatch_tool(name: str, args: dict[str, Any]) -> Any:
    if name == "list_brands":
        return [
            {
                "id": b.id,
                "name": b.name,
                "category": b.category,
                "tagline": b.tokens.tagline,
                "status": b.status,
                "sections": b.sections.model_dump(),
                "wiki_count": len(b.wiki_pages),
                "schedule_count": len(b.schedule),
                "generated_count": sum(1 for s in b.schedule if s.draft),
                "competitor_count": len(b.competitors),
            }
            for b in get_all_brands()
        ]

    if name == "get_brand_full":
        return get_brand_or_raise(args["brand_id"]).model_dump()

    if name == "get_brand_context":
        return compile_brand_context(
            brand_id=args["brand_id"],
            task=args.get("task", "general"),
            channel=args.get("channel"),
        )

    if name == "update_brand_identity":
        payload = {k: v for k, v in args.items() if k != "brand_id"}
        payload["actor"] = "mcp-agent"
        updated = await update_brand_identity(args["brand_id"], UpdateIdentityRequest(**payload))
        return {"brand_id": updated.id, "tokens": updated.tokens.model_dump()}

    if name == "resolve_triage_finding":
        updated = await resolve_triage_finding(
            args["brand_id"], args["triage_id"], TriageDecisionRequest(decision=args["decision"])
        )
        return {"brand_id": updated.id, "triage_findings": [t.model_dump() for t in updated.tokens.triage_findings]}

    if name == "analyze_competitors":
        if args.get("brand_id"):
            updated = await refresh_brand_competitors(args["brand_id"], query=args.get("query"), actor="mcp-agent")
            return {"brand_id": updated.id, "competitors": [c.model_dump() for c in updated.competitors]}
        res = await run_competitor_analysis(CompetitorAnalyzeRequest(query=args["query"], url=args.get("url")))
        return res.model_dump()

    if name == "read_wiki_page":
        brand = get_brand_or_raise(args["brand_id"])
        wid = args["wiki_id"]
        page = next((w for w in brand.wiki_pages if w.id == wid or w.slug == wid), None)
        if not page:
            raise KeyError(f"Wiki page '{wid}' not found")
        return page.model_dump()

    if name == "update_wiki_page":
        updated = await run_wiki_instruction(
            args["brand_id"],
            WikiInstructRequest(
                instruction=args["instruction"],
                target_wiki_id=args.get("target_wiki_id"),
                mode=args.get("mode", "propose"),
                actor="mcp-agent",
            ),
        )
        return {
            "brand_id": updated.id,
            "mode": args.get("mode", "propose"),
            "pending_patches": [p.model_dump() for p in updated.pending_patches if p.status == "pending"][:5],
        }

    if name == "lint_brand_wiki":
        updated = await run_wiki_lint(args["brand_id"])
        return {"pending_patches": [p.model_dump() for p in updated.pending_patches if p.status == "pending"]}

    if name == "resolve_wiki_patch":
        updated = await resolve_wiki_patch(
            args["brand_id"], args["patch_id"], PatchDecisionRequest(decision=args["decision"])
        )
        return {"brand_id": updated.id, "pending_patches": [p.model_dump() for p in updated.pending_patches if p.status == "pending"]}

    if name == "record_brand_learning":
        updated = await propose_learning_patch(
            brand_id=args["brand_id"],
            title=args["title"],
            addition_md=args["addition_md"],
            target_wiki_id=args.get("target_wiki_id", "wiki:voice-and-language"),
            reason="Submitted via Fab16 MCP",
            source="mcp",
        )
        return {"pending_patches": [p.model_dump() for p in updated.pending_patches[:3]]}

    if name == "upsert_pillar":
        updated = await upsert_pillar(
            args["brand_id"],
            UpsertPillarRequest(
                id=args.get("id"),
                name=args["name"],
                thesis=args["thesis"],
                proof_style=args.get("proof_style", ""),
                tags=args.get("tags") or [],
            ),
        )
        return {"pillars": [p.model_dump() for p in updated.pillars]}

    if name == "upsert_channel":
        updated = await upsert_channel(
            args["brand_id"],
            UpsertChannelRequest(
                channel=args["channel"],
                label=args["label"],
                cadence=args.get("cadence", "2x / week"),
                posture=args.get("posture", ""),
                suggested_communities=args.get("suggested_communities") or [],
            ),
        )
        return {"channels": [c.model_dump() for c in updated.channels]}

    if name == "list_schedule":
        brand = get_brand_or_raise(args["brand_id"])
        items = brand.schedule
        if args.get("week") is not None:
            items = [i for i in items if i.week == int(args["week"])]
        if args.get("channel"):
            items = [i for i in items if i.channel == args["channel"]]
        if args.get("status"):
            items = [i for i in items if i.status == args["status"]]
        if args.get("tag"):
            t = args["tag"].lstrip("#").lower()
            items = [i for i in items if t in i.tags]
        return [i.model_dump() for i in items]

    if name == "upsert_schedule_item":
        req = UpsertScheduleItemRequest(
            id=args.get("id"),
            week=int(args.get("week", 1)),
            day_label=args.get("day_label", "Wed"),
            month_day=args.get("month_day"),
            date_label=f"Week {args.get('week', 1)} · {args.get('day_label', 'Wed')}",
            channel=args["channel"],
            title=args["title"],
            hook=args.get("hook", ""),
            generation_prompt=args["generation_prompt"],
            tone=args.get("tone", ""),
            target_subreddit=args.get("target_subreddit"),
            competitive_edge=args.get("competitive_edge", ""),
            tags=args.get("tags") or [],
            wiki_links=args.get("wiki_links") or [],
        )
        updated = await upsert_schedule_item(args["brand_id"], req, actor="mcp-agent")
        return {"brand_id": updated.id, "schedule_count": len(updated.schedule), "latest": updated.schedule[-1].model_dump()}

    if name == "delete_schedule_item":
        updated = await delete_schedule_item(args["brand_id"], args["item_id"], actor="mcp-agent")
        return {"brand_id": updated.id, "schedule_count": len(updated.schedule)}

    if name == "generate_content_item":
        updated = await generate_scheduled_content(args["brand_id"], args["item_id"], actor="mcp-agent")
        item = next(s for s in updated.schedule if s.id == args["item_id"])
        return item.model_dump()

    if name == "generate_content_batch":
        brand = get_brand_or_raise(args["brand_id"])
        item_ids = list(args.get("item_ids") or [])
        if not item_ids:
            scope = args.get("scope", "all")
            if scope == "week" or args.get("week") is not None:
                wk = int(args.get("week", 1))
                item_ids = [s.id for s in brand.schedule if s.week == wk]
            else:
                item_ids = [s.id for s in brand.schedule]
        res = await generate_scheduled_batch(args["brand_id"], item_ids, actor="mcp-agent")
        return {"succeeded": res["succeeded"], "failed": res["failed"]}

    if name == "list_generated_content":
        return list_generated_content(args["brand_id"], channel=args.get("channel"))

    if name == "query_knowledge_graph":
        return query_knowledge_graph(
            brand_id=args["brand_id"],
            tag=args.get("tag"),
            node_id=args.get("node_id"),
        )

    if name == "judge_brand_fit":
        verdict = await run_brand_judge(
            args["brand_id"],
            JudgeContentRequest(
                content=args["content"],
                channel=args.get("channel", "x_thread"),
                include_rewrite=bool(args.get("include_rewrite", True)),
            ),
        )
        return verdict.model_dump()

    if name == "sync_social_analytics":
        return await sync_social_analytics_to_clickhouse(
            fallback_brand_id=args.get("brand_id"),
        )

    if name == "get_social_analytics":
        return await get_social_analytics_report(
            brand_id=args.get("brand_id"),
            platform=args.get("platform"),
            days=int(args.get("days", 30)),
        )

    raise KeyError(f"Unknown MCP tool '{name}'")


@fab16_mcp_router.get("/mcp")
async def mcp_info():
    return {
        "name": "fab16-brand-brain-mcp",
        "version": "2.0.0",
        "protocolVersion": MCP_PROTOCOL_VERSION,
        "transport": "streamable-http-jsonrpc",
        "endpoint": "/mcp",
        "auth": {
            "schemes": ["Bearer <clerk_jwt>", "Bearer <fab16_live_key>", "X-Fab16-Key"],
            "required": os.environ.get("FAB16_REQUIRE_AUTH", "").strip().lower() in ("1", "true", "yes"),
        },
        "tools": [t["name"] for t in MCP_TOOLS],
    }


@fab16_mcp_router.post("/mcp")
async def mcp_jsonrpc(request: Request):
    try:
        resolve_request_auth(request)
    except HTTPException as exc:
        return JSONResponse(
            {"jsonrpc": "2.0", "id": None, "error": {"code": -32001, "message": exc.detail}},
            status_code=exc.status_code,
        )
    body = await request.json()
    req_id = body.get("id")
    method = body.get("method", "")
    params = body.get("params") or {}

    try:
        if method == "initialize":
            result = {
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": {"tools": {"listChanged": False}, "resources": {"listChanged": False}},
                "serverInfo": {"name": "fab16-brand-brain", "version": "2.0.0"},
            }
        elif method in ("notifications/initialized", "ping"):
            result = {}
        elif method == "tools/list":
            result = {"tools": MCP_TOOLS}
        elif method == "tools/call":
            tname = params.get("name", "")
            targs = params.get("arguments") or {}
            data = await _dispatch_tool(tname, targs)
            log_fab16_event(
                event_type="mcp_call",
                brand_id=str(targs.get("brand_id") or ""),
                meta={"tool": tname},
            )
            result = {
                "content": [{"type": "text", "text": json.dumps(data, indent=2)}],
                "structuredContent": data if isinstance(data, dict) else {"result": data},
                "isError": False,
            }
        elif method == "resources/list":
            resources = []
            for b in get_all_brands(limit=15):
                resources.append(
                    {
                        "uri": f"fab16://brand/{b.id}/skill",
                        "name": f"{b.name} — SKILL.md",
                        "mimeType": "text/markdown",
                        "description": f"Complete Brand Brain context skill for {b.name}",
                    }
                )
                resources.append(
                    {
                        "uri": f"fab16://brand/{b.id}/tokens",
                        "name": f"{b.name} — tokens.json",
                        "mimeType": "application/json",
                        "description": f"Executable visual, motion, and voice tokens for {b.name}",
                    }
                )
            result = {"resources": resources}
        elif method == "resources/read":
            uri = str(params.get("uri", ""))
            parts = uri.replace("fab16://brand/", "").split("/")
            if len(parts) < 2:
                raise ValueError(f"Invalid resource URI: {uri}")
            text, mime = export_brand_artifact(parts[0], parts[1])
            result = {"contents": [{"uri": uri, "mimeType": mime, "text": text}]}
        else:
            return JSONResponse(
                {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Method not found: {method}"}},
                status_code=200,
            )

        return JSONResponse({"jsonrpc": "2.0", "id": req_id, "result": result})
    except Exception as exc:
        return JSONResponse(
            {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32000, "message": str(exc)}},
            status_code=200,
        )
