"""core/pulse_db/skill_text.py: a skill's text filled from its client template, the base's own site text and Empire's."""
from core.pulse_db.skill_text import align, legacy_text

TPL = ("Покрывает оружие ядом. Требуется яд скорпиона ([%e1.Provoker.Count] шт.). Наносит [%e1.Provoker.Damage] ед. урона "
       "с вероятностью [%e1.Provoker.ConditionProb]%%. Время действия: [%e1.Provoker.RemainTime]")
POISON = {"effect1_type": "Provoker", "effect1_remain2": "30000", "effect1_reserved_cond1_prob2": "20"}


def test_align_reads_each_placeholder_and_keeps_a_tail():
    values, tail = align("Атака +[%e1.StatUp.Value]. Время: [%e1.StatUp.RemainTime]", "Атака +32. Время: 30 сек. 2-е умение в серии")
    assert values == {"e1.StatUp.Value": "32", "e1.StatUp.RemainTime": "30 сек."}
    assert tail == "2-е умение в серии"
    assert align("Атака +[%e1.StatUp.Value].", "Совсем другой текст") is None


def test_an_empty_probability_is_filled_from_the_own_client():
    site = "Покрывает оружие ядом. Требуется яд скорпиона (6 шт.). Наносит 489 ед. урона с вероятностью %. Время действия: 30 сек."
    text, whole = legacy_text(TPL, site, POISON, None, None, None)
    assert "с вероятностью 20%." in text and "489 ед. урона" in text and whole


def test_empire_numbers_come_only_for_kinds_that_agree_and_identical_effects():
    tpl = "Атака +[%e1.StatUp.Value]. Урон [%e2.SpellATK_Instant.FixDamage]. Время: [%e1.StatUp.RemainTime]"
    e_tpl = tpl
    e_text = "Атака +32. Урон 614. Время: 30 сек."
    fields = {"effect1_type": "StatUp", "effect1_reserved2": "32", "effect2_type": "SpellATK_Instant", "effect2_reserved2": "614"}
    text, whole = legacy_text(tpl, None, fields, e_tpl, e_text, dict(fields))
    assert text.startswith("Атака +32. Урон ") and "30 сек." in text
    assert not whole  # the damage is never Empire's: the levels count differently on the two servers


def test_nothing_comes_from_empire_when_the_effect_differs():
    tpl = "Атака +[%e1.StatUp.Value]."
    text, whole = legacy_text(tpl, None, {"effect1_reserved2": "40"}, tpl, "Атака +32.", {"effect1_reserved2": "32"})
    assert not whole and "32" not in text


def test_a_value_the_site_shows_is_never_replaced():
    tpl = "Шанс [%e1.Shield.ConditionProb]%%."
    text, whole = legacy_text(tpl, "Шанс 10%.", {"effect1_reserved_cond1_prob2": "100"}, None, None, None)
    assert text == "Шанс 10%." and whole


def test_a_whole_text_from_the_own_client_names_the_stat_as_the_legacy_site_does():
    tpl = "[%e1.StatUp.StatName] +[%e1.StatUp.Value]. Время действия: [%e1.StatUp.RemainTime]"
    fields = {"effect1_type": "StatUp", "effect1_reserved13": "PhyAttack", "effect1_reserved2": "80", "effect1_remain2": "120000"}
    assert legacy_text(tpl, None, fields, None, None, None) == ("Атака +80. Время действия: 2 мин.", True)


def test_damage_is_never_taken_from_the_client():
    tpl = "Наносит [%e1.SpellATK_Instant.FixDamage] ед. урона."
    assert legacy_text(tpl, None, {"effect1_type": "SpellATK_Instant", "effect1_reserved2": "614"}, None, None, None)[1] is False


def test_a_duration_the_site_prints_is_not_written_again_before_the_next_name():
    tpl = "Обездвиживает цель на [%e1.Root.RemainTime] [%e2.StatDown.StatName] -[%e2.StatDown.Value]%%."
    fields = {"effect1_type": "Root", "effect1_remain2": "30000"}
    site = "Обездвиживает цель на 30 сек. Защита от стихий -100%."
    assert legacy_text(tpl, site, fields, None, None, None) == (site, True)
    assert legacy_text(tpl, "Обездвиживает цель на Защита от стихий -100%.", fields, None, None, None)[0] == site
