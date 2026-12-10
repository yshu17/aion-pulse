/**
 * The Russian of the stigma calculator's English texts (data/stigma/classic24.json is the NA client's): shown where the
 * game database has no Russian text of a level. data/stigma/text_ru.json keys a text by its words, the numbers made «#»;
 * the value says where each number goes ({N} = the text's N-th number), so no number is changed or lost.
 *
 *   stigmaTextRu("Restores HP by 2181.") -> "Восстанавливает 2181 HP."    a text with no translation comes back as it is
 */
import table from "../../../../data/stigma/text_ru.json";

const NUMBER = /\d+(?:\.\d+)?/g;
const TEXTS: Record<string, string> = table.texts;

export function stigmaTextRu(english: string): string {
  const numbers = english.match(NUMBER) ?? [];
  const ru = TEXTS[english.replace(NUMBER, "#")];
  return ru ? ru.replace(/\{(\d+)\}/g, (_, n: string) => numbers[Number(n) - 1] ?? "") : english;
}
