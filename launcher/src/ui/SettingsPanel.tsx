import { m } from "motion/react";
import { FADE, Glide, SPRING } from "./fx";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import type { Config } from "../core/settings/config";
import { currentPart, matches } from "../core/settings/ribbon";
import { IconCheck, IconClose } from "./icons";
import { UpdateRows } from "./UpdateNotice";
import { NewsButton } from "./WhatsNew";
import { DataSection } from "./DataSection";
import { PartIcon } from "./settingsIcons";
import { SAVE_DELAY_MS, type Boot } from "./useBoot";
import { ServerDbs } from "./FirstRun";
import { MAX_TOASTS_LIMIT } from "./useWatch";

const MEDIA = "C:\\Windows\\Media\\"; // the Windows sounds to choose from
const DEMO_SOUNDS = ["Alarm01.wav", "Windows Ding.wav", "Windows Exclamation.wav", "Windows Notify.wav"]; // the plain browser has no files
const OWN = "own"; // the choice «Свой файл…»: the path is typed in

const LEADS = [5, 10, 15, 30, 60]; // how many minutes before an event its reminder comes (unless the event has its own)

const MODES: [string, string, string][] = [
  ["or", "Слово или предмет", "любое из двух"], ["words", "Только слова", "предметы не важны"],
  ["items", "Только предметы", "слова не важны"], ["and", "Слово и предмет", "оба сразу"],
];

function Toggle({ on, label, hint, onChange }: { on: boolean; label: string; hint: string; onChange(on: boolean): void }) {
  return (
    <label className="sw">
      <span className="t"><b>{label}</b><span>{hint}</span></span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle" aria-hidden="true" />
    </label>
  );
}

function Seconds({ value, label, hint, min, max, unit = "с", onChange }: {
  value: number; label: string; hint: string; min: number; max: number; unit?: string; onChange(v: number): void;
}) {
  return (
    <label className="sw">
      <span className="t"><b>{label}</b><span>{hint}</span></span>
      <span className="num"><input type="number" min={min} max={max} value={value}
        onChange={(e) => { const v = Math.round(Number(e.target.value)); if (v >= min && v <= max) onChange(v); }} /><span>{unit}</span></span>
    </label>
  );
}

/** A sound to choose: the Windows signal, a sound of C:\Windows\Media, or an own WAV file (its path in a field under). */
function SoundPick({ id, label, path, sounds, onPath, onTry }: {
  id: string; label: string; path: string; sounds: string[]; onPath(path: string): void; onTry(): void;
}) {
  const known = path === "" || sounds.some((name) => MEDIA + name === path);
  const [own, setOwn] = useState(false); // «Свой файл…» chosen, the path still empty or being typed
  return (
    <>
      <div className="lbl"><label htmlFor={id}>{label}</label></div>
      <div className="row-field">
        <select id={id} className="field" value={own || !known ? OWN : path}
          onChange={(e) => { const v = e.target.value; setOwn(v === OWN); if (v !== OWN) onPath(v); }}>
          <option value="">Сигнал Windows</option>
          {sounds.map((name) => <option key={name} value={MEDIA + name}>{name.replace(/\.wav$/i, "")}</option>)}
          <option value={OWN}>Свой файл…</option>
        </select>
        <button className="btn" onClick={onTry}>Проверить</button>
      </div>
      {(own || !known) && (
        <input className="field" aria-label={`${label}: путь к своему файлу WAV`} value={path} autoFocus={own}
          placeholder="D:\Sounds\alert.wav" onChange={(e) => onPath(e.target.value)} />
      )}
    </>
  );
}

/** The parts of the settings in the ribbon's order: id (the icon too), title, what is inside. */
const PARTS: [string, string, string][] = [
  ["server", "Сервер", "у каждого своя база, точки NPC и расписание"],
  ["data", "Данные", "скачиваются из релизов на GitHub"],
  ["search", "Поиск в чате", "что ловить в чате"],
  ["found", "Когда нашлось", "реакция и повторы"],
  ["sound", "Звук и уведомления", "звуки, громкость, тосты, напоминания"],
  ["chat", "Чат", "история и хранение"],
  ["side", "Метки стороны", "Элийцы и Асмодиане"],
  ["game", "Игра", "папка игры и Chat.log"],
  ["newyear", "Новогодняя тема", "видна с 15 декабря по 14 января"],
];

function Part({ id, children }: { id: string; children: ReactNode }) {
  const [, title, sub] = PARTS.find(([p]) => p === id)!;
  return (
    <section className="part" data-part={id} aria-label={title}>
      <h3><span className="part-ic"><PartIcon id={id} size={16} /></span>{title}<small>{sub}</small></h3>
      <div className="group">{children}</div>
    </section>
  );
}

/** The settings: a glass layer over 80 % of the window, every part on one ribbon with an icon rail; every change is saved at once (config.json). */
export function SettingsPanel({ boot, onClose, onTrySound }: { boot: Boot; onClose(): void; onTrySound(which: "match" | "notify"): void }) {
  const cfg = boot.config;
  const [word, setWord] = useState("");
  const [saved, setSaved] = useState(false);
  const [logState, setLogState] = useState<"checking" | "found" | "missing" | "browser">(boot.platform ? "checking" : "browser");
  const [sounds, setSounds] = useState<string[]>(boot.platform ? [] : DEMO_SOUNDS);
  const panel = useRef<HTMLDivElement>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const save = (patch: Partial<Config>) => {
    boot.save(patch);
    setSaved(true);
    clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaved(false), 1800);
  };
  const addWord = () => {
    const text = word.trim();
    if (text && !cfg.keywords.some((k) => k.toLowerCase() === text.toLowerCase())) save({ keywords: [...cfg.keywords, text] });
    setWord("");
  };

  useEffect(() => { boot.platform?.windowsSounds().then(setSounds).catch(() => setSounds([])); }, [boot.platform]);

  useEffect(() => { // is there a Chat.log at the path?
    const files = boot.platform;
    if (!files) return;
    setLogState("checking");
    // asked after the settings are written: the program reads a log of another name only once config.json names it
    let alive = true;
    const timer = setTimeout(() => files.fileSize(boot.chatLog)
      .then(() => alive && setLogState("found"), () => alive && setLogState("missing")), SAVE_DELAY_MS + 100);
    return () => { alive = false; clearTimeout(timer); };
  }, [boot.platform, boot.chatLog]);

  // The parent re-renders every second (alert countdowns) and passes a new onClose each time: the panel must take
  // the focus once, when it opens, never again — or it pulls the focus out of the field being typed in.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    panel.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  // the search: a part shows when its title or any of its text holds the query; in a part found by its text only the
  // switches and numbers that hold it stay (the other lines of the part stay too: a label, its field, a hint)
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState(PARTS[0][0]);
  const [shown, setShown] = useState<string[]>(PARTS.map(([id]) => id));
  const ribbon = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const visibleParts = () => [...(ribbon.current?.querySelectorAll<HTMLElement>(".part:not([hidden])") ?? [])];
  const spy = () => {
    const box = ribbon.current;
    if (!box) return;
    const parts = visibleParts();
    const i = currentPart(parts.map((p) => p.offsetTop - box.offsetTop), box.scrollTop, box.clientHeight, box.scrollHeight);
    if (i >= 0) setCurrent(parts[i].dataset.part ?? "");
  };
  const go = (id: string) => {
    const box = ribbon.current, part = box?.querySelector<HTMLElement>(`[data-part="${id}"]`);
    if (box && part && !part.hidden) box.scrollTo({ top: part.offsetTop - box.offsetTop, behavior: "smooth" });
  };

  useEffect(() => {
    const box = ribbon.current;
    if (!box) return;
    const now: string[] = [];
    for (const part of box.querySelectorAll<HTMLElement>(".part")) {
      const [, title, sub] = PARTS.find(([id]) => id === part.dataset.part)!;
      const byTitle = matches(query, [title, sub]);
      const lines = [...part.querySelectorAll<HTMLElement>(".group > .sw")];
      for (const line of lines) line.hidden = !byTitle && !matches(query, [line.textContent ?? ""]);
      part.hidden = !byTitle && !matches(query, [part.textContent ?? ""]);
      if (!part.hidden) now.push(part.dataset.part ?? "");
    }
    setShown(now);
    box.scrollTop = 0;
    spy();
  }, [query]);

  useEffect(() => { // Ctrl+F: the search; ↑↓ outside a field: the previous / next part
    const keys = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "f") { e.preventDefault(); search.current?.focus(); search.current?.select(); return; }
      const typing = (e.target as HTMLElement)?.closest?.("input, select, textarea");
      if (typing || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
      e.preventDefault();
      const ids = visibleParts().map((p) => p.dataset.part ?? "");
      const k = ids.indexOf(current) + (e.key === "ArrowDown" ? 1 : -1);
      if (ids.length) go(ids[Math.max(0, Math.min(ids.length - 1, k))]);
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [current]);

  return (
    <>
      <m.div className="scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={FADE} />
      <m.section className="panel" initial={{ opacity: 0, y: 14, scale: 0.975 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.985, transition: FADE }} transition={{ ...SPRING, opacity: FADE }}
        role="dialog" aria-modal="true" aria-label="Настройки" tabIndex={-1} ref={panel}>
        <header className="ph">
          <div className="ph-title"><h2>Настройки</h2><span>Всё на одной ленте · сохраняется сразу</span></div>
          <label className="ph-search">
            <PartIcon id="search" size={18} />
            <input ref={search} value={query} placeholder="Найти настройку" aria-label="Найти настройку" autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape" && query) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setQuery(""); } }} />
            <kbd>Ctrl F</kbd>
          </label>
          <NewsButton />
          <button className="ph-close" aria-label="Закрыть настройки" onClick={onClose}><IconClose /></button>
        </header>
        <div className="pb">
          <nav className="rail" aria-label="Разделы настроек">
            {PARTS.map(([id, title], i) => (
              <Fragment key={id}>
                {(i === 2 || i === PARTS.length - 1) && <span className="rail-sep" aria-hidden />}
                <button type="button" className={`${current === id ? "on" : ""}${shown.includes(id) ? "" : " off"}`} aria-label={title}
                  aria-current={current === id ? "true" : undefined} onClick={() => go(id)}>
                  {current === id && <Glide group="settings-rail" className="rail-blob" />}
                  <PartIcon id={id} /><span className="tip">{title}</span>
                </button>
              </Fragment>
            ))}
          </nav>
          <div className="ribbon" ref={ribbon} onScroll={spy}>
            <Part id="server">
            <ServerDbs compact save={(server) => boot.saveNow({ server })} />
            <Toggle on={cfg.chat_legacy} label="Чат на Legacy" hint="вкладка «Чат» и поиск по чату"
              onChange={(on) => save({ chat_legacy: on })} />
            <div className="hint">Смена сервера перезапускает окно. Карта со сбором и крафтом общая.</div>
            </Part>
            <Part id="data">
              <UpdateRows />
              <DataSection />
            </Part>
            <Part id="search">
            <div className="lbl" id="kw-label">Ключевые слова</div>
            <div className="tags" aria-labelledby="kw-label">
              {cfg.keywords.map((k) => (
                <span key={k} className="tag">{k}
                  <button aria-label={`Убрать «${k}»`} onClick={() => save({ keywords: cfg.keywords.filter((x) => x !== k) })}><IconClose /></button>
                </span>
              ))}
              <input className="tag-input" value={word} placeholder="+ слово, Enter" aria-label="Новое ключевое слово"
                onChange={(e) => setWord(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addWord(); }
                  if (e.key === "Backspace" && !word && cfg.keywords.length) save({ keywords: cfg.keywords.slice(0, -1) });
                }} onBlur={addWord} />
            </div>
            <div className="hint">Большие и маленькие буквы не важны, «ё» = «е». Предметы отмечаются справа в «Что искать».</div>
            <div className="lbl">Как искать</div>
            <div className="modes" role="radiogroup" aria-label="Как искать">
              {MODES.map(([value, title, hint]) => (
                <button key={value} role="radio" aria-checked={cfg.search_mode === value}
                  className={`opt${cfg.search_mode === value ? " on" : ""}`} onClick={() => save({ search_mode: value })}>
                  <b>{title}</b><span>{hint}</span>
                </button>
              ))}
            </div>
            </Part>
            <Part id="found">
            <Toggle on={cfg.alert_mode === "nag"} label="Ждать «Принять»" hint="совпадение ждёт ответа и считается принятым или пропущенным"
              onChange={(on) => save({ alert_mode: on ? "nag" : "standard" })} />
            <Seconds value={cfg.react_sec} label="Время на реакцию" hint="потом совпадение считается пропущенным" min={5} max={600}
              onChange={(v) => save({ react_sec: v })} />
            <Seconds value={cfg.cooldown_sec} label="Не повторять одно и то же" hint="тот же ник с тем же текстом" min={0} max={3600}
              onChange={(v) => save({ cooldown_sec: v })} />
            </Part>
            <Part id="sound">
            <SoundPick id="sound" label="Звук находки" path={cfg.sound_path} sounds={sounds}
              onPath={(path) => save({ sound_path: path })} onTry={() => onTrySound("match")} />
            <Toggle on={cfg.sound_loop} label="Повторять, пока не примешь" hint="звук находки звучит по кругу, пока совпадение ждёт «Принять»"
              onChange={(on) => save({ sound_loop: on })} />
            <SoundPick id="sound-notify" label="Звук уведомлений" path={cfg.notify_sound_path} sounds={sounds}
              onPath={(path) => save({ notify_sound_path: path })} onTry={() => onTrySound("notify")} />
            <div className="lbl"><label htmlFor="volume">Громкость</label></div>
            <div className="slider">
              <input id="volume" type="range" min={0} max={100} step={5} value={cfg.sound_volume}
                onChange={(e) => save({ sound_volume: Number(e.target.value) })} />
              <span>{cfg.sound_volume}%</span>
            </div>
            <Toggle on={cfg.notify_dnd} label="Не беспокоить" hint="без звука и всплывающих уведомлений"
              onChange={(on) => save({ notify_dnd: on })} />
            <Seconds value={cfg.notify_stack} label="Уведомлений на экране" hint="сколько тостов видно сразу: остальные ждут очереди и появляются по одному" min={1} max={MAX_TOASTS_LIMIT} unit="шт."
              onChange={(v) => save({ notify_stack: v })} />
            <div className="lbl"><span id="lead-all">Напоминать о событиях и откатах за</span></div>
            <div className="segmented" role="radiogroup" aria-labelledby="lead-all">
              {LEADS.map((minutes) => (
                <button key={minutes} type="button" role="radio" aria-checked={cfg.remind_min === minutes} className={cfg.remind_min === minutes ? "on" : ""}
                  onClick={() => save({ remind_min: minutes })}>{cfg.remind_min === minutes && <Glide group="seg-lead-all" />}<span>{minutes} мин</span></button>
              ))}
            </div>
            <div className="hint">У события можно поставить своё время в его форме.</div>
            </Part>
            <Part id="chat">
            <Seconds value={cfg.chat_minutes} label="История при запуске" hint="сколько минут чата показать сразу" min={0} max={180}
              unit="мин" onChange={(v) => save({ chat_minutes: v })} />
            <Seconds value={cfg.chat_keep_min} label="Хранить сообщения" hint="через сколько минут старые сообщения исчезают из ленты (0 — не убирать)" min={0} max={180}
              unit="мин" onChange={(v) => save({ chat_keep_min: v })} />
            </Part>
            <Part id="side">
            <Toggle on={cfg.side_vendors} label="У торговцев" hint="в карточках предметов и рецептов" onChange={(on) => save({ side_vendors: on })} />
            <Toggle on={cfg.side_map} label="На карте и в сборе" hint="зоны, торговцы на карте, «Сбор на карте», зоны добычи" onChange={(on) => save({ side_map: on })} />
            <div className="lbl"><span id="side-names">Названия сторон</span></div>
            <div className="segmented" role="radiogroup" aria-labelledby="side-names">
              {([[false, "Элы · Асмо"], [true, "Элийцы · Асмодиане"]] as [boolean, string][]).map(([full, label]) => (
                <button key={label} type="button" role="radio" aria-checked={cfg.side_full === full} className={cfg.side_full === full ? "on" : ""}
                  onClick={() => save({ side_full: full })}>{cfg.side_full === full && <Glide group="seg-side" />}<span>{label}</span></button>
              ))}
            </div>
            <div className="hint">У предметов, заданий, титулов и рецептов метки видны всегда.</div>
            </Part>
            <Part id="game">
            <Toggle on={cfg.game_check} label="Проверять, запущена ли игра" hint="нет процесса Aion — слежение останавливается и приходит уведомление"
              onChange={(on) => save({ game_check: on })} />
            <div className="lbl"><label htmlFor="game">Папка игры</label></div>
            <input id="game" className="field" value={cfg.game_dir} onChange={(e) => save({ game_dir: e.target.value })} />
            <div className="lbl"><label htmlFor="log">Chat.log (если лежит не в папке игры)</label></div>
            <input id="log" className="field" value={cfg.chat_log} placeholder={`${cfg.game_dir}\\classic\\Chat.log`}
              onChange={(e) => save({ chat_log: e.target.value })} />
            <div className={`hint log-${logState}`}>
              {logState === "found" ? `Chat.log найден: ${boot.chatLog}` : logState === "missing"
                ? `Не найден: ${boot.chatLog}. Проверь папку игры.` : logState === "checking" ? "Проверяю…" : "В браузере файлов нет: демо-чат"}
            </div>
            </Part>
            <Part id="newyear">
            <Toggle on={cfg.newyear} label="Показывать" hint="украшения не мешают нажимать и замирают, когда впереди другое окно" onChange={(on) => save({ newyear: on })} />
            {cfg.newyear && <>
              <Toggle on={cfg.newyear_garland} label="Гирлянда" hint="по верхнему краю окна" onChange={(on) => save({ newyear_garland: on })} />
              <Toggle on={cfg.newyear_hat} label="Шапочка" hint="на логотипе" onChange={(on) => save({ newyear_hat: on })} />
              <div className="lbl"><span id="snow-amount">Снег</span></div>
              <div className="segmented" role="radiogroup" aria-labelledby="snow-amount">
                {[["off", "Нет"], ["low", "Мало"], ["mid", "Средне"], ["high", "Много"]].map(([value, label]) => (
                  <button key={value} type="button" role="radio" aria-checked={cfg.newyear_snow === value} className={cfg.newyear_snow === value ? "on" : ""}
                    onClick={() => save({ newyear_snow: value })}>{cfg.newyear_snow === value && <Glide group="seg-snow" />}<span>{label}</span></button>
                ))}
              </div>
              <div className="hint">Сугроб внизу сдувается мышью или резким движением окна.</div></>}
            </Part>
            {shown.length === 0 && <div className="ribbon-empty"><b>Ничего не нашлось</b>Попробуй «звук», «Legacy» или «Chat.log»</div>}
          </div>
        </div>
        <footer className="pf">
          <span className={`saved${saved ? " on" : ""}`} aria-live="polite"><IconCheck />Сохранено</span>
          <span className="pf-keys"><span><kbd>Esc</kbd>закрыть</span><span><kbd>↑</kbd><kbd>↓</kbd>разделы</span></span>
        </footer>
      </m.section>
    </>
  );
}
