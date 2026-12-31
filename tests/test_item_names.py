"""core/pulse_db/build.py plain_name: materials, consumables, scrolls and food are written without «Заледеневший»."""
from core.pulse_db.build import plain_name


def test_the_word_goes_from_materials_and_consumables():
    assert plain_name("Заледеневший камень брони мастера V", "Прочее") == "Камень брони мастера V"
    assert plain_name("Заледеневшая чистая адамантитовая руда", None) == "Чистая адамантитовая руда"
    assert plain_name("Заледеневшее зелье жизни II", "Прочее") == "Зелье жизни II"


def test_a_mark_in_front_stays():
    assert plain_name("[Ивент] Заледеневшее зелье маны IV", "Прочее") == "[Ивент] Зелье маны IV"


def test_weapons_and_shields_keep_their_names():
    assert plain_name("Заледеневший меч", "Оружие") == "Заледеневший меч"
    assert plain_name("Заледеневший щит", "Щиты") == "Заледеневший щит"


def test_other_names_are_untouched():
    assert plain_name("Камень брони", "Прочее") == "Камень брони"
    assert plain_name("Кристалл заледеневшей реки", "Прочее") == "Кристалл заледеневшей реки"
