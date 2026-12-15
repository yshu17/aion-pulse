// Small helpers of the chat watch: keep React state and long-lived maps from growing or changing for nothing.

/** The same countdowns (alert id -> seconds left) in both. */
export function sameCounts(a: Record<number, number>, b: Record<number, number>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[+key] === b[+key]);
}

/** Drop the oldest entries of a map past `max`: a map filled for the whole run stays small. */
export function trim<K, V>(map: Map<K, V>, max: number): void {
  for (const key of map.keys()) {
    if (map.size <= max) return;
    map.delete(key);
  }
}
