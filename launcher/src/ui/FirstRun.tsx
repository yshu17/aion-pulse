// The first start without a game database (docs/concepts/first-run): the program comes without one and asks which server
// to load — Aion Empire or Aion Legacy — then downloads that server's database pack (Rust db_pack_install: size, SHA-256
// and the database itself are checked) and starts again on it. The map works meanwhile; the other screens show NoDb.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";

import { downloadLabel, percentOf } from "../core/firstRun/firstRun";
import { SERVERS, serverInfo, type Server } from "../core/settings/server";
import { platform } from "./platform";
import { currentServer, rememberServer } from "./serverChoice";

export type DbPresence = "checking" | "present" | "missing";

/** Is there a database of the chosen server on this computer? The dev page answers «missing» only with «?nodb» in its address. */
export function useDbPresence(): DbPresence {
  const [state, setState] = useState<DbPresence>(platform ? "checking" : "present");
  useEffect(() => {
    if (!platform) {
      if (new URLSearchParams(window.location.search).has("nodb")) setState("missing");
      return;
    }
    platform.dbPackStatus(currentServer)
      .then((status) => setState(status.present === false ? "missing" : "present"))
      .catch(() => setState("present")); // no answer: the screens say what is missing themselves
  }, []);
  return state;
}

const LINES: Record<Server, string[]> = {
  empire: ["все уровни, полный клиент", "добыча и товары из базы знаний", "бестиарий с точками NPC", "расписание Empire: осады, откаты, арены"],
  legacy: ["до 50 уровня, клиент Legacy", "добыча, мировой дроп и лавки с legacy.aiondb.ru", "описания заданий по шагам", "базовое расписание Legacy"],
};

type Stage = "download" | "check" | "open";
const STAGES: [Stage, string][] = [["download", "Скачиваю базу"], ["check", "Проверяю (SHA-256) и распаковываю"], ["open", "Открываю вкладки"]];

/** The choice of the server and the download of its database. `save` keeps the server in config.json (Rust reads it there). */
export function FirstRun({ onClose, save }: { onClose(): void; save(server: Server): Promise<void> }) {
  const [chosen, setChosen] = useState<Server | null>(null);
  const [sizes, setSizes] = useState<Record<Server, number>>({ empire: 0, legacy: 0 });
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!platform) return;
    for (const s of SERVERS) {
      platform.dbPackStatus(s.id).then((status) => setSizes((old) => ({ ...old, [s.id]: status.size }))).catch(() => {});
    }
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !stage) onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, stage]);

  const start = async () => {
    if (!chosen || stage) return;
    setError("");
    setStage("download");
    setProgress({ done: 0, total: sizes[chosen] });
    try {
      await save(chosen);
      if (!platform) { // the dev page has no downloads: the database of the dev server is already there
        rememberServer(chosen);
        window.location.replace(window.location.pathname);
        return;
      }
      const off = await listen<{ done: number; total: number }>("db-progress", (e) => {
        setProgress(e.payload);
        if (e.payload.total > 0 && e.payload.done >= e.payload.total) setStage("check");
      });
      try { await platform.dbPackInstall(chosen); } finally { off(); }
      setStage("open");
      rememberServer(chosen);
      await invoke("db_reset").catch(() => undefined);
      window.location.reload();
    } catch (e) {
      setStage(null);
      setProgress(null);
      setError(`Не загрузилось: ${String(e).replace(/^Error:\s*/, "")}. Проверь интернет и нажми ещё раз — загрузка начнётся заново.`);
    }
  };

  const done = stage ? STAGES.findIndex(([id]) => id === stage) : -1;
  const percent = progress ? percentOf(progress.done, progress.total) : 0;
  return (
    <div className="first-run" role="dialog" aria-modal="true" aria-labelledby="first-run-title">
      {!stage ? (
        <div className="first-run-pick">
          <h2 id="first-run-title">На каком сервере играешь?</h2>
          <p className="first-run-sub">Загрузим базу этого сервера: предметы, NPC и их точки, добычу, товары, задания, рецепты и расписание. Другую базу можно загрузить потом в настройках.</p>
          <div className="first-run-cards" role="radiogroup" aria-label="Сервер">
            {SERVERS.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={chosen === s.id} className={`first-run-card ${s.id}${chosen === s.id ? " on" : ""}`}
                onClick={() => setChosen(s.id)}>
                <span className="first-run-tick" aria-hidden="true" />
                <b><i className="server-dot" />{s.name}</b>
                <ul>{LINES[s.id].map((line) => <li key={line}>{line}</li>)}</ul>
                {sizes[s.id] > 0 && <span className="first-run-size">Загрузка <b>{Math.max(1, Math.round(sizes[s.id] / 1048576))} МБ</b></span>}
              </button>
            ))}
          </div>
          {error && <p className="first-run-error" role="alert">{error}</p>}
          <button type="button" className={`btn primary first-run-go${chosen ? ` ${chosen}` : ""}`} disabled={!chosen} onClick={start}>
            {chosen ? downloadLabel(chosen, sizes[chosen]) : "Выбери сервер"}</button>
          <p className="first-run-hint">Без базы работает карта со сбором и крафтом. <button type="button" className="btn" onClick={onClose}>Пока без базы</button></p>
        </div>
      ) : (
        <div className={`first-run-load ${chosen}`}>
          <h2 id="first-run-title"><i className="server-dot" />{serverInfo(chosen!).name}</h2>
          <div className="first-run-bar" role="progressbar" aria-label="Загрузка базы" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ width: `${percent}%` }} /></div>
          <div className="first-run-row"><span>{progress && progress.total > 0 ? `${(progress.done / 1048576).toFixed(0)} из ${(progress.total / 1048576).toFixed(0)} МБ` : ""}</span><span>{percent}%</span></div>
          <ul className="first-run-stages">
            {STAGES.map(([id, text], i) => <li key={id} className={i < done ? "done" : i === done ? "now" : ""}>{text}</li>)}
          </ul>
          <p className="first-run-sub">Карта уже работает: сбор и крафт видны сейчас, точки NPC появятся после загрузки.</p>
        </div>
      )}
    </div>
  );
}

/** A screen that needs the database while there is none: one action, the choice of the server. */
export function NoDb({ label, onPick }: { label: string; onPick(): void }) {
  return (
    <main className="no-db-screen">
      <div className="no-db-icon" aria-hidden="true">⛁</div>
      <h2>Для «{label}» нужна база сервера</h2>
      <p>Выбери сервер, и вкладка откроется сама, когда база загрузится.</p>
      <button type="button" className="btn primary" onClick={onPick}>Выбрать сервер</button>
    </main>
  );
}

/** «Настройки → Сервер»: each server with its database on this computer or its download size. A server without a database
 * is downloaded first; the window then starts again on it. A server with one switches at once. */
export function ServerDbs({ save, compact = false }: { save(server: Server): Promise<void>; compact?: boolean }) {
  const [status, setStatus] = useState<Partial<Record<Server, { present: boolean; size: number; canInstall: boolean }>>>({});
  const [busy, setBusy] = useState<{ server: Server; percent: number } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!platform) return;
    for (const s of SERVERS) {
      platform.dbPackStatus(s.id)
        .then((r) => setStatus((old) => ({ ...old, [s.id]: { present: r.present !== false, size: r.size, canInstall: r.can_install } })))
        .catch(() => {});
    }
  }, []);

  const pick = async (server: Server) => {
    if (busy || server === currentServer && status[server]?.present !== false) return;
    setError("");
    const here = status[server];
    try {
      if (platform && here && !here.present) {
        if (!here.canInstall) { setError("Базу можно загрузить только в программе, запущенной из Pulse+.exe."); return; }
        setBusy({ server, percent: 0 });
        const off = await listen<{ done: number; total: number }>("db-progress", (e) => setBusy({ server, percent: percentOf(e.payload.done, e.payload.total) }));
        try { await platform.dbPackInstall(server); } finally { off(); }
      }
      await save(server);
      rememberServer(server);
      if (platform) await invoke("db_reset").catch(() => undefined);
      window.location.reload();
    } catch (e) {
      setBusy(null);
      setError(`Не загрузилось: ${String(e).replace(/^Error:\s*/, "")}`);
    }
  };

  return (
    <>
      <div className={`servers${compact ? " compact" : ""}`} role="radiogroup" aria-label="Сервер">
        {SERVERS.map((s) => {
          const st = status[s.id];
          const on = currentServer === s.id;
          const note = busy?.server === s.id ? `Загружаю… ${busy.percent}%`
            : !st ? (compact ? "" : s.hint)
            : st.present ? (compact ? (on ? "выбран" : "переключить") : on ? "База загружена, сервер выбран" : "База загружена — переключить")
            : st.size > 0 ? `Нет базы — загрузить ${Math.max(1, Math.round(st.size / 1048576))} МБ` : "Нет базы — загрузить";
          return (
            <button key={s.id} type="button" role="radio" aria-checked={on} disabled={busy !== null}
              className={`server-pick ${s.id}${on ? " on" : ""}${st && !st.present ? " missing" : ""}`} onClick={() => pick(s.id)}>
              <b><i className="server-dot" />{s.name}</b><span>{note}</span>
            </button>
          );
        })}
      </div>
      {error && <div className="hint first-run-error" role="alert">{error}</div>}
    </>
  );
}
