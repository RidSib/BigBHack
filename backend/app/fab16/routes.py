from __future__ import annotations

import asyncio
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import BaseModel

from app.fab16.auth import (
    create_mcp_api_key,
    list_mcp_api_keys,
    resolve_request_auth,
    revoke_mcp_api_key,
)

from app.fab16.models import (
    BatchGenerateRequest,
    BlueprintDraftRequest,
    BlueprintRefineRequest,
    CompetitorAnalyzeRequest,
    CreateBrandRequest,
    CreateCampaignRequest,
    IntakeAnalyzeRequest,
    JudgeContentRequest,
    PatchDecisionRequest,
    RegenerateComponentRequest,
    ToggleAutoPostRequest,
    ToggleItemOutroRequest,
    TriageDecisionRequest,
    UpdateIdentityRequest,
    UpdateWikiPageRequest,
    UpsertChannelRequest,
    UpsertPillarRequest,
    UpsertScheduleItemRequest,
    WikiInstructRequest,
)
from app.fab16.services import (
    compile_brand_context,
    create_brand_brain,
    create_brand_campaign,
    delete_brand_brain,
    delete_schedule_item,
    export_brand_artifact,
    generate_scheduled_batch,
    generate_scheduled_content,
    get_all_brands,
    get_brand_or_raise,
    list_generated_content,
    propose_learning_patch,
    query_knowledge_graph,
    recreate_brand_brain,
    refresh_brand_competitors,
    refresh_brand_logo,
    regenerate_component,
    resolve_triage_finding,
    resolve_wiki_patch,
    run_blueprint_draft,
    run_blueprint_refine,
    run_brand_judge,
    run_competitor_analysis,
    run_intake_analysis,
    run_wiki_instruction,
    run_wiki_lint,
    sync_brand_autopost,
    toggle_brand_auto_post,
    toggle_schedule_item_outro,
    update_brand_identity,
    update_wiki_page,
    upsert_channel,
    upsert_pillar,
    upsert_schedule_item,
)
from app.fab16.social_analytics import (
    get_social_analytics_report,
    log_fab16_event,
    propose_social_learning_patch,
    run_readonly_clickhouse_sql,
    sync_social_analytics_to_clickhouse,
)
from app.fab16.storage import load_brand, subscribe_brand, unsubscribe_brand

fab16_router = APIRouter(
    prefix="/api/brands",
    tags=["fab16"],
    dependencies=[Depends(resolve_request_auth)],
)


class CreateMcpKeyPayload(BaseModel):
    name: str = "MCP Agent Key"


@fab16_router.get("/auth/me")
async def get_auth_me(request: Request):
    ident = resolve_request_auth(request)
    return ident.model_dump()


@fab16_router.get("/auth/keys")
async def get_auth_mcp_keys(request: Request):
    ident = resolve_request_auth(request)
    return {"keys": list_mcp_api_keys(ident)}


@fab16_router.post("/auth/keys")
async def post_auth_mcp_key(req: CreateMcpKeyPayload, request: Request):
    ident = resolve_request_auth(request)
    return create_mcp_api_key(req.name, ident)


@fab16_router.delete("/auth/keys/{key_id}")
async def delete_auth_mcp_key(key_id: str, request: Request):
    ident = resolve_request_auth(request)
    deleted = revoke_mcp_api_key(key_id, ident)
    if not deleted:
        raise HTTPException(status_code=404, detail="API key not found")
    return {"revoked": True, "id": key_id}


@fab16_router.get("/analytics/social")
async def get_social_analytics(
    brand_id: str | None = None,
    platform: str | None = None,
    days: int = 30,
):
    return await get_social_analytics_report(
        brand_id=brand_id,
        platform=platform,
        days=days,
    )


@fab16_router.post("/analytics/social/sync")
async def post_sync_social_analytics(brand_id: str | None = None):
    return await sync_social_analytics_to_clickhouse(fallback_brand_id=brand_id)


class ClickhouseSqlPayload(BaseModel):
    query: str


@fab16_router.post("/analytics/sql")
async def post_clickhouse_sql(req: ClickhouseSqlPayload):
    try:
        return await run_readonly_clickhouse_sql(req.query)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/intake/analyze")
async def post_intake_analyze(req: IntakeAnalyzeRequest):
    try:
        res = await run_intake_analysis(req.input_text, req.url)
        return res.model_dump()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/intake/blueprint")
async def post_intake_blueprint(req: BlueprintDraftRequest):
    try:
        bp = await run_blueprint_draft(req)
        return bp.model_dump()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/intake/blueprint/refine")
async def post_intake_blueprint_refine(req: BlueprintRefineRequest):
    try:
        bp = await run_blueprint_refine(req)
        return bp.model_dump()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/competitors/analyze")
async def post_analyze_competitors(req: CompetitorAnalyzeRequest):
    try:
        res = await run_competitor_analysis(req)
        return res.model_dump()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/{brand_id}/competitors/refresh")
async def post_refresh_brand_competitors(brand_id: str, query: str | None = None):
    try:
        updated = await refresh_brand_competitors(brand_id, query=query)
        return updated.model_dump()
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/{brand_id}/logo/refresh")
async def post_refresh_brand_logo(brand_id: str, url: str | None = None):
    try:
        updated = await refresh_brand_logo(brand_id, url=url)
        return updated.model_dump()
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/{brand_id}/schedule/generate-batch")
async def post_generate_schedule_batch(brand_id: str, req: BatchGenerateRequest):
    try:
        return await generate_scheduled_batch(brand_id, req.item_ids)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.get("/{brand_id}/generated")
async def get_brand_generated_content(brand_id: str, channel: str | None = None):
    try:
        return {"items": list_generated_content(brand_id, channel=channel)}
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")


@fab16_router.get("")
async def get_brands(limit: int = 30):
    return {"brands": [b.model_dump() for b in get_all_brands(limit=limit)]}


@fab16_router.post("")
async def post_create_brand(req: CreateBrandRequest, request: Request):
    try:
        ident = resolve_request_auth(request)
        brand = await create_brand_brain(req, owner_id=ident.user_id, org_id=ident.org_id)
        return brand.model_dump()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.get("/{brand_id}")
async def get_brand(brand_id: str):
    try:
        return get_brand_or_raise(brand_id).model_dump()
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")


@fab16_router.delete("/{brand_id}")
async def delete_brand_route(brand_id: str):
    try:
        return await delete_brand_brain(brand_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")


class RecreateBrandPayload(BaseModel):
    scope: str = "identity"  # "identity" | "full"
    instruction: str | None = None


@fab16_router.post("/{brand_id}/recreate")
async def post_recreate_brand(brand_id: str, req: RecreateBrandPayload):
    try:
        scope = "full" if req.scope == "full" else "identity"
        updated = await recreate_brand_brain(
            brand_id,
            scope=scope,
            instruction=req.instruction,
        )
        return updated.model_dump()
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.get("/{brand_id}/events")
async def stream_brand_events(brand_id: str):
    try:
        get_brand_or_raise(brand_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")

    q = subscribe_brand(brand_id)

    async def event_gen():
        try:
            current = load_brand(brand_id)
            if current:
                yield f"data: {current.model_dump_json()}\n\n"
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=15.0)
                    yield f"data: {msg}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            unsubscribe_brand(brand_id, q)

    return StreamingResponse(event_gen(), media_type="text/event-stream")


@fab16_router.get("/{brand_id}/graph")
async def get_brand_graph(brand_id: str, tag: str | None = None, node_id: str | None = None):
    try:
        return query_knowledge_graph(brand_id, tag=tag, node_id=node_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")


@fab16_router.get("/{brand_id}/context")
async def get_brand_context_route(brand_id: str, task: str = "general", channel: str | None = None):
    try:
        return compile_brand_context(brand_id, task=task, channel=channel)
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")


@fab16_router.get("/{brand_id}/export/{fmt}")
async def get_brand_export(brand_id: str, fmt: str):
    try:
        content, media_type = export_brand_artifact(brand_id, fmt)
        return PlainTextResponse(content, media_type=media_type)
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.patch("/{brand_id}/identity")
async def patch_brand_identity(brand_id: str, req: UpdateIdentityRequest):
    try:
        updated = await update_brand_identity(brand_id, req)
        return updated.model_dump()
    except KeyError:
        raise HTTPException(status_code=404, detail="Brand not found")


@fab16_router.post("/{brand_id}/triage/{triage_id}")
async def post_triage_decision(brand_id: str, triage_id: str, req: TriageDecisionRequest):
    try:
        updated = await resolve_triage_finding(brand_id, triage_id, req)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@fab16_router.patch("/{brand_id}/wiki/{wiki_id}")
async def patch_wiki_page(brand_id: str, wiki_id: str, req: UpdateWikiPageRequest):
    try:
        updated = await update_wiki_page(brand_id, wiki_id, req)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@fab16_router.post("/{brand_id}/wiki/instruct")
async def post_wiki_instruct(brand_id: str, req: WikiInstructRequest):
    try:
        updated = await run_wiki_instruction(brand_id, req)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/{brand_id}/wiki/lint")
async def post_wiki_lint(brand_id: str):
    try:
        updated = await run_wiki_lint(brand_id)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/{brand_id}/patches/{patch_id}")
async def post_patch_decision(brand_id: str, patch_id: str, req: PatchDecisionRequest):
    try:
        updated = await resolve_wiki_patch(brand_id, patch_id, req)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


class LearningPatchPayload(BaseModel):
    title: str
    addition_md: str
    target_wiki_id: str = "wiki:voice-and-language"
    reason: str = "Captured from Brand Taste Judge"
    tags: list[str] = []


@fab16_router.post("/{brand_id}/patches")
async def post_create_learning_patch(brand_id: str, req: LearningPatchPayload):
    try:
        updated = await propose_learning_patch(
            brand_id=brand_id,
            title=req.title,
            addition_md=req.addition_md,
            target_wiki_id=req.target_wiki_id,
            reason=req.reason,
            tags=req.tags,
        )
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@fab16_router.post("/{brand_id}/pillars")
async def post_upsert_pillar(brand_id: str, req: UpsertPillarRequest):
    try:
        updated = await upsert_pillar(brand_id, req)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@fab16_router.post("/{brand_id}/channels")
async def post_upsert_channel(brand_id: str, req: UpsertChannelRequest):
    try:
        updated = await upsert_channel(brand_id, req)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@fab16_router.post("/{brand_id}/schedule")
async def post_upsert_schedule(brand_id: str, req: UpsertScheduleItemRequest):
    try:
        updated = await upsert_schedule_item(brand_id, req)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@fab16_router.post("/{brand_id}/campaigns")
async def post_create_campaign(brand_id: str, req: CreateCampaignRequest):
    try:
        return await create_brand_campaign(brand_id, req)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.patch("/{brand_id}/auto-post")
async def patch_brand_auto_post(brand_id: str, req: ToggleAutoPostRequest):
    try:
        return await toggle_brand_auto_post(brand_id, req)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/{brand_id}/auto-post/sync")
async def post_sync_brand_auto_post(brand_id: str, timezone: str = "Europe/Berlin"):
    try:
        return await sync_brand_autopost(brand_id, timezone_name=timezone)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.delete("/{brand_id}/schedule/{item_id}")
async def delete_schedule_route(brand_id: str, item_id: str):
    try:
        updated = await delete_schedule_item(brand_id, item_id)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@fab16_router.post("/{brand_id}/schedule/{item_id}/generate")
async def post_generate_schedule_item(brand_id: str, item_id: str):
    try:
        updated = await generate_scheduled_content(brand_id, item_id)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.patch("/{brand_id}/schedule/{item_id}/outro")
async def patch_schedule_item_outro(brand_id: str, item_id: str, req: ToggleItemOutroRequest):
    try:
        updated = await toggle_schedule_item_outro(brand_id, item_id, req)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/{brand_id}/judge")
async def post_judge_content(brand_id: str, req: JudgeContentRequest):
    try:
        verdict = await run_brand_judge(brand_id, req)
        log_fab16_event(
            event_type="taste_judge",
            brand_id=brand_id,
            channel=req.channel,
            score=float(verdict.score),
            meta={"escalation": verdict.escalation},
        )
        return verdict.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/{brand_id}/analytics/learn")
async def post_brand_analytics_learn(brand_id: str):
    try:
        return await propose_social_learning_patch(brand_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@fab16_router.post("/{brand_id}/regenerate")
async def post_regenerate_component(brand_id: str, req: RegenerateComponentRequest):
    try:
        updated = await regenerate_component(brand_id, req)
        return updated.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
