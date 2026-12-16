import importlib.util
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("build_emulator_data", Path(__file__).resolve().parents[1] / "tools" / "build_emulator_data.py")
build = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(build)


def test_drop_chances_are_grouped_by_npc_and_rounded():
    sql = "INSERT INTO `drops` VALUES (1, 210162, 182400001, 1, 5, 34.657398), (2, 210162, 152011035, 1, 1, 0.00012345678), (3, 7, 8, 1, 1, 2);"
    assert build.drop_chances(sql) == {"210162": [182400001, 34.66, 152011035, 0.0001235], "7": [8, 2]}

