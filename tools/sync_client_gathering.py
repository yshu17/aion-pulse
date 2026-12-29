"""Extract and compare 300+ gathering resources from the installed Aion client.

Reads gather.pak, level.pak and items.pak without modifying the game. The
existing map data is read only. Run without arguments to audit, or with
--extract to save client nodes, coordinates, report and native icons in
client_extract/gathering for later integration by Claude.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import re
import struct
import xml.etree.ElementTree as ET
import zlib
from collections import Counter, defaultdict
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
GAME = Path(r"C:\aMain\Games\AION Imperia\Aion Empire\classic")
DATA = ROOT / "data/maps/gathering.json"
EXTRACT = ROOT / "client_extract/gathering"
# These are outdoor zones with level-45+ content in the installed client.
ZONES = {
    "lf3": "210040000", "lf2a": "210060000", "lf4": "210050000",
    "df3": "220040000", "df2a": "220050000", "df4": "220070000",
    "ab1": "400010000", "ldf4a": "600020000", "ldf4b": "600030000",
}


def closed_beta_table(path: Path) -> bytes:
    line = next(line for line in path.read_text(encoding="utf-8").splitlines()
                if "CLOSED_BETA(dataLength" in line)
    table = bytes(int(value, 16) for value in re.findall(r"\(byte\) 0x([0-9a-fA-F]+)", line))
    if len(table) < 1055:
        raise ValueError("Incomplete CLOSED_BETA table")
    return table


def iter_pak_entries(path: Path, table: bytes):
    """Yield (name, verified bytes) from the installed client's PAK format."""
    data = path.read_bytes()
    offset = 0
    while data[offset:offset + 4] == bytes.fromhex("afb4fcfb"):
        if offset + 30 > len(data):
            raise ValueError(f"Truncated PAK header: {path}")
        version, flags, method, _time, _date, crc, packed_size, size, name_len, extra_len = struct.unpack_from(
            "<HHHHHIIIHH", data, offset + 4)
        if version > 63 or flags & 1 or method not in (0, 8):
            raise ValueError(f"Unsupported PAK entry: {path} at {offset}")
        name_start = offset + 30
        body_start = name_start + name_len + extra_len
        body_end = body_start + packed_size
        if body_end > len(data):
            raise ValueError(f"Truncated PAK entry: {path} at {offset}")
        name = data[name_start:name_start + name_len].decode("cp1252")
        packed = bytearray(data[body_start:body_end])
        key_offset = packed_size & 0x3FF
        for index in range(min(32, packed_size)):
            packed[index] ^= table[key_offset + index]
        raw = zlib.decompress(packed, -15) if method == 8 else bytes(packed)
        if len(raw) != size or zlib.crc32(raw) != crc:
            raise ValueError(f"PAK CRC/size mismatch: {path} / {name}")
        yield name, raw
        offset = body_end


def layer_for(z: float) -> int:
    """The three Abyss height bands already used by assign_abyss_layers.py."""
    return 1 if z < 2000 else 2 if z < 2550 else 3


def merge_nodes(existing: dict, client: dict) -> tuple[dict, dict[str, int]]:
    """Preserve site records, append only client spots absent within 0.16m."""
    result = {zone: [dict(node, points=[list(p) for p in node["points"]]) for node in nodes]
              for zone, nodes in existing.items()}
    stats = Counter(matched_points=0, added_points=0, added_nodes=0)
    for zone, nodes in client.items():
        target = result.setdefault(zone, [])
        by_key = {(n["id"], n.get("layer")): n for n in target}
        by_name = {(n.get("name", "").casefold(), n.get("level"), n.get("kind"), n.get("layer")): n
                   for n in target}
        for node in nodes:
            key = (node["id"], node.get("layer"))
            name_key = (node.get("name", "").casefold(), node.get("level"), node.get("kind"), node.get("layer"))
            found = by_key.get(key) or by_name.get(name_key)
            if found is None:
                target.append(dict(node, points=[list(p) for p in node["points"]]))
                by_key[key] = target[-1]
                by_name[name_key] = target[-1]
                stats["added_nodes"] += 1
                stats["added_points"] += len(node["points"])
                continue
            by_key[key] = found
            for point in node["points"]:
                if any(math.dist(point, old) <= 0.16 for old in found["points"]):
                    stats["matched_points"] += 1
                else:
                    found["points"].append(list(point))
                    stats["added_points"] += 1
    return result, dict(stats)


def missing_nodes(existing: dict, merged: dict) -> dict:
    """Return only points absent from the current map, using map row IDs."""
    delta = {}
    for zone, nodes in merged.items():
        original = existing.get(zone, [])
        by_id = {(n["id"], n.get("layer")): n for n in original}
        by_name = {(n.get("name", "").casefold(), n.get("level"), n.get("kind"), n.get("layer")): n
                   for n in original}
        rows = []
        for node in nodes:
            name_key = (node.get("name", "").casefold(), node.get("level"), node.get("kind"), node.get("layer"))
            old = by_id.get((node["id"], node.get("layer"))) or by_name.get(name_key)
            old_points = old["points"] if old else []
            points = [point for point in node["points"]
                      if not any(math.dist(point, previous) <= 0.16 for previous in old_points)]
            if points:
                rows.append(dict(node, source="client", points=points))
        if rows:
            delta[zone] = rows
    return delta


def archive_file(pak: Path, table: bytes, wanted: str) -> bytes:
    for name, raw in iter_pak_entries(pak, table):
        if name.casefold() == wanted.casefold():
            return raw
    raise FileNotFoundError(f"{wanted} in {pak}")


def russian_strings() -> dict[str, str]:
    path = ROOT / "client_extract/raw/l10n/rus/data/Strings/client_strings_item.xml"
    names: dict[str, str] = {}
    for _, element in ET.iterparse(path, events=("end",)):
        if element.tag == "string":
            name, body = element.findtext("name"), element.findtext("body")
            if name and body:
                names[name.casefold()] = body.strip()
            element.clear()
    return names


def item_icons() -> dict[str, str]:
    with (ROOT / "client_extract/items/items.tsv").open(encoding="utf-8", newline="") as stream:
        return {row["internal_name"].casefold(): row["icon_name"].casefold()
                for row in csv.DictReader(stream, delimiter="\t") if row["icon_name"]}


def choose_icon(source: dict, items: dict[str, str], available: set[str]) -> tuple[str, int]:
    """Use the first drop whose item icon is physically present in items.pak."""
    for index in range(1, 9):
        icon = items.get(source.get(f"material{index}", "").casefold(), "")
        if icon in available:
            return icon, index
    return "", 0


def catalog(game: Path, table: bytes) -> dict[str, dict]:
    pak = game / "data/gather/gather.pak"
    root = ET.fromstring(archive_file(pak, table, "gather_src.xml"))
    return {data["name"].casefold(): data for item in root
            if (data := {child.tag: child.text or "" for child in item}).get("name")}


def resolve_source(name: str, sources: dict[str, dict]) -> dict | None:
    key = name.casefold()
    if key in sources:
        return sources[key]
    for suffix in ("_ldf4a", "_ldf4b"):
        if key.endswith(suffix):
            return sources.get(key.removesuffix(suffix))
    return None


def game_nodes(game: Path, table: bytes, old: dict) -> tuple[dict, list[dict], dict]:
    sources = catalog(game, table)
    strings = russian_strings()
    icons = item_icons()
    available = {Path(name).stem.casefold() for name, _ in
                 iter_pak_entries(game / "data/items/items.pak", table) if name.casefold().endswith(".dds")}
    old_by_id = {n["id"]: n for nodes in old.values() for n in nodes}
    grouped: dict[tuple[str, str, int | None], dict] = {}
    raw_rows: list[dict] = []
    missing_names = Counter()
    missing_icons = Counter()
    alternate_icons = {}
    skipped = Counter()
    unresolved = Counter()
    for zone, map_id in ZONES.items():
        pak = game / "levels" / zone / "level.pak"
        mission = ET.fromstring(archive_file(pak, table, "mission_mission0.xml"))
        for obj in mission.iter("Object"):
            if obj.get("Type") != "HSP":
                continue
            internal = (obj.get("npc") or "").casefold()
            source = resolve_source(internal, sources)
            if source is None:
                skipped[(zone, "no_catalog")] += 1
                if internal:
                    unresolved[f"{zone}:{internal}"] += 1
                continue
            level = int(source.get("skill_level") or 0)
            if level < 300:
                skipped[(zone, "below_300")] += 1
                continue
            pos = (obj.get("Pos") or "").split(",")
            if len(pos) != 3:
                skipped[(zone, "bad_position")] += 1
                continue
            x, y, z = map(float, pos)
            layer = layer_for(z) if zone == "ab1" else None
            # LDF4A has four map pictures but the client's level files do not
            # state their height boundaries; null is kept rather than a guess.
            key = map_id, source["id"], layer
            if key not in grouped:
                ru = strings.get(source.get("desc", "").casefold())
                if not ru:
                    missing_names[source["name"]] += 1
                    ru = old_by_id.get(source["id"], {}).get("name") or source["name"]
                icon_name, material_index = choose_icon(source, icons, available)
                if not icon_name:
                    missing_icons[source["name"]] += 1
                elif material_index > 1:
                    alternate_icons[source["name"]] = {"material_index": material_index, "icon": icon_name,
                                                       "primary_icon": icons.get(source.get("material1", "").casefold(), "")}
                fallback = old_by_id.get(source["id"], {})
                grouped[key] = {
                    "id": source["id"], "name": ru,
                    "name_en": fallback.get("name_en") or ru,
                    "kind": "aether" if source.get("harvestskill") == "aerial_gathering" else "essence",
                    "type": source.get("source_type", ""), "level": level,
                    "icon": f"client_{icon_name}" if icon_name else fallback.get("icon", ""),
                    "layer": layer, "source": "client", "points": [],
                }
            point = [round(x, 1), round(y, 1)]
            if point not in grouped[key]["points"]:
                grouped[key]["points"].append(point)
            raw_rows.append({"map_id": map_id, "zone": zone, "resource_id": source["id"],
                             "internal_name": internal, "skill_level": level,
                             "kind": grouped[key]["kind"], "game_x": x, "game_y": y,
                             "game_z": z, "layer": "" if layer is None else layer,
                             "source": f"levels/{zone}/level.pak:mission_mission0.xml:HSP"})
    nodes: dict[str, list[dict]] = defaultdict(list)
    for (map_id, _, _), node in grouped.items():
        nodes[map_id].append(node)
    for values in nodes.values():
        values.sort(key=lambda n: (n["kind"] != "essence", n["level"], n["name"], n["layer"] or 0))
    extra = {"catalog_entries": len(sources), "missing_names": dict(missing_names),
             "missing_icons": dict(missing_icons),
             "alternate_icons": alternate_icons,
             "skipped": {f"{z}:{reason}": count for (z, reason), count in skipped.items()},
             "unresolved_names": dict(unresolved)}
    return dict(nodes), raw_rows, extra


def extract_icons(game: Path, table: bytes, needed: set[str]) -> list[str]:
    dest = EXTRACT / "icons"
    dest.mkdir(exist_ok=True)
    wanted = {name.removeprefix("client_") + ".dds": name for name in needed if name.startswith("client_")}
    installed = []
    pak = game / "data/items/items.pak"
    for filename, raw in iter_pak_entries(pak, table):
        icon = wanted.get(filename.casefold())
        if icon and not (dest / f"{icon}.png").exists():
            with Image.open(io.BytesIO(raw)) as image:
                image.convert("RGBA").save(dest / f"{icon}.png")
            installed.append(icon)
    missing = set(wanted.values()) - set(installed) - {p.stem for p in dest.glob("client_*.png")}
    if missing:
        raise FileNotFoundError(f"Client item icons missing: {sorted(missing)}")
    return installed


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game", type=Path, default=GAME)
    parser.add_argument("--extract", action="store_true")
    args = parser.parse_args()
    table = closed_beta_table(ROOT / "downloads/aion_map_extract/PakConstants.java")
    old_data = json.loads(DATA.read_text(encoding="utf-8"))
    old = old_data["zones"]
    client, rows, extra = game_nodes(args.game, table, old)
    merged, stats = merge_nodes(old, client)
    missing = missing_nodes(old, merged)
    assert sum(len(n["points"]) for nodes in missing.values() for n in nodes) == stats["added_points"]
    by_zone = {map_id: {"client_nodes": len(nodes), "client_points": sum(len(n["points"]) for n in nodes),
                        "old_points": sum(len(n["points"]) for n in old.get(map_id, [])),
                        "new_points": sum(len(n["points"]) for n in merged[map_id]) -
                                      sum(len(n["points"]) for n in old.get(map_id, []))}
               for map_id, nodes in client.items()}
    def identity(node: dict) -> tuple:
        return node["name"].casefold(), node["level"], node["kind"], node.get("layer")
    site_only = {zone: [{"id": n["id"], "name": n["name"], "level": n["level"], "layer": n.get("layer")}
                        for n in old.get(zone, []) if n["level"] >= 300 and identity(n) not in
                        {identity(item) for item in client.get(zone, [])}]
                 for zone in ZONES.values()}
    site_only = {zone: values for zone, values in site_only.items() if values}
    report = {**stats, **extra, "client_hsp_records_300_plus": len(rows), "zones": by_zone,
              "site_only_resources_300_plus": site_only,
              "ldf4a_floor_boundaries": "unknown; points are not assigned to one of its four pictures"}
    print(json.dumps({key: report[key] for key in
                      ("matched_points", "added_points", "added_nodes", "client_hsp_records_300_plus", "zones")},
                     ensure_ascii=False, indent=2))
    if not args.extract:
        return
    EXTRACT.mkdir(parents=True, exist_ok=True)
    needed = {n["icon"] for nodes in merged.values() for n in nodes if n["icon"].startswith("client_")}
    installed = extract_icons(args.game, table, needed)
    with (EXTRACT / "points.tsv").open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]), delimiter="\t", lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    (EXTRACT / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (EXTRACT / "client_nodes.json").write_text(json.dumps({"version": 1, "zones": client}, ensure_ascii=False,
                                                 indent=2) + "\n", encoding="utf-8")
    (EXTRACT / "missing_nodes.json").write_text(json.dumps({"version": 1, "zones": missing}, ensure_ascii=False,
                                                  indent=2) + "\n", encoding="utf-8")
    print(f"Extracted {len(rows)} client spots and {len(installed)} icons; {stats['added_points']} spots absent from map")


if __name__ == "__main__":
    main()
