// A section of the settings that folds on a click of its title; what is folded stays so after a restart (this window's
// storage). A folded body stays mounted (hidden): its fields keep what was typed and «Данные» does not ask GitHub again.
import { useId, useState, type ReactNode } from "react";

import { foldedOf, toggled } from "../core/settings/folds";
import { IconChevron } from "./icons";

const KEY = "pulse.settingsFolded";

function stored(): string[] {
  try {
    return foldedOf(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

export function Sec({ id, title, className = "", children }: { id: string; title: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => !stored().includes(id));
  const body = useId();
  const flip = () => {
    setOpen(!open);
    const folded = stored();
    if (folded.includes(id) === open) return; // already as the click leaves it: folded when it was open
    try {
      localStorage.setItem(KEY, JSON.stringify(toggled(folded, id)));
    } catch { /* no storage: the choice lasts until the panel closes */ }
  };
  return (
    <section className={`sec fold${open ? "" : " closed"} ${className}`}>
      <h3><button type="button" aria-expanded={open} aria-controls={body} onClick={flip}><span>{title}</span><IconChevron open={open} /></button></h3>
      <div id={body} hidden={!open}>{children}</div>
    </section>
  );
}
