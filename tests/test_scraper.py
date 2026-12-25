from __future__ import annotations

import copy
import json
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import requests

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import scraper  # noqa: E402


def make_raw(
    full_name: str = "acme/alpha",
    *,
    stars: int = 1200,
    forks: int = 100,
    language: str = "Python",
    description: str = "A fast backend microservices framework for APIs",
    topics: list[str] | None = None,
    **overrides,
) -> dict:
    owner, name = full_name.split("/", 1)
    raw = {
        "id": abs(hash(full_name)) % 10_000_000,
        "full_name": full_name,
        "name": name,
        "html_url": f"https://github.com/{full_name}",
        "description": description,
        "language": language,
        "topics": topics if topics is not None else ["backend", "api"],
        "stargazers_count": stars,
        "forks_count": forks,
        "fork": False,
        "archived": False,
        "is_template": False,
        "created_at": "2026-12-20T12:00:00Z",
        "pushed_at": "2026-12-24T12:00:00Z",
    }
    raw.update(overrides)
    return raw


def base_config(**fetch_overrides) -> dict:
    cfg = scraper.normalize_config(scraper.DEFAULT_CONFIG)
    cfg["fetch"].update(fetch_overrides)
    return cfg


class FakeClient:
    def __init__(self, items=None):
        self.items = list(items or [])
        self.calls: list[tuple[str, int, int]] = []

    def search_repositories(self, query: str, per_page: int = 100, page: int = 1):
        self.calls.append((query, per_page, page))
        if page == 1:
            return copy.deepcopy(self.items), len(self.items)
        return [], len(self.items)


class ConfigAndClassificationTests(unittest.TestCase):
    def test_exported_defaults_match_python_defaults(self):
        exported = json.loads((ROOT / "src" / "config" / "defaults.json").read_text(encoding="utf-8"))
        self.assertEqual(exported, json.loads(json.dumps(scraper.DEFAULT_CONFIG)))
        categories = scraper.load_categories()
        self.assertEqual(categories, json.loads(json.dumps(scraper.BUILTIN_CATEGORIES)))
        self.assertEqual(len(categories), 18)
        # config/scraper.json is user-editable after deployment, so only require
        # that it is currently valid rather than identical to the defaults.
        live = scraper.load_config(ROOT / "config" / "scraper.json")
        self.assertEqual(scraper.validate_config(live), [])

    def test_missing_config_falls_back_to_default(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg = scraper.load_config(Path(tmp) / "missing.json")
        self.assertEqual(cfg["fetch"]["rank_by"], "stars")
        self.assertEqual(cfg["fetch"]["global_limit"], 50)
        self.assertEqual(len(cfg["fetch"]["categories"]), 18)

    def test_normalize_drops_unknown_keys_and_preserves_prefs(self):
        cfg = scraper.normalize_config(
            {
                "token": "must-not-survive",
                "fetch": {
                    "global_limit": 20,
                    "categories": [
                        {"id": "llm_agent", "enabled": True, "weight": 3},
                        {"id": "unknown", "enabled": False, "weight": 9},
                    ],
                    "unknown_setting": True,
                },
            }
        )
        self.assertNotIn("token", cfg)
        self.assertNotIn("unknown_setting", cfg["fetch"])
        self.assertEqual(cfg["fetch"]["global_limit"], 20)
        self.assertEqual(len(cfg["fetch"]["categories"]), 18)
        llm = next(c for c in cfg["fetch"]["categories"] if c["id"] == "llm_agent")
        self.assertEqual(llm["weight"], 3)
        frontend = next(c for c in cfg["fetch"]["categories"] if c["id"] == "frontend_framework")
        self.assertTrue(frontend["enabled"])

    def test_invalid_regex_and_empty_whitelist_are_reported(self):
        cfg = base_config(keyword_blocklist_regex=["("], language_mode="whitelist", languages=[])
        errors = scraper.validate_config(cfg)
        self.assertTrue(any("正则" in message for message in errors))
        self.assertTrue(any("白名单" in message for message in errors))

    def test_no_enabled_category_is_rejected(self):
        cfg = base_config()
        for pref in cfg["fetch"]["categories"]:
            pref["enabled"] = False
        self.assertTrue(any("至少启用一个" in message for message in scraper.validate_config(cfg)))

    def test_category_classifier(self):
        defs = scraper.BUILTIN_CATEGORIES
        enabled = {category["id"] for category in defs}
        cases = {
            "vllm-project/vllm": ("A high-throughput inference and serving engine for LLMs", "inference_mlops"),
            "acme/vec": ("Retrieval augmented generation with a vector database and embeddings", "rag_vector"),
            "acme/ui": ("React UI component library and design system", "frontend_framework"),
            "acme/ops": ("Kubernetes deployment, observability and monitoring platform", "devops_cicd"),
            "acme/sql": ("A distributed SQL database storage engine", "database_storage"),
            "acme/sh": ("A terminal file manager and TUI written in Rust", "cli_terminal"),
            "acme/mobile": ("Flutter mobile app toolkit for Android and iOS", "mobile"),
            "acme/game": ("A 2D game engine and gamedev framework", "game_engine"),
        }
        for name, (description, expected) in cases.items():
            with self.subTest(name=name):
                actual = scraper.classify_repository(
                    {"name": name, "description": description, "tags": []}, defs, enabled
                )
                self.assertEqual(actual, expected)

        self.assertIsNone(
            scraper.classify_repository({"name": "acme/blank", "description": "hello world"}, defs, enabled)
        )
        self.assertIsNone(
            scraper.classify_repository(
                {"name": "acme/vec", "description": "semantic retrieval with embeddings", "tags": []},
                defs,
                enabled - {"rag_vector"},
            )
        )


class GainAndEvaluationTests(unittest.TestCase):
    def test_period_gain_uses_only_pre_today_baselines(self):
        today = date(2026, 12, 25)
        history = {
            "u": {
                "2026-12-17": 90,
                "2026-12-18": 100,
                "2026-12-24": 100,
                "2026-12-25": 120,
            }
        }
        # Even though a same-day snapshot exists, the daily baseline is yesterday.
        self.assertEqual(scraper.compute_period_gain("u", 130, today, history, 1), 30)
        # The latest snapshot on/before Dec 18 is the seven-day baseline.
        self.assertEqual(scraper.compute_period_gain("u", 170, today, history, 7), 70)
        # A shorter-than-window history is scaled to the requested window.
        short = {"u": {"2026-12-17": 100}}
        self.assertEqual(scraper.compute_period_gain("u", 170, today, short, 7), 61)
        self.assertEqual(scraper.compute_period_gain("missing", 500, today, history, 7), 0)
        self.assertEqual(scraper.compute_period_gain("u", 50, today, history, 1), 0)
        month_history = {"u": {"2026-11-25": 100, "2026-12-24": 200}}
        self.assertEqual(scraper.compute_period_gain("u", 1010, today, month_history, 30), 910)

    def test_quality_shape_language_and_keyword_filters(self):
        cfg = base_config()
        today = date(2026, 12, 25)
        now = "2026-12-25T10:00:00Z"
        defs = scraper.BUILTIN_CATEGORIES

        def evaluate(raw, config=cfg):
            return scraper.evaluate_candidate(raw, config, today, {}, defs, now)

        project, reason, _ = evaluate(make_raw())
        self.assertEqual(reason, None)
        self.assertEqual(project["category"], "backend_microservices")
        self.assertTrue({"name", "url", "description", "language", "category", "tags", "stars",
                         "forks", "today_stars", "archived", "is_fork", "pushed_at", "date",
                         "updated_at"}.issubset(project))

        fork = make_raw("acme/forked", fork=True)
        self.assertEqual(evaluate(fork)[1], "fork")
        self.assertIsNotNone(evaluate(fork, base_config(include_forks=True))[0])

        archived = make_raw("acme/old", archived=True)
        self.assertEqual(evaluate(archived)[1], "archived")
        self.assertIsNotNone(evaluate(archived, base_config(include_archived=True))[0])

        awesome = make_raw("acme/awesome-backend", description="A curated list of backend resources")
        self.assertEqual(evaluate(awesome)[1], "awesome")
        template = make_raw("acme/api-starter", description="A starter kit for a backend microservice")
        self.assertEqual(evaluate(template)[1], "template")

        whitelist = base_config(language_mode="whitelist", languages=["Rust", "Go"])
        self.assertEqual(evaluate(make_raw(language="Python"), whitelist)[1], "language")
        self.assertIsNotNone(evaluate(make_raw(language="rust"), whitelist)[0])
        blacklist = base_config(language_mode="blacklist", languages=["PHP"])
        self.assertEqual(evaluate(make_raw(language="php"), blacklist)[1], "language")

        self.assertEqual(evaluate(make_raw(stars=499))[1], "min_stars")
        self.assertEqual(evaluate(make_raw(forks=9), base_config(min_forks=10))[1], "min_forks")
        self.assertEqual(evaluate(make_raw(description=""))[1], "no_description")
        self.assertIsNotNone(evaluate(make_raw(description=""), base_config(require_description=False))[0])

        window_cfg = base_config(created_within_days=7, pushed_within_days=7)
        self.assertIsNotNone(evaluate(make_raw(), window_cfg)[0])
        self.assertEqual(
            evaluate(make_raw(created_at="2026-12-01T12:00:00Z"), window_cfg)[1],
            "created_window",
        )
        self.assertEqual(
            evaluate(make_raw(pushed_at="2026-12-01T12:00:00Z"), window_cfg)[1],
            "pushed_window",
        )
        self.assertEqual(
            evaluate(make_raw(created_at=None), window_cfg)[1],
            "created_window",
        )

        self.assertEqual(evaluate(make_raw(description="Backend interview notes"))[1], "keyword_block")
        regex_cfg = base_config(keyword_blocklist_regex=[r"back[end]+ micro"])
        self.assertEqual(evaluate(make_raw(), regex_cfg)[1], "keyword_block")
        allow_cfg = base_config(keyword_allowlist=["rust"])
        self.assertEqual(evaluate(make_raw(), allow_cfg)[1], "keyword_allowlist")
        allow_cfg["fetch"]["keyword_allowlist"] = ["backend"]
        self.assertIsNotNone(evaluate(make_raw(), allow_cfg)[0])
        self.assertEqual(
            evaluate(make_raw(description="A friendly framework", topics=[]), base_config())[1],
            "no_category",
        )

        trending_cfg = base_config(min_today_stars=10)
        self.assertEqual(evaluate(make_raw(), trending_cfg)[1], "min_today_stars")

    def test_pure_stars_order_and_weighted_boost_order(self):
        today = date(2026, 12, 25)
        now = "2026-12-25T10:00:00Z"
        raw_items = [
            make_raw("acme/one", stars=1000, description="A backend microservices framework with agent support"),
            make_raw("acme/two", stars=800, description="A backend microservices framework"),
            make_raw("acme/three", stars=700, language="TypeScript",
                     description="React frontend component library and design system"),
        ]

        def run(cfg):
            evaluated = []
            for raw in raw_items:
                project, reason, ranking = scraper.evaluate_candidate(
                    raw, cfg, today, {}, scraper.BUILTIN_CATEGORIES, now
                )
                self.assertIsNone(reason)
                evaluated.append({"project": project, "score": ranking["score"]})
            selected, _ = scraper.select_projects(evaluated, cfg)
            return [project["name"] for project in selected]

        self.assertEqual(run(base_config()), ["acme/one", "acme/two", "acme/three"])

        weighted = base_config(keyword_boost=["agent"], keyword_boost_weight=50)
        for pref in weighted["fetch"]["categories"]:
            if pref["id"] == "frontend_framework":
                pref["weight"] = 2.0
            if pref["id"] == "backend_microservices":
                pref["weight"] = 0.75
        self.assertEqual(run(weighted), ["acme/three", "acme/one", "acme/two"])
        self.assertEqual(run(base_config(rank_by="trending_stars")), ["acme/one", "acme/two", "acme/three"])

    def test_quotas_apply_to_language_category_and_global(self):
        cfg = base_config(global_limit=6, per_language_limit=2, per_category_limit=2)
        evaluated = []
        for index, (language, category) in enumerate(
            [
                ("Python", "llm_agent"), ("Python", "rag_vector"), ("Python", "rag_vector"),
                ("Rust", "backend_microservices"), ("Rust", "backend_microservices"),
                ("Go", "devops_cicd"), ("Go", "devops_cicd"), ("Go", "cli_terminal"),
                ("Java", "database_storage"), ("Java", "database_storage"),
            ]
        ):
            evaluated.append(
                {
                    "project": {
                        "name": f"acme/p{index}", "url": f"https://example.com/{index}",
                        "language": language, "category": category, "stars": 1000 - index,
                        "today_stars": index,
                    },
                    "score": float(1000 - index),
                }
            )
        selected, skipped = scraper.select_projects(evaluated, cfg)
        self.assertEqual(len(selected), 6)
        self.assertGreater(skipped, 0)
        counts_lang = {}
        counts_cat = {}
        for project in selected:
            counts_lang[project["language"]] = counts_lang.get(project["language"], 0) + 1
            counts_cat[project["category"]] = counts_cat.get(project["category"], 0) + 1
        self.assertTrue(all(value <= 2 for value in counts_lang.values()))
        self.assertTrue(all(value <= 2 for value in counts_cat.values()))

    def test_search_query_qualifiers(self):
        cfg = base_config(
            min_stars=300, min_forks=20, created_within_days=30, pushed_within_days=7,
            language_mode="whitelist", languages=["Jupyter Notebook"],
        )
        query = scraper.build_search_query(cfg, date(2026, 12, 25))
        self.assertIn("stars:>=300", query)
        self.assertIn("forks:>=20", query)
        self.assertIn("created:>=2026-11-25", query)
        self.assertIn("pushed:>=2026-12-18", query)
        self.assertIn('language:"Jupyter Notebook"', query)


class StorageTests(unittest.TestCase):
    def _project(self, day: str, index: int, stars: int = 1000, url: str | None = None) -> dict:
        return {
            "name": f"acme/repo{index}",
            "url": url or f"https://github.com/acme/repo{index}",
            "description": "A backend microservices framework " + ("x" * 80),
            "language": "Python",
            "category": "backend_microservices",
            "tags": ["backend"],
            "stars": stars,
            "forks": 50,
            "today_stars": 10,
            "archived": False,
            "is_fork": False,
            "pushed_at": f"{day}T10:00:00Z",
            "date": day,
            "updated_at": f"{day}T12:00:00Z",
        }

    def test_shards_split_under_threshold_and_round_trip(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            days = {
                f"2026-12-{day:02d}": [self._project(f"2026-12-{day:02d}", i) for i in range(3)]
                for day in (23, 24, 25)
            }
            threshold = 1100
            infos = scraper.write_month_shards(
                directory, "2026-12", days, threshold, "2026-12-25T12:00:00Z"
            )
            self.assertGreater(len(infos), 1)
            self.assertEqual([info["part"] for info in infos], list(range(1, len(infos) + 1)))
            for info in infos:
                self.assertRegex(info["filename"], r"^2026-12_part\d+\.json$")
                self.assertLessEqual(info["size_bytes"], threshold)
                self.assertEqual((directory / info["filename"]).stat().st_size, info["size_bytes"])
            loaded = scraper.load_dataset(directory)
            self.assertEqual(sorted(loaded["2026-12"]), ["2026-12-23", "2026-12-24", "2026-12-25"])
            self.assertEqual(sum(len(items) for items in loaded["2026-12"].values()), 9)

            # Rewriting with a large threshold removes all stale part files.
            infos2 = scraper.write_month_shards(
                directory, "2026-12", days, 10_000_000, "2026-12-25T13:00:00Z"
            )
            self.assertEqual([info["filename"] for info in infos2], ["2026-12.json"])
            self.assertEqual([path.name for path in directory.glob("2026-12_part*.json")], [])

    def test_manifest_shape_and_retention(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            cfg = base_config()
            cfg["storage"]["retention_months"] = 2
            for month, day in (("2026-09", "2026-09-10"), ("2026-10", "2026-10-10"),
                               ("2026-11", "2026-11-10"), ("2026-12", "2026-12-10")):
                scraper.write_month_shards(
                    directory, month, {day: [self._project(day, 1, stars=9000)]},
                    1_000_000, f"{day}T12:00:00Z",
                )
            manifest = scraper.finalize_manifest(directory, cfg, "2026-12-25T12:00:00Z", demo=False)
            self.assertEqual(manifest["available_months"], ["2026-12", "2026-11"])
            self.assertEqual(manifest["available_dates"], ["2026-11-10", "2026-12-10"])
            self.assertEqual(manifest["latest"]["date"], "2026-12-10")
            self.assertEqual(manifest["latest"]["count"], 1)
            self.assertEqual(manifest["latest"]["today_stars"], 10)
            self.assertEqual(manifest["latest"]["top_language"], "Python")
            self.assertEqual(manifest["config_version"], cfg["config_version"])
            self.assertEqual(manifest["months"]["2026-12"]["files"], ["data/2026-12.json"])
            self.assertFalse((directory / "2026-09.json").exists())
            self.assertFalse((directory / "2026-10.json").exists())
            on_disk = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(on_disk["available_months"], ["2026-12", "2026-11"])
            self.assertNotIn("_days", on_disk["months"]["2026-12"])

    def test_corrupt_shard_fails_loudly(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "2026-12.json").write_text("{broken", encoding="utf-8")
            with self.assertRaises(scraper.ScraperError):
                scraper.load_dataset(tmp)

    def test_fresh_run_removes_old_months(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            old_day = "2026-11-10"
            cfg = base_config(max_pages=1, global_limit=10)
            scraper.write_month_shards(
                directory, "2026-11", {old_day: [self._project(old_day, 1)]}, 1_000_000, "2026-11-10T12:00:00Z"
            )
            scraper.finalize_manifest(directory, cfg, "2026-11-10T12:00:00Z")
            client = FakeClient([make_raw("acme/new", stars=2000, language="Python")])
            result = scraper.run_scrape(
                cfg, client, directory,
                today=date(2026, 12, 25),
                now=datetime(2026, 12, 25, 12, tzinfo=timezone.utc),
                fresh=True,
            )
            self.assertTrue(result["stats"]["changed"])
            self.assertEqual(result["manifest"]["available_months"], ["2026-12"])
            self.assertFalse((directory / "2026-11.json").exists())
            self.assertFalse(result["manifest"]["demo"])


class EndToEndTests(unittest.TestCase):
    def test_run_scrape_same_day_merge_updates_only_dynamic_fields(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            cfg = base_config(max_pages=1, global_limit=10, per_language_limit=10, per_category_limit=10)
            raw_items = [
                make_raw("acme/one", stars=2000),
                make_raw("acme/two", stars=1500, language="Rust"),
                make_raw("acme/three", stars=1200, language="TypeScript",
                         description="React frontend UI component library and design system"),
            ]
            client = FakeClient(raw_items)
            first = scraper.run_scrape(
                cfg, client, directory,
                today=date(2026, 12, 25),
                now=datetime(2026, 12, 25, 10, tzinfo=timezone.utc),
            )
            self.assertTrue(first["stats"]["changed"])
            self.assertEqual(first["stats"]["selected"], 3)
            self.assertEqual((directory / "2026-12.json").exists(), True)
            manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["config_version"], cfg["config_version"])
            self.assertEqual(manifest["months"]["2026-12"]["dates"], ["2026-12-25"])
            self.assertEqual(manifest["latest"]["count"], 3)
            self.assertEqual(len(client.calls), 1)

            updated_items = copy.deepcopy(raw_items)
            updated_items[0]["stargazers_count"] = 2110
            updated_items[0]["forks_count"] = 111
            updated_items[0]["description"] = "A changed description that should not replace the original"
            updated_items[0]["pushed_at"] = "2026-12-25T11:30:00Z"
            client.items = updated_items
            second = scraper.run_scrape(
                cfg, client, directory,
                today=date(2026, 12, 25),
                now=datetime(2026, 12, 25, 12, tzinfo=timezone.utc),
            )
            self.assertTrue(second["stats"]["changed"])
            loaded = scraper.load_dataset(directory)
            self.assertEqual(len(loaded["2026-12"]["2026-12-25"]), 3)
            one = next(p for p in loaded["2026-12"]["2026-12-25"] if p["name"] == "acme/one")
            self.assertEqual(one["stars"], 2110)
            self.assertEqual(one["forks"], 111)
            self.assertEqual(one["updated_at"], "2026-12-25T12:00:00Z")
            self.assertEqual(one["description"], raw_items[0]["description"])
            self.assertEqual(one["name"], "acme/one")
            self.assertEqual(one["date"], "2026-12-25")

    def test_weekly_trending_gain_uses_stored_history(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            baseline_day = "2026-12-18"
            old = {
                "name": "acme/rocket", "url": "https://github.com/acme/rocket",
                "description": "A backend microservices framework", "language": "Python",
                "category": "backend_microservices", "tags": ["backend"], "stars": 1000,
                "forks": 50, "today_stars": 10, "archived": False, "is_fork": False,
                "pushed_at": f"{baseline_day}T10:00:00Z", "date": baseline_day,
                "updated_at": f"{baseline_day}T12:00:00Z",
            }
            scraper.write_month_shards(
                directory, "2026-12", {baseline_day: [old]}, 1_000_000, f"{baseline_day}T12:00:00Z"
            )
            manifest = scraper.finalize_manifest(directory, base_config(), f"{baseline_day}T12:00:00Z")
            self.assertEqual(manifest["latest"]["date"], baseline_day)

            cfg = base_config(
                rank_by="trending_stars", trending_period="week", min_today_stars=50,
                global_limit=10, per_language_limit=10, per_category_limit=10, max_pages=1,
            )
            client = FakeClient([make_raw("acme/rocket", stars=1200, forks=60)])
            result = scraper.run_scrape(
                cfg, client, directory,
                today=date(2026, 12, 25),
                now=datetime(2026, 12, 25, 12, tzinfo=timezone.utc),
            )
            self.assertEqual(result["stats"]["selected"], 1)
            project = result["projects"][0]
            self.assertEqual(project["today_stars"], 200)
            self.assertEqual(result["stats"]["excluded"], {})
            manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["latest"]["today_stars"], 200)
            self.assertEqual(manifest["config_version"], cfg["config_version"])

    def test_dry_run_does_not_write(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp) / "data"
            client = FakeClient([make_raw()])
            cfg = base_config(max_pages=1)
            result = scraper.run_scrape(
                cfg, client, directory,
                today=date(2026, 12, 25),
                now=datetime(2026, 12, 25, 10, tzinfo=timezone.utc),
                dry_run=True,
            )
            self.assertTrue(result["stats"]["dry_run"])
            self.assertEqual(len(result["projects"]), 1)
            self.assertFalse(directory.exists())

    def test_unchanged_result_skips_rewrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            cfg = base_config(max_pages=1)
            client = FakeClient([])
            result = scraper.run_scrape(
                cfg, client, directory,
                today=date(2026, 12, 25),
                now=datetime(2026, 12, 25, 10, tzinfo=timezone.utc),
            )
            self.assertFalse(result["stats"]["changed"])
            self.assertFalse((directory / "manifest.json").exists())


class FakeResponse:
    def __init__(self, status_code=200, payload=None, headers=None):
        self.status_code = status_code
        self._payload = payload
        self.headers = headers or {}
        self.reason = "Reason"

    def json(self):
        if isinstance(self._payload, Exception):
            raise self._payload
        return self._payload


class FakeSession:
    def __init__(self, outcomes):
        self.headers = {}
        self.outcomes = list(outcomes)
        self.calls = []

    def request(self, method, url, **kwargs):
        self.calls.append((method, url, kwargs))
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    def close(self):
        pass


class GitHubClientTests(unittest.TestCase):
    def test_rate_limit_server_error_retry_and_success(self):
        session = FakeSession(
            [
                FakeResponse(429, {"message": "slow down"}, {"Retry-After": "2"}),
                FakeResponse(500, {"message": "oops"}),
                FakeResponse(200, {"items": [{"full_name": "acme/one"}], "total_count": 1}),
            ]
        )
        sleeps: list[float] = []
        client = scraper.GitHubClient(
            token="test-token", session=session, sleep=sleeps.append, max_retries=4,
            base_backoff=1.0,
        )
        items, total = client.search_repositories("stars:>=1", per_page=100, page=1)
        self.assertEqual(total, 1)
        self.assertEqual(items[0]["full_name"], "acme/one")
        self.assertEqual(sleeps, [2.0, 2.0])
        self.assertEqual(len(session.calls), 3)
        self.assertEqual(session.headers["Authorization"], "Bearer test-token")
        params = session.calls[0][2]["params"]
        self.assertEqual(params["sort"], "stars")

    def test_client_error_is_not_retried(self):
        session = FakeSession([FakeResponse(401, {"message": "Bad credentials"})])
        sleeps: list[float] = []
        client = scraper.GitHubClient(session=session, sleep=sleeps.append)
        with self.assertRaises(scraper.GitHubError) as ctx:
            client.request("GET", "https://api.github.com/repos/acme/one")
        self.assertEqual(ctx.exception.status, 401)
        self.assertEqual(sleeps, [])
        self.assertEqual(len(session.calls), 1)

    def test_network_failure_eventually_raises(self):
        session = FakeSession([requests.ConnectionError("offline"), requests.ConnectionError("offline")])
        sleeps: list[float] = []
        client = scraper.GitHubClient(session=session, sleep=sleeps.append, max_retries=1, base_backoff=1.0)
        with self.assertRaises(scraper.GitHubError):
            client.request("GET", "https://api.github.com/search/repositories")
        self.assertEqual(len(sleeps), 1)
        self.assertEqual(len(session.calls), 2)


if __name__ == "__main__":
    unittest.main()
