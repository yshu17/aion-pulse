import json

from core.map.zones import FILTER_GROUPS, QUEST_TYPES, SHOWN_TYPES, Place, Zone, enclosing_spawn_circle, load_labels, load_zones
from core.text import metres_text, plural, split_keywords


def test_zone_loader_gives_coordinates_labels_and_sides(tmp_path):
    (tmp_path / "k.jpg").write_bytes(b"x")
    (tmp_path / "maps.json").write_text(json.dumps({
        "1": {"file": "k.jpg", "size": 100, "x": [0.1, 5], "y": [0.2, 7], "side": "dark"},
        "2": {"file": "missing.jpg", "size": 100, "x": [1, 0], "y": [1, 0]},
    }), encoding="utf-8")
    (tmp_path / "labels.tsv").write_text("# map\tlevel\tx\ty\ttext\n1\tmain\t10\t20\tЛес|север\n", encoding="utf-8")
    zones = load_zones(tmp_path, {"1": "Келька"})
    assert list(zones) == ["1"]  # a zone without its picture is skipped
    zone = zones["1"]
    assert isinstance(zone, Zone) and zone.name == "Келька" and zone.side == "dark"
    assert zone.to_image(10, 20) == (0.1 * 20 + 5, 0.2 * 10 + 7)
    assert zone.labels[0][2] == "Лес\nсевер"
    assert load_labels(tmp_path / "none.tsv") == {} and load_zones(tmp_path / "none", {}) == {}


def test_filter_groups_cover_the_shown_point_types():
    grouped = {t for _title, types in FILTER_GROUPS.values() for t in types}
    assert grouped == set(SHOWN_TYPES) | set(QUEST_TYPES)  # quest givers have their own menu entry
    assert Place("1", 2.0, 3.0, "Место").note == ""


def test_text_helpers_and_spawn_circle():
    assert plural(21, "слово", "слова", "слов") == "21 слово" and plural(12, "a", "b", "c") == "12 c"
    assert split_keywords(" хил,  ММК ,,") == ["хил", "ММК"]
    assert metres_text(384.4) == "384 м" and metres_text(1600) == "1.6 км"
    assert enclosing_spawn_circle([]) is None
    cx, cy, r = enclosing_spawn_circle([[(0, 0), (100, 0)]])
    assert (cx, cy) == (50, 0) and r == 62
