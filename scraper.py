#!/usr/bin/env python3
"""Grab Stars: fetch GitHub repositories, rank/filter them, and maintain the
monthly JSON dataset consumed by the static dashboard.

The script deliberately uses only the official GitHub REST API. GitHub does
not expose a Trending API, so period star gains are calculated from the
snapshot history already stored in ``data/``.
"""

from __future__ import annotations

import argparse
import copy
import json
import logging
import math
import os
import re
import sys
import tempfile
import time
from collections import Counter, defaultdict
from datetime import date as date_type
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping, Sequence

import requests


LOGGER = logging.getLogger("grabstars")

ROOT = Path(__file__).resolve().parent
DEFAULT_CONFIG_PATH = ROOT / "config" / "scraper.json"
DEFAULT_CATEGORIES_PATH = ROOT / "config" / "categories.json"
DEFAULT_DATA_DIR = ROOT / "data"

GITHUB_API = "https://api.github.com"
GITHUB_SEARCH_URL = f"{GITHUB_API}/search/repositories"
SCHEMA_VERSION = 1
MAX_SHARD_MB = 90.0
MAX_ONLINE_BYTES = 1024**3
PERIOD_DAYS = {"day": 1, "week": 7, "month": 30}
SHARD_FILE_RE = re.compile(r"^(\d{4}-\d{2})(?:_part(\d+))?\.json$")


# Keyword definitions are the single source of truth. `scripts/export_defaults.py`
# exports them to config/categories.json for the frontend.
BUILTIN_CATEGORIES: list[dict[str, Any]] = [
    {
        "id": "llm_agent",
        "label": "LLM/Agent",
        "group": "AI 与大模型",
        "color": "#b8f24a",
        "keywords": [
            "llm", "llms", "large language model", "large language models",
            "language model", "language models", "ai agent", "ai agents",
            "agentic", "agent framework", "agents", "chatbot", "chat bot",
            "chat interface", "mcp", "model context protocol",
            "prompt engineering", "prompts", "copilot", "ai assistant",
            "conversational ai", "multi-agent", "multi agent", "function calling",
            "tool calling", "langchain", "llamaindex", "llama index", "open-webui",
            "chatgpt", "gpt-4", "claude", "gemini", "ai chat", "ai workspace",
        ],
    },
    {
        "id": "rag_vector",
        "label": "RAG/向量库",
        "group": "AI 与大模型",
        "color": "#2dd4bf",
        "keywords": [
            "rag", "retrieval augmented generation", "retrieval-augmented generation",
            "retrieval augmented", "vector database", "vector db", "vector store",
            "vector search", "vector index", "embedding", "embeddings",
            "semantic search", "similarity search", "milvus", "faiss", "qdrant",
            "chroma", "pgvector", "weaviate", "knowledge retrieval",
            "document retrieval", "document processing", "hybrid search",
        ],
    },
    {
        "id": "multimodal_diffusion",
        "label": "多模态/扩散模型",
        "group": "AI 与大模型",
        "color": "#fb923c",
        "keywords": [
            "multimodal", "multi-modal", "diffusion", "stable diffusion",
            "image generation", "text-to-image", "text to image", "text-to-video",
            "text to video", "video generation", "video synthesis", "image synthesis",
            "vision-language", "vision language", "vlm", "vision model",
            "speech recognition", "text-to-speech", "text to speech", "tts",
            "speech synthesis", "whisper", "comfyui", "generative ai",
            "image editing", "flux", "audio generation", "music generation",
            "voice cloning",
        ],
    },
    {
        "id": "inference_mlops",
        "label": "推理引擎/MLOps",
        "group": "AI 与大模型",
        "color": "#facc15",
        "keywords": [
            "inference", "inference engine", "inference server", "llm serving",
            "model serving", "serving engine", "vllm", "ollama", "llama.cpp",
            "gguf", "quantization", "quantized", "model deployment", "mlops",
            "llmops", "fine-tuning", "fine tuning", "finetune", "finetuning",
            "lora", "qlora", "onnx", "tensorrt", "model runtime", "model runner",
            "training framework", "distributed training", "deep learning framework",
            "pytorch", "tensorflow", "jax",
        ],
    },
    {
        "id": "frontend_framework",
        "label": "前端框架",
        "group": "开发与工程",
        "color": "#38bdf8",
        "keywords": [
            "frontend", "front-end", "front end", "react", "reactjs", "vue",
            "vue.js", "vuejs", "angular", "svelte", "sveltekit", "next.js",
            "nextjs", "nuxt", "nuxt.js", "vite", "ui component", "ui components",
            "component library", "design system", "tailwind", "tailwindcss",
            "css framework", "web components", "state management",
            "frontend framework", "web framework", "astro", "remix", "solidjs",
            "shadcn", "radix ui", "headless ui", "javascript framework",
            "typescript framework", "single page app", "spa framework",
        ],
    },
    {
        "id": "backend_microservices",
        "label": "后端/微服务",
        "group": "开发与工程",
        "color": "#60a5fa",
        "keywords": [
            "backend", "back-end", "back end", "microservice", "microservices",
            "microservice framework", "api gateway", "grpc", "rpc framework",
            "service mesh", "distributed system", "distributed systems",
            "message queue", "event-driven", "event driven", "rest api",
            "restful api", "graphql", "fastapi", "django", "flask", "spring boot",
            "express.js", "expressjs", "nestjs", "actix", "actix-web", "http server",
            "web server", "api framework", "server-side", "server side",
            "backend framework", "worker runtime", "tokio", "asyncio", "quarkus",
            "micronaut", "dapr", "istio", "envoy proxy",
        ],
    },
    {
        "id": "devops_cicd",
        "label": "DevOps/CI-CD",
        "group": "开发与工程",
        "color": "#818cf8",
        "keywords": [
            "devops", "ci/cd", "cicd", "ci cd", "continuous integration",
            "continuous delivery", "continuous deployment", "github actions",
            "gitlab ci", "jenkins", "kubernetes", "k8s", "docker", "container",
            "containers", "helm", "terraform", "infrastructure as code", "iac",
            "deployment", "deployments", "observability", "monitoring", "prometheus",
            "grafana", "opentelemetry", "ansible", "platform engineering",
            "cloud native", "serverless", "argocd", "argo cd", "nginx",
            "load balancer", "service discovery", "container orchestration",
            "dev container", "developer portal",
        ],
    },
    {
        "id": "database_storage",
        "label": "数据库/存储",
        "group": "开发与工程",
        "color": "#c084fc",
        "keywords": [
            "database", "databases", "sql", "nosql", "key-value", "key value",
            "key-value store", "storage engine", "distributed database",
            "time-series database", "time series database", "timeseries",
            "object storage", "filesystem", "file system", "postgres", "postgresql",
            "mysql", "sqlite", "redis", "mongodb", "clickhouse", "elasticsearch",
            "query engine", "data store", "datastore", "lsm tree", "b-tree", "btree",
            "database driver", "orm", "backup", "duckdb", "cockroachdb", "cassandra",
            "neo4j", "influxdb", "minio", "rocksdb", "leveldb", "tidb",
        ],
    },
    {
        "id": "cli_terminal",
        "label": "CLI/终端工具",
        "group": "开发与工程",
        "color": "#34d399",
        "keywords": [
            "cli", "command line", "command-line", "commandline", "terminal",
            "shell", "tui", "text user interface", "terminal ui", "zsh", "bash",
            "fish shell", "powershell", "dotfiles", "prompt theme",
            "terminal emulator", "neovim", "vim", "neovim plugin", "vim plugin",
            "fzf", "ripgrep", "homebrew", "window manager", "file manager",
            "git tui", "lazygit", "tmux",
        ],
    },
    {
        "id": "testing_security",
        "label": "测试/安全",
        "group": "开发与工程",
        "color": "#f87171",
        "keywords": [
            "testing", "test framework", "unit test", "unit testing",
            "testing framework", "integration testing", "e2e", "end-to-end testing",
            "end to end testing", "test runner", "test automation", "mocking",
            "fuzzing", "fuzzer", "security", "cybersecurity", "cyber security",
            "vulnerability", "vulnerabilities", "penetration testing", "pentest",
            "static analysis", "sast", "code audit", "authentication",
            "authorization", "encryption", "cryptography", "zero trust", "malware",
            "threat detection", "secret scanning", "application security",
            "security scanner", "web application firewall",
            "identity and access management", "iam", "oauth", "single sign-on",
            "sso", "password manager", "supply chain security", "misconfiguration",
            "misconfigurations", "sbom", "devsecops", "secrets",
        ],
    },
    {
        "id": "crawler_collection",
        "label": "爬虫/采集",
        "group": "数据与内容",
        "color": "#fbbf24",
        "keywords": [
            "crawler", "crawlers", "crawling", "scraper", "scrapers", "scraping",
            "web scraping", "spider", "spiders", "data extraction", "data collection",
            "web crawler", "web scraping framework", "browser automation",
            "headless browser", "headless chrome", "html parsing", "html parser",
            "etl", "data pipeline", "data ingestion", "change detection",
            "web automation", "rpa", "robotic process automation",
        ],
    },
    {
        "id": "data_visualization",
        "label": "数据可视化",
        "group": "数据与内容",
        "color": "#22d3ee",
        "keywords": [
            "visualization", "visualizations", "data visualization",
            "data visualisation", "chart", "charts", "charting", "chart library",
            "dashboard", "dashboards", "business intelligence", "plotting",
            "plot library", "graph visualization", "data viz", "infographic",
            "d3", "d3.js", "echarts", "plotly", "matplotlib", "altair", "chart.js",
            "vega", "observable plot", "analytics dashboard", "data app", "data apps",
            "bi tool",
        ],
    },
    {
        "id": "knowledge_notes",
        "label": "知识库/笔记",
        "group": "数据与内容",
        "color": "#f472b6",
        "keywords": [
            "knowledge base", "knowledge-base", "knowledge management",
            "note-taking", "note taking", "notes app", "notes", "notebook",
            "notebooks", "wiki", "markdown editor", "second brain",
            "personal knowledge management", "pkm", "digital garden", "docs",
            "documentation", "docs site", "documentation site", "knowledge graph",
            "bookmark manager", "bookmarks", "read later", "zettelkasten",
            "obsidian", "logseq", "note app", "journaling", "diary", "outliner",
            "whiteboard", "collaborative docs", "docs as code",
        ],
    },
    {
        "id": "media_audio_video",
        "label": "音视频/媒体",
        "group": "数据与内容",
        "color": "#e879f9",
        "keywords": [
            "video", "videos", "audio", "music", "media player", "video player",
            "audio player", "streaming", "ffmpeg", "codec", "podcast", "image editor",
            "photo", "photos", "camera", "transcoding", "live streaming",
            "video editing", "video editor", "audio editing", "audio editor",
            "screen recorder", "recording", "media server", "media library",
            "music player", "video platform", "video processing", "gif", "subtitles",
            "streaming media", "video streaming", "audio streaming",
        ],
    },
    {
        "id": "embedded_iot",
        "label": "嵌入式/IoT",
        "group": "硬件与专项",
        "color": "#4ade80",
        "keywords": [
            "embedded", "microcontroller", "microcontrollers", "mcu", "arduino",
            "esp32", "esp8266", "raspberry pi", "iot", "internet of things",
            "firmware", "rtos", "fpga", "plc", "sensor", "sensors", "smart home",
            "home automation", "home assistant", "hardware", "risc-v", "riscv",
            "stm32", "zephyr", "platformio", "embedded systems",
            "single board computer", "edge computing", "robot", "robotics",
            "robot operating system", "ros2", "drone", "drones", "3d printer", "cnc",
            "firmware update", "bootloader",
        ],
    },
    {
        "id": "mobile",
        "label": "移动端",
        "group": "硬件与专项",
        "color": "#93c5fd",
        "keywords": [
            "mobile", "mobile app", "mobile apps", "android", "ios", "iphone",
            "ipad", "flutter", "react native", "swiftui", "kotlin multiplatform",
            "cross-platform app", "cross platform app", "expo", "jetpack compose",
            "xamarin", "maui", "mobile framework", "mobile development",
            "android app", "ios app", "mobile ui", "mobile sdk", "app development",
        ],
    },
    {
        "id": "game_engine",
        "label": "游戏引擎",
        "group": "硬件与专项",
        "color": "#fb7185",
        "keywords": [
            "game engine", "game engines", "game development", "gamedev",
            "game framework", "unity", "unity3d", "unreal engine", "unreal", "godot",
            "game server", "game servers", "minecraft", "bevy", "raylib", "pygame",
            "love2d", "game library", "2d game", "3d game", "game programming",
            "game mod", "game mods", "game client", "emulator", "emulators",
            "retro gaming", "game ai", "physics engine",
        ],
    },
    {
        "id": "blockchain_web3",
        "label": "区块链/Web3",
        "group": "硬件与专项",
        "color": "#f59e0b",
        "keywords": [
            "blockchain", "blockchains", "web3", "smart contract", "smart contracts",
            "ethereum", "solidity", "defi", "nft", "nfts", "cryptocurrency",
            "crypto wallet", "bitcoin", "solana", "evm", "dapp", "dapps",
            "decentralized", "on-chain", "onchain", "layer 2", "zk",
            "zero-knowledge", "zero knowledge", "dao", "token standard", "erc20",
            "erc-20", "erc721", "erc-721", "substrate", "cosmos sdk", "polkadot",
            "foundry", "hardhat", "truffle", "chainlink", "web3 wallet",
            "decentralized finance", "zksync", "zk-rollup",
        ],
    },
]


DEFAULT_CONFIG: dict[str, Any] = {
    "schema_version": SCHEMA_VERSION,
    "config_version": 1,
    "meta": {
        "name": "全栈开发者默认",
        "description": "兼顾主流语言与全部领域的默认监控规则。",
    },
    "fetch": {
        "rank_by": "stars",
        "trending_period": "day",
        "global_limit": 50,
        "per_language_limit": 15,
        "per_category_limit": 12,
        "max_candidates": 600,
        "max_pages": 6,
        "created_within_days": 0,
        "pushed_within_days": 0,
        "language_mode": "all",
        "languages": [],
        "categories": [
            {"id": category["id"], "enabled": True, "weight": 1.0}
            for category in BUILTIN_CATEGORIES
        ],
        "include_forks": False,
        "include_archived": False,
        "include_awesome": False,
        "include_templates": False,
        "min_stars": 500,
        "min_forks": 0,
        "min_today_stars": 0,
        "require_description": True,
        "keyword_blocklist": [
            "interview", "leetcode", "roadmap", "cheatsheet", "awesome-",
        ],
        "keyword_blocklist_regex": [],
        "keyword_allowlist": [],
        "keyword_boost": [],
        "keyword_boost_weight": 0,
    },
    "storage": {
        "shard_threshold_mb": 5.0,
        "retention_months": 24,
    },
}


class ScraperError(RuntimeError):
    """Base class for failures that should stop a scheduled run."""


class ConfigError(ScraperError):
    """The scraper configuration is invalid."""


class GitHubError(ScraperError):
    """A non-retryable or exhausted GitHub API request."""

    def __init__(self, message: str, status: int | None = None, payload: Any = None):
        super().__init__(message)
        self.status = status
        self.payload = payload


def iso_z(value: datetime) -> str:
    return value.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _is_int(value: Any) -> bool:
    return type(value) is int


def _is_number(value: Any) -> bool:
    return type(value) in (int, float) and math.isfinite(value)


def _merge_known(default: Any, override: Any) -> Any:
    """Deep-copy defaults and overlay only known keys with the right container shape."""
    if isinstance(default, dict):
        result = copy.deepcopy(default)
        if not isinstance(override, dict):
            return result
        for key, default_value in default.items():
            if key in override:
                result[key] = _merge_known(default_value, override[key])
        return result
    if isinstance(default, list):
        return copy.deepcopy(override) if isinstance(override, list) else copy.deepcopy(default)
    return copy.deepcopy(override) if override is not None else copy.deepcopy(default)


def normalize_config(raw: Any) -> dict[str, Any]:
    """Merge a possibly partial config with defaults and canonical category prefs."""
    source = raw if isinstance(raw, dict) else {}
    merged = _merge_known(DEFAULT_CONFIG, source)
    raw_fetch = source.get("fetch") if isinstance(source.get("fetch"), dict) else {}
    raw_prefs = raw_fetch.get("categories")
    pref_by_id: dict[str, dict[str, Any]] = {}
    if isinstance(raw_prefs, list):
        for item in raw_prefs:
            if isinstance(item, dict) and isinstance(item.get("id"), str):
                pref_by_id[item["id"]] = item
    merged["fetch"]["categories"] = []
    for category in BUILTIN_CATEGORIES:
        pref = pref_by_id.get(category["id"], {})
        merged["fetch"]["categories"].append(
            {
                "id": category["id"],
                "enabled": pref.get("enabled", True),
                "weight": pref.get("weight", 1.0),
            }
        )
    return merged


def validate_config(config: Mapping[str, Any]) -> list[str]:
    """Return a list of human-readable validation errors (empty means valid)."""
    errors: list[str] = []
    fetch = config.get("fetch", {})
    storage = config.get("storage", {})
    meta = config.get("meta", {})

    if config.get("schema_version") != SCHEMA_VERSION:
        errors.append(f"schema_version 必须为 {SCHEMA_VERSION}")
    if not _is_int(config.get("config_version")) or config.get("config_version", 0) < 1:
        errors.append("config_version 必须为不小于 1 的整数")
    if not isinstance(meta, dict):
        errors.append("meta 必须为对象")

    if fetch.get("rank_by") not in ("stars", "trending_stars"):
        errors.append("rank_by 只能是 stars 或 trending_stars")
    if fetch.get("trending_period") not in PERIOD_DAYS:
        errors.append("trending_period 只能是 day、week 或 month")

    integer_ranges = {
        "global_limit": (1, 500),
        "per_language_limit": (1, 500),
        "per_category_limit": (1, 500),
        "max_candidates": (1, 1000),
        "max_pages": (1, 10),
        "created_within_days": (0, 3650),
        "pushed_within_days": (0, 3650),
    }
    for key, (low, high) in integer_ranges.items():
        value = fetch.get(key)
        if not _is_int(value) or not low <= value <= high:
            errors.append(f"fetch.{key} 必须是 {low}–{high} 的整数")

    for key in ("include_forks", "include_archived", "include_awesome", "include_templates",
                "require_description"):
        if type(fetch.get(key)) is not bool:
            errors.append(f"fetch.{key} 必须是布尔值")

    for key, low, high in (
        ("min_stars", 0, 10_000_000),
        ("min_forks", 0, 10_000_000),
        ("min_today_stars", 0, 10_000_000),
    ):
        value = fetch.get(key)
        if not _is_int(value) or not low <= value <= high:
            errors.append(f"fetch.{key} 必须是非负整数")

    if fetch.get("language_mode") not in ("all", "whitelist", "blacklist"):
        errors.append("language_mode 只能是 all、whitelist 或 blacklist")
    languages = fetch.get("languages")
    if not isinstance(languages, list) or not all(isinstance(v, str) and v.strip() for v in languages):
        errors.append("languages 必须是非空字符串数组")
    elif fetch.get("language_mode") == "whitelist" and not languages:
        errors.append("白名单模式至少需要选择一种语言")

    categories = fetch.get("categories")
    if not isinstance(categories, list):
        errors.append("categories 必须是数组")
    else:
        known_ids = [category["id"] for category in BUILTIN_CATEGORIES]
        seen: set[str] = set()
        enabled_count = 0
        for index, pref in enumerate(categories):
            if not isinstance(pref, dict):
                errors.append(f"categories[{index}] 必须是对象")
                continue
            cid = pref.get("id")
            if cid not in known_ids:
                errors.append(f"未知分类：{cid}")
                continue
            if cid in seen:
                errors.append(f"分类重复：{cid}")
            seen.add(cid)
            if type(pref.get("enabled")) is not bool:
                errors.append(f"分类 {cid} 的 enabled 必须是布尔值")
            elif pref["enabled"]:
                enabled_count += 1
            weight = pref.get("weight")
            if not _is_number(weight) or not 0.1 <= weight <= 100:
                errors.append(f"分类 {cid} 的权重必须在 0.1–100 之间")
        if enabled_count == 0:
            errors.append("至少启用一个功能分类")
        for cid in known_ids:
            if cid not in seen:
                errors.append(f"缺少分类配置：{cid}")

    for key in ("keyword_blocklist", "keyword_blocklist_regex", "keyword_allowlist", "keyword_boost"):
        value = fetch.get(key)
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            errors.append(f"fetch.{key} 必须是字符串数组")
    regexes = fetch.get("keyword_blocklist_regex", [])
    if isinstance(regexes, list):
        for index, pattern in enumerate(regexes):
            if not isinstance(pattern, str):
                continue
            try:
                re.compile(pattern, re.IGNORECASE)
            except re.error as exc:
                errors.append(f"正则黑名单第 {index + 1} 条无效：{exc}")

    boost_weight = fetch.get("keyword_boost_weight")
    if not _is_number(boost_weight) or not 0 <= boost_weight <= 100:
        errors.append("fetch.keyword_boost_weight 必须在 0–100 之间")

    threshold = storage.get("shard_threshold_mb")
    if not _is_number(threshold) or not 0 < threshold <= MAX_SHARD_MB:
        errors.append(f"storage.shard_threshold_mb 必须大于 0 且不超过 {MAX_SHARD_MB:g}")
    retention = storage.get("retention_months")
    if not _is_int(retention) or not 0 <= retention <= 120:
        errors.append("storage.retention_months 必须是 0–120 的整数（0 表示不清理）")

    return errors


def load_categories(path: str | os.PathLike[str] | None = None) -> list[dict[str, Any]]:
    """Load category definitions, falling back to the built-in definitions."""
    target = Path(path) if path else DEFAULT_CATEGORIES_PATH
    if target.exists():
        try:
            raw = json.loads(target.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise ConfigError(f"无法读取分类定义 {target}: {exc}") from exc
        if not isinstance(raw, list) or not raw:
            raise ConfigError(f"分类定义 {target} 必须是非空数组")
        result: list[dict[str, Any]] = []
        for item in raw:
            if not isinstance(item, dict) or not all(
                isinstance(item.get(key), str) for key in ("id", "label", "group", "color")
            ) or not isinstance(item.get("keywords"), list):
                raise ConfigError(f"分类定义 {target} 中存在无效条目")
            result.append(item)
        return result
    LOGGER.warning("未找到 %s，使用内置分类定义", target)
    return copy.deepcopy(BUILTIN_CATEGORIES)


def load_config(path: str | os.PathLike[str] | None = None) -> dict[str, Any]:
    """Read and validate a config file; a missing file falls back to built-ins."""
    target = Path(path) if path else DEFAULT_CONFIG_PATH
    if not target.exists():
        LOGGER.warning("未找到配置文件 %s，使用内置默认配置（按 Stars 抓取）", target)
        return normalize_config(DEFAULT_CONFIG)
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ConfigError(f"无法读取配置文件 {target}: {exc}") from exc
    config = normalize_config(raw)
    errors = validate_config(config)
    if errors:
        raise ConfigError("配置文件无效：" + "；".join(errors))
    return config


def _keyword_pattern(keyword: str) -> re.Pattern[str]:
    return re.compile(r"(?<![a-z0-9])" + re.escape(keyword.lower()) + r"(?![a-z0-9])", re.IGNORECASE)


def _normalise_match_text(value: str) -> str:
    """Treat hyphens and underscores as spaces for phrase matching.

    GitHub topics commonly use ``vector-database`` while descriptions use
    "vector database"; normalising both sides lets one keyword cover both.
    """
    return re.sub(r"[-_]+", " ", value.lower()).strip()


def _keyword_count(text: str, keyword: str) -> int:
    if not keyword.strip():
        return 0
    return len(_keyword_pattern(_normalise_match_text(keyword)).findall(text))


def project_text(project: Mapping[str, Any]) -> str:
    """Lowercase text used by keyword rules and the category classifier."""
    tags = project.get("tags") if isinstance(project.get("tags"), list) else []
    return " ".join(
        str(part)
        for part in (
            project.get("name", ""),
            project.get("description", ""),
            " ".join(str(tag) for tag in tags),
        )
        if part
    ).lower()


def classify_repository(
    project: Mapping[str, Any],
    category_defs: Sequence[Mapping[str, Any]],
    enabled_ids: set[str],
) -> str | None:
    """Return the best enabled category id, or None when no keyword matches."""
    text = _normalise_match_text(project_text(project))
    best_id: str | None = None
    best_score = 0.0
    for category in category_defs:
        cid = category.get("id")
        if cid not in enabled_ids:
            continue
        score = 0.0
        seen_keywords: set[str] = set()
        for keyword in category.get("keywords", []):
            if not isinstance(keyword, str) or not keyword.strip():
                continue
            normalised_keyword = _normalise_match_text(keyword)
            if normalised_keyword in seen_keywords:
                continue
            seen_keywords.add(normalised_keyword)
            count = _keyword_count(text, normalised_keyword)
            if count:
                # Longer, more specific phrases and repeated mentions weigh more.
                score += min(count, 2) * (1.0 + 0.35 * max(0, normalised_keyword.count(" ") - 1))
        if score > best_score:
            best_score = score
            best_id = cid
    return best_id


def _as_int(value: Any, default: int = 0) -> int:
    if isinstance(value, bool):
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _normalise_iso(value: Any, fallback: str) -> str:
    if isinstance(value, str) and value.strip():
        return value.strip()
    return fallback


def _api_date(value: Any) -> date_type | None:
    """Parse a GitHub timestamp (for example 2026-12-24T12:00:00Z) into a UTC date."""
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        return datetime.fromisoformat(value.strip().replace("Z", "+00:00")).date()
    except ValueError:
        return None


def _detect_awesome(name: str, description: str, topics: set[str]) -> bool:
    if name.startswith("awesome"):
        return True
    if topics & {"awesome", "awesome-list", "curated-list"}:
        return True
    return any(
        phrase in description
        for phrase in (
            "awesome list", "awesome-list", "curated list", "list of resources",
            "book list", "free programming books", "learning roadmap",
        )
    )


def _detect_template(name: str, description: str, topics: set[str], raw: Mapping[str, Any]) -> bool:
    if raw.get("is_template") is True:
        return True
    if topics & {"template", "boilerplate", "starter", "starter-kit", "scaffold"}:
        return True
    if re.search(r"(^|[-_])(template|boilerplate|starter|starter-kit|scaffold)([-_]|$)", name):
        return True
    return any(
        phrase in description
        for phrase in (
            "project template", "starter template", "boilerplate for", "starter kit",
            "scaffold for", "template for building",
        )
    )


def build_history(months: Mapping[str, Mapping[str, Sequence[Mapping[str, Any]]]]) -> dict[str, dict[str, int]]:
    """Build {repo_url: {date: stars}} from every loaded snapshot."""
    history: dict[str, dict[str, int]] = defaultdict(dict)
    for days in months.values():
        for day, projects in days.items():
            for project in projects:
                url = project.get("url")
                if isinstance(url, str) and url:
                    history[url][day] = _as_int(project.get("stars"))
    return dict(history)


def compute_period_gain(
    url: str,
    stars: int,
    today: date_type,
    history: Mapping[str, Mapping[str, int]],
    period_days: int,
) -> int:
    """Estimate star growth for ``period_days`` ending today.

    * Only snapshots strictly before today are baselines, so repeated runs on
      the same day keep reporting the cumulative period gain.
    * Prefer the latest snapshot on/before ``today - period_days``.
    * If history is shorter than the window, scale the earliest available
      pre-today snapshot to the window (an explicit, bounded estimate).
    * With no prior snapshot at all the gain is 0; a first run cannot know it.
    """
    snapshots = history.get(url) or {}
    today_iso = today.isoformat()
    candidates = [
        (day, value) for day, value in snapshots.items()
        if day < today_iso
    ]
    if not candidates:
        return 0
    target = (today - timedelta(days=period_days)).isoformat()
    eligible = [item for item in candidates if item[0] <= target]
    if eligible:
        base_day, base_stars = max(eligible, key=lambda item: item[0])
        elapsed = max(1, (today - date_type.fromisoformat(base_day)).days)
        return max(0, round((stars - base_stars) * period_days / elapsed))
    base_day, base_stars = min(candidates, key=lambda item: item[0])
    elapsed = max(1, (today - date_type.fromisoformat(base_day)).days)
    raw_gain = max(0, stars - base_stars)
    return round(raw_gain * period_days / elapsed)


def _shape_flags(raw: Mapping[str, Any], name: str, description: str, topics: set[str]) -> dict[str, bool]:
    return {
        "archived": bool(raw.get("archived", False)),
        "is_fork": bool(raw.get("fork", False)),
        "awesome": _detect_awesome(name, description, topics),
        "template": _detect_template(name, description, topics, raw),
    }


def evaluate_candidate(
    raw: Mapping[str, Any],
    config: Mapping[str, Any],
    today: date_type,
    history: Mapping[str, Mapping[str, int]],
    category_defs: Sequence[Mapping[str, Any]],
    now_iso: str,
) -> tuple[dict[str, Any] | None, str | None, dict[str, Any] | None]:
    """Turn a GitHub search item into a ranked project card or an exclusion reason."""
    fetch = config["fetch"]
    full_name = str(raw.get("full_name") or "").strip()
    url = str(raw.get("html_url") or "").strip()
    if not full_name or not url.startswith(("http://", "https://")):
        return None, "invalid", None
    short_name = full_name.rsplit("/", 1)[-1].lower()
    description = str(raw.get("description") or "").strip()
    language = str(raw.get("language") or "Unknown").strip() or "Unknown"
    raw_topics = raw.get("topics") if isinstance(raw.get("topics"), list) else []
    topics = [str(tag).strip().lower() for tag in raw_topics if str(tag).strip()]
    topic_set = set(topics)
    stars = max(0, _as_int(raw.get("stargazers_count", raw.get("stars"))))
    forks = max(0, _as_int(raw.get("forks_count", raw.get("forks"))))
    flags = _shape_flags(raw, short_name, description, topic_set)

    if not fetch["include_forks"] and flags["is_fork"]:
        return None, "fork", None
    if not fetch["include_archived"] and flags["archived"]:
        return None, "archived", None
    if not fetch["include_awesome"] and flags["awesome"]:
        return None, "awesome", None
    if not fetch["include_templates"] and flags["template"]:
        return None, "template", None

    mode = fetch["language_mode"]
    selected_languages = {str(value).lower() for value in fetch["languages"]}
    if mode == "whitelist" and language.lower() not in selected_languages:
        return None, "language", None
    if mode == "blacklist" and language.lower() in selected_languages:
        return None, "language", None

    if stars < fetch["min_stars"]:
        return None, "min_stars", None
    if forks < fetch["min_forks"]:
        return None, "min_forks", None
    if fetch["require_description"] and not description:
        return None, "no_description", None

    # The Search query already contains these qualifiers; enforcing them again
    # locally keeps the rule true even if a candidate arrives from another source.
    if fetch["created_within_days"] > 0:
        created_on = _api_date(raw.get("created_at"))
        if created_on is None or created_on < today - timedelta(days=fetch["created_within_days"]):
            return None, "created_window", None
    if fetch["pushed_within_days"] > 0:
        pushed_on = _api_date(raw.get("pushed_at"))
        if pushed_on is None or pushed_on < today - timedelta(days=fetch["pushed_within_days"]):
            return None, "pushed_window", None

    text = " ".join((full_name, description, " ".join(topics))).lower()
    if any(word.lower() in text for word in fetch["keyword_blocklist"] if word.strip()):
        return None, "keyword_block", None
    for pattern in fetch["keyword_blocklist_regex"]:
        try:
            if re.search(pattern, text, re.IGNORECASE):
                return None, "keyword_block", None
        except re.error:
            continue
    if fetch["keyword_allowlist"] and not any(
        word.lower() in text for word in fetch["keyword_allowlist"] if word.strip()
    ):
        return None, "keyword_allowlist", None

    enabled = {pref["id"] for pref in fetch["categories"] if pref.get("enabled") is True}
    category_id = classify_repository(
        {"name": full_name, "description": description, "tags": topics},
        category_defs,
        enabled,
    )
    if category_id is None:
        return None, "no_category", None

    period_days = PERIOD_DAYS[fetch["trending_period"]]
    gain = compute_period_gain(url, stars, today, history, period_days)
    if gain < fetch["min_today_stars"]:
        return None, "min_today_stars", None

    project: dict[str, Any] = {
        "name": full_name,
        "url": url,
        "description": description,
        "language": language,
        "category": category_id,
        "tags": topics[:8],
        "stars": stars,
        "forks": forks,
        "today_stars": gain,
        "archived": flags["archived"],
        "is_fork": flags["is_fork"],
        "pushed_at": _normalise_iso(raw.get("pushed_at"), now_iso),
        "date": today.isoformat(),
        "updated_at": now_iso,
    }

    category_weight = float(
        next(pref["weight"] for pref in fetch["categories"] if pref["id"] == category_id)
    )
    metric = float(stars if fetch["rank_by"] == "stars" else gain)
    boost_hits = sum(1 for word in fetch["keyword_boost"] if word.strip() and word.lower() in text)
    boost_multiplier = 1.0 + (fetch["keyword_boost_weight"] / 100.0) * boost_hits
    score = metric * category_weight * boost_multiplier
    return project, None, {"score": score, "boost_hits": boost_hits}


def select_projects(
    evaluated: Sequence[Mapping[str, Any]],
    config: Mapping[str, Any],
) -> tuple[list[dict[str, Any]], int]:
    """Sort by weighted metric and apply global/language/category quotas."""
    fetch = config["fetch"]
    ordered = sorted(
        evaluated,
        key=lambda item: (
            -float(item["score"]),
            -int(item["project"]["stars"]),
            -int(item["project"]["today_stars"]),
            str(item["project"]["name"]).lower(),
        ),
    )
    selected: list[dict[str, Any]] = []
    by_language: Counter[str] = Counter()
    by_category: Counter[str] = Counter()
    skipped = 0
    for item in ordered:
        if len(selected) >= fetch["global_limit"]:
            break
        project = item["project"]
        language_key = str(project["language"]).lower()
        if by_language[language_key] >= fetch["per_language_limit"]:
            skipped += 1
            continue
        if by_category[str(project["category"])] >= fetch["per_category_limit"]:
            skipped += 1
            continue
        by_language[language_key] += 1
        by_category[str(project["category"])] += 1
        selected.append(project)
    return selected, skipped


def build_search_query(config: Mapping[str, Any], today: date_type) -> str:
    fetch = config["fetch"]
    parts = [f"stars:>={fetch['min_stars']}"]
    if fetch["min_forks"] > 0:
        parts.append(f"forks:>={fetch['min_forks']}")
    if fetch["created_within_days"] > 0:
        threshold = (today - timedelta(days=fetch["created_within_days"])).isoformat()
        parts.append(f"created:>={threshold}")
    if fetch["pushed_within_days"] > 0:
        threshold = (today - timedelta(days=fetch["pushed_within_days"])).isoformat()
        parts.append(f"pushed:>={threshold}")
    if fetch["language_mode"] == "whitelist" and len(fetch["languages"]) == 1:
        language = fetch["languages"][0].replace('"', "")
        parts.append(f'language:"{language}"')
    return " ".join(parts)


def fetch_candidates(
    client: "GitHubClient",
    config: Mapping[str, Any],
    today: date_type,
    log: logging.Logger = LOGGER,
) -> list[dict[str, Any]]:
    fetch = config["fetch"]
    wanted = min(int(fetch["max_candidates"]), 1000)
    max_pages = min(int(fetch["max_pages"]), math.ceil(wanted / 100))
    query = build_search_query(config, today)
    seen: set[str] = set()
    results: list[dict[str, Any]] = []
    for page in range(1, max_pages + 1):
        items, total = client.search_repositories(query, per_page=100, page=page)
        for item in items:
            if not isinstance(item, dict):
                continue
            dedupe_key = str(item.get("full_name") or item.get("html_url") or item.get("id") or "")
            if not dedupe_key or dedupe_key in seen:
                continue
            seen.add(dedupe_key)
            results.append(item)
            if len(results) >= wanted:
                break
        log.info("Search page %s: received %s items (total_count=%s, collected=%s/%s)",
                 page, len(items), total, len(results), wanted)
        if len(results) >= wanted or len(items) < 100 or page * 100 >= min(total, 1000):
            break
    return results[:wanted]


class GitHubClient:
    """Small GitHub REST client with explicit timeout and exponential backoff."""

    def __init__(
        self,
        token: str | None = None,
        session: requests.Session | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.time,
        timeout: float = 20.0,
        max_retries: int = 4,
        base_backoff: float = 1.5,
        max_wait: float = 60.0,
        log: logging.Logger = LOGGER,
    ) -> None:
        self.session = session or requests.Session()
        self.session.headers.update(
            {
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "GrabStars-Monitor/1.0 (+https://github.com)",
            }
        )
        if token:
            self.session.headers["Authorization"] = f"Bearer {token}"
        self.sleep = sleep
        self.clock = clock
        self.timeout = timeout
        self.max_retries = max_retries
        self.base_backoff = base_backoff
        self.max_wait = max_wait
        self.log = log

    def close(self) -> None:
        close = getattr(self.session, "close", None)
        if callable(close):
            close()

    def _retry_wait(self, response: Any, attempt: int) -> float:
        headers = getattr(response, "headers", {}) or {}
        retry_after = headers.get("Retry-After")
        if retry_after:
            try:
                return min(self.max_wait, max(self.base_backoff * (2 ** attempt), float(retry_after)))
            except (TypeError, ValueError):
                pass
        if str(headers.get("X-RateLimit-Remaining", "")) == "0":
            try:
                reset = float(headers.get("X-RateLimit-Reset", "0"))
                remaining = reset - self.clock() + 1.0
                # Missing or already-expired headers must not produce a hot loop.
                return min(self.max_wait, max(self.base_backoff * (2 ** attempt), remaining))
            except (TypeError, ValueError):
                pass
        return min(self.max_wait, self.base_backoff * (2 ** attempt))

    def request(self, method: str, url: str, **kwargs: Any) -> Any:
        last_error: Exception | None = None
        for attempt in range(self.max_retries + 1):
            try:
                response = self.session.request(method, url, timeout=self.timeout, **kwargs)
            except requests.RequestException as exc:
                last_error = exc
                if attempt >= self.max_retries:
                    raise GitHubError(f"GitHub API 网络请求失败：{exc}") from exc
                wait = min(self.max_wait, self.base_backoff * (2 ** attempt))
                self.log.warning("GitHub request failed (%s); retrying in %.1fs", exc, wait)
                self.sleep(wait)
                continue

            status = int(getattr(response, "status_code", 0))
            if status < 400:
                return response

            payload: Any = None
            try:
                payload = response.json()
            except (ValueError, TypeError):
                payload = None
            message = ""
            if isinstance(payload, dict):
                message = str(payload.get("message") or "")
            headers = getattr(response, "headers", {}) or {}
            rate_limited = status == 429 or (
                status == 403
                and (
                    str(headers.get("X-RateLimit-Remaining", "")) == "0"
                    or bool(headers.get("Retry-After"))
                    or "rate limit" in message.lower()
                )
            )
            retryable = rate_limited or status in (500, 502, 503, 504)
            if retryable and attempt < self.max_retries:
                wait = self._retry_wait(response, attempt)
                self.log.warning(
                    "GitHub API %s on %s %s; retrying in %.1fs (attempt %s/%s)",
                    status, method, url, wait, attempt + 1, self.max_retries,
                )
                self.sleep(wait)
                continue
            reason = message or str(getattr(response, "reason", "") or f"HTTP {status}")
            raise GitHubError(f"GitHub API {status}: {reason}", status=status, payload=payload)
        raise GitHubError(f"GitHub API 请求失败：{last_error}")

    def search_repositories(self, query: str, per_page: int = 100, page: int = 1) -> tuple[list[dict[str, Any]], int]:
        response = self.request(
            "GET",
            GITHUB_SEARCH_URL,
            params={"q": query, "sort": "stars", "order": "desc", "per_page": per_page, "page": page},
        )
        try:
            payload = response.json()
        except ValueError as exc:
            raise GitHubError("GitHub Search 返回的不是有效 JSON") from exc
        items = payload.get("items") if isinstance(payload, dict) else None
        total = payload.get("total_count", 0) if isinstance(payload, dict) else 0
        return ([item for item in items if isinstance(item, dict)] if isinstance(items, list) else [],
                _as_int(total))


def _atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, path)
    except BaseException:
        try:
            os.unlink(temp_name)
        except OSError:
            pass
        raise


def _compact_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _pick_newer(current: Mapping[str, Any], candidate: Mapping[str, Any]) -> Mapping[str, Any]:
    return candidate if str(candidate.get("updated_at", "")) >= str(current.get("updated_at", "")) else current


def dedupe_day_records(records: Iterable[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Deduplicate one day's records by URL, keeping the most recently updated copy."""
    by_url: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for record in records:
        if not isinstance(record, Mapping):
            continue
        url = str(record.get("url") or "")
        key = url or f"__invalid__{len(order)}"
        if key not in by_url:
            by_url[key] = dict(record)
            order.append(key)
        else:
            by_url[key] = dict(_pick_newer(by_url[key], record))
    return [by_url[key] for key in order]


def discover_shards(data_dir: Path) -> list[Path]:
    if not data_dir.exists():
        return []
    return sorted(
        path for path in data_dir.iterdir()
        if path.is_file() and SHARD_FILE_RE.match(path.name)
    )


def _read_shard(path: Path) -> dict[str, Any]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ScraperError(f"无法读取数据分片 {path}: {exc}") from exc
    if not isinstance(payload, dict) or not isinstance(payload.get("days"), dict):
        raise ScraperError(f"数据分片 {path} 缺少 days 对象")
    return payload


def load_dataset(data_dir: str | os.PathLike[str] | None = None) -> dict[str, dict[str, list[dict[str, Any]]]]:
    """Load every monthly shard and return {month: {date: [projects]}}."""
    directory = Path(data_dir) if data_dir else DEFAULT_DATA_DIR
    months: dict[str, dict[str, list[dict[str, Any]]]] = {}
    for path in discover_shards(directory):
        payload = _read_shard(path)
        match = SHARD_FILE_RE.match(path.name)
        month = str(payload.get("month") or (match.group(1) if match else ""))
        if not month:
            raise ScraperError(f"数据分片 {path} 缺少 month 字段")
        month_days = months.setdefault(month, {})
        for day, records in payload["days"].items():
            if not isinstance(records, list):
                raise ScraperError(f"数据分片 {path} 的 {day} 不是数组")
            month_days.setdefault(str(day), []).extend(
                dict(record) for record in records if isinstance(record, Mapping)
            )
    for month_days in months.values():
        for day in list(month_days):
            month_days[day] = dedupe_day_records(month_days[day])
    return months


def _shard_payload(entries: Sequence[tuple[str, Mapping[str, Any]]], month: str, part: int,
                   parts: int, updated_at: str) -> dict[str, Any]:
    days: dict[str, list[dict[str, Any]]] = {}
    for day, project in entries:
        days.setdefault(day, []).append(dict(project))
    return {
        "version": SCHEMA_VERSION,
        "month": month,
        "part": part,
        "parts": parts,
        "updated_at": updated_at,
        "days": days,
    }


def write_month_shards(
    data_dir: Path,
    month: str,
    days: Mapping[str, Sequence[Mapping[str, Any]]],
    threshold_bytes: int,
    updated_at: str,
    log: logging.Logger = LOGGER,
) -> list[dict[str, Any]]:
    """Split one month into part files by whole project entries and write atomically."""
    data_dir.mkdir(parents=True, exist_ok=True)
    entries: list[tuple[str, Mapping[str, Any]]] = []
    for day in sorted(days):
        entries.extend((day, project) for project in days[day])
    if not entries:
        raise ScraperError("拒绝写入空的月份分片")

    # Use the largest realistic part-number width while packing so final files
    # are never larger than the trial payload (except for a single huge item).
    parts_entries: list[list[tuple[str, Mapping[str, Any]]]] = []
    current: list[tuple[str, Mapping[str, Any]]] = []
    for entry in entries:
        trial = current + [entry]
        trial_size = len(_compact_json(_shard_payload(trial, month, 999, 999, updated_at)).encode("utf-8"))
        if current and trial_size > threshold_bytes:
            parts_entries.append(current)
            current = [entry]
        else:
            current = trial
    if current:
        parts_entries.append(current)

    total_parts = len(parts_entries)
    written_paths: list[Path] = []
    infos: list[dict[str, Any]] = []
    for index, part_entries in enumerate(parts_entries, start=1):
        payload = _shard_payload(part_entries, month, index, total_parts, updated_at)
        filename = f"{month}.json" if total_parts == 1 else f"{month}_part{index}.json"
        path = data_dir / filename
        text = _compact_json(payload) + "\n"
        size_bytes = len(text.encode("utf-8"))
        if size_bytes > threshold_bytes:
            log.warning(
                "分片 %s 为 %s 字节，超过阈值 %s 字节：单个项目记录无法继续拆分",
                filename, size_bytes, threshold_bytes,
            )
        if size_bytes > 95 * 1024 * 1024:
            raise ScraperError(f"分片 {filename} 达到 {size_bytes} 字节，接近 GitHub 100 MB 单文件上限")
        _atomic_write_text(path, text)
        written_paths.append(path)
        infos.append(
            {
                "file": f"data/{filename}",
                "filename": filename,
                "part": index,
                "parts": total_parts,
                "size_bytes": size_bytes,
                "projects": len(part_entries),
            }
        )

    written_names = {path.name for path in written_paths}
    for old_path in discover_shards(data_dir):
        if old_path.name.startswith(month) and old_path.name not in written_names:
            match = SHARD_FILE_RE.match(old_path.name)
            if match and match.group(1) == month:
                try:
                    old_path.unlink()
                    log.info("Removed stale shard %s", old_path.name)
                except OSError as exc:
                    log.warning("无法删除旧分片 %s：%s", old_path.name, exc)
    return infos


def _aggregate_months(shard_paths: Sequence[Path]) -> dict[str, dict[str, Any]]:
    """Aggregate on-disk shard files into final manifest month records."""
    raw: dict[str, list[tuple[Path, dict[str, Any], int]]] = defaultdict(list)
    for path in shard_paths:
        payload = _read_shard(path)
        month = str(payload.get("month") or "")
        if not month:
            continue
        raw[month].append((path, payload, path.stat().st_size))

    months: dict[str, dict[str, Any]] = {}
    for month, files in raw.items():
        day_maps: dict[str, dict[str, dict[str, Any]]] = defaultdict(dict)
        last_updated = ""
        for _path, payload, _size in files:
            last_updated = max(last_updated, str(payload.get("updated_at") or ""))
            for day, records in payload["days"].items():
                if not isinstance(records, list):
                    continue
                for record in records:
                    if not isinstance(record, Mapping):
                        continue
                    url = str(record.get("url") or f"__invalid__{len(day_maps[day])}")
                    current = day_maps[day].get(url)
                    day_maps[day][url] = dict(record) if current is None else dict(_pick_newer(current, record))
        ordered_days = {day: list(project_map.values()) for day, project_map in day_maps.items() if project_map}
        months[month] = {
            "files": [f"data/{path.name}" for path, _payload, _size in sorted(files, key=lambda item: item[0].name)],
            "dates": sorted(ordered_days),
            "project_count": sum(len(items) for items in ordered_days.values()),
            "last_updated": last_updated,
            "size_bytes": sum(size for _path, _payload, size in files),
            "_days": ordered_days,
        }
    return months


def _top_language(projects: Sequence[Mapping[str, Any]]) -> str | None:
    counts = Counter(str(project.get("language") or "Unknown") for project in projects)
    if not counts:
        return None
    return sorted(counts.items(), key=lambda item: (-item[1], item[0]))[0][0]


def finalize_manifest(
    data_dir: Path,
    config: Mapping[str, Any],
    updated_at: str,
    demo: bool = False,
    allowed_months: set[str] | None = None,
    log: logging.Logger = LOGGER,
) -> dict[str, Any]:
    """Apply retention, drop stale shards, and rebuild/write data/manifest.json."""
    data_dir.mkdir(parents=True, exist_ok=True)
    paths = discover_shards(data_dir)

    if allowed_months is not None:
        for path in list(paths):
            match = SHARD_FILE_RE.match(path.name)
            if match and match.group(1) not in allowed_months:
                path.unlink(missing_ok=True)
                log.info("Removed shard outside the fresh dataset: %s", path.name)
        paths = [path for path in paths if (match := SHARD_FILE_RE.match(path.name)) and match.group(1) in allowed_months]

    retention = int(config["storage"]["retention_months"])
    month_names = sorted(
        {match.group(1) for path in paths if (match := SHARD_FILE_RE.match(path.name))},
        reverse=True,
    )
    if retention > 0 and len(month_names) > retention:
        dropped = set(month_names[retention:])
        for path in list(paths):
            match = SHARD_FILE_RE.match(path.name)
            if match and match.group(1) in dropped:
                path.unlink(missing_ok=True)
                log.info("Retention removed old shard: %s", path.name)
        paths = [path for path in paths if (match := SHARD_FILE_RE.match(path.name)) and match.group(1) not in dropped]
        log.warning("Retention (%s months) removed months: %s", retention, ", ".join(sorted(dropped)))

    aggregate = _aggregate_months(paths)
    if not aggregate:
        raise ScraperError("没有可用于生成 manifest 的数据分片")

    total_size = sum(month_info["size_bytes"] for month_info in aggregate.values())
    if total_size > MAX_ONLINE_BYTES:
        raise ScraperError(
            f"在线数据总量 {total_size} 字节超过 1 GiB 预算，请降低 retention_months 或迁出旧月份"
        )

    months: dict[str, dict[str, Any]] = {}
    all_dates: list[str] = []
    for month in sorted(aggregate, reverse=True):
        info = aggregate[month]
        months[month] = {
            "files": info["files"],
            "dates": info["dates"],
            "project_count": info["project_count"],
            "last_updated": info["last_updated"],
            "size_bytes": info["size_bytes"],
        }
        all_dates.extend(info["dates"])
    all_dates = sorted(set(all_dates))

    latest_date: str | None = None
    latest_month: str | None = None
    latest_projects: list[dict[str, Any]] = []
    for month in months:
        days = aggregate[month]["_days"]
        if days:
            candidate_day = max(days)
            if latest_date is None or candidate_day > latest_date:
                latest_date = candidate_day
                latest_month = month
                latest_projects = days[candidate_day]

    manifest: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "updated_at": updated_at,
        "config_version": config["config_version"],
        "ranking": {
            "rank_by": config["fetch"]["rank_by"],
            "trending_period": config["fetch"]["trending_period"],
        },
        "available_months": sorted(months, reverse=True),
        "available_dates": all_dates,
        "months": months,
        "latest": {
            "date": latest_date,
            "month": latest_month,
            "count": len(latest_projects),
            "today_stars": sum(_as_int(project.get("today_stars")) for project in latest_projects),
            "top_language": _top_language(latest_projects),
            "last_updated": updated_at,
        },
        "demo": bool(demo),
        "retention_months": retention,
        "shard_threshold_mb": config["storage"]["shard_threshold_mb"],
        "total_size_bytes": total_size,
    }
    _atomic_write_text(
        data_dir / "manifest.json",
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
    )
    return manifest


def _merge_projects_into_days(
    days: Mapping[str, Sequence[Mapping[str, Any]]],
    projects: Sequence[Mapping[str, Any]],
) -> dict[str, list[dict[str, Any]]]:
    """Merge same-day records by URL; only dynamic fields are refreshed."""
    merged: dict[str, list[dict[str, Any]]] = {
        day: [dict(project) for project in records] for day, records in days.items()
    }
    for incoming in projects:
        day = str(incoming.get("date") or "")
        if not day:
            continue
        records = merged.setdefault(day, [])
        existing = next((item for item in records if item.get("url") == incoming.get("url")), None)
        if existing is None:
            records.append(dict(incoming))
            continue
        for field in ("stars", "forks", "today_stars", "pushed_at", "updated_at"):
            if field in incoming:
                existing[field] = incoming[field]
    for day in list(merged):
        merged[day] = dedupe_day_records(merged[day])
        merged[day].sort(
            key=lambda project: (
                -_as_int(project.get("stars")),
                -_as_int(project.get("today_stars")),
                str(project.get("url") or ""),
            )
        )
    return merged


def _read_manifest_demo(data_dir: Path) -> bool:
    manifest_path = data_dir / "manifest.json"
    if not manifest_path.exists():
        return False
    try:
        payload = json.loads(manifest_path.read_text(encoding="utf-8"))
        return bool(payload.get("demo", False)) if isinstance(payload, dict) else False
    except (OSError, json.JSONDecodeError):
        return False


def run_scrape(
    config: Mapping[str, Any],
    client: GitHubClient,
    data_dir: str | os.PathLike[str] | None = None,
    *,
    today: date_type | None = None,
    now: datetime | None = None,
    dry_run: bool = False,
    fresh: bool = False,
    category_defs: Sequence[Mapping[str, Any]] | None = None,
    log: logging.Logger = LOGGER,
) -> dict[str, Any]:
    """Execute one fetch/filter/merge/write cycle. Returns stats and selected items."""
    cfg = normalize_config(config)
    errors = validate_config(cfg)
    if errors:
        raise ConfigError("配置无效：" + "；".join(errors))
    directory = Path(data_dir) if data_dir else DEFAULT_DATA_DIR
    moments = now or datetime.now(timezone.utc)
    if moments.tzinfo is None:
        moments = moments.replace(tzinfo=timezone.utc)
    moments = moments.astimezone(timezone.utc)
    scrape_day = today or moments.date()
    now_iso = iso_z(moments)
    defs = list(category_defs) if category_defs is not None else load_categories()

    existing_months = {} if fresh else load_dataset(directory)
    demo = False if fresh else _read_manifest_demo(directory)
    history = build_history(existing_months)
    fetch = cfg["fetch"]
    exclusion_keys = (
        "invalid", "fork", "archived", "awesome", "template", "language", "min_stars",
        "min_forks", "no_description", "created_window", "pushed_window", "keyword_block",
        "keyword_allowlist", "no_category", "min_today_stars",
    )
    excluded: Counter[str] = Counter({key: 0 for key in exclusion_keys})
    warnings: list[str] = []

    raw_items = fetch_candidates(client, cfg, scrape_day, log)
    evaluated: list[dict[str, Any]] = []
    for raw in raw_items:
        project, reason, ranking = evaluate_candidate(raw, cfg, scrape_day, history, defs, now_iso)
        if project is None:
            excluded[reason or "invalid"] += 1
            continue
        evaluated.append({"project": project, "score": float(ranking["score"]) if ranking else 0.0})

    selected, quota_skipped = select_projects(evaluated, cfg)
    accepted_before_quota = len(evaluated)
    if fetch["rank_by"] == "trending_stars" and evaluated and not any(
        project["today_stars"] > 0 for project in selected
    ):
        warnings.append("尚无历史快照可计算周期新增 Star：本次按总 Stars 作为同分兜底，下一次周期运行后趋势排序才会生效。")
    if not raw_items:
        warnings.append("GitHub Search 未返回候选项；本次不修改数据。")

    stats: dict[str, Any] = {
        "date": scrape_day.isoformat(),
        "fetched": len(raw_items),
        "accepted_before_quota": accepted_before_quota,
        "selected": len(selected),
        "quota_skipped": quota_skipped,
        "excluded": {key: value for key, value in excluded.items() if value},
        "warnings": warnings,
        "written_files": [],
        "changed": False,
        "dry_run": dry_run,
        "config_version": cfg["config_version"],
        "demo": demo,
    }
    for warning in warnings:
        log.warning(warning)
    log.info(
        "Fetched=%s accepted=%s selected=%s quota_skipped=%s excluded=%s",
        stats["fetched"], accepted_before_quota, stats["selected"], quota_skipped, stats["excluded"],
    )
    if dry_run:
        return {"projects": selected, "stats": stats, "manifest": None}

    month = scrape_day.strftime("%Y-%m")
    before_month = existing_months.get(month, {})
    before_snapshot = _compact_json(sorted((day, records) for day, records in before_month.items()))
    month_days = _merge_projects_into_days(before_month, selected)
    after_snapshot = _compact_json(sorted((day, records) for day, records in month_days.items()))
    has_projects = any(month_days.values())
    data_changed = has_projects and (
        fresh or before_snapshot != after_snapshot or month not in existing_months
    )
    if fresh and not has_projects and existing_months:
        log.warning("Fresh run returned no projects; existing data was left untouched.")

    manifest_path = directory / "manifest.json"
    needs_manifest_refresh = False
    if manifest_path.exists():
        try:
            old_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            needs_manifest_refresh = (
                int(old_manifest.get("config_version", 0)) != int(cfg["config_version"])
                or bool(old_manifest.get("demo", False)) != demo
            )
        except (OSError, ValueError, TypeError, json.JSONDecodeError):
            needs_manifest_refresh = True
    else:
        needs_manifest_refresh = True

    if data_changed:
        existing_months[month] = month_days
        threshold_bytes = max(1, int(float(cfg["storage"]["shard_threshold_mb"]) * 1024 * 1024))
        infos = write_month_shards(directory, month, month_days, threshold_bytes, now_iso, log)
        manifest = finalize_manifest(
            directory, cfg, now_iso, demo=demo,
            allowed_months=set(existing_months) if fresh else None, log=log,
        )
        stats["written_files"] = infos
        stats["changed"] = True
        return {"projects": selected, "stats": stats, "manifest": manifest}

    if needs_manifest_refresh and discover_shards(directory):
        manifest = finalize_manifest(directory, cfg, now_iso, demo=demo, log=log)
        stats["manifest_refreshed"] = True
        return {"projects": selected, "stats": stats, "manifest": manifest}

    log.info("No dataset changes; skipping data and manifest writes.")
    return {"projects": selected, "stats": stats, "manifest": None}


def _parse_date(value: str) -> date_type:
    try:
        return date_type.fromisoformat(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("日期格式必须为 YYYY-MM-DD") from exc


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="抓取 GitHub 热门项目，按规则筛选并更新 data/ 下的月度分片与 manifest.json。",
    )
    parser.add_argument("--config", default=str(DEFAULT_CONFIG_PATH), help="配置文件路径（默认 config/scraper.json）")
    parser.add_argument("--data-dir", default=str(DEFAULT_DATA_DIR), help="数据目录（默认 data/）")
    parser.add_argument("--dry-run", action="store_true", help="只抓取、筛选并打印摘要，不写入任何文件")
    parser.add_argument("--fresh", action="store_true", help="忽略已有数据和历史，重建数据集（会删除旧分片）")
    parser.add_argument("--date", type=_parse_date, default=None, help="覆盖快照日期 YYYY-MM-DD（默认 UTC 当日，主要用于测试/回填）")
    parser.add_argument("-v", "--verbose", action="store_true", help="输出调试日志")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            reconfigure(encoding="utf-8", errors="replace")
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s | %(levelname)-7s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    client: GitHubClient | None = None
    try:
        config = load_config(args.config)
        client = GitHubClient(token=os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN"))
        result = run_scrape(
            config,
            client,
            args.data_dir,
            today=args.date,
            dry_run=args.dry_run,
            fresh=args.fresh,
        )
        stats = result["stats"]
        mode = "DRY RUN" if args.dry_run else ("UPDATED" if stats["changed"] else "UNCHANGED")
        print(f"\n[{mode}] {stats['date']} | fetched {stats['fetched']} | selected {stats['selected']} | "
              f"quota_skipped {stats['quota_skipped']}")
        if stats["excluded"]:
            print("Excluded: " + ", ".join(f"{key}={value}" for key, value in stats["excluded"].items()))
        for warning in stats["warnings"]:
            print(f"WARNING: {warning}")
        if result["projects"]:
            rank_period = config["fetch"]["trending_period"]
            print(f"Top picks (config v{config['config_version']}, rank_by={config['fetch']['rank_by']}, period={rank_period}):")
            for index, project in enumerate(result["projects"][:10], start=1):
                print(
                    f"  {index:>2}. {project['name']} — ★ {project['stars']:,} "
                    f"(+{project['today_stars']:,}) [{project['language']} / {project['category']}]"
                )
        if args.dry_run:
            print("Dry run finished: no files were written.")
        elif stats["changed"]:
            files = ", ".join(info["filename"] for info in stats["written_files"])
            print(f"Wrote {files} and data/manifest.json under {Path(args.data_dir).resolve()}")
        else:
            print("No data changes were written.")
        return 0
    except (ScraperError, OSError) as exc:
        LOGGER.error("%s", exc)
        return 1
    finally:
        if client is not None:
            client.close()


if __name__ == "__main__":
    sys.exit(main())
