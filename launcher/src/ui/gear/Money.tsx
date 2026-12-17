// The cost chips of the gear calculator: an icon and a number per currency, the name and the items in the tooltip.
// Only the currencies core/gear/cost.ts returns are drawn: a currency nobody pays is not shown.
import type { Money } from "../../core/gear/cost";
import { Icon } from "../Icon";
import kinah from "../../assets/kinah.png";
import abyss from "../../assets/abyss-points.png";
import "./money.css";

const fmt = (n: number) => n.toLocaleString("ru-RU");

function Pic({ m, size }: { m: Money; size: number }) {
  if (m.key === "ap") return <img src={abyss} alt="" width={size} height={size} draggable={false} />;
  if (m.key === "kinah") return <img src={kinah} alt="" width={size} height={size} draggable={false} />;
  return m.icon ? <Icon name={m.icon} size={size} /> : <span className="icon blank" style={{ width: size, height: size }} />;
}

/** One chip: `items` in the tooltip when given (the set's cost), the currency's name alone otherwise. */
export function MoneyChip({ m, items = false }: { m: Money; items?: boolean }) {
  const cls = m.key === "ap" ? " a" : m.key === "kinah" ? " k" : "";
  return (
    <span className={`gear-money${cls}`} title={items && m.items.length ? `${m.name}\n${m.items.join(", ")}` : m.name}>
      <Pic m={m} size={18} /><b>{fmt(m.count)}</b>
    </span>
  );
}
