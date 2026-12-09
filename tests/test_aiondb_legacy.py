"""core/pulse_db/aiondb_legacy.py: the saved pages of legacy.aiondb.ru as rows of pulse_legacy.db."""

from core.pulse_db.aiondb_legacy import npc_drops, npc_goods, npc_quests, npc_world_drops, quest_guide, skill_damage

ROW = ('<div class="list-row items"><div class="wrap-item" data-item="{id}"><div class="list-col">'
       '<a href="/items/{id}.html" class="icon" data-count="x52"><img src="/i.png"></a><div><div class="top">'
       '<a href="/items/{id}.html" class="name common"><span>Осколок</span><span>(52)</span></a></div></div></div>'
       '<div class="list-col level">1</div></div>')
NPC = ('<div class="detail-page npc"><h2>Хранитель</h2><ul class="tabs"><li><a href="/npc/tab/1.html?st=/items/" '
       'class="tab brdR3TL brdR3TR on">Дроп</a></li></ul><div class="tab-wrap-lists" data-ajax-id="items_list">'
       '<div class="list-row list-row-head items"></div>' + ROW.format(id=141000001) + ROW.format(id=182200001) +
       '</div><footer><div class="row-counter"><span>Всего:&nbsp;</span><span>2</span></div></footer></div>')


def test_npc_drops_are_the_item_ids_of_the_list_in_page_order():
    assert npc_drops(NPC) == [141000001, 182200001]
    assert npc_drops('<div class="detail-page npc"><h2>Нет дропа</h2></div>') == []
    assert npc_drops(NPC.replace(">Дроп<", ">Мировой дроп<")) == []  # the shared world list is apart


def test_npc_world_drops_are_the_list_of_its_world_drop_tab_only():
    assert npc_world_drops(NPC.replace(">Дроп<", ">Мировой дроп<")) == [141000001, 182200001]
    assert npc_world_drops(NPC) == []


def test_the_goods_of_a_shop_tab_are_not_drops():
    assert npc_drops(NPC.replace(">Дроп<", ">Лавка<")) == []


def test_npc_goods_are_the_items_of_an_open_shop_tab_only():
    shop = NPC.replace(">Дроп<", ">Лавка<").replace('<div class="tab-wrap-lists"',
        '<div class="tabs-wrapper"><ul class="tabs"><li><a href="/npc/tab/1.html?st=/trade/" class="tab on">Оружие</a></li></ul>'
        '<div class="tab-wrap-lists"')
    assert npc_goods(shop) == [141000001, 182200001]
    assert npc_goods(NPC) == []
    assert npc_goods(NPC.replace(">Дроп<", ">Задания<")) == []


def _info(label, value, cls=""):
    return f'<div class="row flex-block"><div class="quest-col flex-block">{label}</div><div class="quest-col flex-block{cls}">{value}</div></div>'


QUEST = ('<div class="detail-page quests"><div class="quest-main-dialog"><h1 class="quest-type type-mission">[Ур. 1]&nbsp;Угроза</h1>'
         '<div class="quest-content-wrap"><ul class="quest-steps">'
         '<li class="quest-step"><button></button><p>Узнайте, что хочет сказать <a class="dic" href="#dic-1">Муранес</a>.</p></li>'
         '<li class="quest-step"><p>Добудьте <a class="dic" href="#dic-2">Клык керубима</a>.</p>'
         '<ul class="collect-items"><li><a href="/items/182200001.html" class="common"><img src="/i.png">Клык керубима</a>&nbsp;(0/5)</li></ul></li>'
         '</ul><p></p><p>Плантация захвачена. Идите к <a class="dic" href="#dic-1">Муранес</a>.</p> </div></div>'
         '<div class="info-col">' + _info("Раса", "Только для элийцев") + _info("Тип", "Миссии") + _info("Категория", "Фоэта") +
         _info("Повторы", "1") + _info("Уровень", "1") + _info("Рекоменд. уровень", "3") + _info("Разделить квест", "Нет") +
         _info("Опыт", "1 000", " exp") + _info("Кинары", "2 500", " gold") + _info("Очки Бездны", "40", " abyss_point") +
         _info("Титул", "Защитник Фоэты", " btitle_name") + '</div></div>')


def test_a_quest_page_gives_the_guide_of_the_card():
    guide = quest_guide(QUEST, {"муранес": "203071"})
    assert guide["icon"] == "mission" and guide["category"] == "Миссии" and guide["zone_name"] == "Фоэта"
    assert guide["race"] == "Элийцы" and guide["level"] == 1 and guide["rec_level"] == 3 and guide["repeat"] == "1 раз"
    assert guide["notes"] == ["Нельзя разделить."]
    assert (guide["exp"], guide["gold"], guide["abyss"], guide["title"]) == (1000, 2500, 40, "Защитник Фоэты")
    assert guide["needs"] == [{"id": 182200001, "name": "Клык керубима", "count": 5}]
    assert guide["steps"] == [
        {"text": "Узнайте, что хочет сказать Муранес.", "links": [{"kind": "npcs", "id": 203071, "name": "Муранес"}]},
        {"text": "Добудьте Клык керубима.", "links": [{"kind": "items", "id": 182200001, "name": "Клык керубима"}]},
        {"text": "Плантация захвачена. Идите к Муранес.", "links": [{"kind": "npcs", "id": 203071, "name": "Муранес"}]},
    ]


def test_a_quest_page_without_its_body_gives_none_and_asmodians_and_shared_quests_read_right():
    assert quest_guide('<div class="detail-page quests"><h1 class="quest-type type-quest">[Ур. 45]&nbsp;Просьба</h1></div>', {}) is None
    page = QUEST.replace("Только для элийцев", "Только для асмодиан").replace(">Нет<", ">Да<").replace("type-mission", "type-quest")
    guide = quest_guide(page, {})
    assert guide["race"] == "Асмодиане" and guide["notes"] == [] and guide["icon"] == "quest"
    assert guide["steps"][0]["links"] == []  # a name the base does not know once is not linked


SKILL = ('<div class="skill-main"><div class="skill-base"><h1>Неотвратимая вспышка III</h1><div class="skill-detail"><table><tbody>'
         '<tr><td class="name">Эффект</td><td class="value">Атака магией огня, наносит <span>589</span> ед. урона в радиусе <span>25</span> м.</td></tr>'
         '<tr><td class="name">Затрата</td><td class="value">MP <span>139</span></td></tr></tbody></table></div></div></div>')


def test_a_skill_page_gives_its_effect_and_damage():
    assert skill_damage(SKILL) == {"text": "Атака магией огня, наносит 589 ед. урона в радиусе 25 м.", "min": 589, "max": 589}
    assert skill_damage(SKILL.replace("наносит <span>589</span> ед. урона", "наносит <span>10</span>-<span>12</span> ед. урона"))["max"] == 12
    assert skill_damage('<div class="skill-main"><h1>Без эффекта</h1></div>') is None


QUEST_ROW = ('<div class="list-row quests"><div class="wrap-item"><div class="list-col quest"><a href="/quests/{q}.html" class="icon"></a>'
             '<div class="race-pc-dark"><div class="top"><a href="/quests/{q}.html" class="name"><span>[30]</span><span>Падающие осколки</span></a></div>'
             '<div class="bottom"><a href="/npc/{n}.html" class="acquired-npc"><img src="x.png" alt=""><span>Хорд</span></a></div></div></div></div></div>')


def test_npc_quests_are_the_quests_of_its_open_quest_tab_with_the_npc_that_gives_each():
    page = '<a href="/npc/204701.html" class="tab brdR3TL brdR3TR on">Задания</a>' + QUEST_ROW.format(q=2501, n=204701) + QUEST_ROW.format(q=4538, n=203000)
    assert npc_quests(page) == [(2501, "204701"), (4538, "203000")]
    other = '<a href="/npc/tab/204701.html?st=/items/" class="tab brdR3TL brdR3TR on">Дроп</a>' + QUEST_ROW.format(q=2501, n=204701)
    assert npc_quests(other) == []
    no_giver = '<a class="tab brdR3TL brdR3TR on">Задания</a>' + QUEST_ROW.format(q=7, n=1).replace('class="acquired-npc"', 'class="x"')
    assert npc_quests(no_giver) == []
