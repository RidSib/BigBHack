from __future__ import annotations

import re
from collections import defaultdict

from app.fab16.models import (
    BrandBrain,
    GraphEdge,
    GraphNode,
    KnowledgeGraphPayload,
    TagSummary,
)

WIKILINK_RE = re.compile(r"\[\[([a-zA-Z0-9:_\-/]+)\]\]")


def normalize_tag(tag: str) -> str:
    cleaned = re.sub(r"[^a-z0-9\-]+", "-", tag.strip().lower().lstrip("#")).strip("-")
    return cleaned


def extract_wikilinks(markdown_text: str, valid_ids: set[str]) -> list[str]:
    found: list[str] = []
    for raw in WIKILINK_RE.findall(markdown_text or ""):
        cand = raw if raw.startswith("wiki:") else f"wiki:{raw.split('/')[-1]}"
        if cand in valid_ids and cand not in found:
            found.append(cand)
        elif raw in valid_ids and raw not in found:
            found.append(raw)
    return found


def build_knowledge_graph(brand: BrandBrain) -> KnowledgeGraphPayload:
    """Build a crisp 3-column interlocking Knowledge Graph + Tag Index + Backlinks."""
    nodes: list[GraphNode] = []
    edges: list[GraphEdge] = []
    edge_keys: set[tuple[str, str, str]] = set()
    backlinks: dict[str, list[dict[str, str]]] = defaultdict(list)

    accent_hex = next((c.hex for c in brand.tokens.colors if c.role == "accent"), "#F5C518")

    node_map: dict[str, GraphNode] = {}

    def add_node(node: GraphNode) -> None:
        node.tags = sorted({normalize_tag(t) for t in node.tags if normalize_tag(t)})
        if node.id not in node_map:
            node_map[node.id] = node
            nodes.append(node)

    def add_edge(src: str, dst: str, relation: str, shared_tags: list[str] | None = None) -> None:
        if src == dst or src not in node_map or dst not in node_map:
            return
        key = (src, dst, relation)
        if key in edge_keys:
            return
        edge_keys.add(key)
        s_tags = set(node_map[src].tags)
        d_tags = set(node_map[dst].tags)
        merged_tags = sorted(s_tags.intersection(d_tags) | {normalize_tag(t) for t in (shared_tags or []) if normalize_tag(t)})
        edges.append(
            GraphEdge(
                id=f"e:{src}->{dst}:{relation}",
                source=src,
                target=dst,
                relation=relation,
                tags=merged_tags,
            )
        )
        # Track backlinks on the target/source wiki or pillar node
        dst_node = node_map[dst]
        src_node = node_map[src]
        if src_node.kind in ("wiki", "identity", "pillar", "channel", "audience"):
            backlinks[src].append(
                {
                    "id": dst_node.id,
                    "label": dst_node.label,
                    "kind": dst_node.kind,
                    "channel": dst_node.channel or "",
                }
            )

    # Column 0: Identity & Core LLM Wiki Pages
    wiki_ids = {p.id for p in brand.wiki_pages}
    for page in brand.wiki_pages:
        col = 0 if page.layer in ("identity", "memory", "sources") else 1
        kind = "wiki" if page.layer != "memory" else "memory"
        if page.layer == "strategy" and page.slug in ("content-pillars", "channels", "audiences", "content-plan"):
            # Strategy overview wiki pages still appear cleanly in column 0 as governing docs
            col = 0
            kind = "wiki"
        add_node(
            GraphNode(
                id=page.id,
                label=page.title,
                sublabel=f"{page.layer} · wiki",
                kind=kind,  # type: ignore[arg-type]
                column=col,
                status=page.status,
                tags=list(page.tags),
                accent=accent_hex if page.layer == "identity" else None,
                ref_id=page.id,
            )
        )

    # Column 1: Strategy Hubs (Pillars, Audiences, Channels)
    for pillar in brand.pillars:
        add_node(
            GraphNode(
                id=pillar.id,
                label=pillar.name,
                sublabel="content pillar",
                kind="pillar",
                column=1,
                status=brand.sections.strategy.status,
                tags=list(pillar.tags),
                accent=accent_hex,
                ref_id=pillar.id,
            )
        )

    for chan in brand.channels:
        add_node(
            GraphNode(
                id=chan.id,
                label=chan.label,
                sublabel=f"channel · {chan.cadence}",
                kind="channel",
                column=1,
                status=brand.sections.strategy.status,
                channel=chan.channel,
                tags=list(chan.tags) + [chan.channel],
                ref_id=chan.id,
            )
        )

    for aud in brand.audiences:
        add_node(
            GraphNode(
                id=aud.id,
                label=aud.name,
                sublabel="audience",
                kind="audience",
                column=1,
                status=brand.sections.strategy.status,
                tags=list(aud.tags),
                ref_id=aud.id,
            )
        )

    # Column 2: Scheduled Content Items
    chan_by_type = {c.channel: c.id for c in brand.channels}
    for item in brand.schedule:
        add_node(
            GraphNode(
                id=item.id,
                label=item.title,
                sublabel=f"W{item.week} {item.day_label} · {item.channel.replace('_', ' ')}",
                kind="schedule",
                column=2,
                status=item.status,
                channel=item.channel,
                tags=list(item.tags) + [item.channel, item.mood, f"week-{item.week}"],
                accent=accent_hex if item.status in ("drafted", "brand_checked", "ready") else None,
                ref_id=item.id,
            )
        )

    # Wire edges: Wiki -> Wiki (explicit + inline [[wikilinks]])
    for page in brand.wiki_pages:
        linked = list(page.links) + extract_wikilinks(page.content_md, wiki_ids)
        for target in linked:
            if target in node_map and target != page.id:
                add_edge(page.id, target, "references")

    # Wire edges: Wiki -> Strategy Hubs
    for pillar in brand.pillars:
        for wid in pillar.wiki_links or ["wiki:content-pillars", "wiki:essence"]:
            if wid in node_map:
                add_edge(wid, pillar.id, "defines")

    for chan in brand.channels:
        for wid in chan.wiki_links or ["wiki:channels", "wiki:voice-and-language"]:
            if wid in node_map:
                add_edge(wid, chan.id, "governs")

    for aud in brand.audiences:
        for wid in aud.wiki_links or ["wiki:audiences", "wiki:essence"]:
            if wid in node_map:
                add_edge(wid, aud.id, "targets")

    # Wire edges: Strategy & Wiki -> Scheduled Content Items
    for item in brand.schedule:
        if item.pillar_id and item.pillar_id in node_map:
            add_edge(item.pillar_id, item.id, "inspires", item.tags)
        if item.audience_id and item.audience_id in node_map:
            add_edge(item.audience_id, item.id, "reaches", item.tags)
        ch_node_id = chan_by_type.get(item.channel)
        if ch_node_id and ch_node_id in node_map:
            add_edge(ch_node_id, item.id, "formats", item.tags)
        for wid in item.wiki_links:
            if wid in node_map:
                add_edge(wid, item.id, "guides", item.tags)

    # Aggregate tag counts
    tag_total: dict[str, int] = defaultdict(int)
    tag_sched: dict[str, int] = defaultdict(int)
    tag_wiki: dict[str, int] = defaultdict(int)
    for n in nodes:
        for t in n.tags:
            tag_total[t] += 1
            if n.kind == "schedule":
                tag_sched[t] += 1
            elif n.kind in ("wiki", "memory", "identity"):
                tag_wiki[t] += 1

    tags = [
        TagSummary(
            tag=t,
            count=cnt,
            schedule_count=tag_sched[t],
            wiki_count=tag_wiki[t],
        )
        for t, cnt in sorted(tag_total.items(), key=lambda kv: (-tag_sched[kv[0]], -kv[1], kv[0]))
    ]

    return KnowledgeGraphPayload(
        brand_id=brand.id,
        nodes=nodes,
        edges=edges,
        tags=tags[:30],
        backlinks=dict(backlinks),
    )


def mark_dependent_schedules_stale(brand: BrandBrain, changed_ids: set[str], reason: str) -> list[str]:
    """Ripple indicator: mark drafted/ready scheduled items whose linked wiki/identity/pillar changed."""
    affected: list[str] = []
    for item in brand.schedule:
        if item.status not in ("drafted", "brand_checked", "ready"):
            continue
        deps = set(item.wiki_links)
        if item.pillar_id:
            deps.add(item.pillar_id)
        if item.audience_id:
            deps.add(item.audience_id)
        if deps.intersection(changed_ids) or "identity:all" in changed_ids:
            item.status = "stale"
            item.stale_reason = reason
            affected.append(item.id)
    return affected
