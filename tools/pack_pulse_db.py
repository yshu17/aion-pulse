"""Pack data/pulse.db as a release file of its own (docs/ADR-003-pulse-db-replace.md).

    python tools/pack_pulse_db.py [--server empire|legacy] [--tag db-latest] [--repo yshu17/aion-pulse] [--out local/PulseDb]

Writes local/PulseDb/empire-pulse-db-<id>.zip and local/PulseDb/db_pack.json, and data/db_pack.json (the record of the pack the bundled
pulse.db is: the program compares it with the one on the release). To publish a new database upload BOTH files of local/PulseDb
to the release «db-latest» (replace the old db_pack.json); programs that carry an older database offer the update. Nothing is
uploaded by this script. A pack of the same pulse.db is not built again: the record keeps its time. The server's default
schedule (data/schedule_template*.json, tools/schedule_template.py) is put into the database first.

--server legacy packs data/pulse_legacy.db the same way: local/PulseDb/legacy-pulse-db-<id>.zip and db_pack_legacy.json (also
data/db_pack_legacy.json). The program comes without a database (docs/concepts/first-run): its first start downloads the pack of
the chosen server, so BOTH servers' packs must be on «db-latest» before such a program is released.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from core.pulse_db.pack import make_pack, write_record  # noqa: E402
from core.pulse_db.prices import put_prices, put_rates, put_recipe_dp, put_site_goods  # noqa: E402
from core.schedule.schedule_template import put_template  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--server", choices=["empire", "legacy"], default="empire")
    parser.add_argument("--tag", default="db-latest")
    parser.add_argument("--repo", default="yshu17/aion-pulse")
    parser.add_argument("--out", type=Path, default=ROOT / "local" / "PulseDb")
    args = parser.parse_args()
    legacy = args.server == "legacy"
    db = ROOT / "data" / ("pulse_legacy.db" if legacy else "pulse.db")
    record_name = "db_pack_legacy.json" if legacy else "db_pack.json"
    if not db.is_file():
        print(f"{db} is missing: run tools/build_pulse_db.py first", file=sys.stderr)
        return 1
    template = ROOT / "data" / ("schedule_template_legacy.json" if legacy else "schedule_template.json")
    if template.is_file() and put_template(db, json.loads(template.read_text(encoding="utf-8"))):  # tools/schedule_template.py
        print(f"{template.name} put into {db.name}")
    prices = ROOT / "client_extract" / "bestiary" / "items.zip"  # the Legacy database is not built by build.py: the prices go in here
    if legacy and prices.is_file() and put_prices(db, prices):
        print(f"item_price put into {db.name}")
    rates = ROOT / "client_extract" / "items" / "vendor_prices.tsv"  # the merchants' own price rates, into both databases
    if rates.is_file() and put_rates(db, rates):
        print(f"npc_price_rate put into {db.name}")
    morphs = ROOT / "client_extract" / ("legacy_catalog" if legacy else "fresh_catalog") / "raw" / "client_combine_recipe.xml"
    if morphs.is_file() and put_recipe_dp(db, morphs):  # the craft calculator's divine power
        print(f"recipe_dp put into {db.name}")
    goods = ROOT / "data" / "site_goods.tsv"  # the merchants of Reshanta the Empire client has no lists of
    if not legacy and goods.is_file() and put_site_goods(db, goods):
        print(f"site_trade goods put into {db.name}")
    record_path = ROOT / "data" / record_name
    previous = json.loads(record_path.read_text(encoding="utf-8")) if record_path.is_file() else None
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    record = make_pack(db, args.out, args.tag, args.repo, previous, now, prefix="legacy-pulse-db" if legacy else "empire-pulse-db")
    write_record(record, args.out / record_name, record_path)
    print(f"pack {record['name']} schema {record['schema']} built {record['built']} {record['size'] / 1048576:.1f} MB -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
