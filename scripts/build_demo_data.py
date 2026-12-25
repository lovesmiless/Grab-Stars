#!/usr/bin/env python3
"""Build the bundled demo dataset shown before the first real scheduled run.

The demo uses live GitHub repository metadata (cached in scripts/demo_repos.json)
and deterministic synthetic daily star deltas. It is clearly marked with
``"demo": true`` in manifest.json, which the dashboard displays as a badge.

Usage:
    python scripts/build_demo_data.py            # rebuild from cached metadata
    python scripts/build_demo_data.py --refresh  # refresh curated metadata first
"""

from __future__ import annotations

import argparse
import json
import math
import random
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import scraper  # noqa: E402

DEMO_REPOS_PATH = ROOT / "scripts" / "demo_repos.json"
DATA_DIR = ROOT / "data"
DEMO_DAYS = 35
CACHE_FIELDS = (
    "full_name", "html_url", "description", "language", "topics", "stargazers_count",
    "forks_count", "fork", "archived", "is_template", "pushed_at",
)
CURATED_REPOS = [
    # AI 与大模型
    "langchain-ai/langchain", "crewAIInc/crewAI", "open-webui/open-webui",
    "chroma-core/chroma", "milvus-io/milvus", "qdrant/qdrant",
    "huggingface/diffusers", "Comfy-Org/ComfyUI", "openai/whisper",
    "vllm-project/vllm", "triton-inference-server/server", "ggml-org/llama.cpp",
    # 开发与工程
    "react/react", "vuejs/core", "vercel/next.js",
    "fastapi/fastapi", "django/django", "nestjs/nest",
    "kubernetes/kubernetes", "hashicorp/terraform", "argoproj/argo-cd",
    "redis/redis", "pingcap/tidb", "clickhouse/clickhouse",
    "ohmyzsh/ohmyzsh", "junegunn/fzf", "BurntSushi/ripgrep",
    "vitest-dev/vitest", "aquasecurity/trivy", "zaproxy/zaproxy",
    # 数据与内容
    "scrapy/scrapy", "apify/crawlee", "unclecode/crawl4ai",
    "apache/echarts", "plotly/plotly.py", "streamlit/streamlit",
    "laurent22/joplin", "siyuan-note/siyuan", "requarks/wiki",
    "FFmpeg/FFmpeg", "obsproject/obs-studio", "videojs/video.js",
    # 硬件与专项
    "home-assistant/core", "espressif/esp-idf", "platformio/platformio-core",
    "flutter/flutter", "react/react-native", "expo/expo",
    "godotengine/godot", "bevyengine/bevy", "pygame/pygame",
    "ethereum/go-ethereum", "bitcoin/bitcoin", "OpenZeppelin/openzeppelin-contracts",
]

# The curated list is grouped in threes, following BUILTIN_CATEGORIES order.
# Seed cards use this human-reviewed category so the demo has exactly three
# projects in every field; live scrapes continue to use the keyword classifier.
SEED_CATEGORY_BY_REPO = {
    name.lower(): scraper.BUILTIN_CATEGORIES[index // 3]["id"]
    for index, name in enumerate(CURATED_REPOS)
}
assert len(CURATED_REPOS) == len(scraper.BUILTIN_CATEGORIES) * 3


def trimmed(raw: dict) -> dict:
    return {key: raw.get(key) for key in CACHE_FIELDS}


def batches_of_repos(names: list[str]) -> list[list[str]]:
    """Keep each OR-query comfortably below GitHub's 256-character query limit."""
    batches: list[list[str]] = []
    current: list[str] = []
    for name in names:
        candidate = current + [name]
        if current and len(" ".join(f"repo:{item}" for item in candidate)) > 235:
            batches.append(current)
            current = [name]
        else:
            current = candidate
    if current:
        batches.append(current)
    return batches


def refresh_pool() -> list[dict]:
    """Fetch current metadata for the curated 54-repository demo set."""
    client = scraper.GitHubClient(max_wait=70.0)
    by_name: dict[str, dict] = {}
    try:
        for batch in batches_of_repos(CURATED_REPOS):
            query = " ".join(f"repo:{name}" for name in batch)
            items, _total = client.search_repositories(query, per_page=100, page=1)
            for item in items:
                name = item.get("full_name")
                if name:
                    by_name[name.lower()] = trimmed(item)
            print(f"Fetched {len(items)} repos from a {len(batch)}-repository batch")
    finally:
        client.close()
    missing = [name for name in CURATED_REPOS if name.lower() not in by_name]
    if missing:
        raise SystemExit("GitHub Search did not return: " + ", ".join(missing))
    return [by_name[name.lower()] for name in CURATED_REPOS]


def build_demo() -> None:
    repos = json.loads(DEMO_REPOS_PATH.read_text(encoding="utf-8"))
    now = datetime.now(timezone.utc).replace(microsecond=0)
    today = now.date()
    start = today - timedelta(days=DEMO_DAYS - 1)
    defs = scraper.BUILTIN_CATEGORIES
    cfg = scraper.normalize_config(scraper.DEFAULT_CONFIG)

    # Remove the previous generated dataset (shards + manifest) before rebuilding.
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    for path in scraper.discover_shards(DATA_DIR):
        path.unlink()
    (DATA_DIR / "manifest.json").unlink(missing_ok=True)

    records_by_day: dict[str, list[dict]] = defaultdict(list)
    for raw in repos:
        project, reason, _ranking = scraper.evaluate_candidate(
            raw, cfg, today, {}, defs, scraper.iso_z(now)
        )
        if project is None:
            raise SystemExit(f"Demo repo {raw.get('full_name')} no longer passes defaults: {reason}")
        project["category"] = SEED_CATEGORY_BY_REPO[project["name"].lower()]
        end_stars = int(raw["stargazers_count"])
        gains: dict[str, int] = {}
        cursor = start
        while cursor <= today:
            rng = random.Random(f"{project['name']}|{cursor.isoformat()}")
            base = max(2.0, math.sqrt(max(end_stars, 200)))
            gain = max(2, int(round(base * (0.28 + rng.random() * 1.15))))
            gains[cursor.isoformat()] = gain
            cursor += timedelta(days=1)
        stars = end_stars - sum(gains.values())
        if stars < 100:
            raise SystemExit(f"Not enough stars to synthesize demo history for {project['name']}")
        for day in sorted(gains):
            stars += gains[day]
            record = {
                "name": project["name"],
                "url": project["url"],
                "description": project["description"],
                "language": project["language"],
                "category": project["category"],
                "tags": project["tags"],
                "stars": stars,
                "forks": project["forks"],
                "today_stars": gains[day],
                "archived": project["archived"],
                "is_fork": project["is_fork"],
                "pushed_at": project["pushed_at"],
                "date": day,
                "updated_at": scraper.iso_z(now) if day == today.isoformat() else f"{day}T23:50:00Z",
            }
            records_by_day[day].append(record)
    for day in records_by_day:
        records_by_day[day].sort(key=lambda item: (-item["stars"], item["name"].lower()))

    months: dict[str, dict[str, list[dict]]] = defaultdict(dict)
    for day, records in records_by_day.items():
        months[day[:7]][day] = records
    threshold_bytes = int(cfg["storage"]["shard_threshold_mb"] * 1024 * 1024)
    for month in sorted(months):
        infos = scraper.write_month_shards(
            DATA_DIR, month, months[month], threshold_bytes, scraper.iso_z(now)
        )
        print(f"Wrote {month}: {', '.join(info['filename'] for info in infos)}")
    manifest = scraper.finalize_manifest(DATA_DIR, cfg, scraper.iso_z(now), demo=True)
    counts = Counter(
        record["category"] for records in records_by_day.values() for record in records
    )
    print(f"Demo dataset: {len(repos)} repos x {DEMO_DAYS} days, months={manifest['available_months']}")
    print(f"Total size: {manifest['total_size_bytes'] / 1024:.1f} KiB")
    for category in defs:
        print(f"  {category['label']}: {counts.get(category['id'], 0)}")


def main() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="refresh curated repo metadata from GitHub Search")
    args = parser.parse_args()
    if args.refresh or not DEMO_REPOS_PATH.exists():
        pool = refresh_pool()
        DEMO_REPOS_PATH.write_text(
            json.dumps(pool, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n"
        )
        print(f"Cached {len(pool)} demo repositories in {DEMO_REPOS_PATH.name}")
    build_demo()


if __name__ == "__main__":
    main()
