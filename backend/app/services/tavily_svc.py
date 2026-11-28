from __future__ import annotations

import asyncio
import re
from tavily import TavilyClient

from app.config import settings
from app.models import ResearchSource

URL_RE = re.compile(r"https?://[^\s<>\"']+", re.IGNORECASE)


def _research_sync(topic: str) -> tuple[str, list[ResearchSource]]:
    if not settings.tavily_api_key:
        return f"Topic: {topic}", []

    client = TavilyClient(api_key=settings.tavily_api_key)
    sources: list[ResearchSource] = []
    chunks: list[str] = []

    urls = URL_RE.findall(topic)
    if urls:
        try:
            extracted = client.extract(urls=urls[:2])
            for item in extracted.get("results", []):
                url = item.get("url", "")
                raw = (item.get("raw_content") or "")[:3000].strip()
                if raw:
                    chunks.append(f"[Extracted Page {url}]\n{raw}")
                    sources.append(ResearchSource(title=url, url=url, snippet=raw[:220]))
        except Exception as exc:
            chunks.append(f"[URL extract note: {exc}]")

    # Always run a quick web search for fresh numbers, comparisons, and geography
    search_query = topic if not urls else f"{topic} key facts statistics overview"
    try:
        res = client.search(
            query=search_query[:380],
            search_depth="basic",
            max_results=5,
            include_answer=True,
        )
        answer = (res.get("answer") or "").strip()
        if answer:
            chunks.append(f"[Tavily Summary]\n{answer}")
        for r in res.get("results", [])[:5]:
            title = (r.get("title") or "").strip()
            url = (r.get("url") or "").strip()
            content = (r.get("content") or "").strip()
            if content:
                chunks.append(f"- {title} ({url}): {content[:550]}")
            if url and not any(s.url == url for s in sources):
                sources.append(ResearchSource(title=title or url, url=url, snippet=content[:220]))
    except Exception as exc:
        chunks.append(f"[Search fallback: {exc}]")

    facts_text = "\n\n".join(chunks) if chunks else f"Topic: {topic}"
    return facts_text[:7000], sources[:5]


async def research_topic(topic: str) -> tuple[str, list[ResearchSource]]:
    return await asyncio.to_thread(_research_sync, topic)
