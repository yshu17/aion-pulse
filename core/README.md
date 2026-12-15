# Pulse core (Python)

The builders of the data Pulse+ reads. The program itself is TypeScript and Rust (`launcher/`): watching Chat.log,
notifications, the schedule, settings and updates live in `launcher/src/core`. The Python copies of that logic, the
`python -m core` JSON entry point (sidecar) and the golden generators were removed on 15.12.2026; their last answers
stay in `tests/golden/*.json` as fixed fixtures for the TypeScript tests (`launcher/src/core/golden.test.ts`).

Rules (checked by `tests/test_core_boundary.py`):

- imports: the standard library and `core.*` only — never `tkinter`, `PIL`, `ctypes`, `winsound`, `winreg`;
- no paths computed inside: files, names and settings come in as parameters;
- the folder works on its own: the boundary test copies `core/` alone into an empty folder and imports every module.

| Group | Modules | What it does |
|---|---|---|
| `schedule` | reminders, schedule_custom, schedule_template | the event days, own events (JSON), the schedule template of the database pack |
| `bestiary` | bestiary_labels, bestiary_classify, bestiary_store | the SQLite NPC index, categories, hygiene (`tools/build_bestiary_index.py`) |
| `map` | zones | zones with coordinates, area names, filter groups (`tools/build_poi.py`) |
| `items` | catalog, specs | the item catalog and watch list, item cards (`tools/build_catalog.py`, `tools/crawl_items.py`) |
| `game_data` | tables, layout, sections, build, store | the game data from the client exports into `data/game/` (`tools/build_game_data.py`) |
| `pulse_db` | build, catalog, pack, ... | `data/pulse.db`, the one game database, and its pack (`tools/build_pulse_db.py`, `tools/pack_pulse_db.py`) |
| — | text | shared text helpers |

Each module's docstring lists its public functions and data formats. Data file formats: [DATA.md](DATA.md).
