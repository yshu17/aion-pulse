"""The same map under the site's spelling and the client's («Мормхайм» and «Морхейм») is one zone in pulse.db: the client's name."""

from core.pulse_db.build import canonical_zone, canonical_zone_list, rename_places


def test_the_sites_spelling_becomes_the_clients_name():
    assert canonical_zone("Мормхайм") == "Морхейм"
    assert canonical_zone("Брустонин") == "Брустхонин"
    assert canonical_zone("Элтнен") == "Элтенен"
    for kept in ("Морхейм", "Брустхонин", "Элтенен", "Белуслан", "Арэшурат (Верхний)", "Тоннель Силентера", ""):
        assert canonical_zone(kept) == kept, kept


def test_a_list_of_zones_keeps_each_once_in_its_order():
    assert canonical_zone_list("Мормхайм, Морхейм, Белуслан") == "Морхейм, Белуслан"
    assert canonical_zone_list("Брустонин") == "Брустхонин"
    assert canonical_zone_list("") == "" and canonical_zone_list(None) is None


def test_the_place_tables_are_renamed_and_the_doubles_this_makes_are_dropped():
    zone = [("1", "220020000", "Мормхайм"), ("1", "220020000", "Морхейм"), ("2", "220050000", "Брустонин")]
    assert rename_places(zone, 2) == [("1", "220020000", "Морхейм"), ("2", "220050000", "Брустхонин")]
    area = [("1", "220020000", 5, 3, 1.0, 2.0, "Мормхайм: север", "[]")]
    assert rename_places(area, 6) == [("1", "220020000", 5, 3, 1.0, 2.0, "Морхейм: север", "[]")]
