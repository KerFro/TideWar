// Schreibt die gerechneten Teile in die Vorlage und holt sie aus einer fertigen art.js wieder heraus.
// In art.src.js steht für jeden Teil ein Kommentar der Form /*@figur.teil*/ mit teil = cam nose eye body head front.

const HEAD =
  "// Erzeugt mit node tools/portraits/build.mjs aus tools/portraits/art.src.js. Bitte dort ändern, nicht hier.\n";

/** Zahl als ein oder zwei druckbare Zeichen, das Gegenstück zu unpack() in der Vorlage */
const char = (u) => {
  let c = u + 37;
  if (c >= 92) c++; // Rückstrich und
  if (c >= 96) c++; // Gegenakzent auslassen
  return String.fromCharCode(c);
};
const number = (v) => {
  const u = v < 0 ? -2 * v - 1 : 2 * v;
  if (u < 62) return char(u);
  const w = u - 62;
  if (w >= 85 * 23) throw new Error(`Zahl zu groß zum Packen: ${v}`);
  return char(62 + Math.floor(w / 85)) + char(w % 85);
};
const area = (lines) => lines.map((l) => l.map(number).join("")).join("~");
/** Lange Texte umbrechen, unpack() übergeht Leerraum */
const fold = (s) => (s.length <= 108 ? s : s.replace(/.{1,108}/g, "\n          $&") + "\n        ");

/** Eine Lage als Quelltext aus Einträgen { mat, base, tones, areas, rim }, siehe sheet() in der Vorlage */
export const sheets = (list) =>
  list
    .map(({ mat, base, tones, areas, rim }) => {
      const data = fold(areas.map(area).join("|"));
      return `\n        ["${mat}", ${base}, "${tones}", \`${data}\`${rim ? `, ${rim}` : ""}],`;
    })
    .join("") + "\n      ";

/** Namen der Figuren in der Vorlage */
export const names = (template) => [...template.matchAll(/\/\*@(\w+)\.cam\*\//g)].map((m) => m[1]);
/** Vorlage mit den Teilen { figur: { teil: Text } } füllen */
export function fill(template, parts) {
  for (const who in parts)
    for (const part in parts[who]) {
      const mark = `/*@${who}.${part}*/`;
      if (!template.includes(mark)) throw new Error(`In art.src.js fehlt die Marke ${mark}`);
    }
  const text = template.replace(/\/\*@(\w+)\.(\w+)\*\//g, (mark, who, part) => {
    if (!parts[who]?.[part]) throw new Error(`Für die Marke ${mark} ist nichts gerechnet, bitte ${who} neu bauen`);
    return parts[who][part];
  });
  return HEAD + text;
}
/** Teile einer Figur aus einer fertigen art.js, null, wenn sie dort fehlt oder unvollständig ist */
export function read(art, who) {
  const block = art.match(new RegExp(`\\n    ${who}: \\{\\n      cam: [^]*?\\n    \\}`))?.[0] || "",
    pick = (re) => block.match(re)?.[1],
    out = {
      cam: pick(/\n      cam: \[(.*)\]/),
      nose: pick(/\n      nose: \[(.*)\]/),
      eye: pick(/\n      eye: \{ (x: .*? r: .*?,)/),
    };
  for (const [, layer, text] of block.matchAll(/\n      (body|head|front): \[([^]*?\n      )\]/g)) out[layer] = text;
  return ["cam", "nose", "eye", "body", "head"].every((k) => out[k]) ? out : null;
}
