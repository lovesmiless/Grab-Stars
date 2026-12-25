#!/usr/bin/env python3
"""Export the Python-owned defaults to the JSON files shared with the frontend."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import scraper  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--reset-config",
        action="store_true",
        help="also overwrite config/scraper.json with defaults (destructive to live settings)",
    )
    args = parser.parse_args()
    config_dir = ROOT / "config"
    config_dir.mkdir(parents=True, exist_ok=True)
    frontend_config_dir = ROOT / "src" / "config"
    frontend_config_dir.mkdir(parents=True, exist_ok=True)
    (config_dir / "categories.json").write_text(
        json.dumps(scraper.BUILTIN_CATEGORIES, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    config_path = config_dir / "scraper.json"
    if args.reset_config or not config_path.exists():
        config_path.write_text(
            json.dumps(scraper.DEFAULT_CONFIG, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
            newline="\n",
        )
        print("Wrote config/scraper.json from defaults")
    else:
        print("Kept existing config/scraper.json (pass --reset-config to overwrite it)")
    # The frontend must keep its immutable defaults/presets even after
    # config/scraper.json is overwritten by the settings page and rebuilt.
    (frontend_config_dir / "defaults.json").write_text(
        json.dumps(scraper.DEFAULT_CONFIG, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    print("Exported config/categories.json and src/config/defaults.json")


if __name__ == "__main__":
    main()
