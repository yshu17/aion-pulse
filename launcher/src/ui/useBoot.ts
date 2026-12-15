import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Config, chatLogPath, readConfig, serializeConfig } from "../core/settings/config";
import { serverOf } from "../core/settings/server";
import { pulseSettings } from "./migrate";
import { rememberServer } from "./serverChoice";
import { platform, Platform } from "./platform";

export interface Boot {
  ready: boolean;
  /** null in a plain browser: no files, demo data. */
  platform: Platform | null;
  config: Config;
  /** What config.json said about itself (broken file, wrong values); empty when all is well. */
  notice: string;
  chatLog: string;
  /** Merge fields into the settings and write config.json shortly after (changes in a row are written once). */
  save(patch: Partial<Config>): void;
  /** The same, written to config.json at once (before the window reloads). */
  saveNow(patch: Partial<Config>): Promise<void>;
  /** A file next to config.json (the launcher's own folder), or "" in a plain browser. */
  ownFile(name: string): string;
}

export const SAVE_DELAY_MS = 400;

/** Loads config.json once; keeps it in memory and writes it back when a setting changes. */
export function useBoot(): Boot {
  const [config, setConfig] = useState<Config>(() => (platform === null ? demoConfig() : readConfig(null).config));
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(platform === null);
  const path = useRef("");
  const latest = useRef(config);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (platform === null) return;
    (async () => {
      path.current = await platform.configPath();
      const own = await platform.readText(path.current);
      if (own === null) { // the first start: the settings of an old Pulse, when there is one
        const files = platform;
        const candidates = await files.pulseConfigCandidates();
        const migration = pulseSettings(await Promise.all(candidates.map(async (c) => [c, await files.readText(c)] as [string, string | null])));
        if (migration) {
          await platform.writeText(path.current, serializeConfig(migration.config));
          latest.current = migration.config;
          setConfig(migration.config);
          setNotice(migration.notice);
          setReady(true);
          return;
        }
      }
      const result = readConfig(own, "config.json.broken");
      if (result.action === "backup_and_write") {
        const broken = await platform.readText(path.current);
        if (broken !== null) await platform.writeText(path.current.replace(/config\.json$/, "config.json.broken"), broken);
      }
      if (result.action !== null) await platform.writeText(path.current, serializeConfig(result.config));
      latest.current = result.config;
      // the map was built for the server of the last start: another one in config.json starts the window again
      if (rememberServer(serverOf(result.config.server))) { window.location.reload(); return; }
      setConfig(result.config);
      setNotice(result.notice);
      setReady(true);
    })().catch((error) => { setNotice(`Не удалось прочитать настройки: ${error}`); setReady(true); });
  }, []);

  const save = useCallback((patch: Partial<Config>) => {
    latest.current = { ...latest.current, ...patch };
    setConfig(latest.current);
    const files = platform;
    if (files === null || !path.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      files.writeText(path.current, serializeConfig(latest.current)).catch((error) => setNotice(`Не удалось сохранить настройки: ${error}`));
    }, SAVE_DELAY_MS);
  }, []);

  const saveNow = useCallback(async (patch: Partial<Config>) => {
    latest.current = { ...latest.current, ...patch };
    setConfig(latest.current);
    clearTimeout(timer.current);
    if (platform !== null && path.current) await platform.writeText(path.current, serializeConfig(latest.current));
  }, []);

  const ownFile = useCallback((name: string) => (path.current ? path.current.replace(/config\.json$/, name) : ""), []);
  // one object while nothing changes: the screens that take `boot` are not drawn again by the chat's every-second tick
  return useMemo(() => ({ ready, platform, config, notice, chatLog: chatLogPath(config), save, saveNow, ownFile }),
    [ready, config, notice, save, saveNow, ownFile]);
}

/** The plain browser shows a demo: some keywords and three Rudra items, matches wait for «Принять». */
function demoConfig(): Config {
  return { ...readConfig(null).config, keywords: ["wts", "продам", "ищу группу"], alert_mode: "nag",
    watch_items: ["110600968", "114600926", "113600931"] };
}
