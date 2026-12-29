// «Связан с заданием»: the quests of an NPC or an item (core/db/npcQuests.ts), one list for the NPC card and the item card.
import { useState } from "react";

import { filterNpcQuests, type NpcQuest, type QuestRole, type QuestTag } from "../core/db/npcQuests";
import { shortAmount } from "../core/db/questRewards";
import { QuestIcon } from "./db/QuestIcon";
import { CountUp } from "./fx";
import { Icon } from "./Icon";
import { IconSearch } from "./icons";
import { useOpenRef } from "./map/placeLink";
import "./bestiary/bestiary.css";

const TAGS: [QuestTag, string][] = [["gives", "Выдаёт"], ["takes", "Принимает"], ["loot", "Добыть с него"], ["kill", "Убить"],
  ["buy", "Купить у него"], ["step", "Нужен по ходу"], ["need", "Нужно принести"], ["reward", "Награда"]];

const tagText = (tag: QuestTag, quest: NpcQuest) =>
  tag === "need" && quest.need ? `Нужно принести ×${quest.need}` : tag === "reward" && quest.choice ? "Награда на выбор"
    : TAGS.find(([id]) => id === tag)![1];

/** By level; a quest opens in «База данных → Задания». */
export function QuestList({ quests }: { quests: NpcQuest[] }) {
  const open = useOpenRef();
  const [q, setQ] = useState("");
  const [role, setRole] = useState<QuestRole>("all");
  const roles: [QuestRole, string, number][] = [["all", "Все", quests.length],
    ...TAGS.map(([id, label]): [QuestRole, string, number] => [id, label, quests.filter((x) => x.tags.includes(id)).length]).filter(([, , n]) => n > 0)];
  const shown = filterNpcQuests(quests, role, q);
  return (
    <div className="bst-panel" role="tabpanel">
      <div className="bst-quest-tools">
        <div className="bst-search small">
          <IconSearch />
          <input className="field" placeholder="Поиск по заданиям…" aria-label="Поиск по заданиям" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {roles.length > 2 && <div className="bst-quest-roles" role="group" aria-label="Связь с заданием">
          {roles.map(([id, label, count]) => <button key={id} type="button" aria-pressed={role === id} onClick={() => setRole(id)}>{label} {count}</button>)}
        </div>}
      </div>
      <ul className="bst-quests">
        {shown.map((x) => (
          <li key={x.id} className={`mark-${x.mark}`}>
            <QuestIcon mark={x.mark} size={24} />
            <span className="main">
              {open ? <button type="button" className="name" title="Открыть в «База данных → Задания»" onClick={() => open({ kind: "quest", id: x.id, name: x.name })}>{x.name}</button>
                : <span className="name">{x.name}</span>}
              <span className="sub">
                <span>ур. <b className="lv">{x.level ? <CountUp value={x.level} /> : "—"}</b></span>
                {x.zone && <span>{x.zone}</span>}
                {x.repeat && <em className="rep">повтор.</em>}
                {x.tags.map((tag) => <em key={tag} className={tag}>{tagText(tag, x)}</em>)}
                {x.tags.includes("takes") && x.giver && `выдаёт: ${x.giver}`}
              </span>
            </span>
            {x.rewards.length > 0 && <span className="bst-rws" aria-label="Награда">
              {x.rewards.slice(0, 4).map((r, i) => (
                <span key={i} className={`bst-rw bst-rw-${r.kind}`} title={`${r.name}: ${r.amount.toLocaleString("ru-RU")}`}>
                  {r.icon ? <Icon name={r.icon} size={32} /> : <span className="icon blank" style={{ width: 32, height: 32 }} />}
                  <i><CountUp value={r.amount} format={shortAmount} /></i>
                </span>))}
            </span>}
          </li>
        ))}
      </ul>
      {!shown.length && <p className="bst-note">Ничего не нашлось. Попробуй часть названия.</p>}
    </div>
  );
}
