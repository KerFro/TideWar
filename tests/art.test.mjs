// Prüft alle Bilder aus art.js: gültiges SVG, saubere Zahlen, eindeutige Kennungen, keine Verweise nach außen, Größen.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { core } from "./lib/core.mjs";
import { fill, names, read } from "../tools/portraits/pack.mjs";

const { Art, CO } = core(["art"], ["Art"]);
const FILE = new URL("../tidewar/js/art.js", import.meta.url);
const MOODS = ["calm", "grin", "angry", "worried", "grim", "hurt"];
const WHO = ["holt", "okoro", "reyes", "finch", "pell", "stahl", "brandt", "nyx"];
const MEDALS = ["win", "fast", "clean", "secret", "iron"];
// Liste aus ARCHITEKTUR.md, Abschnitt 15
const ICONS = (
  "attack move build end undo redo tide-low tide-mid tide-high wx-clear wx-rain wx-storm wx-fog wx-snow wx-dust day night " +
  "coin cp star capture dig eye eye-off heal supply flag lock check cross plus minus play pause fast skip back next menu " +
  "settings sound mute music help link copy share trophy skull clock target anchor boat plane heli tank soldier truck sub " +
  "cannon sat map camera rotate zoom save load book chat signal warn drop crate"
).split(" ");

const NUMS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Zerlegt einen Pfad und meldet falsche Befehle oder Anzahlen (Bogenschalter dürfen zusammengeschrieben sein). */
function path(d, at) {
  assert.match(d, /^\s*[Mm]/, at + ": Pfad beginnt nicht mit M");
  for (const [, k, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const n = NUMS[k.toLowerCase()];
    assert.notEqual(n, undefined, `${at}: unbekannter Pfadbefehl ${k}`);
    let s = rest,
      c = 0;
    while ((s = s.replace(/^[\s,]+/, ""))) {
      const flag = k.toLowerCase() == "a" && [3, 4].includes(c % 7),
        m = s.match(flag ? /^[01]/ : /^[+-]?(\d+\.?\d*|\.\d+)/);
      assert.ok(m, `${at}: unlesbare Zahl in „${k}${rest}“`);
      s = s.slice(m[0].length);
      c++;
    }
    if (n) assert.ok(c && c % n == 0, `${at}: ${k} mit ${c} Zahlen`);
    else assert.equal(c, 0, `${at}: Zahlen nach z`);
  }
}

/** Prüft ein Bild und liefert seine Kennungen. */
function check(svg, box, at) {
  assert.equal(typeof svg, "string", at);
  assert.ok(svg.startsWith("<svg ") && svg.endsWith("</svg>"), at + ": kein SVG");
  assert.ok(!/NaN|undefined|Infinity|null|\[object/.test(svg), at + ": kaputter Wert");
  // Der Wurzelknoten bleibt frei: Oberfläche und Menü setzen Größe, Lage und Zuschnitt selbst.
  const root = svg.slice(0, svg.indexOf(">") + 1);
  assert.ok(root.includes(`viewBox="${box}"`), `${at}: viewBox ${root}`);
  assert.ok(!/ (width|height|x|y|class|preserveAspectRatio)=/.test(root), at + ": Wurzel legt Größe fest");
  const open = [],
    ids = [];
  let end = 0;
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z:-]+="[^"<>]*")*)\s*(\/?)>/g)) {
    assert.equal(svg.slice(end, m.index).trim(), "", `${at}: loser Text „${svg.slice(end, m.index).slice(0, 40)}“`);
    end = m.index + m[0].length;
    const [, close, tag, attrs, self] = m;
    if (close) assert.equal(open.pop(), tag, `${at}: </${tag}> schließt falsch`);
    else if (!self) open.push(tag);
    const seen = new Set();
    for (const [, k, v] of attrs.matchAll(/([a-zA-Z:-]+)="([^"]*)"/g)) {
      assert.ok(!seen.has(k), `${at}: ${k} doppelt an <${tag}>`);
      seen.add(k);
      if (k == "id") ids.push(v);
      if (k == "d") path(v, at);
      if (/href$/.test(k)) assert.ok(v.startsWith("#"), `${at}: Verweis nach außen ${v}`);
    }
  }
  assert.equal(end, svg.length, at + ": Rest nicht lesbar");
  assert.equal(open.length, 0, at + ": offene Tags " + open);
  assert.equal(new Set(ids).size, ids.length, at + ": id doppelt");
  for (const [, id] of svg.matchAll(/url\(([^)]*)\)/g)) assert.ok(ids.includes(id.slice(1)), `${at}: ${id} fehlt`);
  for (const [, id] of svg.matchAll(/href="#([^"]*)"/g)) assert.ok(ids.includes(id), `${at}: #${id} fehlt`);
  assert.ok(!/<(script|style|image|foreignObject|text)\b/.test(svg), at + ": unerwünschtes Element");
  assert.ok(!/https?:(?!\/\/www\.w3\.org\/)/.test(svg), at + ": fremde Adresse");
  return ids;
}
const hollow = (svg) => !/<(path|circle|rect|ellipse|use)\b/.test(svg);

test("Porträts: alle Figuren in allen Stimmungen, je unter 14 KB", () => {
  for (const w of WHO)
    for (const m of MOODS) {
      const s = Art.face(w, m);
      check(s, "0 0 240 280", `${w}/${m}`);
      assert.ok(!hollow(s), `${w}/${m} ist leer`);
      assert.ok(s.length < 14 * 1024, `${w}/${m}: ${(s.length / 1024).toFixed(1)} KB`);
    }
});

test("Jeder Befehlshaber hat ein Gesicht, jede Stimmung ein eigenes Bild", () => {
  for (const w of Object.keys(CO)) assert.ok(!hollow(Art.face(w, "calm")), w);
  const plain = (s) => s.replace(/(id="|url\(#|href="#)[^")]*/g, "");
  for (const w of WHO) assert.equal(new Set(MOODS.map((m) => plain(Art.face(w, m)))).size, MOODS.length, w);
});

test("Dasselbe Bild mehrfach auf einer Seite: keine Kennung kommt zweimal vor", () => {
  const all = [];
  for (let i = 0; i < 3; i++) {
    for (const w of WHO) all.push(...check(Art.face(w, "hurt"), "0 0 240 280", w));
    for (const k of MEDALS) all.push(...check(Art.medal(k, true), "0 0 32 40", k));
    for (const p of [0, 1, 2]) all.push(...check(Art.emblem(p), "0 0 48 48", "Wappen " + p));
    all.push(...check(Art.logo(), Art.logo().match(/viewBox="([^"]*)"/)[1], "Schriftzug"));
  }
  assert.equal(new Set(all).size, all.length);
});

test("Symbole: vollständig, einfarbig, im 24er-Raster, alle verschieden", () => {
  const seen = new Map();
  for (const n of ICONS) {
    const s = Art.icon(n);
    check(s, "0 0 24 24", n);
    assert.ok(!hollow(s), n + " ist leer");
    for (const [, c] of s.matchAll(/ (?:fill|stroke)="([^"]*)"/g))
      assert.ok(["none", "currentColor"].includes(c), `${n}: Farbe ${c}`);
    assert.ok(!seen.has(s), `${n} sieht aus wie ${seen.get(s)}`);
    seen.set(s, n);
  }
});

test("Symbole im Spiel: jeder feste Name aus Oberfläche und Menü ist gezeichnet", () => {
  for (const f of ["ui", "menu"]) {
    const src = readFileSync(new URL(`../tidewar/js/${f}.js`, import.meta.url), "utf8");
    for (const [, n] of src.matchAll(/\bic(?:on)?\("([a-z-]+)"\)/g))
      if (!n.endsWith("-")) assert.ok(!hollow(Art.icon(n)), `${f}.js braucht das Symbol „${n}“`);
  }
});

test("Wappen und Orden: vollständig, an und aus verschieden", () => {
  const e = [0, 1, 2].map((p) => Art.emblem(p));
  e.forEach((s, p) => check(s, "0 0 48 48", "Wappen " + p));
  assert.equal(new Set(e).size, 3);
  for (const k of [...MEDALS, "gold", "silver", "bronze"]) {
    for (const on of [true, false]) {
      check(Art.medal(k, on), "0 0 32 40", k);
      assert.ok(!hollow(Art.medal(k, on)), k);
    }
    assert.notEqual(Art.medal(k, true), Art.medal(k, false));
  }
});

test("Unbekannte Namen: leeres, gültiges Bild statt Fehler", () => {
  for (const x of ["niemand", "", undefined, null, "toString", "__proto__", 7]) {
    check(Art.face(x, "calm"), "0 0 240 280", "face " + x);
    assert.ok(hollow(Art.face(x, "calm")));
    check(Art.icon(x), "0 0 24 24", "icon " + x);
    assert.ok(hollow(Art.icon(x)));
    check(Art.medal(x, true), "0 0 32 40", "medal " + x);
    assert.ok(hollow(Art.medal(x, true)));
    check(Art.emblem(x), "0 0 48 48", "emblem " + x);
    // unbekannte Stimmung: das ruhige Gesicht
    check(Art.face("holt", x), "0 0 240 280", "mood " + x);
    assert.ok(!hollow(Art.face("holt", x)));
  }
});

test("Stimmungsnamen der Drehbücher werden verstanden", () => {
  const plain = (s) => s.replace(/(id="|url\(#|href="#)[^")]*/g, "");
  for (const [a, b] of [["neutral", "calm"], ["smile", "grin"], ["shock", "worried"]])
    assert.equal(plain(Art.face("okoro", a)), plain(Art.face("okoro", b)), a);
});

test("art.js bleibt unter 110 KB", () => assert.ok(statSync(FILE).size < 110 * 1024, statSync(FILE).size + " Byte"));

test("art.js passt zur Vorlage (sonst: node tools/portraits/build.mjs --template)", () => {
  const text = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n"),
    art = text("../tidewar/js/art.js"),
    template = text("../tools/portraits/art.src.js"),
    parts = Object.fromEntries(names(template).map((who) => [who, read(art, who)]));
  for (const who in parts) assert.ok(parts[who], who + " fehlt in art.js");
  assert.ok(fill(template, parts) === art, "art.js und tools/portraits/art.src.js unterscheiden sich");
});
