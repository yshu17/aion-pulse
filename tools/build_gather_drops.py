"""What each gathering node gives, from the clients' data/gather/gather.pak (gather_src.xml): data/maps/gather_drops.json.

{"empire": {node id: [[item id, percent], ...]}, "legacy": {...}}. A node's materials (material1..8) share 100 % by
their normal_rate (of 10 000 000). The extra materials of a special tool are left out. The game folders are only read.
Dev tool. Usage: python tools/build_gather_drops.py (clients: PULSE_EMPIRE_CLIENT / PULSE_LEGACY_CLIENT, see empire_client)
"""
from __future__ import annotations

import csv
import json
import os
import sqlite3
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
sys.path.insert(0, str(ROOT / "client_extract" / "legacy_tools"))
from aion_binxml import decode, is_binary_xml  # noqa: E402
import sync_client_gathering as s  # noqa: E402

def empire_client() -> Path:
    """The Empire client: PULSE_EMPIRE_CLIENT, else game_dir of the untracked config.json here + classic."""
    if os.environ.get("PULSE_EMPIRE_CLIENT"):
        return Path(os.environ["PULSE_EMPIRE_CLIENT"])
    try:
        return Path(json.loads((ROOT / "config.json").read_text(encoding="utf-8"))["game_dir"]) / "classic"
    except (OSError, ValueError, KeyError):
        return Path(r"C:/Games/Aion/classic")


CLIENTS = {"empire": empire_client(), "legacy": Path(os.environ.get("PULSE_LEGACY_CLIENT", r"C:/Games/Aion Legacy"))}


def item_ids(server: str) -> dict[str, int]:
    """An item's internal name → its id."""
    if server == "empire":
        with (ROOT / "client_extract/items/items.tsv").open(encoding="utf-8", newline="") as stream:
            return {r["internal_name"].casefold(): int(r["item_id"]) for r in csv.DictReader(stream, delimiter="\t")}
    path = ROOT / "client_extract/legacy_catalog/catalog.sqlite"
    db = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    try:
        return {str(n).casefold(): int(i) for i, n in db.execute("select id, internal_name from entries where section='items'") if n}
    finally:
        db.close()


def node_drops(game: Path, table: bytes, ids: dict[str, int]) -> tuple[dict[str, list], int]:
    raw = next(r for n, r in s.iter_pak_entries(game / "data/gather/gather.pak", table) if n.casefold() == "gather_src.xml")
    root = ET.fromstring(decode(raw) if is_binary_xml(raw) else raw)
    out, unknown = {}, 0
    for element in root:
        node = {child.tag: child.text or "" for child in element}
        rows = []
        for i in range(1, 9):
            material, rate = node.get(f"material{i}", "").casefold(), int(node.get(f"normal_rate{i}") or 0)
            if not material or not rate:
                continue
            if material in ids:
                rows.append([ids[material], round(rate / 100_000, 1)])
            else:
                unknown += 1
        if rows and node.get("id"):
            out[node["id"]] = rows
    return out, unknown


def main() -> None:
    table = s.closed_beta_table(ROOT / "downloads/aion_map_extract/PakConstants.java")
    data = {}
    for server, game in CLIENTS.items():
        data[server], unknown = node_drops(game, table, item_ids(server))
        print(server, "nodes", len(data[server]), "unknown materials", unknown)
    (ROOT / "data/maps/gather_drops.json").write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
