"""A Legacy skill's text, filled from its client template, its own site text, its own client fields and Empire's text.

    align(template, text) -> ({placeholder: value}, tail) | None
    legacy_text(template, site, fields, empire_template, empire_text, empire_fields) -> (text, whole)

The client's description is a template («Наносит [%e1.SpellATK_Instant.FixDamage] ед. урона. Время: [%e1.Stun.RemainTime]»);
the site's page (skill_damage.text) prints it with the numbers, sometimes with holes («с вероятностью %.»). The values come,
in this order:

1. The Legacy site's own value: never replaced, even when another source says otherwise.
2. Empire's site value of the same placeholder, only where the two clients give that effect the very same fields and only
   for the kinds whose values agree on both sites when they do (TRANSFER: stat names and bonuses, durations, conditions;
   measured on the skills both sites print). Damage and healing scale with the level and differ: never Empire's.
3. The Legacy client's own field (OWN), checked against the site's texts of the same skills: the chance of a condition
   (effectN_reserved_cond1_prob2), the cast distance, durations (remain2, checktime), a stat's name (reserved13: the Legacy
   site's names LEGACY_STATS, else client_spec.STAT_NAMES) and its bonus (reserved2; RateValue reserved4).

`whole` is False while a placeholder is still empty: the caller keeps such a text only where it repairs a site text.
Pure: no files, no database.
"""

from __future__ import annotations

import re

from core.pulse_db.client_spec import STAT_NAMES, _duration, _seconds

PLACEHOLDER = re.compile(r"\[%([^\]]+)\]")
EFFECT = re.compile(r"^e(\d+)\.([A-Za-z_]+)\.([A-Za-z_0-9]+)$")
# a placeholder at the very end of the template: a number with an optional unit («30 сек.»), so a tail after it stays apart
LAST = r"(\d+(?:[.,\-]\d+)*(?:\s*(?:сек|мин|ч|с|м)\.)?|)"
# the fields whose values agree on the Legacy and Empire sites when both clients give the effect the same fields
# the Legacy site's own names of the stats (its texts of the skills whose client gives the key): shorter than Empire's
LEGACY_STATS = {
    "attackdelay": "Скор. атаки", "critical": "Ф. крит.", "dodge": "Уклонение", "elementaldefendair": "Защ. от возд.",
    "elementaldefendall": "Защита от стихий", "elementaldefendearth": "Защ. от земли", "elementaldefendfire": "Защ. от огня",
    "elementaldefendwater": "Защ. от воды", "flyspeed": "Скор. полета", "hitaccuracy": "Точность", "hpregen": "Скор. восстановл. HP",
    "magicalhitaccuracy": "Точн. маг.", "magicalresist": "Маг. сопр.", "magicalskillboost": "Сила магии", "maxhp": "HP",
    "mpregen": "Скор. восстановл. MP", "phyattack": "Атака", "physicaldefend": "Физ. защита", "speed": "Скор. движ.",
}
TRANSFER = re.compile(r"^(StatName\d*|Value\d*|FixValue|RateValue|CoverValue|RemainTime|CheckTime|Condition|AddEffect)$")


def _flat(text: str) -> str:
    return " ".join(text.split())


def _match(template: str, text: str) -> tuple[re.Match, list[str]] | None:
    parts = PLACEHOLDER.split(_flat(template.replace("%%", "%")))
    pattern, names = "", []
    for i, part in enumerate(parts):
        if i % 2:
            names.append(part)
            pattern += LAST if i == len(parts) - 2 and not parts[-1].strip() else r"(.*?)"
        else:
            pattern += r"\s*" + r"\s*".join(re.escape(word) for word in part.split()) + r"\s*" if part.strip() else r"\s*"
    found = re.match(pattern, text, re.S)
    return (found, names) if found else None


def align(template: str, text: str) -> tuple[dict[str, str], str] | None:
    """The value of each placeholder as `text` prints the template, and what follows the template; None when they differ."""
    got = _match(template, _flat(text))
    if not got:
        return None
    found, names = got
    values: dict[str, str] = {}
    for name, value in zip(names, found.groups()):
        values.setdefault(name, value.strip())
    return values, _flat(text)[found.end():]


def _effect(fields: dict, index: str) -> dict:
    prefix = f"effect{index}_"
    return {k: v for k, v in fields.items() if k.startswith(prefix)}


def _own(name: str, fields: dict) -> str:
    """The value Legacy's own client gives the placeholder (OWN in the module docstring); "" when it cannot tell."""
    if name.lower() == "first_target_valid_distance":
        return fields.get("first_target_valid_distance", "") or ""
    hit = EFFECT.match(name)
    if not hit:
        return ""
    n, kind, field = hit.groups()
    get = lambda key: fields.get(f"effect{n}_{key}", "") or ""  # noqa: E731
    if field == "ConditionProb":
        return get("reserved_cond1_prob2")
    if field == "RemainTime":
        return _duration(get("remain2")) or ""
    if field == "CheckTime":
        return _seconds(get("checktime")) or ""
    if get("type") != kind:
        return ""  # the effect is another one: its reserved fields mean something else
    if field == "StatName" and kind in ("StatUp", "StatDown", "StatBoost", "WeaponStatUp"):
        key = get("reserved13").lower()
        return LEGACY_STATS.get(key) or (STAT_NAMES[key][0] if key in STAT_NAMES else "")
    # a shield's cover and the damage grow with the level on the site: not the client's base number
    if (field == "Value" and kind in ("StatUp", "StatDown", "WeaponStatUp")) or field == "FixValue":
        return get("reserved2").lstrip("-")
    if field == "RateValue":
        return get("reserved4").lstrip("-")
    return ""


def _empire(name: str, value: str, fields: dict, empire_fields: dict | None) -> str:
    hit = EFFECT.match(name)
    if not hit or empire_fields is None or not TRANSFER.match(hit.group(3)):
        return ""
    return value if _effect(fields, hit.group(1)) == _effect(empire_fields, hit.group(1)) else ""


def legacy_text(template: str, site: str | None, fields: dict, empire_template: str | None, empire_text: str | None,
                empire_fields: dict | None) -> tuple[str, bool]:
    """The template filled as the module docstring says; (text, whole). A site text changes only in its empty places."""
    empire_values = (align(empire_template, empire_text) or ({}, ""))[0] if empire_template and empire_text else {}

    def other(name: str) -> str:
        return _empire(name, empire_values.get(name, ""), fields, empire_fields) or _own(name, fields)

    if site:
        flat = _flat(site)
        got = _match(template, flat)
        if not got:
            return flat, not PLACEHOLDER.search(template)  # the site prints another text: left as it is
        found, names = got
        out, at, whole = [], 0, True
        for i, name in enumerate(names, 1):
            if found.group(i).strip():
                continue
            # two placeholders with only a space between: the text of both is in the second («30 сек. Защита …»)
            if name.endswith(("RemainTime", "CheckTime")) and re.match(r"\s*\d[\d.,]* ?(?:сек|мин|м|ч)\b", flat[found.end(i):]):
                continue
            fill = other(name)
            if not fill:
                whole = False
                continue
            out.append(flat[at:found.start(i)])
            # «вероятностью %» -> «вероятностью 20%»: the hole sits after the space the site kept
            out.append(fill if found.start(i) == 0 or flat[found.start(i) - 1] == " " else " " + fill)
            at = found.end(i)
            if flat[at:at + 1].isalpha():
                out.append(" ")  # the next placeholder's word follows at once
        out.append(flat[at:])
        return "".join(out), whole

    whole = True

    def value(match: re.Match) -> str:
        nonlocal whole
        got = other(match.group(1))
        if not got:
            whole = False
        return got

    return PLACEHOLDER.sub(value, _flat(template.replace("%%", "%"))), whole
