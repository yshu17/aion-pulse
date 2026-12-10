"""Take the author's schedule set of a server as the default schedule of its game database (core/schedule/schedule_template.py).

    python tools/schedule_template.py --server empire|legacy [--from <launcher config folder>]

Reads the set titled «Empire» or «Legacy» from schedule_presets.json (the active set from schedule_custom.json) in the
launcher's folder (default %APPDATA%/com.pulse.launcher), writes it to data/schedule_template.json (Empire) or
data/schedule_template_legacy.json, and puts it into data/pulse.db or data/pulse_legacy.db. tools/pack_pulse_db.py puts
the saved file into the database again before every pack, so a rebuilt database keeps it.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from core.schedule.schedule_template import pick_template, put_template  # noqa: E402


def template_file(server: str) -> Path:
    return ROOT / "data" / ("schedule_template_legacy.json" if server == "legacy" else "schedule_template.json")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--server", choices=["empire", "legacy"], required=True)
    parser.add_argument("--from", dest="source", type=Path, default=Path(os.environ.get("APPDATA", "")) / "com.pulse.launcher")
    args = parser.parse_args()
    presets = args.source / "schedule_presets.json"
    custom = args.source / "schedule_custom.json"
    if not presets.is_file():
        print(f"{presets} is missing", file=sys.stderr)
        return 1
    title = "Legacy" if args.server == "legacy" else "Empire"
    template = pick_template(presets.read_text(encoding="utf-8"), custom.read_text(encoding="utf-8") if custom.is_file() else None, title)
    if template is None:
        print(f"no set titled «{title}» in {presets}", file=sys.stderr)
        return 1
    out = template_file(args.server)
    out.write_text(json.dumps(template, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    db = ROOT / "data" / ("pulse_legacy.db" if args.server == "legacy" else "pulse.db")
    changed = put_template(db, template)
    print(f"{title}: {len(template['added'])} added, {len(template['removed'])} hidden -> {out.name}; {db.name} {'updated' if changed else 'unchanged'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
