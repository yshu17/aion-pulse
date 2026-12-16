"""Drop chances from an open Aion Lightning 2.x emulator, as the file the program packs.

    drop_chances(sql_text)     -> {npc id: [item id, percent, item id, percent, ...]} from the «drops» INSERT rows

Not official data: the program says so next to the chances. Usage:
    python tools/build_emulator_data.py
The drop rows come from docs/concepts/droplist/drops.sql.gz. Writes data/drops/drop_chances.json.
"""
import gzip
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ROW = re.compile(r"\((\d+),\s*(\d+),\s*(\d+),\s*(-?\d+),\s*(-?\d+),\s*([\d.eE+-]+)\)")


def _short(value: float) -> float | int:
    short = float(f"{value:.4g}")
    return int(short) if short.is_integer() else short


def drop_chances(sql_text: str) -> dict[str, list]:
    out: dict[str, list] = {}
    for _, npc, item, _, _, chance in ROW.findall(sql_text):
        out.setdefault(npc, []).extend((int(item), _short(float(chance))))
    return out


def _write(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(path, path.stat().st_size, "bytes,", len(data), "keys")


def main() -> None:
    sql = gzip.decompress((ROOT / "docs/concepts/droplist/drops.sql.gz").read_bytes()).decode("utf-8", errors="replace")
    _write(ROOT / "data/drops/drop_chances.json", drop_chances(sql))


if __name__ == "__main__":
    main()
