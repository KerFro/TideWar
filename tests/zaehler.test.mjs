// Der Zähler: Was das Spiel wann zählt (tally.js), der Workflow, der die Zahlen sichert (tools/zaehler), und die Auswertung
// (stats.html). Nichts davon geht ins Netz: GitHub ist nachgestellt, siehe lib/github.mjs und lib/online.mjs.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../tools/zaehler/zaehler.mjs";
import { extend, parse, total } from "../tools/zaehler/verlauf.mjs";
import { chromePath, ROOT, sleep } from "./lib/chrome.mjs";
import { core, rng } from "./lib/core.mjs";
import { GitHub, season } from "./lib/github.mjs";
import { HOME, online } from "./lib/online.mjs";
import { player } from "./lib/player.mjs";
import { split } from "./lib/split.mjs";

const read = (f) => readFileSync(join(ROOT, f), "utf8"),
  SRC = read("tidewar/js/tally.js"),
  Tally = new Function(SRC + "\nreturn Tally")(),
  NAMES = Object.keys(Tally.LIST),
  skip = chromePath() ? false : "kein Chrome oder Edge gefunden (CHROME_PATH setzen)";

describe("Liste der Kennzahlen", () => {
  test("Namen taugen als Dateinamen, Beschriftungen gehören zusammen", () => {
    assert.ok(NAMES.length <= 60, NAMES.length + " Dateien");
    const group = {};
    for (const n of NAMES) {
      assert.match(n, /^[a-z]+(-[a-z0-9]+)?$/);
      const [k, rest] = n.split("-"),
        [title, item] = Tally.LIST[n].split(": ");
      assert.equal(!!item, !!rest, `${n}: Doppelpunkt genau dann, wenn der Name einen Strich hat`);
      if (rest) assert.equal((group[k] ||= title), title, `${n}: gleicher Anfang, gleiche Überschrift`);
    }
    assert.equal(new Set(Object.values(Tally.LIST)).size, NAMES.length, "keine Beschriftung doppelt");
    // Doppelte Schlüssel fallen in einem Objekt nicht auf
    for (const n of NAMES) assert.equal(SRC.match(new RegExp(`^ {6}"?${n}"?:`, "gm")).length, 1, n);
  });

  test("Alles, was es im Spiel gibt, hat seine Zeile", () => {
    const { Campaign, BIOME } = core(),
      has = (l) => assert.deepEqual(l.filter((n) => !Tally.LIST[n]), []),
      all = (k) => NAMES.filter((n) => n.startsWith(k + "-")).map((n) => n.slice(k.length + 1));
    for (const k of ["anlauf", "geschafft"]) assert.deepEqual(all(k), Campaign.list.map((m) => m.id), "Missionen in ihrer Reihenfolge");
    for (const m of Campaign.list) assert.equal(Tally.LIST["anlauf-" + m.id].split(": ")[1], m.n);
    assert.deepEqual(all("land").sort(), Object.keys(BIOME).sort());
    has([1, 2, 3, 4].map((n) => "stufe-" + n));
    const levels = read("tidewar/js/save.js").match(/gfx: \[(.*?)\]/)[1].match(/\w+/g);
    has(levels.filter((k) => k != "auto").map((k) => "bild-" + k));
  });
});

// ---------- tally.js allein ----------
/** tally.js in einer nachgestellten Seite. sent: Abrufe, live: lauscht oder tickt etwas? */
function desk(o = {}) {
  const sent = [],
    ears = {},
    clocks = [],
    games = {};
  let ms = 5000;
  const D = {
    location: { protocol: "https:", hostname: "kerfro.github.io", ...o.location },
    navigator: { onLine: true, doNotTrack: null, webdriver: false, ...o.navigator },
    window: { frames_: 0, ...o.window },
    document: { hidden: false },
    screen: { width: 1920, height: 1080, ...o.screen },
    matchMedia: () => ({ matches: !!o.touch }),
    requestAnimationFrame: (f) => f(),
    addEventListener: (k, f) => (ears[k] = f),
    setInterval: (f) => clocks.push(f),
    performance: { now: () => ms },
    fetch: (url, opt) => (sent.push({ url, opt }), o.fetch ? o.fetch() : Promise.resolve()),
    Math: Object.assign(Object.create(Math), { random: () => o.dice ?? Math.random() }),
    Save: { store: () => !o.shut, get: (k) => k != "count" || o.count !== false, game: (k) => games[k] || null, prof: { counted: o.new ? 0 : 1, camp: { done: {} } }, ...o.save },
    Game: { me: 1, lvl: 2, S: { biome: "tropic" }, phase: "plan", pause: false, on: (n, f) => n.split(" ").forEach((k) => (ears[k] ||= []).push(f)) },
    Menu: { page: "" },
    UI: { modal: null },
    View: { kind: "3d" },
    GL: { level: "high" },
    self: 1,
    top: o.framed ? 2 : 1,
  };
  const T = new Function(...Object.keys(D), SRC + "\nreturn Tally")(...Object.values(D)),
    names = () => sent.splice(0).map((s) => s.url.match(/zaehler\/([^?]+)/)[1]),
    emit = (n, ...a) => ears[n].forEach((f) => f(...a));
  return {
    ...D,
    T,
    sent,
    games,
    names,
    emit,
    live: () => clocks.length + Object.keys(ears).length,
    start: (g = {}) => (Object.assign(D.Game, { me: g.me || 1, lvl: g.lvl || 2 }), emit("start", g)),
    over: (who) => emit("over", { over: who }),
    /** Lässt s Sekunden vergehen, mit fps Bildern je Sekunde; busy: der Spieler rührt sich dabei. */
    pass(s, { fps = 60, busy = true } = {}) {
      for (let i = 0; i < s; i++) {
        ms += 1000;
        D.window.frames_ += fps;
        if (busy) ears.pointermove();
        clocks.forEach((f) => f());
      }
    },
  };
}

describe("Was hinausgeht", () => {
  test("Ein Strich: richtige Datei, jedes Mal eine andere Adresse, nichts über den Spieler", () => {
    const d = desk();
    for (let i = 0; i < 200; i++) d.T.hit("start");
    assert.equal(new Set(d.sent.map((s) => s.url)).size, 200);
    for (const s of d.sent) assert.match(s.url, /^https:\/\/github\.com\/KerFro\/TideWar\/releases\/download\/zaehler\/start\?[a-z0-9]{10,16}$/);
    assert.deepEqual(d.sent[0].opt, { mode: "no-cors", cache: "no-store", credentials: "omit", keepalive: true, referrerPolicy: "no-referrer" });
    d.names();
    for (const n of ["", "quatsch", "toString", "constructor", "__proto__", undefined]) d.T.hit(n);
    assert.deepEqual(d.names(), [], "nur, was in der Liste steht");
  });

  test("Nur auf der echten Seite und nur, wenn niemand etwas dagegen hat", () => {
    const no = {
      "als Datei": { location: { protocol: "file:", hostname: "" } },
      "eigener Rechner": { location: { protocol: "http:", hostname: "localhost" } },
      "eigener Rechner mit https": { location: { hostname: "localhost" } },
      "eigener Rechner mit Nummer": { location: { protocol: "http:", hostname: "127.0.0.1" } },
      "ohne https": { location: { protocol: "http:" } },
      "Kopie bei jemand anderem": { location: { hostname: "example.github.io" } },
      "ähnlicher Name": { location: { hostname: "kerfro.github.io.example.org" } },
      "in eine andere Seite eingebettet": { framed: true },
      "von einem Programm gesteuert": { navigator: { webdriver: true } },
    };
    const mute = {
      "Do Not Track": { navigator: { doNotTrack: "1" } },
      "Do Not Track in Safari": { window: { doNotTrack: "1" } },
      "Global Privacy Control": { navigator: { globalPrivacyControl: true } },
      "Schalter aus": { count: false },
      "ohne Netz": { navigator: { onLine: false } },
    };
    for (const [why, o] of Object.entries({ ...no, ...mute })) {
      const d = desk({ ...o, new: true });
      d.T.init();
      if (why in no) assert.equal(d.live(), 0, why + ": hört auch nicht zu");
      NAMES.forEach((n) => d.T.hit(n));
      assert.deepEqual(d.sent, [], why);
      assert.equal(d.Save.prof.counted, 0, why + ": Was nicht gezählt ist, gilt auch nicht als gezählt");
    }
    for (const o of [{}, { navigator: { doNotTrack: "0" } }, { navigator: { doNotTrack: "unspecified" } }, { navigator: { globalPrivacyControl: false } }]) {
      const d = desk(o);
      d.T.init();
      assert.equal(d.sent.length, 2, JSON.stringify(o));
    }
  });

  test("Fehler beim Abruf stören niemanden", async () => {
    const boom = () => {
      throw new TypeError("fetch gibt es hier nicht");
    };
    for (const fetch of [boom, () => Promise.reject(new TypeError("Failed to fetch"))]) desk({ fetch }).T.hit("start");
    await sleep(5); // ein unbehandeltes Versprechen ließe den Test scheitern
  });

  test("Start: einmal je Aufruf, jedes Gerät einmal und nur, wenn es sich das merken kann", () => {
    const first = (o) => {
      const d = desk(o);
      d.T.init();
      return d.names();
    };
    assert.deepEqual(first(), ["start", "geraet-computer"]);
    assert.deepEqual(first({ new: true }), ["start", "neu", "geraet-computer"]);
    assert.deepEqual(first({ new: true, shut: true }), ["start", "geraet-computer"]);
    assert.deepEqual(first({ touch: true, screen: { width: 390, height: 844 } }), ["start", "geraet-handy"]);
    assert.deepEqual(first({ touch: true, screen: { width: 932, height: 430 } }), ["start", "geraet-handy"], "quer gehalten");
    assert.deepEqual(first({ touch: true, screen: { width: 1180, height: 820 } }), ["start", "geraet-tablet"]);
  });
});

describe("Partien", () => {
  const link = (code = "") => ({ net: { code } }),
    // Partie, was schon gespeichert war, wie sie endet (S.over), was gezählt wird: beim Beginn und am Ende
    CASES = [
      ["Gefecht gewonnen", { mode: "ai", lvl: 3 }, "", 1, "partie-ai land-tropic stufe-3", "ai-sieg"],
      ["Gefecht verloren", { mode: "ai", lvl: 1 }, "", 2, "partie-ai land-tropic stufe-1", "ai-niederlage"],
      ["Gefecht unentschieden", { mode: "ai", lvl: 4 }, "", 3, "partie-ai land-tropic stufe-4", "ai-remis"],
      ["Gefecht auf der anderen Seite", { mode: "ai", me: 2 }, "", 2, "partie-ai land-tropic stufe-2", "ai-sieg"],
      ["Gefecht statt eines angefangenen", { mode: "ai" }, "ai", 1, "ai-abbruch partie-ai land-tropic stufe-2", "ai-sieg"],
      ["Gefecht, während eine Mission wartet", { mode: "ai" }, "camp", 1, "partie-ai land-tropic stufe-2", "ai-sieg"],
      ["Gefecht fortgesetzt", { mode: "ai", resumed: 1 }, "ai", 1, "", "ai-sieg"],
      ["Mission zum ersten Mal geschafft", { mode: "camp", mis: "landing" }, "", 1, "partie-camp anlauf-landing stufe-2", "camp-sieg geschafft-landing"],
      ["Mission verloren", { mode: "camp", mis: "slack" }, "", 2, "partie-camp anlauf-slack stufe-2", "camp-niederlage"],
      ["Mission ohne Sieger", { mode: "camp", mis: "slack" }, "", 3, "partie-camp anlauf-slack stufe-2", "camp-niederlage"],
      ["Mission noch einmal", { mode: "camp", mis: "light" }, "", 1, "partie-camp stufe-2", "camp-sieg"],
      ["Mission von vorn", { mode: "camp", mis: "below" }, "camp", 1, "camp-abbruch partie-camp anlauf-below stufe-2", "camp-sieg geschafft-below"],
      ["Mission fortgesetzt", { mode: "camp", mis: "below", resumed: 1 }, "camp", 1, "", "camp-sieg geschafft-below"],
      ["Zu zweit", { mode: "hot" }, "", 2, "partie-hot land-tropic", "hot-ende"],
      ["Zu zweit statt einer angefangenen", { mode: "hot" }, "hot", 3, "hot-abbruch partie-hot land-tropic", "hot-ende"],
      ["Fernpartie beim Gast", { mode: "net", link: link() }, "", 1, "partie-net land-tropic", "net-ende"],
      ["Fernpartie beim Gast fortgesetzt", { mode: "net", link: link(), resumed: 1 }, "", 1, "", "net-ende"],
      ["Fernpartie beim Gastgeber", { mode: "net", link: link("TW3"), resumed: 1, fresh: 1 }, "", 1, "", ""],
      ["Vorführung hinter dem Titelbild", { mode: "demo" }, "ai", 1, "", ""],
      ["Wiederholung", { mode: "replay", mis: "landing" }, "camp", 1, "", ""],
    ];
  for (const [what, g, kept, who, before, after] of CASES)
    test(what, () => {
      const d = desk({ save: { prof: { camp: { done: { light: { medals: [] } } } } } });
      d.T.init();
      d.names();
      if (kept) d.games[kept] = {};
      d.start(g);
      assert.equal(d.names().join(" "), before, "Beginn");
      d.over(who);
      assert.equal(d.names().join(" "), after, "Ende");
      d.over(who);
      assert.equal(d.names().join(" "), "", "das Ende zählt nur einmal");
    });

  test("Alle Kennzahlen kommen vor, und keine Partie zählt etwas, das es nicht gibt", () => {
    const got = new Set(CASES.flatMap((c) => (c[4] + " " + c[5]).split(" ")).filter(Boolean));
    for (const n of got) assert.ok(Tally.LIST[n], n);
    const kinds = NAMES.filter((n) => /^(partie|camp|ai|hot|net)-/.test(n));
    assert.deepEqual(kinds.filter((n) => !got.has(n)), []);
  });
});

describe("Spielzeit", () => {
  const play = (o) => {
    const d = desk(o);
    d.T.init();
    d.start({ mode: "ai" });
    d.pass(1); // die erste Sekunde ist nur der Anfang der Messung
    d.names();
    return d;
  };

  test("Zehn Minuten sind ein Strich, kurze Sitzungen zählen anteilig", () => {
    for (const dice of [0, 0.3, 0.999]) {
      const d = play({ dice });
      d.pass(3600);
      assert.equal(d.names().filter((n) => n == "zeit").length, 6, "eine Stunde, Anfang bei " + dice);
    }
    let n = 0;
    for (let i = 0; i < 100; i++) {
      const d = play({ dice: (i + 0.5) / 100 });
      d.pass(180);
      n += d.names().filter((k) => k == "zeit").length;
    }
    assert.equal(n, 30, "100 Sitzungen von drei Minuten sind 300 Minuten");
  });

  test("Ohne Spieler steht die Uhr", () => {
    const quiet = {
      "Fenster verdeckt": (d) => (d.document.hidden = true),
      "Menü offen": (d) => (d.Menu.page = "pause"),
      "angehalten": (d) => (d.Game.pause = true),
      "Partie vorbei": (d) => d.over(1),
      "Vorführung läuft": (d) => d.start({ mode: "demo" }),
    };
    for (const [why, f] of Object.entries(quiet)) {
      const d = play({ dice: 0 });
      f(d);
      d.names();
      d.pass(1500);
      assert.deepEqual(d.names(), [], why);
    }
    const d = play({ dice: 0 });
    d.pass(3000, { busy: false });
    assert.deepEqual(d.names(), [], "drei Minuten nach der letzten Regung ist Schluss");
    d.pass(500);
    assert.deepEqual(d.names(), ["zeit"], "und dann geht es weiter, wo es aufgehört hat");
  });

  test("Darstellung und Bildrate: einmal, nach zwei Minuten, gemessen beim Ablauf der Runden", () => {
    const run = (fps, f = () => {}) => {
      const d = play({ dice: 0 });
      f(d);
      d.pass(110, { fps: 30 }); // Planen: Da darf das Spiel sich Bilder sparen
      d.Game.phase = "play";
      d.pass(5, { fps });
      assert.deepEqual(d.names(), [], "noch zu früh");
      d.pass(10, { fps });
      const l = d.names();
      d.pass(300, { fps });
      assert.deepEqual(d.names(), [], "nur einmal");
      return l.join(" ");
    };
    assert.equal(run(60), "bild-high takt-gut");
    assert.equal(run(144), "bild-high takt-gut");
    assert.equal(run(50), "bild-high takt-gut");
    assert.equal(run(30, (d) => (d.GL.level = "low")), "bild-low takt-mittel");
    assert.equal(run(12, (d) => (d.View.kind = "2d")), "bild-2d takt-lahm");
    assert.equal(run(60, (d) => (d.GL.level = "ultra")), "bild-ultra takt-gut");
    // Ein verdecktes Fenster zeichnet nicht; das ist kein langsames Gerät
    const d = play({ dice: 0 });
    d.pass(115);
    d.Game.phase = "play";
    for (let i = 0; i < 6; i++) {
      d.document.hidden = true;
      d.pass(20, { fps: 0 });
      d.document.hidden = false;
      d.pass(3);
    }
    assert.equal(d.names().join(" "), "bild-high takt-gut");
  });
});

// ---------- Im echten Spiel ----------
const GIF = Buffer.from("R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", "base64");

describe("Im echten Spiel unter der echten Adresse", { skip }, () => {
  /** Browser, dessen Striche in hits landen. got(liste): genau diese sind seit dem letzten Mal gekommen, in dieser Reihenfolge. */
  async function table(o, f) {
    const hits = [],
      b = await online({ w: 1000, h: 700, ...o }, (url) => {
        const n = url.href.match(/^https:\/\/github\.com\/KerFro\/TideWar\/releases\/download\/zaehler\/([a-z0-9-]+)\?/);
        hits.push(n ? n[1] : url.href);
        return { head: { "content-type": "image/gif" }, body: GIF };
      }),
      P = player(b.page, HOME + "index.html");
    P.hits = hits;
    P.got = async (l, what = l) => {
      for (let i = 0; i < 60 && hits.join(" ").length < l.length; i++) await sleep(50);
      await sleep(120); // und danach kommt nichts mehr
      assert.equal(hits.splice(0).join(" "), l, what);
    };
    /** Entscheidet die laufende Partie sofort und wartet auf die Auswertung. */
    P.finish = async (who) => {
      await P.until(`(UI.modal && UI.advance(), Game.phase == "plan" && !UI.modal)`);
      await P.eval(`Game.S.over = ${who}; Game.S.why = "hq"; Game.end(); 0`);
      await P.until(`(Game.phase == "play" && Game.skip(2), UI.modal && UI.advance(), Menu.page == "result")`);
    };
    try {
      await f(P);
      assert.deepEqual(b.page.errors, [], "Konsole");
    } finally {
      await b.close();
    }
  }

  test("Starten, spielen, aufgeben, fortsetzen, gewinnen, verlieren", { timeout: 120000 }, () =>
    table({}, async (P) => {
      await P.open("gfx=low");
      await P.got("start neu geraet-computer", "erster Start");
      await P.open("gfx=low");
      await P.got("start geraet-computer", "zweiter Start");
      // Wer schon vor dem Zähler gespielt hat, bringt ein Profil ohne Strich mit und zählt beim nächsten Start als Gerät
      await P.eval(`(() => { const p = JSON.parse(localStorage["tidewar-prof"]); delete p.counted; localStorage["tidewar-prof"] = JSON.stringify(p); return 0 })()`);
      await P.open("gfx=low");
      await P.got("start neu geraet-computer", "Profil aus der Zeit vor dem Zähler");
      await P.eval("App.wipe(); 0");
      await P.open("gfx=low");
      await P.got("start geraet-computer", "nach dem Löschen des Fortschritts");

      await P.eval(`App.play({ mode: "ai", map: "k1", lvl: 3 }); 0`);
      await P.got("partie-ai land-temperate stufe-3");
      await P.plan();
      await P.round();
      await P.eval("App.leave(); 0");
      await P.until("Menu.page == 'title'");
      await P.eval(`App.resume("ai"); 0`);
      await P.plan();
      await P.got("", "verlassen und fortsetzen");
      await P.eval("App.restart(); 0");
      await P.got("ai-abbruch partie-ai land-temperate stufe-3", "von vorn");
      await P.finish(1);
      await P.got("ai-sieg");
      await P.eval("App.replay(); 0");
      await sleep(300);
      await P.got("", "Wiederholung ansehen");

      await P.eval(`App.mission("light"); 0`);
      await P.got("partie-camp anlauf-light stufe-2");
      await P.finish(2);
      await P.got("camp-niederlage");
      await P.eval("App.restart(); 0");
      await P.finish(1);
      await P.got("partie-camp anlauf-light stufe-2 camp-sieg geschafft-light", "zweiter Anlauf");
      await P.eval("App.restart(); 0");
      await P.finish(1);
      await P.got("partie-camp stufe-2 camp-sieg", "noch einmal, nur für Orden");

      await P.eval(`App.play({ mode: "hot", map: "k1" }); 0`);
      await P.got("partie-hot land-temperate");
      // In den beiden Hälften steckt je ein ganzes Spiel, das die Partie auch beginnt und beendet. Gezählt wird nur am Tisch
      const D = split(P);
      await D.sit();
      await P.got("", "Die Hälften zählen nicht mit");
      await D.round();
      await D.finish(2);
      await P.got("hot-ende");
      // Fernpartie: Beim Gastgeber liegt sie erst als Spielstand da, der Gast beginnt sie; gezählt wird sie einmal
      const code = await P.eval(`(async () => { await Net.host({ map: "k1", me: 1, name: "x", opt: {} }, "letter"); App.resume(App.stash({ ...Net.last.setup })); return Net.last.code })()`);
      await P.plan();
      await P.got("", "Gastgeber");
      await P.eval(`(async () => App.play(await Net.join(${JSON.stringify(code)})))()`);
      await P.got("partie-net land-temperate", "Gast");
    }),
  );

  test("Vorspann, Spielzeit, Schalter, Handy und eine Kopie der Seite", { timeout: 120000 }, () =>
    table({ copies: ["https://example.github.io"] }, async (P) => {
      // Die Uhr des Zählers lässt sich vorstellen, statt zehn Minuten zu warten
      await P.page.before(`(() => {
        const now = performance.now.bind(performance), every = window.setInterval;
        window.ahead_ = 0;
        performance.now = () => now() + ahead_;
        window.setInterval = (f, ms, ...a) => (String(f).includes("TICK") && (window.clock_ = f), every(f, ms, ...a));
      })()`);
      await P.open("gfx=low", { film: true });
      await P.got("start neu geraet-computer");
      await P.click("[data-k=campaign]");
      await P.until("Film.active && Film.t > 0", 8000);
      await sleep(800); // so lange nimmt er keinen Druck an
      await P.page.key("Escape");
      await P.until("!Film.active");
      await P.got("film-weg");
      await P.eval("App.film(); 0");
      await P.until("Film.active && Film.t > 0", 8000);
      await P.eval("(async () => { await Film.go(Film.len - 1); Score.stop(0) })()");
      await P.until("!Film.active");
      await P.got("film-ganz");

      await P.eval(`App.play({ mode: "ai", map: "k1", lvl: 1 }); 0`);
      await P.plan();
      await P.got("partie-ai land-temperate stufe-1");
      const pass = (s) =>
        P.eval(`(() => {
          const was = Game.phase;
          Game.phase = "play";
          clock_();
          for (let i = 0; i < ${s}; i++) ahead_ += 1000, frames_ += 60, dispatchEvent(new PointerEvent("pointermove")), clock_();
          Game.phase = was;
        })()`);
      await pass(1200);
      assert.deepEqual(P.hits.splice(0).sort(), ["bild-low", "takt-gut", "zeit", "zeit"], "20 Minuten Spiel");
      await P.eval("Menu.open('pause'); 0");
      await pass(1200);
      await P.got("", "Pause");

      await P.eval("App.leave(); Menu.open('settings'); 0");
      await P.click("[data-do=flip][data-v=count]");
      assert.equal(await P.eval("Save.get('count')"), false);
      await P.eval(`App.play({ mode: "ai", map: "k1" }); 0`);
      await P.plan();
      await P.open("gfx=low", { keep: true });
      await P.got("", "Schalter aus, auch nach dem Neuladen");
      await P.eval("Save.set('count', true); Menu.open('credits'); 0");
      assert.equal(await P.eval("document.querySelector('.m-credits a').href"), HOME + "stats.html");

      await P.page.resize(390, 844, 2, true);
      await P.open("gfx=low");
      await P.got("start geraet-handy");
      await P.page.goto("https://example.github.io/TideWar/tidewar/index.html?mute&gfx=low");
      await P.until("window.frames_ > 3");
      await P.eval(`App.play({ mode: "ai", map: "k1" }); 0`);
      await P.plan();
      await P.got("", "Kopie unter fremder Adresse");
    }),
  );

  test("Ein misslungener Start zählt als Fehler", { timeout: 60000 }, () =>
    table({}, async (P) => {
      await P.page.before("HTMLCanvasElement.prototype.getContext = () => null");
      await P.page.goto(HOME);
      await P.until(`!!document.querySelector("#boot.bad")`);
      await P.got("fehler");
      P.page.errors.length = 0; // die Meldung darüber gehört dazu
    }),
  );
});

// ---------- Workflow ----------
const HOUR = 36e5,
  DAY = 24 * HOUR,
  NOON = Date.parse("2027-01-10T12:00Z");

describe("Verlauf", () => {
  const at = (h) => NOON + h * HOUR,
    /** Stände als Dateien, alle vor dem Verlauf angelegt; { a: [5, 3] } ist eine, die um drei Uhr neu angelegt wurde */
    files = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? { n: v[0], born: at(v[1]) } : { n: v, born: NOON - DAY }])),
    write = (...l) => l.reduce((t, [h, o, names = Object.keys(o)]) => extend(t, at(h), files(o), names), "");

  test("Zeilen kommen hinzu, Spalten auch, nichts Altes ändert sich", () => {
    const t = write([0, { a: 0, b: 0 }], [30, { a: 5, b: 1 }], [60, { a: 9, b: 1, c: 2 }]);
    assert.equal(t, "stand,a,b,c\n2027-01-10T12:00Z,0,0\n2027-01-11T18:00Z,5,1\n2027-01-13T00:00Z,9,1,2\n");
    assert.deepEqual(total(t), { a: 9, b: 1, c: 2 });
    // Fällt eine Kennzahl aus der Liste, bleibt ihre Spalte, solange es die Datei gibt; sonst bleibt das Feld leer
    const u = extend(t, at(90), files({ a: 10, b: 3 }), ["a"]);
    assert.equal(u.split("\n").at(-2), "2027-01-14T06:00Z,10,3,");
    assert.deepEqual(total(u), { a: 10, b: 3, c: 2 });
  });

  test("Eine Zeile am Tag genügt, und ohne Neues kommt höchstens einmal am Tag eine", () => {
    const t = write([0, { a: 0 }], [24, { a: 5 }]);
    assert.equal(extend(t, at(30), files({ a: 5 }), ["a"]), t, "nichts Neues");
    assert.equal(parse(extend(t, at(45), files({ a: 5 }), ["a"])).rows.length, 3, "am nächsten Tag doch, sonst fehlte der Tag");
    const u = extend(extend(t, at(30), files({ a: 6 }), ["a"]), at(48), files({ a: 9 }), ["a"]);
    assert.deepEqual(parse(u).rows.map((r) => (r.t - NOON) / HOUR), [0, 24, 48], "die Zeile vom Nachmittag ist der vom Abend gewichen");
    assert.deepEqual(total(u), { a: 9 });
  });

  test("Neu angelegt heißt von null: Die Summe geht darüber hinweg", () => {
    const t = write([0, { a: 0 }], [24, { a: 100 }], [48, { a: [4, 40] }], [72, { a: [9, 40] }]);
    assert.deepEqual(parse(t).rows.map((r) => r.v.a), [0, 100, 4, 9]);
    assert.deepEqual(total(t), { a: 109 });
    // Kurz hintereinander: Die Zeile mit dem Neuanfang darf nicht verdrängt werden
    const u = write([0, { a: 0 }], [1, { a: 3 }], [2, { a: [0, 1.5] }], [3, { a: [7, 1.5] }]);
    assert.deepEqual(total(u), { a: 10 });
  });

  test("Ein veralteter Stand ist kein Neuanfang", () => {
    const t = write([0, { a: 0 }], [24, { a: 1000 }], [48, { a: 998 }], [72, { a: 1003 }]);
    assert.deepEqual(parse(t).rows.map((r) => r.v.a), [0, 1000, 1000, 1003]);
    assert.deepEqual(total(t), { a: 1003 });
  });

  test("Beschädigtes: Unlesbare Zeilen bleiben stehen und stören nicht, ein fremder Kopf wird nicht überschrieben", () => {
    const t = "stand,a\n2027-01-08T12:00Z,4\n<<<<<<< HEAD\n2027-01-09T12:00Z,\n";
    assert.deepEqual(total(t), { a: 4 });
    const u = extend(t, NOON, files({ a: 6 }), ["a"]);
    assert.ok(u.startsWith(t));
    assert.deepEqual(total(u), { a: 6 });
    assert.throws(() => extend("<html>\n", NOON, files({ a: 6 }), ["a"]), /stand/);
    assert.deepEqual(total(""), {});
  });
});

test("Die Workflow-Datei: nur im Original, mit den nötigen Rechten, nie zweimal zugleich", () => {
  const Y = read(".github/workflows/zaehler.yml").replace(/\r/g, ""),
    has = (l) => assert.ok(Y.includes("\n" + l), "fehlt: " + l);
  assert.doesNotMatch(Y, /\t/, "YAML verträgt keine Tabulatoren");
  has(`    if: github.repository == '${Tally.REPO}'`);
  for (const l of ["  push:\n    branches: [main]", "  schedule:\n    - cron: ", "  workflow_dispatch:", "  contents: write", "  actions: write", "  group: zaehler", "  cancel-in-progress: false"]) has(l);
  assert.match(Y, /cron: "[1-59]?[1379] \d+ \* \* \*"/, "täglich, nicht zur vollen Stunde: Da stehen alle Schlange");
  const script = Y.match(/run: node (\S+)/)[1];
  assert.ok(existsSync(join(ROOT, script)), script);
  assert.match(read(script), /actions\/workflows\/zaehler\.yml\/enable/, "das Skript weckt genau diese Datei");
  assert.match(Y, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
});

describe("Workflow gegen den Nachbau von GitHub", () => {
  /** Ein nachgestelltes GitHub, dessen Uhr der Test stellt. go(): ein Lauf des Workflows. */
  async function lab(f) {
    const hub = new GitHub(),
      { url, close } = await hub.listen(),
      main = hub.heads.main;
    let now = NOON;
    hub.now = () => now;
    const L = {
      hub,
      url,
      pass: (h) => (now += h * HOUR),
      go: () => (hub.log.splice(0), run({ api: url, repo: hub.repo, token: hub.token, now: hub.now, nap: async () => {} })),
      wrote: () => hub.log.filter(([m, p]) => m != "GET" && !p.endsWith("/enable")).map(([m, p]) => m + " " + p.replace(/\d+/, "N").replace(/^.*(upload).*$/, "$1")),
      csv: () => hub.text("stats", "verlauf.csv"),
      sum: () => total(hub.text("stats", "verlauf.csv") || ""),
    };
    try {
      await f(L);
      assert.equal(hub.wrong, undefined);
      assert.equal(hub.heads.main, main, "main bleibt, wie es ist");
      assert.equal(hub.releases.filter((r) => r.tag_name == "zaehler").length, 1, "genau ein Release");
      assert.deepEqual(Object.keys(hub.counts()).filter((n) => NAMES.includes(n)).sort(), [...NAMES].sort(), "jede Datei genau einmal");
    } finally {
      close();
    }
  }

  test("Erster Lauf legt alles an, der zweite ändert nichts", () =>
    lab(async ({ hub, go, pass, wrote, csv }) => {
      hub.workflow = "disabled_inactivity";
      const r = await go();
      assert.deepEqual([r.fresh, r.made.length, r.wrote, r.warn, r.fail], [true, NAMES.length, true, "", ""]);
      const rel = hub.release();
      assert.deepEqual([rel.prerelease, rel.draft, rel.make_latest], [true, false, "false"]);
      assert.match(rel.name + rel.body, /nicht löschen/);
      assert.equal(rel.target_commitish, undefined);
      assert.ok(rel.assets.every((a) => a.content_type == "image/gif" && a.size == GIF.length));
      const h = hub.history("stats");
      assert.deepEqual([h.length, h[0].parent], [1, null], "ein Zweig ohne Vorgeschichte");
      assert.deepEqual(Object.keys(hub.files("stats")), ["README.md", "verlauf.csv"]);
      assert.equal(csv(), `stand,${NAMES.join(",")}\n2027-01-10T12:00Z,${NAMES.map(() => 0).join(",")}\n`);
      assert.equal(hub.workflow, "active");

      const ids = rel.assets.map((a) => a.id);
      pass(3);
      const q = await go();
      assert.deepEqual([q.fresh, q.made, q.wrote, wrote()], [false, [], false, []]);
      assert.ok(hub.log.length <= 5, hub.log.length + " Anfragen");
      hub.get("start", 7);
      pass(9);
      assert.equal((await go()).wrote, true);
      assert.deepEqual(wrote(), ["PUT contents/verlauf.csv"], "nur der Verlauf");
      assert.deepEqual(hub.release().assets.map((a) => a.id), ids, "keine Datei ist ersetzt worden");
      assert.deepEqual(hub.history("stats")[0].message, "Stand vom 2027-01-11 00:00");
    }));

  test("Datei oder Release verschwunden: wieder da, und nichts von der Summe fehlt", () =>
    lab(async ({ hub, go, pass, sum }) => {
      await go();
      hub.get("start", 50);
      hub.get("ai-sieg", 8);
      pass(24);
      await go();
      hub.release().assets = hub.release().assets.filter((a) => a.name != "start");
      pass(24);
      assert.deepEqual((await go()).made, ["start"]);
      hub.get("start", 60);
      hub.get("ai-sieg", 1);
      pass(24);
      await go();
      assert.deepEqual([sum().start, sum()["ai-sieg"]], [110, 9]);
      hub.releases = [];
      pass(24);
      assert.equal((await go()).fresh, true);
      hub.get("start", 5);
      pass(24);
      await go();
      assert.deepEqual([sum().start, sum()["ai-sieg"]], [115, 9]);
    }));

  test("Vorgefundenes: Entwurf von Hand, halbe Datei, fremde Dateien, viele andere Releases", () =>
    lab(async ({ hub, go, sum }) => {
      const asset = (name, o = {}) => ({ id: ++hub.ids, name, state: "uploaded", download_count: 0, created_at: "2027-01-01T00:00:00Z", ...o });
      hub.releases = [
        ...Array.from({ length: 130 }, (_, i) => ({ id: ++hub.ids, tag_name: "v" + i, draft: false, assets: [] })),
        { id: ++hub.ids, tag_name: "zaehler", draft: true, assets: [...Array.from({ length: 120 }, (_, i) => asset("anderes" + i)), asset("start", { download_count: 12 }), asset("neu", { state: "starter" })] },
      ];
      const r = await go();
      assert.equal(r.fresh, false);
      assert.deepEqual(r.made, NAMES.filter((n) => n != "start"));
      assert.equal(hub.release().prerelease, true);
      assert.equal(hub.asset("start").download_count, 12);
      assert.deepEqual([sum().start, "anderes1" in sum()], [12, false]);
    }));

  test("Dazwischengefunkt: Ein anderer Lauf schreibt im selben Augenblick", () =>
    lab(async ({ hub, go, pass, sum, csv }) => {
      await go();
      hub.get("start", 5);
      pass(30);
      let once = 0;
      hub.mishap = (n, art, path) => {
        if (art == "PUT" && path == "contents/verlauf.csv" && !once++) {
          const t = extend(csv(), hub.now() - 6e4, { start: { n: 4, born: NOON } }, NAMES);
          hub.heads.stats = hub.commit(hub.heads.stats, "der andere", { ...hub.files("stats"), "verlauf.csv": hub.blob(Buffer.from(t)) });
        }
        return null;
      };
      assert.equal((await go()).wrote, true);
      assert.deepEqual(hub.log.filter(([m]) => m == "PUT").map((l) => l[2]), [409, 200, 204]);
      assert.equal(sum().start, 5);
      assert.deepEqual(hub.history("stats").map((c) => c.message), ["Stand vom 2027-01-11 18:00", "der andere", "Stand vom 2027-01-10 12:00"]);
    }));

  test("Ein Verlauf von mehr als einem Megabyte wird weitergeführt", () =>
    lab(async ({ hub, go, pass, sum, csv }) => {
      await go();
      const rows = Array.from({ length: 9000 }, (_, i) => `${new Date(NOON - (9000 - i) * DAY).toISOString().slice(0, 16)}Z,${NAMES.map(() => i).join(",")}`);
      hub.heads.stats = hub.commit(hub.heads.stats, "x", { ...hub.files("stats"), "verlauf.csv": hub.blob(Buffer.from(`stand,${NAMES.join(",")}\n${rows.join("\n")}\n`)) });
      const size = csv().length;
      assert.ok(size > 1.1e6);
      hub.get("start", 3);
      pass(5);
      await go();
      assert.ok(csv().length > size);
      assert.equal(sum().start, 8999 + 3);
    }));

  test("Störung bei jeder einzelnen Anfrage: Der Lauf hilft sich selbst", { timeout: 60000 }, async () => {
    // Der erste Lauf hat die meisten Schritte. Für jede seiner Anfragen: Leitung weg, Fehler davor, Fehler danach
    let steps = 0;
    await lab(async ({ hub, go }) => (await go(), (steps = hub.log.length)));
    assert.ok(steps > NAMES.length);
    for (const bad of ["tot", "davor", "danach"])
      for (let k = 1; k <= steps; k++)
        await lab(async ({ hub, go, pass, sum }) => {
          hub.mishap = (n) => (n == k ? bad : null);
          const r = await go();
          assert.deepEqual([r.warn, r.fail], ["", ""], `${bad} bei ${k}`);
          assert.equal(hub.get("start", 3), true);
          pass(24);
          await go();
          assert.equal(sum().start, 3, `${bad} bei ${k}`);
          assert.equal(hub.history("stats").length, 2);
        });
  });

  test("GitHub fällt mittendrin ganz aus: Der nächste Lauf macht dort weiter", { timeout: 60000 }, async () => {
    let steps = 0;
    await lab(async ({ hub, go }) => (await go(), (steps = hub.log.length)));
    for (let k = 1; k < steps; k += 4)
      await lab(async ({ hub, go, pass, sum }) => {
        hub.mishap = (n) => (n >= k ? "davor" : null);
        await assert.rejects(go(), /500/);
        hub.mishap = () => null;
        const early = hub.get("start", 2) ? 2 : 0,
          ids = (hub.release()?.assets || []).map((a) => a.id);
        pass(1);
        await go();
        assert.deepEqual((hub.release()?.assets || []).slice(0, ids.length).map((a) => a.id), ids, "Vorhandenes bleibt");
        hub.get("start", 3);
        pass(24);
        await go();
        assert.equal(sum().start, early + 3);
      });
  });

  test("Ein Vierteljahr mit Spielern, Veröffentlichungen, Pannen und veralteten Antworten", { timeout: 60000 }, () =>
    lab(async ({ hub, go, pass, sum }) => {
      const r = rng(7),
        real = {}, // alles, was je geladen wurde
        read = {}; // Abrufe seit dem letzten gelungenen Lauf; verschwindet die Datei, sind sie verloren
      let lag = false;
      const api = hub.api.bind(hub);
      hub.api = (m, u, h, b) => {
        const a = api(m, u, h, b);
        if (!lag || !/\/assets$/.test(u.pathname) || m != "GET") return a;
        return { ...a, json: a.json.map((x) => ({ ...x, download_count: Math.max(0, x.download_count - 1 - Math.floor(r() * 2)) })) };
      };
      await go();
      let gone = 0;
      for (let d = 0; d < 90; d++) {
        for (let k = 0; k < 3; k++) {
          for (const n of NAMES)
            if (r() < 0.5) {
              const m = Math.floor(r() * 9);
              hub.get(n, m);
              real[n] = (real[n] || 0) + m;
              read[n] = (read[n] || 0) + m;
            }
          pass(8);
          if (k == 2 || r() < 0.2) {
            lag = r() < 0.3;
            hub.mishap = (n) => (r() < 0.02 ? ["tot", "davor", "danach"][n % 3] : null);
            await go();
            if (!lag) for (const n in read) read[n] = 0;
          }
        }
        hub.mishap = () => null;
        // Panne: Jemand löscht eine Datei oder gleich das ganze Release. Ungesichertes davon ist weg, sonst nichts
        if (r() < 0.1) {
          lag = false;
          await go();
          for (const n in read) read[n] = 0;
          const all = r() < 0.3,
            n = NAMES[Math.floor(r() * NAMES.length)];
          if (all) hub.releases = [];
          else hub.release().assets = hub.release().assets.filter((a) => a.name != n);
          pass(1);
          await go();
          gone++;
        }
      }
      lag = false;
      pass(1);
      await go();
      assert.ok(gone > 4, gone + " Pannen");
      assert.deepEqual(sum(), { ...Object.fromEntries(NAMES.map((n) => [n, 0])), ...real });
      const rows = parse(hub.text("stats", "verlauf.csv")).rows;
      assert.ok(rows.length < 90 + 4 * gone + 5, rows.length + " Zeilen für 90 Tage");
      assert.ok(rows.every((x, i) => !i || x.t - rows[i - 1].t <= 25 * HOUR), "kein Tag fehlt");
    }));

  test("Als Programm, wie im Workflow: Ausgabe, Zusammenfassung, verständliche Fehler", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tidewar-zaehler-")),
      hub = new GitHub(),
      { url, close } = await hub.listen();
    const start = async (env, ...args) => {
      const p = spawn(process.execPath, [join(ROOT, "tools/zaehler/zaehler.mjs"), ...args], { cwd: dir, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env } });
      let s = "";
      p.stdout.on("data", (d) => (s += d));
      p.stderr.on("data", (d) => (s += d));
      return [await new Promise((ok) => p.on("close", ok)), s];
    };
    try {
      const env = { GITHUB_API_URL: url, GITHUB_REPOSITORY: "KerFro/TideWar", GITHUB_TOKEN: hub.token, GITHUB_STEP_SUMMARY: join(dir, "bericht.md") },
        [code, text] = await start(env);
      assert.equal(code, 0, text);
      assert.match(text, /Bisher 0 Starts und 0 Partien\.\nDas Release ist neu angelegt\.\nNeue Zähldateien: start, neu/);
      assert.match(readFileSync(join(dir, "bericht.md"), "utf8"), /^### Zähler\n\n- Bisher 0 Starts[^]*\(https:\/\/kerfro\.github\.io\/TideWar\/tidewar\/stats\.html\)\n$/);
      hub.get("start", 4);
      hub.get("partie-ai", 2);
      hub.get("partie-camp", 1);
      assert.match((await start(env))[1], /Bisher 4 Starts und 3 Partien\.\nAlle Zähldateien sind da\./);

      const [bad, why] = await start({ ...env, GITHUB_TOKEN: "falsch" });
      assert.equal(bad, 1);
      assert.match(why, /^::error::GET releases\?per_page=100&page=1: 401 Bad credentials\nDer Workflow darf hier nicht schreiben/);
      const [none, what] = await start({});
      assert.equal(none, 1);
      assert.match(what, /^::error::Es fehlen GITHUB_REPOSITORY und GITHUB_TOKEN/);

      // Von Hand, falls Actions abgeschaltet sind: alle Dateien in einen Ordner
      assert.equal((await start({}, "--dateien", "x"))[0], 0);
      assert.deepEqual(readdirSync(join(dir, "x")).sort(), [...NAMES].sort());
      for (const n of NAMES) assert.deepEqual(readFileSync(join(dir, "x", n)), GIF);
    } finally {
      close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ---------- Auswertung ----------
const STATS = read("tidewar/stats.html"),
  /** Der rechnende Teil der Seite, ohne die Seite. */
  Calc = new Function("HOUR", "DAY", STATS.slice(STATS.indexOf("// ---------- Rechnen"), STATS.indexOf("// ---------- Holen")) + "\nreturn { rows, course, add };")(HOUR, DAY),
  some = (o) => Object.fromEntries(Object.entries(o).filter((x) => x[1]).sort()); // ohne Nullen, zum Vergleichen

describe("Auswertung: vom Verlauf zu Tagen", () => {
  const zone = process.env.TZ;
  after(() => (zone == null ? delete process.env.TZ : (process.env.TZ = zone)));
  const days = (...l) => Calc.course(l.map(([t, a, live]) => ({ t: Date.parse(t), v: { a }, live }))).day.map((x) => x.a || 0);

  test("Dieselbe Summe wie im Workflow, und beim Verteilen auf Tage geht nichts verloren", () => {
    const r = rng(2027);
    for (process.env.TZ of ["Europe/Berlin", "America/New_York", "Pacific/Auckland", "UTC"])
      for (let i = 0; i < 100; i++) {
        const n = { a: 0, b: 0, c: 0 },
          l = ["stand,a,b,c"];
        // Nächtliche Läufe, mal später, mal tagelang keiner; ab und zu eine Datei neu angelegt, ein Feld leer, eine Zeile Unsinn
        for (let t = Date.parse("2026-10-01T23:24Z") + Math.floor(r() * 200) * DAY, k = r() * 30; k > 0; k--) {
          for (const x in n) n[x] = r() < 0.06 ? Math.floor(r() * 9) : n[x] + Math.floor(r() * r() * 40);
          l.push(new Date(t).toISOString().slice(0, 16) + "Z," + Object.values(n).map((v) => (r() < 0.05 ? "" : v)));
          if (r() < 0.03) l.push("=======");
          t += r() < 0.8 ? DAY + r() * HOUR : Math.ceil(r() * 9 * DAY);
        }
        if (l.length < 2) continue;
        const text = l.join(r() < 0.5 ? "\n" : "\r\n") + "\n",
          C = Calc.course(Calc.rows(text));
        assert.deepEqual(some(C.sum), some(total(text)), text);
        assert.deepEqual(some(Calc.add(C.day)), some(C.sum), text);
        assert.equal(C.day.length, C.to - C.from + 1);
        assert.ok(C.day.every((x) => Object.values(x).every((v) => Number.isInteger(v) && v >= 0)), text);
      }
  });

  test("Was der nächtliche Lauf findet, gehört zum Tag davor, der Stand von eben zu heute", () => {
    process.env.TZ = "Europe/Berlin"; // die Läufe kommen um halb eins, im Sommer um halb zwei
    assert.deepEqual(days(["2027-01-08T12:00Z", 0], ["2027-01-08T23:30Z", 5], ["2027-01-09T23:24Z", 12], ["2027-01-10T14:00Z", 15, 1]), [5, 7, 3]);
    assert.deepEqual(days(["2027-07-08T12:00Z", 0], ["2027-07-08T23:30Z", 5], ["2027-07-10T00:10Z", 12], ["2027-07-10T00:20Z", 13, 1]), [5, 7, 1], "der Lauf kam spät");
    assert.deepEqual(days(["2027-01-08T23:30Z", 4], ["2027-01-09T23:30Z", 6]), [6], "angefangen in der Nacht: Den Tag davor gibt es nicht");
    assert.deepEqual(days(["2027-01-08T12:00Z", 9], ["2027-01-08T12:10Z", 9, 1]), [9]);
  });

  test("Fehlen Tage, verteilt sich der Zuwachs; ein Neuanfang zählt von null", () => {
    process.env.TZ = "Europe/Berlin";
    assert.deepEqual(days(["2027-01-01T23:30Z", 0], ["2027-01-05T23:30Z", 10]), [3, 2, 3, 2]);
    assert.deepEqual(days(["2027-03-26T23:30Z", 0], ["2027-03-30T22:30Z", 4]), [1, 1, 1, 1], "über die Umstellung auf Sommerzeit");
    assert.deepEqual(days(["2027-01-01T23:30Z", 90], ["2027-01-02T23:30Z", 100], ["2027-01-03T23:30Z", 4]), [100, 4]);
    assert.deepEqual(Calc.rows("<!doctype html>\n<p>404"), []);
    assert.deepEqual(Calc.rows(""), []);
  });
});

/** Was auf der Seite steht. tables: je Überschrift die Zeilen, big: die zwei großen Zahlen, span: heute, 7, 30 Tage für beide. */
const LOOK = `(() => {
  const all = (s, r = document) => [...r.querySelectorAll(s)], t = (e) => e.textContent.trim(), cells = (r) => [...r.children].map(t);
  return {
    stand: t(document.getElementById("stand")), notes: all(".note b").map(t), text: all(".note").map(t).join(" "),
    since: all(".since").map(t).join(), big: all(".big span:first-child").map(t), span: all(".hero dd").map(t), side: Object.fromEntries(all(".side > div").map(cells)),
    tables: Object.fromEntries(all(".bars, .pair .wide table").map((b) => [t(b.closest("section").querySelector("h3")) + (b.matches(".bars") ? "" : ": Tabelle"), all("tbody tr", b).map(cells)])),
    course: all("svg.run ~ *, .part > div:not(.pair) tbody tr").filter((e) => e.matches("tr")).map(cells), unit: all("svg.run .name").map(t),
    width: document.documentElement.scrollWidth, csv: !document.getElementById("csv").disabled, ink: getComputedStyle(document.body).color,
  };
})()`;

describe("Auswertungsseite im Browser", { skip }, () => {
  const NOW = new Date(2027, 0, 10, 15, 20).getTime(),
    fmt = (n) => n.toLocaleString("de-DE"),
    games = (o) => NAMES.reduce((a, n) => a + (n.startsWith("partie-") ? o[n] || 0 : 0), 0);
  /** open(hub) lädt die Seite und liefert, was auf ihr steht. now: die Uhr des Betrachters, keep: sein Speicher bleibt,
      hub null: GitHub nicht erreichbar. asked: jede Anfrage an fremde Server */
  async function pages(o, f) {
    let hub, script;
    const asked = [],
      b = await online({ w: 1280, h: 900, ...o }, (url) => (asked.push(url.href), hub && hub.answer(url))),
      P = b.page;
    P.asked = asked;
    const open = async (h, { now = NOW, keep } = {}) => {
      hub = h;
      if (script) await P.c.send("Page.removeScriptToEvaluateOnNewDocument", script);
      script = await P.before(`Date.now = () => ${now}; ${keep ? "" : "localStorage.clear();"}`);
      await P.goto(HOME + "stats.html");
      await P.waitFor(`!/geholt/.test(document.getElementById("stand").textContent) && (!document.querySelector("fieldset") || !!document.querySelector("svg.run"))`);
      return P.eval(LOOK);
    };
    try {
      await f(P, open);
      assert.deepEqual(P.errors, [], "Konsole");
    } finally {
      await b.close();
    }
  }
  /** Ein GitHub, bei dem seit days Tagen im Mittel starts Starts am Tag zusammenkommen. n: Stand von eben */
  const played = (days, starts, seed) => {
    const hub = new GitHub();
    hub.n = season(hub, NAMES, extend, { days, starts, now: NOW, seed });
    return hub;
  };

  test("Nichts, wenig, viel: Jede Kennzahl steht richtig da, und alles passt auf den Schirm", { timeout: 60000 }, () =>
    pages({}, async (P, open) => {
      for (const [days, starts, w, h, mobile, unit] of [
        [1, 0, 1280, 900],
        [3, 2, 390, 844, true, "Tag"],
        [45, 40, 768, 1024, false, "Tag"],
        [300, 6000, 320, 640, true, "Woche"],
        [900, 90, 1600, 900, false, "Monat"],
      ]) {
        const hub = played(days, starts, days),
          { n } = hub,
          what = `${starts} Starts am Tag, ${w} breit`;
        await P.resize(w, h, 1, !!mobile);
        const X = await open(hub);
        assert.deepEqual(X.big, [fmt(n.start), fmt(games(n))], what);
        assert.ok(X.width <= w, `${what}: Seite ist ${X.width} breit`);
        assert.equal(X.stand, "Stand heute, 15:20 Uhr. Neue Zahlen erscheinen nach etwa zehn Minuten.");
        assert.equal(X.since, `Gezählt wird seit dem ${new Date(NOW - days * DAY).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" })}. Was davor gespielt wurde, ist nicht enthalten.`);
        if (!starts) {
          assert.deepEqual([X.notes, X.tables, X.csv, X.span], [["Noch hat niemand gespielt."], {}, false, Array(6).fill("0")]);
          continue;
        }
        assert.deepEqual([X.notes, X.csv, X.unit], [[], true, ["Starts je " + unit, "Partien je " + unit]], what);
        const seen = new Set(["start", "zeit"]),
          is = (k, v) => (seen.add(k), assert.equal(v, fmt(n[k]), `${what}: ${k}`)),
          group = (k) => NAMES.filter((x) => x.startsWith(k + "-"));
        is("neu", X.side["Verschiedene Geräte"]);
        is("fehler", X.side["Fehler und Abstürze"]);
        for (const [k, title] of Object.entries({ partie: "Womit gespielt wird", stufe: "Schwierigkeit", land: "Landschaft", film: "Vorspann", geraet: "Geräte", bild: "Darstellung", takt: "Bilder je Sekunde" })) {
          assert.deepEqual(X.tables[title].map((r) => r[0]), group(k).map((x) => Tally.LIST[x].split(": ")[1]));
          group(k).forEach((x, i) => is(x, X.tables[title][i][2]));
        }
        group("geschafft").forEach((x, i) => {
          const r = X.tables["Wie weit Spieler kommen"][i];
          is(x, r[2]);
          is(x.replace("geschafft", "anlauf"), r[3]);
        });
        ["camp", "ai", "hot", "net"].forEach((k, i) => {
          const r = X.tables["Wie Partien ausgehen: Tabelle"][i];
          assert.equal(r[1], fmt(n["partie-" + k]));
          ["sieg", "remis", "niederlage", "ende", "abbruch"].forEach((e, j) => (NAMES.includes(`${k}-${e}`) ? is(`${k}-${e}`, r[j + 2]) : assert.equal(r[j + 2], "–")));
        });
        assert.deepEqual(NAMES.filter((x) => !seen.has(x)), [], "fehlt auf der Seite");
        // Die Tabelle unter dem Verlauf enthält alles, der jüngste Tag steht oben
        const sum = (i) => X.course.reduce((a, r) => a + +r[i].replace(/\./g, ""), 0);
        assert.deepEqual([sum(1), sum(2)], [n.start, games(n)]);
        assert.match(X.course[0][0], /, bisher$/);
      }
      assert.deepEqual([...new Set(P.asked)], ["https://api.github.com/repos/KerFro/TideWar/releases/tags/zaehler", "https://raw.githubusercontent.com/KerFro/TideWar/stats/verlauf.csv"], "mehr geht nicht hinaus");
    }));

  test("Zeitraum: heute, 7 und 30 Tage, Verlauf und Aufteilung meinen dieselben Tage", { timeout: 60000 }, () =>
    pages({ dark: true }, async (P, open) => {
      const hub = played(200, 12, 5),
        C = Calc.course([...Calc.rows(hub.text("stats", "verlauf.csv")), { t: NOW, v: hub.n, live: 1 }]),
        last = (n) => Calc.add(C.day.slice(-n)),
        X = await open(hub);
      assert.equal(X.ink, "rgb(239, 229, 207)", "dunkel, wenn das Gerät dunkel ist");
      assert.deepEqual(X.span, [...[1, 7, 30].map((n) => fmt(last(n).start)), ...[1, 7, 30].map((n) => fmt(games(last(n))))]);
      for (const [n, unit] of [[7, "Tag"], [30, "Tag"], [365, "Woche"], [0, "Woche"], [7, "Tag"]]) {
        await P.clickOn(`.seg label:has([value="${n}"])`);
        await P.waitFor(`document.querySelector("svg.run")`);
        const Y = await P.eval(LOOK),
          S = n ? last(n) : C.sum;
        assert.deepEqual(Y.unit, ["Starts je " + unit, "Partien je " + unit], n + " Tage");
        assert.deepEqual(Y.big, X.big, "oben steht immer alles");
        assert.deepEqual(Y.tables["Womit gespielt wird"].map((r) => r[2]), ["camp", "ai", "hot", "net"].map((k) => fmt(S["partie-" + k] || 0)));
        assert.equal(Y.course.reduce((a, r) => a + +r[1].replace(/\./g, ""), 0), S.start);
        if (unit == "Tag") {
          assert.equal(Y.course.length, n);
          assert.deepEqual(Y.course.map((r) => r[1]), C.day.slice(-n).map((x) => fmt(x.start || 0)).reverse());
        }
      }
    }));

  test("Säulen ablesen: mit dem Zeiger, dem Finger und den Pfeiltasten dasselbe wie in der Tabelle", { timeout: 60000 }, () =>
    pages({}, async (P, open) => {
      const X = await open(played(20, 30, 3)),
        line = ([t, a, b]) => `${t}${a} ${a == 1 ? "Start" : "Starts"}${b} ${b == 1 ? "Partie" : "Partien"}`,
        tip = () => P.eval(`(() => { const t = document.querySelector(".tip"), b = t.getBoundingClientRect(), f = t.parentNode.getBoundingClientRect(); return t.hidden ? "" : b.left >= f.left - 1 && b.right <= f.right + 1 ? t.textContent : "ragt hinaus"; })()`),
        bar = (i) => P.eval(`(() => { const s = document.querySelector("svg.run"); s.scrollIntoView({ block: "center" }); const b = [...s.querySelectorAll("path")].filter((p) => p.getAttribute("fill") == "var(--sea)")[${i}].getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
      assert.equal(X.course.length, 21);
      for (const i of [0, 7, 20]) {
        await P.mouse("mouseMoved", ...(await bar(i)));
        assert.equal(await tip(), line(X.course[20 - i]), "Säule " + i);
      }
      await P.mouse("mouseMoved", 5, 5);
      assert.equal(await tip(), "");
      await P.eval(`document.querySelector("svg.run").focus(); 0`);
      for (const [k, i] of [["End", 0], ["ArrowLeft", 1], ["ArrowLeft", 2], ["ArrowRight", 1], ["Home", 20], ["ArrowLeft", 20]]) {
        await P.key(k, "", { text: undefined }); // Tasten, die nichts schreiben
        assert.equal(await tip(), line(X.course[i]), k);
      }
      await P.key("Escape");
      assert.equal(await tip(), "");
      // Dreht jemand das Handy, wird neu gezeichnet, und die Säulen bleiben ablesbar
      await P.resize(390, 844, 1, true);
      await P.waitFor(`document.querySelector("svg.run").viewBox.baseVal.width == 350`);
      await P.tap(...(await bar(4)));
      assert.equal(await tip(), line(X.course[16]));
    }));

  test("Was fehlt, wird gesagt, und gezeigt wird, was da ist", { timeout: 60000 }, () =>
    pages({}, async (P, open) => {
      const quiet = () => assert.ok(P.errors.splice(0).every((e) => /^Failed to load resource/.test(e)), "nur der Browser meldet, dass etwas nicht zu laden war");
      let X = await open(new GitHub());
      assert.deepEqual([X.stand, X.notes, X.big, X.csv], ["Noch keine Zahlen", ["Der Zähler ist noch nicht eingerichtet."], [], false]);
      X = await open(null);
      assert.deepEqual([X.stand, X.notes, X.big, X.csv], ["Gerade keine Zahlen", ["GitHub antwortet nicht."], [], false]);
      assert.doesNotMatch(X.text, /letzte bekannte Stand/, "es gibt ja keinen");
      quiet();

      // Limit erreicht: Der Verlauf ist trotzdem da und reicht bis heute Nacht
      const hub = played(20, 30, 4),
        saved = total(hub.text("stats", "verlauf.csv"));
      hub.left = 0;
      X = await open(hub);
      assert.match(X.text, /Mehr als 60 Abfragen in der Stunde.* Weiter geht es ab \d\d:\d\d Uhr\. Hier steht der letzte bekannte Stand\./);
      assert.equal(X.stand, "Stand heute, 00:24 Uhr.");
      assert.deepEqual([X.big[0], X.span[0], X.csv], [fmt(saved.start), "–", true]);
      assert.doesNotMatch(X.course[0][0], /bisher/, "der jüngste Tag im Verlauf ist der gestrige");
      quiet();

      // Ohne Verlauf: nur Gesamtzahlen
      const young = played(20, 30, 4);
      delete young.heads.stats;
      X = await open(young);
      assert.deepEqual([X.notes, X.big[0], X.span, X.course, X.csv], [["Der Verlauf fehlt."], fmt(young.n.start), Array(6).fill("–"), [], true]);
      assert.equal(X.tables["Womit gespielt wird"].length, 4);
      assert.match(X.since, /^Gezählt wird seit dem 21\. Dezember 2026\./, "das weiß auch das Release");
      quiet();

      // Release gelöscht: Was gesichert ist, bleibt
      const gone = played(20, 30, 4);
      gone.releases = [];
      X = await open(gone);
      assert.deepEqual([X.notes, X.big[0]], [["Gerade zählt niemand mit."], fmt(saved.start)]);
      quiet();

      // Statt GitHub antwortet etwas anderes, etwa die Anmeldeseite eines WLANs
      X = await open({ answer: () => ({ head: { "access-control-allow-origin": "*" }, body: "<!doctype html><p>Willkommen im WLAN" }) });
      assert.deepEqual([X.notes, X.big], [["GitHub antwortet nicht."], []]);
    }));

  test("Höchstens alle zehn Minuten eine Frage an die Schnittstelle, und ein alter Stand ist besser als keiner", { timeout: 60000 }, () =>
    pages({}, async (P, open) => {
      const hub = played(20, 30, 6);
      await open(hub);
      hub.get("start", 5);
      const again = await open(hub, { now: NOW + 9 * 6e4, keep: 1 });
      assert.deepEqual([hub.left, again.big[0]], [59, fmt(hub.n.start)]);
      const later = await open(hub, { now: NOW + 11 * 6e4, keep: 1 });
      assert.deepEqual([hub.left, later.big[0]], [58, fmt(hub.n.start + 5)]);
      hub.get("start", 5);
      const lost = await open(null, { now: NOW + 40 * 6e4, keep: 1 });
      assert.deepEqual([lost.notes, lost.big[0], lost.stand], [["GitHub antwortet nicht.", "Der Verlauf fehlt."], fmt(hub.n.start + 5), "Stand heute, 15:31 Uhr."]);
      P.errors.length = 0;
      // Ein Stand, der älter ist als der Verlauf, ändert nichts mehr; Unsinn im Speicher auch nicht
      await P.eval(`localStorage.setItem("tidewar-stats", JSON.stringify({ t: ${NOW - 3 * DAY}, v: { start: 1 }, born: {} })); 0`);
      hub.left = 0;
      assert.equal((await open(hub, { keep: 1 })).big[0], fmt(total(hub.text("stats", "verlauf.csv")).start));
      P.errors.length = 0;
      hub.left = 60;
      for (const junk of ["{", "null", "7", '{"t":1}']) {
        await P.eval(`localStorage.setItem("tidewar-stats", ${JSON.stringify(junk)}); 0`);
        assert.equal((await open(hub, { keep: 1 })).big[0], fmt(hub.n.start + 10), junk);
      }
    }));

  test("Als CSV: eine Zeile je Tag, alle Kennzahlen, Summen wie auf der Seite", { timeout: 60000 }, () =>
    pages({}, async (P, open) => {
      const save = async () => {
        await P.eval(`URL.createObjectURL = (b) => ((window.blob_ = b), "blob:nichts"); HTMLAnchorElement.prototype.click = function () { window.name_ = this.download; }; 0`);
        await P.clickOn("#csv");
        // text() verschluckt das Kennzeichen am Anfang, an dem Excel die Umlaute erkennt
        return P.eval(`(async () => [window.name_, [...new Uint8Array(await blob_.slice(0, 3).arrayBuffer())].join(), await blob_.text()])()`);
      };
      const hub = played(40, 30, 7);
      await open(hub);
      const [name, mark, text] = await save(),
        l = text.trim().split("\r\n").map((z) => z.split(";"));
      assert.deepEqual([name, mark], ["tidewar-zahlen-2027-01-10.csv", "239,187,191"]);
      assert.deepEqual(l[0], ["Tag", ...NAMES.map((n) => Tally.LIST[n])]);
      assert.deepEqual([l.length - 1, l[1][0], l.at(-1)[0]], [41, "01.12.2026", "10.01.2027"]);
      NAMES.forEach((n, i) => assert.equal(l.slice(1).reduce((a, z) => a + +z[i + 1], 0), hub.n[n], n));
      delete hub.heads.stats;
      await open(hub);
      P.errors.length = 0;
      assert.deepEqual((await save())[2].trim().split("\r\n")[1], ["bisher", ...NAMES.map((n) => hub.n[n])].join(";"));
    }));

  test("Eine neue Zeile in der Liste genügt: Workflow und Seite kennen die Kennzahl", { timeout: 60000 }, async () => {
    const more = SRC.replace("LIST = {", 'LIST = {\n "wetter-regen": "Wetter: Regen", "wetter-sturm": "Wetter: Sturm", foto: "Foto gemacht", "stufe-5": "Schwierigkeit: Legende",');
    assert.notEqual(more, SRC);
    await pages({ own: (path) => (path.endsWith("/js/tally.js") ? more : null) }, async (P, open) => {
      const hub = played(5, 30, 8),
        born = new Date(NOW - HOUR).toISOString();
      for (const [name, n] of [["wetter-regen", 3], ["wetter-sturm", 1], ["foto", 7], ["stufe-5", 2]]) hub.release().assets.push({ name, state: "uploaded", download_count: n, created_at: born });
      const X = await open(hub);
      assert.deepEqual(X.tables.Wetter, [["Regen", "", "3", "75 %"], ["Sturm", "", "1", "25 %"]]);
      assert.equal(X.side["Foto gemacht"], "7");
      assert.deepEqual(X.tables.Schwierigkeit.find((r) => r[0] == "Legende").slice(0, 3), ["Legende", "", "2"]);
    });
  });

  test("Von Strichen im Release über den Workflow bis auf die Seite, auch wenn zwischendurch alles gelöscht wird", { timeout: 60000 }, () =>
    pages({}, async (P, open) => {
      const hub = new GitHub(),
        { url, close } = await hub.listen(),
        go = () => run({ api: url, repo: hub.repo, token: hub.token, now: hub.now, nap: async () => {} });
      let now = new Date(2027, 0, 6, 12).getTime(); // ein Mittwoch
      hub.now = () => now;
      try {
        await go(); // der Pull Request ist gerade übernommen
        hub.get("start", 4);
        now = new Date(2027, 0, 7, 0, 30).getTime();
        await go();
        hub.get("start", 9);
        hub.get("partie-ai", 2);
        now = new Date(2027, 0, 8, 0, 40).getTime();
        await go();
        hub.releases = []; // jemand räumt auf
        now = new Date(2027, 0, 8, 9).getTime();
        await go(); // die nächste Veröffentlichung legt alles neu an
        hub.get("start", 3);
        now = new Date(2027, 0, 9, 0, 35).getTime();
        await go();
        hub.get("start", 20);
        const eve = { now: new Date(2027, 0, 9, 18).getTime() },
          X = await open(hub, eve);
        assert.deepEqual([X.big, X.notes], [["36", "2"], []]);
        assert.deepEqual(X.course.map((r) => r[1]), ["20", "3", "9", "4", "0", "0", "0"]);
        assert.match(X.since, /seit dem 6\. Januar 2027\./);
        // Antwortet GitHub mit weniger als heute Nacht, ist die Antwort veraltet – oder die Datei seither neu angelegt
        const a = hub.asset("start");
        a.download_count = 1;
        assert.equal((await open(hub, eve)).big[0], "16");
        a.created_at = new Date(2027, 0, 9, 10).toISOString();
        assert.equal((await open(hub, eve)).big[0], "17");
        assert.equal(hub.wrong, undefined);
      } finally {
        close();
      }
    }));
});
