import { useEffect, useMemo, useRef, useState } from "react";

import { ReminderPlanner } from "../../core/schedule/reminderFlow";
import { Custom, eventKey, OWN_KIND } from "../../core/schedule/scheduleCustom";
import { ScheduleEvent } from "../../core/schedule/reminders";
import { decide, knownFingerprint, sourceFingerprint } from "../../core/schedule/scheduleUpdate";
import { bellKey, mskNow, parseEvents } from "../../core/schedule/timing";
import { baseId, checkReset, daysText, EMPTY_RESETS, nextOwnId, parseResets, removeReset, Reset, ResetDraft, ResetStore, RESETS_FILE, resetBellKey, resetEvents, resolveResets, restoreResets, saveReset, serializeResets } from "../../core/schedule/resets";
import { addPreset, emptyState, PresetStore, PRESETS_FILE, readPresets, removePreset, renamePreset, ScheduleState, switchPreset, writePresets } from "../../core/schedule/presets";
import empireSchedule from "../../../../data/schedule.json?raw";
import { scheduleOf } from "../../core/schedule/serverSchedule";
import { applyTemplate, readTemplate } from "../../core/schedule/template";
import { pulseDb } from "../db/pulseDb";
import { currentServer } from "../serverChoice";
import type { Boot } from "../useBoot";
import { countdown, slotOf, TONE_NAME, Tone } from "./layout";
import { DEFAULT_SOURCE, knownFor, NO_SOURCE, parseSource, serializeSource, Source, SOURCE_FILE, webAddress } from "./source";

export const CHIPS = ["Дерадиконы", "Арены", "Осады", "Прочее", "Своё"] as const;
export type Chip = (typeof CHIPS)[number];
export const CHIP_TONE: Record<Chip, Tone> = { "Дерадиконы": "blue", "Арены": "green", "Осады": "teal", "Прочее": "amber", "Своё": "purple" };
const STORED_GROUP: Record<Chip, string> = { "Дерадиконы": "Дерадиконы", "Арены": "Арены Хаоса и Доблести", "Осады": "Осады", "Прочее": "Прочее", "Своё": "Своё" };

/** The filter chip an event belongs to: own events together, the rest by the group of the data. */
export function chipOf(event: ScheduleEvent): Chip {
  if (event.kind === OWN_KIND && (!event.group || event.group === "Своё")) return "Своё";
  const group = String(event.group ?? "");
  if (group.startsWith("Дерадикон")) return "Дерадиконы";
  if (group.startsWith("Арен")) return "Арены";
  if (group.startsWith("Осад")) return "Осады";
  return "Прочее";
}

/** What the form edits: the days an event repeats on, with its time, name, group and reminder. */
export interface Draft {
  name: string;
  start: string;
  end: string;
  days: string[];
  chip: Chip;
  bell: boolean;
  lead: number; // minutes before the start the reminder comes
}

/** The answer of «Проверить обновление»: is the picture on the knowledge base still the one the grid was typed from? */
export interface SiteCheck {
  state: "busy" | "same" | "changed" | "error";
  text: string;
}

export interface Undo {
  label: string;
  snapshot: string;
  until: number; // Date.now() when «Отменить удаление» goes away
  action?: string; // the button's words; «Отменить удаление» when absent
  state?: ScheduleState; // the whole schedule to bring back («Очистить всё»), else only the own events (`snapshot`)
}

// the grid of the chosen server (Legacy's file may not exist yet: then only the user's own events)
const legacySchedule = Object.values(import.meta.glob("../../../../data/schedule_legacy.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>)[0];
const scheduleText = scheduleOf(currentServer, empireSchedule, legacySchedule);
const data = JSON.parse(scheduleText) as { events: ScheduleEvent[]; resets: { name: string; when: string; day?: string; time: string }[] };
const grid = parseEvents(scheduleText); // the server's grid; the database's template changes it (core/schedule/template.ts)
const COLOR_OF: Record<Chip, string> = { "Дерадиконы": TONE_NAME.blue, "Арены": TONE_NAME.green, "Осады": TONE_NAME.teal, "Прочее": TONE_NAME.amber, "Своё": TONE_NAME.purple };
const KNOWN = knownFingerprint(data as unknown as Record<string, unknown>);
// a grid without a picture of the knowledge base (Legacy) is not compared with Empire's page at the start
const KNOWN_PICTURE = typeof (data as unknown as Record<string, unknown>).image === "string";
const LEADS_FILE = "schedule_leads.json"; // next to config.json: {"<bell key>": minutes} for events with their own lead
const REMIND_EVERY_MS = 20_000;
export const UNDO_MS = 30_000; // how long a deleted event can be brought back
const CLEAR_UNDO_MS = 10_000; // how long «Очистить всё» can be taken back

const DEMO_OWN: ScheduleEvent[] = [
  { day: "thu", start: "18:00", end: "19:30", name: "Сбор легиона", group: "Своё", color: TONE_NAME.purple },
  { day: "fri", start: "18:00", end: "19:30", name: "Сбор легиона", group: "Своё", color: TONE_NAME.purple },
  { day: "sat", start: "12:00", end: "14:00", name: "Фарм Бездны", group: "Своё", color: TONE_NAME.purple },
];

const isSeries = (a: ScheduleEvent, b: ScheduleEvent) => a.name === b.name && a.start === b.start && a.end === b.end && a.group === b.group;

/** The schedule: server events and own ones (schedule_custom.json), filters, bells and reminders with their leads. */
export function useSchedule(boot: Boot, notify: (title: string, text: string) => void) {
  const cfg = boot.config;
  const [now, setNow] = useState(() => mskNow());
  const [version, setVersion] = useState(0);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [leads, setLeads] = useState<Record<string, number>>({});
  const [site, setSite] = useState<SiteCheck | null>(null);
  const [resetStore, setResetStore] = useState<ResetStore>(EMPTY_RESETS); // changed, hidden and own resets
  const [resetUndo, setResetUndo] = useState<{ label: string; store: ResetStore } | null>(null);
  const resetUndoTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [source, setSource] = useState<Source>(DEFAULT_SOURCE); // the link the schedule is checked by
  const [presets, setPresets] = useState<PresetStore>(() => readPresets(null)); // «Набор 1, Набор 2…» (core/schedule/presets.ts)
  const custom = useRef<Custom>(Custom.load(null, null));
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const planner = useRef(new ReminderPlanner());
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  useEffect(() => {
    const timer = setInterval(() => setNow(mskNow()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => { // own events and leads from the files next to config.json; in a plain browser: a few made-up ones
    const files = boot.platform;
    const path = boot.ownFile("schedule_custom.json");
    if (files === null) {
      const demo = Custom.load(null, null);
      for (const event of DEMO_OWN) demo.add(event);
      custom.current = demo;
      setVersion((v) => v + 1);
      return;
    }
    if (!path) return;
    files.readText(path).then((text) => {
      custom.current = Custom.load(text, (out) => { files.writeText(path, out).catch(() => {}); });
      setVersion((v) => v + 1);
    });
    files.readText(boot.ownFile(PRESETS_FILE)).then((text) => setPresets(readPresets(text))).catch(() => {});
    files.readText(boot.ownFile(RESETS_FILE)).then((text) => setResetStore(parseResets(text, data.resets))).catch(() => {});
    files.readText(boot.ownFile(SOURCE_FILE)).then((text) => setSource(parseSource(text))).catch(() => {});
    files.readText(boot.ownFile(LEADS_FILE)).then((text) => {
      try {
        const clean: Record<string, number> = {};
        for (const [key, value] of Object.entries(text ? JSON.parse(text) : {})) {
          if (Number.isInteger(value) && (value as number) > 0) clean[key] = value as number;
        }
        setLeads(clean);
      } catch { /* a broken file: every event uses the common lead */ }
    });
  }, [boot.platform, boot.ownFile, boot.ready]);

  const [base, setBase] = useState<ScheduleEvent[]>(grid);
  useEffect(() => { // the default schedule of the server's database, under the user's own changes
    let alive = true;
    pulseDb().then((all) => (all ? readTemplate(all) : null)).then((template) => { if (alive && template) setBase(applyTemplate(grid, template)); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const events = useMemo(() => custom.current.merge(base).filter((e) => slotOf(e) !== null), [version, base]); // eslint-disable-line react-hooks/exhaustive-deps
  const hiddenGroups = useMemo(() => new Set(cfg.schedule_hidden), [cfg.schedule_hidden]);
  const visible = useMemo(() => events.filter((e) => !hiddenGroups.has(chipOf(e))), [events, hiddenGroups]);
  const counts = useMemo(() => {
    const out: Record<Chip, number> = { "Дерадиконы": 0, "Арены": 0, "Осады": 0, "Прочее": 0, "Своё": 0 };
    for (const e of events) out[chipOf(e)] += 1;
    return out;
  }, [events]);
  const bells = useMemo(() => new Set(cfg.remind_events), [cfg.remind_events]);
  const leadOf = (e: ScheduleEvent) => leads[bellKey(e)] ?? cfg.remind_min;

  useEffect(() => { // reminders of belled events, each with its own lead, on every tab
    const belled = events.filter((e) => bells.has(bellKey(e)));
    if (!belled.length) return;
    const check = () => {
      const byLead = new Map<number, ScheduleEvent[]>();
      for (const e of belled) {
        const lead = leads[bellKey(e)] ?? cfg.remind_min;
        byLead.set(lead, [...(byLead.get(lead) ?? []), e]);
      }
      const at = mskNow();
      for (const [lead, group] of byLead) {
        for (const r of planner.current.due(group, at, lead)) { // the real time left, and whose event it is
          const title = r.title.startsWith("Через") ? `Через ${countdown(r.start - at + 59_999)}: ${r.event.name}` : r.title;
          notifyRef.current(title, r.text.replace("расписание сервера", r.event.kind === OWN_KIND ? "своё событие" : "расписание сервера"));
        }
      }
    };
    check();
    const timer = setInterval(check, REMIND_EVERY_MS);
    return () => clearInterval(timer);
  }, [events, bells, leads, cfg.remind_min]);

  const resets = useMemo(() => resolveResets(data.resets, resetStore), [resetStore]);
  const resetBells = useMemo(() => new Set(resets.filter((r) => bells.has(resetBellKey(r.id))).map((r) => r.id)), [resets, bells]);

  useEffect(() => { // reminders of belled resets, each with its own lead
    const belled = resets.filter((r) => resetBells.has(r.id));
    if (!belled.length) return;
    const check = () => {
      const at = mskNow();
      for (const r of belled) {
        const lead = leads[resetBellKey(r.id)] ?? cfg.remind_min;
        for (const n of planner.current.due(resetEvents(r), at, lead)) {
          const title = n.title.startsWith("Через") ? `Через ${countdown(n.start - at + 59_999)}: ${r.name}` : n.title;
          notifyRef.current(title, `Откат · ${daysText(r.days).toLowerCase()} · ${r.time} МСК`);
        }
      }
    };
    check();
    const timer = setInterval(check, REMIND_EVERY_MS);
    return () => clearInterval(timer);
  }, [resets, resetBells, leads, cfg.remind_min]);

  const storeResets = (next: ResetStore) => {
    setResetStore(next);
    const files = boot.platform;
    const path = boot.ownFile(RESETS_FILE);
    if (files && path) files.writeText(path, serializeResets(next)).catch(() => {});
  };

  const storeSource = (next: Source) => {
    setSource(next);
    const files = boot.platform;
    const path = boot.ownFile(SOURCE_FILE);
    if (files && path) files.writeText(path, serializeSource(next)).catch(() => {});
  };

  const failure = (error: unknown) => {
    const text = String(error).replace(/^Error: /, "").slice(0, 140);
    if (text.includes("EACCES")) return "этот адрес нельзя проверить, нужна ссылка на общедоступный сайт";
    return text.includes("нет картинки") ? `${text}. Вставь ссылку на саму картинку расписания.` : text;
  };

  /** Ask the saved link; a manual check always answers on the tab, the check at start only reports a new version. */
  const checkSite = async (manual: boolean) => {
    if (!source.url) { // a set without a link: nothing to check
      if (manual) setSite({ state: "error", text: "У этого набора нет ссылки на расписание. Вставь адрес и нажми «Сохранить»." });
      return;
    }
    const files = boot.platform;
    if (files === null) {
      if (manual) setSite({ state: "error", text: "Проверка работает только в программе, не в браузере." });
      return;
    }
    if (manual) setSite({ state: "busy", text: "Проверяю…" });
    try {
      const current = await sourceFingerprint((url, method) => files.httpFetch(url, method), source.url);
      const known = knownFor(source, KNOWN);
      if (known === null) { // a link whose state was not taken yet: this is it
        storeSource({ ...source, known: current });
        if (manual) setSite({ state: "same", text: "Запомнил, как расписание выглядит по этой ссылке. Об изменениях скажу при следующей проверке." });
        return;
      }
      const verdict = decide(known, current, cfg.schedule_seen, manual);
      if (verdict === "changed") {
        boot.save({ schedule_seen: current }); // said once: the check at start keeps quiet about this version
        if (manual) setSite({ state: "changed", text: "Расписание по ссылке обновилось: сверь сетку." });
        else notifyRef.current("Расписание на сайте обновилось", "Картинка по ссылке новая: сверь сетку, вкладка «Расписание».");
      } else if (verdict === "same") {
        setSite({ state: "same", text: "Расписание актуально: картинка по ссылке та же." });
      }
    } catch (error) {
      if (manual) setSite({ state: "error", text: `Не удалось проверить: ${failure(error)}` });
    }
  };

  /** «Сохранить»: the link is the source from now on, and what it shows now is the current schedule. Gives an error text, or null. */
  const saveSource = async (text: string): Promise<string | null> => {
    if (!text.trim()) { // an empty field: the set has no link
      storeSource(NO_SOURCE);
      setSite({ state: "same", text: "Ссылка убрана: у этого набора её нет, расписание не проверяется." });
      return null;
    }
    const url = webAddress(text);
    if (url === null) return "Адрес должен начинаться с https:// и вести на сайт.";
    const files = boot.platform;
    if (files === null) { storeSource({ url, known: null }); return null; }
    setSite({ state: "busy", text: "Сохраняю…" });
    try {
      const now = await sourceFingerprint((u, method) => files.httpFetch(u, method), url);
      storeSource({ url, known: now });
      setSite({ state: "same", text: "Сохранено. Эта версия считается текущей." });
    } catch (error) {
      storeSource({ url, known: null });
      setSite({ state: "error", text: `Ссылка сохранена, но проверить её не удалось: ${failure(error)}` });
    }
    return null;
  };

  /** «Проверить обновление» by the link in the field: the saved link is compared, a new one is saved first (no state to compare with yet). */
  const checkSource = async (text: string): Promise<string | null> => {
    if (!text.trim()) return "Вставь ссылку на расписание: у этого набора её нет.";
    const url = webAddress(text);
    if (url === null) return "Адрес должен начинаться с https:// и вести на сайт.";
    if (url !== source.url) return saveSource(text);
    await checkSite(true);
    return null;
  };
  const checkedAtStart = useRef(false);
  useEffect(() => { // once, a few seconds after the start, when the setting allows
    if (!boot.ready || boot.platform === null || checkedAtStart.current || !cfg.schedule_check || !KNOWN_PICTURE) return;
    checkedAtStart.current = true;
    const timer = setTimeout(() => { checkSite(false); }, 5000);
    return () => clearTimeout(timer);
  }, [boot.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = () => setVersion((v) => v + 1);

  const storePresets = (next: PresetStore) => {
    setPresets(next);
    const files = boot.platform;
    const path = boot.ownFile(PRESETS_FILE);
    if (files && path) files.writeText(path, writePresets(next)).catch(() => {});
  };
  /** The schedule as it is now: the working copy of the active set. */
  const stateNow = (): ScheduleState => ({
    custom: JSON.parse(JSON.stringify(custom.current.data)), remind: [...cfg.remind_events], leads: { ...leads },
    hidden: [...cfg.schedule_hidden], resets: resetStore, source: { ...source },
  });
  /** Put a set's schedule in place of the working copy: own events, reminders and their leads, filters, resets. */
  const loadState = (state: ScheduleState) => {
    const files = boot.platform;
    const path = boot.ownFile("schedule_custom.json");
    const write = files && path ? (out: string) => { files.writeText(path, out).catch(() => {}); } : null;
    custom.current = Custom.load(JSON.stringify(state.custom), write);
    custom.current.save();
    saveLeads(state.leads);
    storeResets(parseResets(JSON.stringify(state.resets), data.resets));
    if (state.source) storeSource(parseSource(JSON.stringify(state.source))); // a set of before has no link of its own: the link stays
    setSite(null);
    boot.save({ remind_events: state.remind, schedule_hidden: state.hidden.filter((c) => (CHIPS as readonly string[]).includes(c)) });
    clearTimeout(undoTimer.current);
    setUndo(null);
    setResetUndo(null);
    changed();
  };

  const saveLeads = (next: Record<string, number>) => {
    setLeads(next);
    const files = boot.platform;
    const path = boot.ownFile(LEADS_FILE);
    if (files && path) files.writeText(path, JSON.stringify(next, null, 1) + "\n").catch(() => {});
  };

  const remember = (label: string, before: string) => {
    clearTimeout(undoTimer.current);
    setUndo({ label, snapshot: before, until: Date.now() + UNDO_MS });
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
  };
  const snapshot = () => JSON.stringify(custom.current.data);

  const toEvent = (draft: Draft, day: string): ScheduleEvent => ({
    day, start: draft.start, end: draft.end, name: draft.name.trim(), group: STORED_GROUP[draft.chip], color: COLOR_OF[draft.chip],
  });

  /** Forget the bells and leads of `drop`, then set them for the draft's days as the draft says (one save). */
  const setReminders = (drop: string[], draft: Draft) => {
    const keys = draft.days.map((d) => bellKey(toEvent(draft, d)));
    const kept = cfg.remind_events.filter((k) => !drop.includes(k) && !keys.includes(k));
    boot.save({ remind_events: draft.bell ? [...kept, ...keys] : kept });
    const next = { ...leads };
    for (const k of [...drop, ...keys]) delete next[k];
    if (draft.bell && draft.lead !== cfg.remind_min) for (const k of keys) next[k] = draft.lead;
    saveLeads(next);
  };

  /** An own event with its repeats (same name, time and group); a server event alone. */
  const seriesOf = (e: ScheduleEvent) => (e.kind === OWN_KIND ? events.filter((x) => x.kind === OWN_KIND && isSeries(x, e)) : [e]);

  const api = {
    /** The sets of the schedule and the active one. */
    presets,
    selectPreset: (index: number) => {
      const { store, load } = switchPreset(presets, index, stateNow());
      storePresets(store);
      if (load) loadState(load);
    },
    /** A new set: a copy of the schedule now (the gear calculator does the same). */
    addPreset: () => storePresets(addPreset(presets, stateNow())),
    removePreset: (index: number) => {
      const { store, load } = removePreset(presets, index, stateNow());
      storePresets(store);
      if (load) loadState(load);
    },
    renamePreset: (index: number, title: string) => storePresets(renamePreset(presets, index, title)),
    /** How many own events each set has (the active one: as it is now). */
    presetOwn: presets.presets.map((p, i) => (i === presets.active ? custom.current.data.added.length : p.state?.custom.added.length ?? 0)),
    /** «Очистить всё»: the active set empty — no server or own events, no resets, no reminders (the link stays); 10 s to take it back. */
    clearPreset: () => {
      const before = stateNow();
      loadState({ ...emptyState(), custom: { added: [], removed: base.map(eventKey) },
        resets: { edits: {}, removed: data.resets.map((_, i) => baseId(i)), own: [] }, source: before.source });
      clearTimeout(undoTimer.current);
      setUndo({ label: `Набор «${presets.presets[presets.active]?.title ?? ""}» очищен`, snapshot: "", until: Date.now() + CLEAR_UNDO_MS,
        action: "Отменить очистку", state: before });
      undoTimer.current = setTimeout(() => setUndo(null), CLEAR_UNDO_MS);
    },
    now, events, visible, counts, bells, version, undo, hiddenGroups, leadOf, defaultLead: cfg.remind_min,
    hiddenCount: custom.current.data.removed.length,
    /** The chosen server has no base grid (Legacy, until its file comes): only the user's own events. */
    noBase: base.length === 0,
    resets,
    resetBells,
    /** Every event shown and every reset reminds. */
    allBells: visible.length + resets.length > 0 && visible.every((e) => bells.has(bellKey(e))) && resets.every((r) => resetBells.has(r.id)),
    /** One bell for the whole schedule: all shown events and resets on, unless they all are on already (then off). */
    toggleAllBells: () => {
      const keys = [...visible.map(bellKey), ...resets.map((r) => resetBellKey(r.id))];
      const on = keys.every((k) => bells.has(k));
      const rest = cfg.remind_events.filter((k) => !keys.includes(k));
      boot.save({ remind_events: on ? rest : [...rest, ...keys] });
    },
    /** One bell for the whole block: all on unless they all are on already. */
    toggleAllResets: () => {
      const keys = resets.map((r) => resetBellKey(r.id));
      const rest = cfg.remind_events.filter((k) => !keys.includes(k));
      boot.save({ remind_events: resets.every((r) => resetBells.has(r.id)) ? rest : [...rest, ...keys] });
    },
    toggleResetBell: (r: Reset) => {
      const key = resetBellKey(r.id);
      boot.save({ remind_events: bells.has(key) ? cfg.remind_events.filter((k) => k !== key) : [...cfg.remind_events, key] });
    },
    /** Save a reset: a new own one (`reset` null) or any shown one (name, days, time). Error text or null. */
    saveReset: (reset: Reset | null, draft: ResetDraft): string | null => {
      const error = checkReset(draft);
      if (error) return error;
      const next = saveReset(data.resets, resetStore, reset?.id ?? null, draft);
      storeResets(next);
      if (reset === null) boot.save({ remind_events: [...cfg.remind_events, resetBellKey(nextOwnId(resetStore))] }); // a new reset reminds from the start
      return null;
    },
    /** Delete an own reset, hide a server one; for 30 s it can be brought back. */
    removeReset: (r: Reset) => {
      clearTimeout(resetUndoTimer.current);
      setResetUndo({ label: `Удалён «${r.name}»`, store: resetStore });
      resetUndoTimer.current = setTimeout(() => setResetUndo(null), UNDO_MS);
      storeResets(removeReset(resetStore, r.id));
    },
    resetUndo,
    undoReset: () => {
      if (!resetUndo) return;
      storeResets(resetUndo.store);
      clearTimeout(resetUndoTimer.current);
      setResetUndo(null);
    },
    hiddenResets: resetStore.removed.length,
    restoreResets: () => storeResets(restoreResets(resetStore)),
    /** Made by the user from scratch (a server event the user edited keeps its own look and group). */
    isOwn: (e: ScheduleEvent) => e.kind === OWN_KIND && chipOf(e) === "Своё",
    /** A server event the user changed: an own copy in its place. */
    isEdited: (e: ScheduleEvent) => e.kind === OWN_KIND && chipOf(e) !== "Своё",
    seriesDays: (e: ScheduleEvent) => seriesOf(e).map((x) => x.day),
    draftOf: (e: ScheduleEvent): Draft => ({
      name: e.name, start: e.start, end: e.end, chip: chipOf(e), bell: bells.has(bellKey(e)), lead: leadOf(e),
      days: seriesOf(e).map((x) => x.day),
    }),
    toggleChip: (chip: Chip) => boot.save({ schedule_hidden: hiddenGroups.has(chip) ? cfg.schedule_hidden.filter((c) => c !== chip) : [...cfg.schedule_hidden, chip] }),
    toggleBell: (e: ScheduleEvent) => {
      const key = bellKey(e);
      boot.save({ remind_events: bells.has(key) ? cfg.remind_events.filter((k) => k !== key) : [...cfg.remind_events, key] });
    },
    /** Minutes before the start this event's reminder comes; the common lead of the settings is not stored per event. */
    setLead: (e: ScheduleEvent, minutes: number) => {
      const next = { ...leads };
      if (minutes === cfg.remind_min) delete next[bellKey(e)];
      else next[bellKey(e)] = minutes;
      saveLeads(next);
    },
    create: (draft: Draft) => {
      for (const day of draft.days) custom.current.add(toEvent(draft, day));
      setReminders([], draft);
      changed();
    },
    /** Replace an own event with all its repeats, or put an own copy in place of a server event (the original is hidden). */
    update: (old: ScheduleEvent, draft: Draft) => {
      const series = seriesOf(old);
      for (const e of series) custom.current.remove(e);
      for (const day of draft.days) custom.current.add(toEvent(draft, day));
      setReminders(series.map(bellKey), draft);
      changed();
    },
    /** One event: an own one is deleted, a server one is hidden. */
    removeOne: (e: ScheduleEvent) => {
      const before = snapshot();
      custom.current.remove(e);
      changed();
      remember(`Удалено «${e.name}»`, before);
    },
    removeSeries: (e: ScheduleEvent) => {
      const before = snapshot();
      for (const x of seriesOf(e)) custom.current.remove(x);
      changed();
      remember(`Удалено «${e.name}», все повторы`, before);
    },
    restoreHidden: () => {
      custom.current.data.removed = [];
      custom.current.save();
      changed();
    },
    undoLast: () => {
      if (!undo) return;
      if (undo.state) { loadState(undo.state); return; } // «Очистить всё» taken back: the whole set as it was
      custom.current.data = JSON.parse(undo.snapshot);
      custom.current.save();
      clearTimeout(undoTimer.current);
      setUndo(null);
      changed();
    },
    keyOf: eventKey,
    site,
    source,
    saveSource,
    checkSource,
    /** Open an address (the field of the menu, else the saved link) in the browser. */
    openLink: (text?: string) => {
      const url = webAddress(text ?? source.url);
      if (url === null) return false;
      if (boot.platform) boot.platform.openUrl(url).catch(() => {});
      else window.open(url, "_blank");
      return true;
    },
  };
  return api;
}

export type Schedule = ReturnType<typeof useSchedule>;
