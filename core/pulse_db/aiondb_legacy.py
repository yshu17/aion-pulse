"""The saved pages of legacy.aiondb.ru (the crawl panel's legacy_kb_pages.jsonl.gz) as rows of data/pulse_legacy.db.

    npc_drops(html)              -> [item id, ...] of an NPC's drop list (/npc/<id>.html or its /npc/tab/<id>.html page)
    npc_world_drops(html)        -> [item id, ...] of its world drop list (tab «Мировой дроп», ?st=/common/…), shared by many NPCs
    npc_goods(html)              -> [item id, ...] of a section of its shop (tab «Лавка», /npc/tab/<id>.html?st=/trade/…)
    npc_quests(html)             -> [(quest id, giver npc id), ...] of its quest list (tab «Задания»): who gives each quest
    quest_guide(html, npc_ids)   -> the quest_guide row's fields of /quests/<id>.html, None when the page has no body
    skill_damage(html)           -> {"text", "min", "max"} of /skills/<class>/<id>.html, None when it names no effect

``npc_ids`` maps a lower-case NPC name to its id; a step's NPC is linked only when the base knows the name once.
The guide keeps the keys of quest_guide (core/pulse_db/schema.sql): icon, category, race, level, rec_level, repeat, notes,
zone_name, needs, exp, gold, abyss, title, steps. Rewards are not taken: the client's own list (quest.rewards) is whole,
the page shows only its first five rows. Pure: text in, rows out.
"""

from __future__ import annotations

import html
import re

TAG = re.compile(r"<[^>]+>")
DAMAGE = re.compile(r"(\d+)(?:\s*-\s*(\d+))?\s*ед\.\s*урона")
RACES = {"Только для элийцев": "Элийцы", "Только для асмодиан": "Асмодиане"}
ICONS = {"type-mission": "mission", "type-quest": "quest", "type-important": "important", "type-event": "event"}


def _text(fragment: str) -> str:
    return " ".join(html.unescape(TAG.sub("", fragment)).replace("\xa0", " ").split())


def _number(text: str | None) -> int | None:
    digits = re.sub(r"\D", "", text or "")
    return int(digits) if digits else None


def _items_of(page: str, tabs: tuple[str, ...]) -> list[int]:
    """The item ids of the list under the open tab when it is one of ``tabs``, each once, in the page's order."""
    tab = re.search(r'class="tab brdR3TL brdR3TR on">([^<]+)<', page)
    if not tab or tab.group(1).strip() not in tabs:
        return []
    return list(dict.fromkeys(int(i) for i in re.findall(r'<div class="wrap-item" data-item="(\d+)"', page)))


def npc_drops(page: str) -> list[int]:
    """The item ids of the NPC's own drop list (tab «Дроп»); [] when the open tab is another list (world drop, a shop's goods)."""
    return _items_of(page, ("Дроп",))


def npc_world_drops(page: str) -> list[int]:
    """The item ids of the shared world drop list (tab «Мировой дроп», a page of it when the list is long)."""
    return _items_of(page, ("Мировой дроп",))


def npc_goods(page: str) -> list[int]:
    """The item ids of the shop's open section (tab «Лавка»); [] for any other tab."""
    return _items_of(page, ("Лавка",))


def npc_quests(page: str) -> list[tuple[int, str]]:
    """The quests of the NPC's open quest list (tab «Задания»), each with the NPC that gives it (the row's «acquired-npc»
    link), in the page's order; [] for any other tab. A row without that link is left out."""
    tab = re.search(r'class="tab brdR3TL brdR3TR on">([^<]+)<', page)
    if not tab or tab.group(1).strip() != "Задания":
        return []
    found = []
    for row in page.split('<div class="list-row quests">')[1:]:
        quest = re.search(r'href="/quests/(\d+)\.html"', row)
        giver = re.search(r'href="/npc/(\d+)\.html" class="acquired-npc"', row)
        if quest and giver and (int(quest.group(1)), giver.group(1)) not in found:
            found.append((int(quest.group(1)), giver.group(1)))
    return found


def _steps(page: str, npc_ids: dict[str, str]) -> tuple[list[dict], list[dict]]:
    """The walk-through lines (the steps, then the description) and the items to bring."""
    body = re.search(r'<div class="quest-content-wrap">(.*?)</div>', page, re.S)
    if not body:
        return [], []
    raw = body.group(1)
    needs, lines = [], []
    for found in re.finditer(r'<li><a href="/items/(\d+)\.html"[^>]*>(.*?)</a>(.*?)</li>', raw, re.S):
        count = re.search(r"\(\d+/(\d+)\)", _text(found.group(3)))
        needs.append({"id": int(found.group(1)), "name": _text(found.group(2)), "count": int(count.group(1)) if count else 1})
    items = {n["name"].casefold(): n["id"] for n in needs}
    without_lists = re.sub(r'<ul class="collect-items">.*?</ul>', "", raw, flags=re.S)
    for para in re.findall(r"<p>(.*?)</p>", without_lists, re.S):
        text = _text(para)
        if not text:
            continue
        links = []
        for name in dict.fromkeys(_text(n) for n in re.findall(r'<a class="dic"[^>]*>(.*?)</a>', para, re.S)):
            key = name.casefold()
            if key in items:
                links.append({"kind": "items", "id": items[key], "name": name})
            elif npc_ids.get(key):
                links.append({"kind": "npcs", "id": int(npc_ids[key]), "name": name})
        lines.append({"text": text, "links": links})
    return lines, needs


def quest_guide(page: str, npc_ids: dict[str, str]) -> dict | None:
    """The guide of one quest page; None when the page is only its title (the site has no body for it)."""
    info = {_text(label): (_text(value), cls.strip())
            for label, cls, value in re.findall(r'<div class="quest-col flex-block">([^<]+)</div><div class="quest-col flex-block([^"]*)">(.*?)</div>', page, re.S)}
    if "Уровень" not in info:
        return None
    value = lambda label: info.get(label, ("", ""))[0]
    kind = re.search(r'class="quest-type (type-\w+)"', page)
    repeat = value("Повторы")
    steps, needs = _steps(page, npc_ids)
    return {
        "icon": ICONS.get(kind.group(1), "quest") if kind else "quest",
        "category": value("Тип"), "zone_name": value("Категория"),
        "race": RACES.get(value("Раса"), value("Раса")),
        "level": _number(value("Уровень")), "rec_level": _number(value("Рекоменд. уровень")),
        "repeat": f"{repeat} раз" if repeat.isdigit() else repeat,
        "notes": ["Нельзя разделить."] if value("Разделить квест") == "Нет" else [],
        "exp": _number(value("Опыт")), "gold": _number(value("Кинары")), "abyss": _number(value("Очки Бездны")),
        "title": value("Титул") or None, "needs": needs, "steps": steps,
    }


def skill_damage(page: str) -> dict | None:
    """The first «Эффект» line of the skill's details and the damage it names."""
    found = re.search(r'<td class="name">Эффект</td><td class="value">(.*?)</td>', page, re.S)
    if not found:
        return None
    text = _text(found.group(1))
    hit = DAMAGE.search(text)
    low = int(hit.group(1)) if hit else None
    high = (int(hit.group(2)) if hit.group(2) else low) if hit else None
    return {"text": text, "min": low, "max": high}
