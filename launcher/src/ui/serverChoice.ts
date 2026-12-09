// The server of this window, known before the settings are read: the map builds its zone list and gathering points when
// the program starts, so the choice of config.json (`server`) is mirrored in the window's storage. The database itself
// follows config.json in Rust (db_query); a change of server reloads the window (the settings, useBoot).
import { invoke } from "@tauri-apps/api/core";

import { Server, serverOf } from "../core/settings/server";
import { platform } from "./platform";

const KEY = "pulse.server";

function stored(): Server {
  try {
    return serverOf(localStorage.getItem(KEY));
  } catch {
    return "empire";
  }
}

/** The server this window was started with. */
export const currentServer: Server = stored();

/** Keep `server` for the next start; true when it differs from this window's and was kept (the window should reload). */
export function rememberServer(server: Server): boolean {
  if (server === currentServer) return false;
  try {
    localStorage.setItem(KEY, server);
    return localStorage.getItem(KEY) === server;
  } catch {
    return false;
  }
}

/** Switch to another server: keep it, close the open database and start the window again on the new one. */
export async function switchServer(server: Server): Promise<void> {
  if (!rememberServer(server)) return;
  if (platform !== null) await invoke("db_reset").catch(() => undefined);
  window.location.reload();
}
