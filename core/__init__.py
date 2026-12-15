"""The Python side of Pulse+: the builders of the program's data (data/pulse.db, the bestiary, the map zones, items).

The running program is TypeScript and Rust (launcher/). This package only prepares data/ for it.
Rules (checked by tests/test_core_boundary.py):
  * only the standard library and other `core` modules are imported;
  * no file is read by a path computed inside the core: paths, names and settings come in as parameters.

Groups: schedule (the template), bestiary, map (zones), items, game_data, pulse_db.
"""
