// Der Verlauf des Zählers: verlauf.csv auf dem Zweig stats. Erste Spalte „stand“ (Weltzeit), dann je Zähldatei, wie oft sie bis
// dahin geladen war. Ein leeres Feld heißt: nicht bekannt. Neue Kennzahlen kommen als Spalte hinten dazu, ältere Zeilen sind
// dann kürzer.
//
// Die Zahl einer Datei steigt nur. Fällt sie, wurde die Datei neu angelegt und zählt wieder von null; die Gesamtzahl ist deshalb
// die Summe der Zuwächse. Dieselbe Rechnung macht stats.html.
const HOUR = 36e5;

/** Liest den Verlauf: { names, rows: [{ i: Zeilennummer, t: Zeitpunkt, v: { Name: Zahl } }] }. Unlesbare Zeilen bleiben außen vor. */
export function parse(text) {
  const [head = [], ...l] = lines(text).map((z) => z.split(",")),
    names = head.slice(1);
  return {
    names,
    rows: l
      .map((z, i) => ({ i, t: Date.parse(z[0]), v: Object.fromEntries(names.map((n, k) => [n, z[k + 1]]).filter((x) => /^\d+$/.test(x[1])).map(([n, x]) => [n, +x])) }))
      .filter((r) => r.t > 0),
  };
}
const lines = (text) => text.split(/\r?\n/).filter(Boolean);

/** Bisherige Summe je Kennzahl. */
export function total(text) {
  const sum = {},
    was = {};
  for (const { v } of parse(text).rows)
    for (const n in v) {
      sum[n] = (sum[n] || 0) + (v[n] < was[n] ? v[n] : v[n] - (was[n] || 0));
      was[n] = v[n];
    }
  return sum;
}

/**
 * Hängt den Stand vom Zeitpunkt now an und liefert den neuen Text; denselben, wenn es nichts zu sagen gibt.
 * files: { Name: { n: Abrufe, born: angelegt am } }, names: was in der Liste steht.
 */
export function extend(text, now, files, names) {
  const [head = "stand", ...old] = lines(text),
    { names: had, rows } = parse(text),
    cols = [...new Set([...had, ...names])],
    [prev, last] = [rows.at(-2), rows.at(-1)],
    v = {};
  if (!head.startsWith("stand")) throw new Error("Der Verlauf beginnt nicht mit „stand“. Bitte die Datei auf dem Zweig stats ansehen; ihre früheren Fassungen stehen dort in der Geschichte.");
  for (const n of cols) {
    if (!files[n]) continue;
    const r = rows.findLast((r) => n in r.v);
    // GitHub antwortet manchmal mit einem Stand von eben. Ist die Datei älter als die letzte Zeile, kann sie nicht neu
    // angefangen haben: Dann gilt der höhere Wert, sonst zählte alles noch einmal
    v[n] = r && files[n].n < r.v[n] && files[n].born < r.t ? r.v[n] : files[n].n;
  }
  const fell = (a, b) => cols.some((n) => b[n] < a[n]),
    lost = (a, b) => cols.some((n) => n in a && !(n in b));
  if (last && cols.length == had.length && cols.every((n) => last.v[n] === v[n]) && now - last.t < 20 * HOUR) return text;
  // Eine Zeile am Tag genügt: Die letzte weicht der neuen, solange zur vorletzten nicht mehr als ein Tag Abstand entsteht
  if (prev && last.i == old.length - 1 && now - prev.t <= 25 * HOUR && !fell(prev.v, last.v) && !fell(last.v, v) && !lost(last.v, v)) old.pop();
  const line = [new Date(now).toISOString().slice(0, 16) + "Z", ...cols.map((n) => v[n] ?? "")].join(",");
  return [["stand", ...cols].join(","), ...old, line, ""].join("\n");
}
