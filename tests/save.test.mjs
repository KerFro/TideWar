// Speichern: Einstellungen und Fortschritt, laufende Partien, mehrere Fenster zugleich, beschädigter und gesperrter Speicher.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { core, rng } from "./lib/core.mjs";

const { Sim, Maps } = core();
const KEY = { camp: "tidewar-save3-camp", ai: "tidewar-save3-ai", hot: "tidewar-save3-hot", prof: "tidewar-prof", net: "tidewar-net" },
  OLD = "tidewar-save3", // bis zur Fassung mit einem Platz je Art lag hier die eine laufende Partie
  KINDS = ["camp", "ai", "hot"];
const copy = (x) => JSON.parse(JSON.stringify(x));

/** Ersatz für den Speicher des Browsers. room: Platz in Zeichen, shut: verweigert alles (manche privaten Fenster). */
function disk({ room = Infinity, shut = false } = {}) {
  const M = new Map(),
    no = () => {
      throw new DOMException("kein Zugriff", "SecurityError");
    };
  const D = {
    room,
    getItem: (k) => (shut ? no() : (M.get(k) ?? null)),
    setItem(k, v) {
      if (shut) no();
      let n = v.length;
      for (const [q, w] of M) if (q != k) n += w.length;
      if (n > D.room) throw new DOMException("voll", "QuotaExceededError");
      M.set(k, v);
    },
    removeItem: (k) => (shut ? no() : void M.delete(k)),
    M,
  };
  return D;
}
/** Neuer Speicher für alle Fenster dieses Tests. */
const plug = (D = disk()) => (Object.defineProperty(globalThis, "localStorage", { value: D, configurable: true, writable: true }), D);
/** Ein Fenster: eigenes Modul, gemeinsamer Speicher. */
const win = () => core(["save"], ["Save"]).Save;
const raw = (k) => JSON.parse(localStorage.getItem(KEY[k]));

const S0 = Sim.create(Maps.classic(0), { seed: 4 });
/** Spielstand, wie main.js ihn ablegt. */
const state = (gid, at, rd = 1, more = {}) => ({
  v: 3,
  mode: "ai",
  me: 1,
  lvl: 2,
  info: { name: "Test" },
  S: { ...copy(S0), rd },
  l: [],
  log: [],
  init: copy(S0),
  gid,
  at,
  ...more,
});
const of = (mode, gid, at, rd) => state(gid, at, rd, { mode });
const mail = (id, at, rd) => state(id, at, rd, { mode: "net", net: { kind: "letter", id } });
/** Lässt die Uhr für die Dauer von f um ms vorgehen. */
function later(ms, f) {
  const now = Date.now;
  Date.now = () => now() + ms;
  try {
    return f();
  } finally {
    Date.now = now;
  }
}

test("Einstellungen, Fortschritt und Partie überstehen das Neuladen", () => {
  plug();
  const A = win(),
    heard = [];
  assert.ok(A.ok);
  assert.equal(A.game(), null);
  A.on((k, v) => heard.push([k, v]));
  A.set("music", 0.25);
  A.set("music", 0.25); // unverändert: niemand erfährt davon
  A.set("quiet", true);
  assert.deepEqual(heard, [["music", 0.25], ["quiet", true]]);
  A.win("light", { medals: [true, false, true], flags: { mercy: 1 } }, 12);
  A.win("light", { medals: [true, true, false], flags: {} }, 9);
  A.win("light", { medals: [true, false, false] }, 15);
  assert.equal(A.keep(state("a", 100, 3)), true);

  const B = win();
  assert.equal(B.get("music"), 0.25);
  assert.equal(B.get("quiet"), true);
  assert.equal(B.get("sfx"), B.SET.sfx);
  assert.deepEqual(B.prof.camp.done.light, { medals: [true, true, true], rounds: 9, n: 3 }); // von jedem das Beste
  assert.deepEqual(B.prof.camp.flags, { mercy: 1 });
  assert.equal(B.prof.camp.last, "light");
  assert.equal(B.game().S.rd, 3);
});

test("Zwei Fenster ändern Verschiedenes: Beides bleibt", () => {
  plug();
  win().set("speed", 2);
  const A = win(),
    B = win();
  A.set("music", 0.3);
  B.set("sfx", 0.1); // weiß noch nichts von A
  A.win("light", { medals: [true, false, false], flags: { a: 1 } }, 9);
  B.win("light", { medals: [false, true, false], flags: { b: 1 } }, 7);
  B.win("causeway", { medals: [true, true, true] }, 11);
  A.prof.best.k1 = { rounds: 20, lvl: 2 };
  A.store();
  B.prof.best.k2 = { rounds: 14, lvl: 3 };
  B.store();
  // Zähler: Zuwächse beider Fenster zusammen
  for (const [W, kills] of [[A, 5], [B, 2]]) {
    W.prof.stat.games++;
    W.prof.stat.kills += kills;
    W.store();
  }
  for (const W of [A, B, win()]) {
    W.sync();
    const { set, camp, best, stat } = W.prof;
    assert.deepEqual([set.speed, set.music, set.sfx], [2, 0.3, 0.1]);
    assert.deepEqual(camp.done, { light: { medals: [true, true, false], rounds: 7, n: 2 }, causeway: { medals: [true, true, true], rounds: 11, n: 1 } });
    assert.deepEqual(camp.flags, { a: 1, b: 1 });
    assert.deepEqual(best, { k1: { rounds: 20, lvl: 2 }, k2: { rounds: 14, lvl: 3 } });
    assert.deepEqual([stat.games, stat.kills], [2, 7]);
  }
  // Dieselbe Einstellung in beiden: Die spätere gilt. Die letzten Gefechtsregeln gelten als Ganzes und mischen sich nicht
  A.set("music", 0.9);
  B.set("music", 0.6);
  A.prof.last = { map: "k1", rule: { fog: 1 } };
  A.store();
  B.prof.last = { map: "k5", rule: { limit: 12 } };
  B.store();
  A.sync();
  assert.equal(A.get("music"), 0.6);
  assert.deepEqual(A.prof.last, { map: "k5", rule: { limit: 12 } });
});

test("Noch nicht Gespeichertes geht beim Abgleich nicht verloren", () => {
  plug();
  const A = win();
  A.prof.weak = 1;
  A.prof.stat.kills = 4;
  A.store();
  // So macht es main.js beim Umschalten der Karte: erst merken, irgendwann später speichern
  A.prof.weak = 0;
  A.prof.stat.kills += 3;
  const B = win();
  B.prof.stat.kills += 10;
  B.store();
  A.sync();
  A.sync();
  assert.deepEqual([A.prof.weak, A.prof.stat.kills], [0, 17]);
  assert.deepEqual([raw("prof").weak, raw("prof").stat.kills], [1, 14]);
  A.set("grid", false);
  assert.deepEqual([raw("prof").weak, raw("prof").stat.kills, raw("prof").set.grid], [0, 17, false]);
  B.sync();
  assert.deepEqual([B.prof.weak, B.prof.stat.kills], [0, 17]);
});

test("Drei Fenster in zufälliger Folge: Nichts geht verloren, am Ende sehen alle dasselbe", () => {
  const z = rng(11),
    pick = (l) => l[Math.floor(z() * l.length)];
  for (let g = 0; g < 120; g++) {
    plug();
    const W = [win(), win(), win()],
      want = { kills: 0, set: {}, done: new Set() };
    for (let i = 0; i < 40; i++) {
      const w = pick(W),
        t = z();
      if (t < 0.3) {
        // Die spätere Änderung gewinnt
        const k = pick(["music", "sfx", "amb"]),
          v = Math.round(z() * 100) / 100;
        w.sync();
        if (w.get(k) !== v) want.set[k] = v;
        w.set(k, v);
      } else if (t < 0.6) {
        const n = Math.floor(z() * 9);
        w.prof.stat.kills += n;
        want.kills += n;
        if (z() < 0.5) w.store();
      } else if (t < 0.75) {
        const id = "m" + Math.floor(z() * 6);
        w.win(id, { medals: [true, false, false] }, 5);
        want.done.add(id);
      } else w.sync();
    }
    W.forEach((w) => w.store());
    W.forEach((w) => w.sync());
    for (const w of W) {
      assert.deepEqual(w.prof, W[0].prof, "Folge " + g);
      assert.equal(w.prof.stat.kills, want.kills, "Folge " + g);
      for (const k in want.set) assert.equal(w.get(k), want.set[k], `Folge ${g} ${k}`);
      assert.deepEqual(Object.keys(w.prof.camp.done).sort(), [...want.done].sort(), "Folge " + g);
    }
  }
});

test("Alles gelöscht: Kein anderes Fenster trägt den Fortschritt wieder ein", () => {
  plug();
  const A = win();
  A.set("music", 0.4);
  A.win("light", { medals: [true, true, true], flags: { mercy: 1 } }, 9);
  A.prof.stat.games = 6;
  A.prof.best.k1 = { rounds: 9, lvl: 2 };
  A.store();
  for (const k of KINDS) A.keep(of(k, k, 50));
  A.keepNet("aaaaaa", mail("aaaaaa", 50));
  const B = win();
  assert.deepEqual(KINDS.map((k) => B.game(k)?.gid), KINDS);
  localStorage.setItem(OLD, JSON.stringify({ gid: "x", at: 5 })); // auch was noch von früher herumliegt
  B.reset();
  assert.deepEqual([B.game(), B.last(), ...KINDS.map((k) => B.game(k))], [null, null, null, null, null], "kein Platz bleibt belegt");
  assert.deepEqual(B.nets(), []);
  assert.deepEqual([...localStorage.M.keys()], [KEY.prof]);
  A.set("sfx", 0.2);
  for (const W of [A, win()]) {
    assert.deepEqual([W.prof.camp.done, W.prof.camp.flags, W.prof.best, W.prof.stat.games], [{}, {}, {}, 0]);
    assert.deepEqual([W.get("music"), W.get("sfx")], [0.4, 0.2]); // Einstellungen bleiben
  }
});

test("Ein älterer Stand überschreibt keinen jüngeren", () => {
  plug();
  const A = win(),
    T = Date.now();
  assert.equal(A.keep(state("a", T - 50, 2)), true);
  assert.equal(A.keep(state("a", T - 60, 1)), false, "altes Fenster derselben Partie");
  assert.equal(A.game().S.rd, 2);
  assert.equal(A.keep(state("a", T - 50, 2, { l: [{ t: "p", i: 0 }] })), true, "gleicher Zeitpunkt: derselbe Stand");
  assert.equal(A.keep(state("b", T - 90, 7)), false, "ein jüngeres anderes Gefecht bleibt liegen");
  assert.equal(A.keep(state("b", T - 10, 7)), true, "das zuletzt gespielte Gefecht gilt");
  assert.equal(A.game().gid, "b");
  // Ein Zeitpunkt aus der Zukunft (Uhr verstellt) darf das Speichern nicht für immer sperren
  assert.equal(A.keep(state("b", T + 864e5, 8)), true);
  assert.equal(A.keep(state("b", T, 9)), true);
  assert.equal(A.game().S.rd, 9);
  // Fernpartien liegen je Kennung und stören einander nicht
  assert.equal(A.keepNet("aaaaaa", mail("aaaaaa", T - 5, 4)), true);
  assert.equal(A.keepNet("bbbbbb", mail("bbbbbb", T - 80, 2)), true);
  assert.equal(A.keepNet("aaaaaa", mail("aaaaaa", T - 6, 3)), false);
  assert.deepEqual(A.nets().map((s) => [s.net.id, s.S.rd]), [["aaaaaa", 4], ["bbbbbb", 2]]);
  assert.equal(A.peek("aaaaaa").S.rd, 4);
  A.keepNet("aaaaaa", null);
  A.keepNet("bbbbbb", null);
  assert.equal(localStorage.getItem(KEY.net), null, "nichts bleibt liegen");
});

test("Beendete Partien kommen nicht wieder", () => {
  plug();
  const A = win(),
    T = Date.now();
  A.keep(state("a", T - 50, 5));
  A.end("a", "ai");
  assert.equal(A.game(), null);
  assert.equal(A.peek("ai").gid, "a");
  assert.equal(A.keep(state("a", T - 50, 5)), false, "das alte Fenster wird nur noch zugemacht");
  assert.equal(A.game(), null);
  assert.equal(A.keep(state("b", T - 70)), true, "eine andere Partie darf dort liegen, auch eine ältere");
  A.end("a", "ai");
  assert.equal(A.game().gid, "b", "das Ende einer Partie räumt keine andere weg");
  // Fernpartien
  A.keepNet("aaaaaa", mail("aaaaaa", T - 50, 5));
  A.keepNet("bbbbbb", mail("bbbbbb", T - 50, 6));
  A.end("aaaaaa", "net");
  assert.deepEqual(A.nets().map((s) => s.net.id), ["bbbbbb"]);
  assert.equal(A.keepNet("aaaaaa", mail("aaaaaa", T - 50, 5)), false);
  assert.deepEqual(A.peek("aaaaaa").gid, "aaaaaa");
  // Grabsteine verfallen nach 60 Tagen, laufende Partien nie
  later(59 * 864e5, () => A.end("cccccc", "net"));
  assert.deepEqual(Object.keys(raw("net")).sort(), ["aaaaaa", "bbbbbb", "cccccc"]);
  later(61 * 864e5, () => A.end("dddddd", "net"));
  assert.deepEqual(Object.keys(raw("net")).sort(), ["bbbbbb", "cccccc", "dddddd"]);
  assert.equal(A.nets().length, 1);
});

test("Beschädigte Spielstände gelten als nicht vorhanden", () => {
  plug();
  const good = state("a", 100, 3),
    spoil = {
      "abgeschnitten": JSON.stringify(good).slice(0, 900),
      "null": "null",
      "Zahl": "7",
      "Text": '"tidewar"',
      "Liste": "[1,2]",
      "ohne Lage": { ...good, S: null },
      "alte Fassung": { ...good, v: 2 },
      "schon entschieden": { ...good, S: { ...good.S, over: 1 } },
      "Seite 3": { ...good, me: 3 },
      "Felder fehlen": { ...good, S: { ...good.S, G: good.S.G.slice(1) } },
      "keine Felder": { ...good, S: { ...good.S, G: [], W: 0, H: 0 } },
      "Einheiten fehlen": { ...good, S: { ...good.S, U: null } },
      "fremde Einheit": { ...good, S: { ...good.S, U: [...good.S.U, { id: 99, k: "%", p: 1 }] } },
      "leere Einheit": { ...good, S: { ...good.S, U: [null] } },
      "fremder Kommandeur": { ...good, S: { ...good.S, co: [0, "holt", "niemand"] } },
      "ohne Statistik": { ...good, S: { ...good.S, stat: undefined } },
      "ohne Protokoll": { ...good, log: undefined },
      "ohne Anfang": { ...good, init: undefined },
      "ohne Angaben": { ...good, info: undefined },
    };
  const A = win();
  localStorage.setItem(KEY.ai, JSON.stringify(good));
  assert.ok(A.game("ai"), "der heile Stand gilt");
  // Ein Stand im falschen Platz ist auch beschädigt: Weiter ginge es mit einer Partie anderer Art
  localStorage.setItem(KEY.hot, JSON.stringify(good));
  assert.equal(A.game("hot"), null);
  assert.equal(A.keep(of("hot", "h", Date.now())), true);
  assert.equal(A.game("hot").gid, "h");
  A.end("h", "hot");
  for (const [n, v] of Object.entries(spoil)) {
    const s = typeof v == "string" ? v : JSON.stringify(v);
    localStorage.removeItem(KEY.net);
    localStorage.setItem(KEY.ai, s);
    assert.deepEqual([A.game("ai"), A.game(), A.last()], [null, null, null], n);
    assert.equal(A.keep(state("neu", Date.now())), true, n + ": neu speichern geht");
    // Dasselbe unter dem alten Schlüssel: Es stört niemanden und verdrängt keinen heilen Stand
    localStorage.setItem(OLD, s);
    assert.equal(A.game("ai").gid, "neu", n + " unter dem alten Schlüssel");
    localStorage.removeItem(KEY.ai);
    // Dasselbe unter den Fernpartien: Die heile daneben bleibt erreichbar
    if (n == "abgeschnitten") localStorage.setItem(KEY.net, s);
    else localStorage.setItem(KEY.net, `{"xxxxxx":${s},"bbbbbb":${JSON.stringify(mail("bbbbbb", 10, 4))}}`);
    assert.deepEqual(A.nets().map((s) => s.net.id), n == "abgeschnitten" ? [] : ["bbbbbb"], n);
    A.keepNet("cccccc", mail("cccccc", 20));
    assert.ok(A.nets().some((s) => s.net.id == "cccccc"), n);
    A.end("cccccc", "net");
  }
  // Ohne Angaben zur Verbindung ist eine Fernpartie keine
  localStorage.setItem(KEY.net, JSON.stringify({ a: { ...good, net: null }, b: { ...good, net: { kind: "letter" } }, c: 5 }));
  assert.deepEqual(A.nets(), []);
  for (const s of ['"text"', "[]", "3", "true"]) {
    localStorage.setItem(KEY.net, s);
    assert.deepEqual(A.nets(), [], s);
    assert.equal(A.peek("aaaaaa"), null, s);
    A.keepNet("aaaaaa", mail("aaaaaa", 5));
    assert.equal(A.nets().length, 1, "Speichern geht trotz " + s);
  }
});

test("Ein beschädigtes Profil ergänzt sich aus den Vorgaben", () => {
  plug();
  const D = copy(win().prof),
    full = copy(D);
  full.camp.done = { light: { medals: [true, false, false], rounds: 9, n: 1 } };
  full.best = { k1: { rounds: 9, lvl: 2 } };
  full.tune = { "Eine Karte": { l: "mid", d: 0.8, f: 0.7, c: 0, px: 2e6, at: 1 } };
  full.set.music = 0.35;
  const shape = (x) => (x && typeof x == "object" ? (Array.isArray(x) ? "l" : "o") : typeof x),
    /** Alle Stellen des Profils: [Pfad, Vorgabe] */
    spots = (x, at = []) => Object.entries(x).flatMap(([k, v]) => [[[...at, k], v], ...(shape(v) == "o" ? spots(v, [...at, k]) : [])]);
  let n = 0;
  for (const [path, d] of spots(D))
    for (const v of [null, "x", 5, true, [], {}, [1, 2], { a: null }, { a: 5 }]) {
      const s = copy(full);
      path.slice(0, -1).reduce((o, k) => o[k], s)[path[path.length - 1]] = v;
      localStorage.setItem(KEY.prof, JSON.stringify(s));
      const A = win(),
        got = path.reduce((o, k) => o[k], A.prof),
        at = path.join(".") + " = " + JSON.stringify(v);
      if (d === null) assert.ok(got === null || shape(got) == "o", at);
      else assert.equal(shape(got), shape(d), at);
      // Es lässt sich weiterspielen
      A.win("light", { medals: [false, true, false], flags: { a: 1 } }, 8);
      A.set("music", 0.55);
      A.prof.stat.games++;
      assert.equal(A.store(), true);
      const B = win();
      assert.equal(B.get("music"), 0.55, at);
      assert.equal(B.prof.camp.done.light.medals[1], true, at);
      assert.ok(B.prof.stat.games >= 1, at);
      for (const l of [B.prof.camp.done, B.prof.best, B.prof.tune]) for (const k in l) assert.equal(shape(l[k]), "o", at);
      n++;
    }
  assert.ok(n > 250, "geprüft: " + n);
  for (const s of ["", "{", "null", "[]", "7", '"x"', "{}"]) {
    localStorage.setItem(KEY.prof, s);
    assert.deepEqual(win().prof, D, "Profil " + s);
  }
  // Einstellungen einer älteren Fassung: Fehlendes kommt aus der Vorgabe, Bekanntes bleibt
  localStorage.setItem(KEY.prof, JSON.stringify({ v: 1, set: { music: 0.1 } }));
  assert.deepEqual(win().prof.set, { ...D.set, music: 0.1 });
});

test("Einstellungen: Unsinniges zählt als nicht gesetzt, alles aus dem Menü gilt", () => {
  plug();
  const D = win().SET,
    junk = {
      gfx: ["x", "", "super", "LOW"],
      view: ["4d", "x"],
      scenes: ["none", ""],
      speed: [0, -1, 1e6],
      scale: [0, -2, 40],
      music: [-0.1, 40],
      sfx: [-3, 1.5],
      amb: [2, -1],
    };
  for (const k in junk)
    for (const v of junk[k]) {
      localStorage.setItem(KEY.prof, JSON.stringify({ v: 1, set: { [k]: v } }));
      const A = win();
      assert.equal(A.get(k), D[k], `${k} = ${v} aus dem Speicher`);
      // Ausdrücklich gewählt, heilt es den Spielstand
      A.set(k, D[k]);
      assert.equal(raw("prof").set[k], D[k], `${k} = ${v} geheilt`);
      // Aus der Adresse (?gfx=) zählt es auch nicht
      A.lend(k, v);
      assert.equal(A.get(k), D[k], `${k} = ${v} aus der Adresse`);
    }
  // Jede Auswahl, die das Menü anbietet, muss hier auch gelten
  const src = readFileSync(new URL("../tidewar/js/menu.js", import.meta.url), "utf8"),
    opts = src.match(/const OPTS = (\[.*?\n {2}\]);/s);
  assert.ok(opts, "OPTS in menu.js nicht gefunden");
  const list = new Function("return " + opts[1])().flatMap(([, l]) => l),
    A = win();
  let n = 0;
  for (const [k, , , t] of list) {
    assert.ok(k in D, "Menü: " + k + " kennt save.js nicht");
    const l = t == "%" ? [0, 0.05, 0.5, 1] : t == "?" ? [true, false] : t.map((x) => x[0]);
    for (const v of l) {
      A.set(k, v);
      assert.equal(A.get(k), v, `Menü: ${k} = ${v}`);
      n++;
    }
  }
  assert.ok(n > 30, "geprüft: " + n);
});

test("Einstellung aus der Adresse gilt nur in diesem Fenster und nur bis zur eigenen Wahl", () => {
  plug();
  const A = win(),
    heard = [];
  A.on((k, v) => heard.push(k + "=" + v));
  A.lend("gfx", "low");
  assert.equal(A.get("gfx"), "low");
  A.set("grid", false); // speichert das ganze Profil
  assert.equal(raw("prof").set.gfx, "auto", "geliehen und trotzdem gespeichert");
  assert.equal(win().get("gfx"), "auto", "gilt auch im nächsten Fenster");
  // Der Spieler wählt die Vorgabe, die schon im Profil steht: Auch das ist eine Wahl
  A.set("gfx", "auto");
  assert.equal(A.get("gfx"), "auto");
  A.lend("gfx", "low");
  A.set("gfx", "high");
  assert.deepEqual([A.get("gfx"), raw("prof").set.gfx, win().get("gfx")], ["high", "high", "high"]);
  A.set("gfx", "high");
  assert.deepEqual(heard, ["grid=false", "gfx=auto", "gfx=high"]);
});

test("Gesperrter, fehlender und voller Speicher: Das Spiel läuft weiter und weiß es", () => {
  const run = (A) => {
    A.set("music", 0.5);
    assert.equal(A.get("music"), 0.5);
    A.win("light", { medals: [true, false, false], flags: { a: 1 } }, 9);
    A.sync();
    assert.ok(A.prof.camp.done.light, "bis zum Schließen gemerkt");
    assert.equal(A.keep(state("a", 5)), false);
    assert.equal(A.keepNet("aaaaaa", mail("aaaaaa", 5)), false);
    assert.deepEqual([A.game(), A.game("ai"), A.last(), A.nets(), A.peek("ai"), A.peek("aaaaaa")], [null, null, null, [], null, null]);
    A.end("a", "ai");
    A.end("aaaaaa", "net");
    A.reset();
    assert.deepEqual(A.prof.camp.done, {});
    assert.equal(A.get("music"), 0.5);
  };
  plug(disk({ shut: true }));
  let A = win();
  assert.equal(A.ok, false, "steht schon vor dem ersten Speichern fest");
  run(A);
  delete globalThis.localStorage;
  A = win();
  assert.equal(A.ok, false);
  run(A);

  // Voll: Der letzte Stand, der noch passte, bleibt; ok gilt wieder, sobald gespeichert werden konnte
  const D = plug();
  A = win();
  const T = Date.now();
  A.keep(state("a", T - 9, 3));
  assert.ok(A.ok);
  D.room = [...D.M.values()].join("").length + 500;
  const fat = state("a", T - 5, 4, { log: Array(400).fill([[], []]) });
  assert.equal(A.keep(fat), false);
  assert.equal(A.ok, false);
  assert.equal(A.game().S.rd, 3);
  A.set("grid", false); // Kleines passt noch, das Gefecht ist trotzdem nicht gesichert
  assert.equal(raw("prof").set.grid, false);
  assert.equal(A.ok, false);
  D.room = Infinity;
  assert.equal(A.keep(fat), true);
  assert.equal(A.ok, true);
  assert.deepEqual([...D.M.keys()].sort(), [KEY.prof, KEY.ai].sort(), "sonst liegt nichts herum");
});

test("Jede Art hat ihren Platz: Eine neue Partie verdrängt nur ihresgleichen", () => {
  plug();
  const A = win(),
    T = Date.now(),
    rounds = (W = A) => KINDS.map((k) => W.game(k)?.S.rd ?? null);
  assert.equal(A.keep(of("camp", "c", T - 500, 14)), true);
  assert.equal(A.keep(of("ai", "a", T - 400, 6)), true);
  assert.equal(A.keep(of("hot", "h", T - 300, 3)), true);
  assert.deepEqual(rounds(win()), [14, 6, 3], "alle drei liegen nebeneinander");
  // Ein neues Gefecht: Die Mission bleibt, auch wenn sie viel älter ist
  assert.equal(A.keep(of("ai", "b", T - 100, 1)), true);
  assert.deepEqual(rounds(), [14, 1, 3]);
  // In jedem Platz gewinnt der jüngere Stand, für sich
  for (const [k, gid] of [["camp", "c"], ["ai", "b"], ["hot", "h"]]) {
    assert.equal(A.keep(of(k, gid, T - 900, 99)), false, k + ": altes Fenster derselben Partie");
    assert.equal(A.keep(of(k, "z", T - 900, 99)), false, k + ": altes Fenster mit einer anderen");
  }
  assert.deepEqual(rounds(), [14, 1, 3]);
  // Das Ende einer Partie räumt nur ihren Platz, und sie kommt nicht wieder
  A.end("c", "camp");
  assert.deepEqual(rounds(), [null, 1, 3]);
  assert.deepEqual([A.peek("camp").gid, A.peek("ai").gid], ["c", "b"]);
  assert.equal(win().keep(of("camp", "c", T - 500, 14)), false, "Grabstein im Platz der Kampagne");
  assert.equal(A.keep(of("camp", "d", T - 450, 2)), true, "eine andere Mission darf dorthin");
  A.end("b", "hot"); // gleiche Kennung, falscher Platz: nichts verschwindet
  assert.deepEqual(rounds(), [2, 1, 3]);
  assert.equal(A.keep({ ...state("x", T), mode: "demo" }), false, "was keinen Platz hat, wird nicht gespeichert");
});

test("Die zuletzt gespielte Partie, auch eine Fernpartie", () => {
  plug();
  const A = win(),
    T = Date.now(),
    last = () => A.last()?.gid ?? null;
  assert.equal(last(), null);
  A.keep(of("camp", "c", T - 500, 4));
  A.keepNet("aaaaaa", mail("aaaaaa", T - 400, 3));
  assert.equal(last(), "aaaaaa");
  A.keep(of("ai", "a", T - 300, 2));
  assert.deepEqual([last(), A.game().gid], ["a", "a"]);
  A.keepNet("bbbbbb", mail("bbbbbb", T - 200, 3));
  assert.deepEqual([last(), A.game().gid], ["bbbbbb", "a"], "game() bleibt bei den Partien auf diesem Gerät");
  // Mit dem Ende der einen ist die nächste dran, bis keine mehr da ist
  A.end("bbbbbb", "net");
  assert.equal(last(), "a");
  A.end("a", "ai");
  assert.equal(last(), "aaaaaa");
  // Ein Zeitpunkt aus der Zukunft (Uhr verstellt) drängt sich nicht für immer vor
  A.keep(of("hot", "h", T + 864e5, 9));
  assert.equal(last(), "aaaaaa");
  A.end("aaaaaa", "net");
  A.end("c", "camp");
  assert.equal(last(), "h", "aber sie ist noch da");
  A.end("h", "hot");
  assert.equal(last(), null);
});

test("Ein Stand unter dem alten Schlüssel zieht in den Platz seiner Art um", () => {
  const T = Date.now(),
    old = (s) => localStorage.setItem(OLD, JSON.stringify(s));
  for (const k of KINDS) {
    const D = plug();
    old(of(k, "alt", T - 5000, 7));
    const A = win();
    assert.equal(A.last()?.gid, "alt", k + ": das Titelbild bietet sie an");
    assert.deepEqual(KINDS.map((q) => A.game(q)?.S.rd ?? null), KINDS.map((q) => (q == k ? 7 : null)), k);
    assert.deepEqual([...D.M.keys()], [KEY[k]], "umgezogen, nicht verdoppelt");
    // Danach gelten die üblichen Regeln
    assert.equal(A.keep(of(k, "alt", T - 6000, 6)), false);
    assert.equal(A.keep(of(k, "alt", T - 4000, 8)), true);
    assert.equal(win().game(k).S.rd, 8);
  }
  // Ein Fenster mit der alten Fassung ist noch offen und schreibt weiter dorthin
  plug();
  const A = win(),
    rd = () => A.game("ai")?.S.rd ?? null;
  A.keep(state("a", T - 3000, 5));
  old(state("a", T - 2000, 6));
  assert.equal(rd(), 6, "dort ging es weiter");
  old(state("a", T - 9000, 2));
  assert.equal(rd(), 6, "ein älterer Stand verdrängt nichts");
  assert.equal(localStorage.getItem(OLD), null);
  old(state("a", T - 1000, 7));
  assert.equal(A.keep(state("a", T - 1500, 6)), false, "auch beim Speichern zählt er schon");
  assert.equal(rd(), 7);
  A.keep(of("camp", "c", T - 700, 3));
  old({ gid: "a", at: T - 500 }); // sein Grabstein: Die Partie ist dort zu Ende gegangen
  assert.equal(rd(), null);
  assert.equal(A.keep(state("a", T - 600, 8)), false);
  assert.equal(A.game("camp").S.rd, 3, "die Mission betrifft das nicht");
  // Kein Platz für den Umzug: Dann bleibt er liegen, wo er ist, und ist nicht verloren
  const D = plug();
  old(state("a", T, 9));
  const set = D.setItem;
  D.setItem = (k, v) => {
    if (k == KEY.ai) throw new DOMException("voll", "QuotaExceededError");
    set(k, v);
  };
  const B = win();
  assert.equal(B.game("ai"), null);
  assert.equal(B.ok, false);
  D.setItem = set;
  assert.equal(B.game("ai").S.rd, 9);
  assert.equal(B.ok, true);
});
