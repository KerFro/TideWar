// Menüs im Browser: echte Klicks und Tasten im echten Spiel, daneben alle Seiten in vielen Größen auf der Testseite.
// Zwei Browser laufen nebeneinander, jeder arbeitet seine Schritte der Reihe nach ab.
import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { launch, serve, sleep } from "./lib/chrome.mjs";
import { core } from "./lib/core.mjs";
import { player } from "./lib/player.mjs";
import { split } from "./lib/split.mjs";

const PAGES = ["title", "campaign", "mission", "skirmish", "hotseat", "online", "manual", "settings", "pause", "result", "credits"];
const SIZES = [
  [1280, 800, 0],
  [1920, 1080, 0],
  [390, 844, 1],
  [844, 390, 1],
];
/** Enge Fälle: kleine Handys, große Schrift, Tablets (Breite, Höhe, Schriftgröße) */
const TIGHT = [
  [800, 304, 1],
  [800, 304, 1.3],
  [844, 340, 1],
  [320, 480, 1],
  [320, 568, 1],
  [360, 640, 1.3],
  [390, 844, 1.3],
  [568, 320, 1],
  [667, 375, 1.15],
  [844, 390, 1.3],
  [768, 1024, 1],
  [1024, 768, 1.15],
];
const LIVE = "#menu .m-page:not([inert]) "; // die offene Seite; eine verlassene blendet noch aus
let srv;
before(async () => (srv = await serve()));
after(() => srv?.close());
const HQ = "Take the enemy headquarters, or leave them with no units and no way to build any.",
  LAMPS = (n) => `Every radar station you hold scores 2 points each time both sides have moved. First to ${n} wins. Headquarters still count.`;
/** Was sich nach den Regeln wo erholt: HP nach einer Runde ohne Zutun, je Lage. Das Handbuch muss dasselbe sagen. */
function mends() {
  const { UN, Maps, Sim, Rules } = core(),
    // U: [Kürzel, Seite, Spalte, Zeile]; die erste ist die angeschlagene, weit weg steht noch ein Gegner, damit die Partie nicht
    // endet. T: [Feld, Besitzer, Spalte, Zeile]. go: Weg der ersten
    run = (U, T = [], go) => {
      const S = Sim.create(Maps.parse({ n: "Test", rows: Array(8).fill(".".repeat(12)), flats: false }), { wx: 0, drops: 0, tide: 0 });
      S.U = [...U, ["T", 2, 11, 0]].map(([k, p, c, r], i) => ({ id: i + 1, k, p, c, r, hp: i ? UN[k].hp : 5, x: 0, dig: 0, f: 0 }));
      S.nid = S.U.length + 1;
      for (const [t, o, c, r] of T) Object.assign(S.G[r * S.W + c], { t, o });
      Rules.touch(S);
      Sim.step(S, { 1: go ? [{ t: "m", u: 1, path: go }] : [], 2: [] });
      return S.U.find((u) => u.id == 1).hp - 5;
    },
    on = (t, o = 1, k = "T") => run([[k, 1, 5, 4]], [[t, o, 5, 4]]),
    sea = [4, 5, 6, 7].flatMap((c) => [3, 4, 5].map((r) => ["~", 0, c, r]));
  return {
    plain: run([["T", 1, 5, 4]]),
    hq: on("H"),
    airfield: on("A"),
    city: on("c"),
    factory: on("F"),
    radar: on("L"),
    theirs: on("c", 2, "K"), // ein Panzer, denn Infanterie nähme sie ein
    engineer: run([["T", 1, 5, 4], ["E", 1, 6, 4]]),
    "their engineer": run([["T", 1, 5, 4], ["E", 2, 6, 4]]),
    "moved next to an engineer": run([["T", 1, 3, 4], ["E", 1, 6, 4]], [], [[4, 4], [5, 4]]),
    "moved into a city": run([["T", 1, 4, 4]], [["c", 1, 5, 4]], [[5, 4]]),
    "city and engineer": run([["T", 1, 5, 4], ["E", 1, 6, 4]], [["c", 1, 5, 4]]),
    "in the water next to an engineer": run([["T", 1, 5, 4], ["E", 1, 6, 4]], [["~", 0, 5, 4]]),
    harbor: run([["P", 1, 5, 4]], [...sea, ["P", 1, 5, 4]]),
    "ship by a rig": run([["P", 1, 5, 4]], [...sea, ["O", 0, 6, 4]]),
    "ship by their rig": run([["P", 1, 5, 4]], [...sea, ["O", 2, 6, 4]]),
    "aircraft on a rig": run([["H", 1, 5, 4]], [...sea, ["O", 1, 5, 4]]),
    "aircraft by a carrier": run([["H", 1, 5, 4], ["V", 1, 6, 4]], sea),
    "aircraft in the open": run([["H", 1, 5, 4]]),
  };
}
/** Drei Panzer auf ein Ziel, das schon der erste Treffer zerstört, für das Handbuch: Wer schießt, und wem geschieht etwas? */
function queue() {
  const { UN, Maps, Sim, Rules } = core();
  return [[2, 3, 4], [4, 2, 3]].map((order) => {
    const S = Sim.create(Maps.parse({ n: "Test", rows: Array(7).fill(".".repeat(20)), flats: false }), { wx: 0, drops: 0, tide: 0 });
    S.U = [["K", 2, 9, 3], ["K", 1, 8, 3], ["K", 1, 10, 3], ["K", 1, 9, 2], ["T", 2, 19, 0]].map(([k, p, c, r], i) => ({ id: i + 1, k, p, c, r, hp: i ? UN[k].hp : 1, x: 0, dig: 0, f: 0 }));
    S.nid = 6;
    S.mp = 2;
    Rules.touch(S);
    const ev = Sim.step(S, { 1: order.map((u) => ({ t: "a", u, e: 1 })), 2: [] });
    return { shot: ev.filter((e) => e.e == "fight").map((e) => e.a), hp: order.slice(1).map((u) => Rules.byId(S, u).hp / UN.K.hp), dead: !Rules.byId(S, 1) };
  });
}
/** Übersetzen nach den Regeln, für das Handbuch: Was passt wo hinein, und wie läuft eine Runde mit Transporter ab? */
function ferry() {
  const { UN, Maps, Sim, Rules, Plan } = core(),
    // U: [Kürzel, Seite, Spalte, Zeile, Kennung des Transporters]
    set = (U, mp = 1) => {
      const S = Sim.create(Maps.parse({ n: "Test", rows: Array(7).fill(".".repeat(20)), flats: false }), { wx: 0, drops: 0, tide: 0 });
      S.U = [...U, ["T", 2, 19, 0], ["T", 1, 0, 6]].map(([k, p, c, r, v], i) => ({ id: i + 1, k, p, c: v ? -1 : c, r: v ? -1 : r, hp: UN[k].hp, x: 0, dig: 0, f: 0, ...(v ? { in: v } : {}) }));
      S.nid = S.U.length + 1;
      S.mp = mp;
      Rules.touch(S);
      return S;
    },
    fits = {},
    give = (S, l, q) => Plan.add(S, 1, l, q),
    drive = (S, l) => [...Plan.moves(S, 1, l, S.U[1]).go.values()].reduce((a, b) => (b.at(-1)[0] > a.at(-1)[0] ? b : a)), // so weit wie möglich nach Osten
    off = (S, l) => Plan.unloads(S, 1, l, S.U[1], 1).reduce((a, b) => (b[0] > a[0] ? b : a));
  for (const v in UN) {
    if (!UN[v].carry) continue;
    const l = Object.keys(UN).filter((k) => { const S = set([[k, 1, 2, 3], [v, 1, 4, 3]]); return Rules.boards(S, S.U[0], S.U[1]); }),
      all = (f) => String(l) == Object.keys(UN).filter((k) => f(UN[k]) && !UN[k].big && !UN[k].carry);
    fits[UN[v].n] = [UN[v].carry.n, all((d) => d.foot) ? "foot" : all((d) => d.land) ? "land" : l];
  }
  // Einsteigen, fahren, aussteigen in einer Runde: Am Ende steht der Trupp weit jenseits der eigenen Reichweite
  let S = set([["T", 1, 2, 3], ["G", 1, 4, 3]]),
    l = [];
  const [b] = Plan.moves(S, 1, l, S.U[0]).on.values();
  l = give(S, l, { t: "m", u: 1, path: b.path, on: 2 });
  l = give(S, l, { t: "m", u: 2, path: drive(S, l) });
  let [c, r] = off(S, l);
  l = give(S, l, { t: "u", u: 2, id: 1, c, r });
  Sim.step(S, { 1: l, 2: [] });
  const crossed = l.length == 3 && S.U[0].in == null && S.U[0].c == c && S.U[0].r == r && c - 2 > UN.T.mv + 2;
  // Umgekehrt befohlen: Der Fahrbefehl streicht das Aussteigen am alten Ort
  S = set([["T", 1, 0, 0, 2], ["G", 1, 4, 3]]);
  [c, r] = off(S, []);
  l = give(S, [], { t: "u", u: 2, id: 1, c, r });
  const early = l.length == 1 && String(give(S, l, { t: "m", u: 2, path: drive(S, l) }).map((q) => q.t)) == "m";
  // Wird der Transporter zerstört, ist die Ladung mit ihm fort
  S = set([["T", 1, 0, 0, 2], ["G", 1, 4, 3], ["M", 2, 5, 3]]);
  S.U[1].hp = 1;
  Sim.step(S, { 1: [], 2: [{ t: "a", u: 3, e: 2 }] });
  return { fits, crossed, early, lost: !S.U.some((u) => u.id < 3) && S.stat[1].lost == 2 };
}
/** Fehler der Seite, ohne Dateien, die noch entstehen. */
const faults = (P) => P.errors.filter((e) => !/404|Failed to load resource/.test(e));

/** Prüfungen, die in der Seite laufen. */
const KIT = `window.Kit = {
  root: () => document.querySelector("#menu .m-page:not([inert])"),
  /** Laufende Bewegungen ans Ende setzen, damit nichts auf halbem Weg gemessen wird. */
  still() {
    for (const a of document.getAnimations()) if (a.effect.getComputedTiming().endTime < 1e6) a.finish();
  },
  shown: (e) => e.offsetParent && !e.closest("[inert],[hidden]") && getComputedStyle(e).visibility != "hidden",
  /** Rollt e zur Mitte hin, aber nur in Kästen, die auch ein Mensch rollen kann: scrollIntoView verschiebt selbst solche mit
      overflow: hidden, und ein unerreichbarer Knopf fiele nicht auf. */
  bring(e) {
    for (let p = e.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p), b = e.getBoundingClientRect(), q = p.getBoundingClientRect();
      if (/auto|scroll/.test(s.overflowY)) p.scrollTop += b.top + b.height / 2 - q.top - q.height / 2;
      if (/auto|scroll/.test(s.overflowX)) p.scrollLeft += b.left + b.width / 2 - q.left - q.width / 2;
    }
  },
  /** Die Seite selbst rollt nie, und niemand könnte sie zurückrollen. Ist sie größer als der Schirm, etwa durch einen unsichtbaren
      Vorlesetext, schiebt der nächste Fokus sie mitsamt dem Zurück-Knopf aus dem Bild. */
  loose() {
    const M = document.getElementById("menu"), bad = [];
    if (M.scrollHeight > M.clientHeight + 1) bad.push("die Seite ist höher als der Schirm: " + M.scrollHeight);
    if (M.scrollWidth > M.clientWidth + 1) bad.push("die Seite ist breiter als der Schirm: " + M.scrollWidth);
    // Auf dem Titelbild liegt das Verzeichnis frei neben oder unter dem Schriftzug
    const a = Kit.root().querySelector(".m-logo"), t = Kit.root().querySelector(".m-toc ul");
    if (a && t) {
      const p = a.getBoundingClientRect(), q = t.getBoundingClientRect();
      if (p.left < q.right && q.left < p.right && p.bottom > q.top + 2) bad.push("das Verzeichnis liegt über dem Schriftzug: " + Math.round(p.bottom - q.top));
    }
    return bad;
  },
  /** Bedienelemente, die man nicht erreicht, die verdeckt oder für Finger zu klein sind. */
  reach(finger) {
    const bad = [], M = document.getElementById("menu");
    bad.push(...Kit.loose());
    for (const e of Kit.root().querySelectorAll("button, input, textarea, a[href], [role=spinbutton]")) {
      if (!Kit.shown(e) || e.getAttribute("aria-hidden") == "true" && !finger) continue;
      Kit.bring(e);
      const b = e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2,
        t = document.elementFromPoint(x, y), n = (e.dataset.do || e.id) + " " + (e.textContent || "").trim().slice(0, 24);
      if (b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > innerHeight + 1) bad.push("außerhalb: " + n);
      else if (!t || !(e === t || e.contains(t) || t.contains(e))) bad.push("verdeckt: " + n + " von " + (t && (t.className || t.tagName)));
      if (finger && e.tagName != "B" && b.height < 43.5) bad.push("zu klein (" + b.height.toFixed(0) + "): " + n);
    }
    return bad;
  },
  /** Texte, die seitlich aus dem Bild oder aus ihrem Blatt ragen. */
  spill() {
    const bad = [];
    for (const e of Kit.root().querySelectorAll("h1,h2,h3,p,b,i,em,span,li,dt,dd,td,th,label,button,figcaption")) {
      if (!Kit.shown(e) || !e.textContent.trim() || e.closest(".sr, [aria-hidden=true]")) continue;
      const b = e.getBoundingClientRect(), side = e.closest(".m-chart, .m-index, .m-tabs, .m-wide-table");
      if (b.width && !side && (b.left < -1 || b.right > innerWidth + 1)) bad.push(e.className + " " + e.textContent.trim().slice(0, 30));
      const s = getComputedStyle(e);
      if (s.overflowX == "visible" && e.children.length == 0 && e.scrollWidth > e.clientWidth + 2 && s.display != "inline") bad.push("läuft über: " + e.textContent.trim().slice(0, 30));
    }
    return bad;
  },
  /** Tasten ohne Aufschrift und Texte, in denen statt eines Werts „undefined“ steht. */
  hollow() {
    const gap = /undefined|NaN|\\[object|\\bnull\\b/, bad = [];
    for (const e of Kit.root().querySelectorAll("*")) {
      if (e.tagName == "KBD" && !e.textContent.trim()) bad.push("leere Taste: " + e.closest("p, tr, div").textContent.trim().slice(0, 40));
      for (const t of [...[...e.childNodes].filter((n) => n.nodeType == 3).map((n) => n.data), e.getAttribute("aria-label"), e.dataset.tip]) if (gap.test(t || "")) bad.push("ohne Wert: " + t.trim().slice(0, 40));
    }
    return bad;
  },
  texts() {
    const l = [], w = document.createTreeWalker(Kit.root(), NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode()); ) {
      const e = n.parentElement;
      if (!n.data.trim() || !e || e.closest("svg, .sr, option, textarea, :disabled, [aria-disabled=true]") || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      const b = r.getBoundingClientRect(), s = getComputedStyle(e);
      let o = 1;
      for (let p = e; p; p = p.parentElement) o *= +getComputedStyle(p).opacity;
      if (b.width > 3 && b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth && o > 0.05) {
        // Was ein Rollbereich gerade abschneidet oder an seinem Rand ausblendet, sieht niemand
        const t = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        let cut = 0;
        for (let p = e; p; p = p.parentElement)
          if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) {
            const q = p.getBoundingClientRect();
            cut |= b.bottom > q.bottom - 44 || b.top < q.top - 1;
          }
        if (!cut && t && (t.contains(e) || e.contains(t))) l.push({ x: b.x, y: b.y, w: b.width, h: b.height, c: s.color, o, big: parseFloat(s.fontSize) >= 24, t: n.data.trim().slice(0, 28) });
      }
    }
    return l;
  },
  /** Kontrast jedes Textes gegen das wirkliche Bild darunter (Aufnahme ohne Schrift). */
  async contrast(png, l) {
    const im = new Image();
    im.src = "data:image/png;base64," + png;
    await im.decode();
    const c = document.createElement("canvas"), k = im.width / innerWidth;
    c.width = im.width; c.height = im.height;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(im, 0, 0);
    const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
      lum = (r, y, b) => 0.2126 * lin(r) + 0.7152 * lin(y) + 0.0722 * lin(b), bad = [];
    for (const q of l) {
      const [r, y, b, a = 1] = q.c.match(/[\\d.]+/g).map(Number), d = g.getImageData(q.x * k, q.y * k, Math.max(1, q.w * k), Math.max(1, q.h * k)).data, v = [];
      for (let i = 0; i < d.length; i += 4 * 7) {
        const m = (n, j) => n * a * q.o + d[i + j] * (1 - a * q.o), A = lum(m(r, 0), m(y, 1), m(b, 2)), B = lum(d[i], d[i + 1], d[i + 2]);
        v.push((Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05));
      }
      v.sort((x, y) => x - y);
      const w = v[Math.floor(v.length * 0.1)];
      if (w < (q.big ? 3 : 4.5)) bad.push(w.toFixed(2) + " " + q.t);
    }
    return bad;
  },
};0`;
async function contrast(P) {
  const l = await P.eval("Kit.texts()");
  // Schrift wegnehmen, ihren Schatten lassen: Er liegt hinter den Buchstaben und gehört zum Grund
  if (!l.length) return ["kein Text gefunden"];
  await P.eval(
    `document.head.insertAdjacentHTML("beforeend", "<style id=kit>#menu *{color:transparent!important;-webkit-text-fill-color:transparent!important;transition:none!important}</style>");new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
  );
  const { data } = await P.c.send("Page.captureScreenshot", { format: "png" });
  await P.eval(`document.getElementById("kit").remove()`);
  return P.eval(`Kit.contrast(${JSON.stringify(data)}, ${JSON.stringify(l)})`);
}

describe("Menüs", { concurrency: 2 }, () => {
  // ---------- Im echten Spiel ----------
  test("Im echten Spiel", async (t) => {
    const B = await launch({ w: 1280, h: 800 }),
      P = B.page,
      at = (p) => P.waitFor(`Menu.page == ${JSON.stringify(p)}`, 6000),
      go = async (sel) => (await P.waitFor(`!!document.querySelector(${JSON.stringify(LIVE + sel)})`, 5000), P.clickOn(LIVE + sel)),
      load = async (q = "") => (await P.goto(srv.url + "tidewar/index.html?mute&gfx=low" + q), await P.waitFor("window.frames_ > 3 && typeof Menu != 'undefined'", 20000)),
      // Partie sofort entscheiden: Stand setzen, Runde beenden, Abspielen überspringen
      finish = async (over, why = "hq") => {
        await P.waitFor("Game.phase == 'plan'", 8000);
        await P.eval(`Game.S.over = ${over}; Game.S.why = ${JSON.stringify(why)}; Game.end(); 0`);
        await P.waitFor("(Game.phase == 'play' && Game.skip(2), Menu.page == 'result')", 12000);
        await sleep(300); // Was von selbst erscheint, nimmt nicht gleich Klicks an (input.js)
      };
    try {
      await load();
      await P.eval("localStorage.clear(); Save.reset(); for (const k in Save.SET) k == 'gfx' || Save.set(k, Save.SET[k]); Save.set('hints', false); Save.prof.hints.film = 1; Save.store(); 0"); // Hinweise und Vorspann haben eigene Tests
      await t.test("jede Seite öffnet sich per Klick und schließt mit Escape", async () => {
        await P.eval("Menu.open('title'); 0");
        assert.equal(await P.eval("Game.mode"), "demo");
        for (const p of ["campaign", "skirmish", "hotseat", "online", "manual", "settings", "credits"]) {
          await go(`[data-do=go][data-k=${p}]`);
          await at(p);
          assert.ok(await P.eval("document.getElementById('menu').contains(document.activeElement)"), "Fokus in " + p);
          await P.key("Escape");
          await at("title");
        }
        await P.key("Escape");
        assert.equal(await P.eval("Menu.page"), "title", "Escape schließt das Titelbild nicht");
      });
      await t.test("vom Titel bis zum Spielstart nur mit der Tastatur", async () => {
        await P.eval(`document.querySelector("${LIVE}[data-k=skirmish]").focus(); 0`);
        await P.key("Enter");
        await at("skirmish");
        // Fokus steht auf Start; über Tab erreicht man alles andere
        assert.equal(await P.eval("document.activeElement.dataset.do"), "start");
        const press = async (sel, key) => (await P.eval(`document.querySelector(${JSON.stringify(LIVE + sel)}).focus(); 0`), await P.key(key));
        await press("[data-step=fog]", "ArrowRight");
        await press("[data-step=fund]", "ArrowRight");
        await press("[data-k=start]", "Enter");
        await P.waitFor("Game.mode == 'ai' && Game.S && !Menu.page", 8000);
        const S = await P.eval("({fog: Game.S.fog, n: Game.S.n, co: Game.S.co, lvl: Game.lvl, hud: document.getElementById('hud').inert})");
        assert.equal(!!S.fog, true);
        assert.equal(S.n, "Tea Break", "beim allerersten Gefecht liegt die kleinste Karte auf dem Tisch");
        assert.equal(S.hud, false, "Oberfläche ist wieder bedienbar");
        assert.equal(S.lvl, 1);
      });
      await t.test("Pause: Handbuch und Einstellungen führen zurück, Escape führt ins Spiel", async () => {
        await P.waitFor("Game.phase == 'plan' && Cinema.opening", 8000);
        await P.eval("document.getElementById('c').focus(); 0");
        await P.key("Escape"); // die erste überspringt nur den Auftakt
        await P.waitFor("!Cinema.opening", 3000);
        assert.equal(await P.eval("Menu.page"), "");
        await P.key("Escape");
        await at("pause");
        const aim = () => P.eval(`document.querySelector("${LIVE}.m-aim").textContent`);
        assert.equal(await aim(), HQ + " After round 24 the stronger side wins.", "worum es im Gefecht geht");
        for (const p of ["manual", "settings"]) {
          await go(`[data-do=${p}]`);
          await at(p);
          if (p == "settings") {
            await go("[data-k=o-cb]");
            await go("[data-do='opt.scale'][data-v='1.15']");
            assert.deepEqual(await P.eval("[Save.get('cb'), getComputedStyle(document.documentElement).getPropertyValue('--u').trim()]"), [true, "1.15"]);
          }
          await P.key("Escape");
          await at("pause");
        }
        await P.key("Escape");
        await at("");
        assert.equal(await P.eval("Game.mode"), "ai");
      });
      await t.test("Sieg, Auswertung, Wiederholung, Titel", async () => {
        await finish(1);
        assert.match(await P.eval("document.querySelector('.m-report').textContent"), /Victory/i);
        assert.equal(await P.eval("Save.prof.best.tea.lvl"), 1, "Rekord gespeichert");
        await go("[data-do=replay]");
        await P.waitFor("Game.mode == 'replay' && !Menu.page", 5000);
        await P.waitFor("(Game.skip(2), Menu.page == 'result')", 15000);
        await sleep(300);
        await go("[data-do=title]");
        await at("title");
        assert.equal(await P.eval("Game.mode"), "demo", "hinter dem Titel läuft wieder die Vorführung");
      });
      await t.test("Unentschieden: zu zweit ohne Befehle bis zum Rundenlimit", async () => {
        await P.eval("App.play({ mode: 'hot', map: 'door', opt: { limit: 2, drops: 0, wx: 0 } }); 0");
        const D = split(player(P));
        await D.sit();
        for (const rd of [1, 2]) {
          await D.plan(rd);
          await D.ready(1);
          await D.ready(2);
        }
        await P.waitFor("(Game.phase == 'play' && Game.skip(2), Menu.page == 'result')", 15000);
        await sleep(300);
        assert.deepEqual(await P.eval("[Game.S.over, document.querySelector('.m-stamp').getAttribute('aria-label'), document.querySelector('.m-report .m-lead').textContent]"), [
          3,
          "Draw",
          "Time ran out with nothing between you, round 2.",
        ]);
        await go("[data-do=title]");
        await at("title");
      });
      await t.test("Kampagne: Mission starten bis zur Auswertung mit Orden", async () => {
        await go("[data-do=go][data-k=campaign]");
        await at("campaign");
        await go(".m-slip .bt.main");
        await at("mission");
        await P.key("Enter");
        await P.waitFor("Game.mode == 'camp' && !Menu.page", 8000);
        const id = await P.eval("Game.info.mis");
        assert.equal(id, await P.eval("Campaign.list[0].id"));
        await P.waitFor("Game.phase == 'plan'", 8000);
        await P.eval("Menu.open('pause'); 0");
        await at("pause");
        const [aim, o] = await P.eval(`[document.querySelector("${LIVE}.m-aim").textContent, Game.S.mis.obj.find((o) => o.main && o.st == "open")]`);
        assert.equal(aim, `${o.t} ${o.n}/${o.of}${o.d}`, "das offene Hauptziel und wie man es schafft");
        await go("[data-do=resume]");
        await at("");
        await finish(1, "The light is ours.");
        // Schlussdialog, dann der Bericht
        for (let i = 0; i < 12 && !(await P.eval("!!document.querySelector('.m-report')")); i++) {
          await P.key("Enter");
          await sleep(90);
        }
        assert.ok(await P.eval("!!document.querySelector('.m-report')"), "Bericht erreicht");
        assert.ok(await P.eval(`!!Save.prof.camp.done[${JSON.stringify(id)}]`), "Fortschritt gespeichert");
        await go("[data-do=title]");
        await at("title");
      });
      await t.test("Einstellungen überleben das Neuladen, Löschen fragt nach", async () => {
        await load();
        await at("title");
        assert.deepEqual(await P.eval("[Save.get('cb'), Save.get('scale')]"), [true, 1.15]);
        await go("[data-do=go][data-k=settings]");
        await go("[data-do=wipe]");
        await go(".m-ask:not([inert]) [data-do=no]");
        assert.equal(await P.eval("Object.keys(Save.prof.camp.done).length"), 1);
        await go("[data-do=wipe]");
        await go(".m-ask:not([inert]) [data-do=yes]");
        await P.waitFor("Object.keys(Save.prof.camp.done).length == 0", 3000);
        assert.equal(await P.eval("Save.get('scale')"), 1.15, "Einstellungen bleiben");
        await go("[data-do=defaults]");
        assert.deepEqual(await P.eval("[Save.get('cb'), Save.get('scale')]"), [false, 1]);
      });
      assert.deepEqual(faults(P), []);
    } finally {
      await B.close();
    }
  });

  // ---------- Auf der Testseite ----------
  test("Auf der Testseite", async (t) => {
    const B = await launch({ w: 1280, h: 800 }),
      P = B.page,
      load = async (q) => {
        await P.goto(srv.url + "tests/dev/menu.html?calm=1&" + q);
        await P.waitFor("window.frames_ > 3");
        await P.eval(KIT);
      },
      open = async (p, arg) => {
        await P.eval(`(${JSON.stringify(p)} == "title" ? Menu.close() : 0, Menu.open(${JSON.stringify(p)}, ${arg || "undefined"}), 0)`);
        await sleep(40);
      },
      /** Seite mit Inhalt zeigen, alle Bewegungen am Ende. */
      show = async (p) => {
        await open(p, p == "result" ? 'Lab.result("light")' : p == "mission" ? "Campaign.list[0].id" : "");
        if (p == "result") await P.eval(`document.querySelector("#menu [data-do=skip]")?.click(); 0`);
        await P.eval("Kit.still(), 0");
      },
      size = async (w, h, u = 1, finger = 0) => {
        await P.resize(w, h, 1, !!finger);
        await P.eval(`document.documentElement.classList.toggle("touch", ${!!finger}); document.documentElement.style.setProperty("--u", ${u}); 0`);
      },
      calls = (k) => P.eval(`App.calls.filter((c) => c[0] == ${JSON.stringify(k)}).length`),
      text = (s) => P.eval(`document.querySelector(${JSON.stringify(LIVE + s)})?.textContent.trim() ?? null`);
    try {
      await load("page=title&prof=mid");
      await t.test("nichts ragt heraus, alles ist erreichbar, Finger treffen, Kontrast mindestens 4,5:1", async () => {
        const bad = [];
        for (const [w, h, m] of SIZES) {
          await size(w, h, 1, m);
          for (const p of PAGES) {
            await show(p);
            const where = `${p} ${w}×${h}: `,
              l = [...(await contrast(P)).map((x) => "Kontrast " + x), ...(await P.eval(`Kit.spill()`)), ...(await P.eval(`Kit.reach(${!!m})`)), ...(await P.eval("Kit.hollow()"))];
            bad.push(...l.map((x) => where + x));
          }
        }
        assert.deepEqual(bad, []);
      });
      await t.test("kleine Handys, Tablets und große Schrift: nichts ragt heraus, alles lässt sich treffen", async () => {
        const bad = [];
        // Jeder Platz ist belegt: Überall stehen „Continue“ und die Hinweise auf dem Titelbild
        await P.eval(`for (const [mode, map, n, name] of [["hot", "lamp", 11, "Six Lamps"], ["camp", "k1", 12, "The Long Way Round"]])
          Save.keep(Lab.save(Lab.fight(map, n), { mode, info: { name, mis: mode == "camp" ? "light" : "" } })); 0`);
        for (const [w, h, u] of TIGHT) {
          await size(w, h, u, 1);
          for (const p of PAGES) {
            await show(p);
            const l = [...(await P.eval("Kit.spill()")), ...(await P.eval("Kit.reach(true)"))];
            bad.push(...l.map((x) => `${p} ${w}×${h} ×${u}: ${x}`));
            if (/^(campaign|skirmish|hotseat)$/.test(p) && !(await P.eval(`!!document.querySelector("${LIVE}[data-do=resume]")`))) bad.push(p + ": kein „Continue“");
          }
        }
        assert.deepEqual(bad, []);
      });
      await t.test("Kampagne quer auf dem Handy: „Open the orders“ steht bei jeder Mission im Bild, ohne zu rollen", async () => {
        const bad = [];
        await P.eval(`Lab.prof("all"); 0`);
        const l = await P.eval("Campaign.list.map((m) => m.id)");
        for (const [w, h, u] of [[800, 304, 1], [844, 340, 1], [844, 390, 1.3], [800, 304, 1.3], [568, 320, 1]]) {
          await size(w, h, u, 1);
          for (const id of l) {
            await open("campaign", JSON.stringify(id));
            const r = await P.eval(`(Kit.still(), (() => { const b = document.querySelector("${LIVE}[data-do=orders]"), r = b.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.top >= 0 && r.bottom <= innerHeight && b.contains(t) ? "" : [r.top, r.bottom].map(Math.round) + " von " + innerHeight })())`);
            if (r) bad.push(`${id} ${w}×${h} ×${u}: ${r}`);
          }
          // Das Gespräch vor der Auswertung: Weiter und Überspringen bleiben im Bild
          await open("result", 'Lab.result("light")');
          bad.push(...(await P.eval(`(Kit.still(), !document.querySelector("${LIVE}[data-do=skip]") ? ["kein Gespräch"] : Kit.reach(true))`)).map((x) => `Gespräch ${w}×${h} ×${u}: ${x}`));
        }
        assert.deepEqual(bad, []);
        await P.eval(`Lab.prof("mid"); 0`);
        await size(1280, 800);
      });
      await t.test("Titel: „Continue“ bietet die zuletzt gespielte Partie an, die übrigen stehen an ihrem Punkt", async () => {
        const see = async () => {
            await open("title");
            return P.eval(`Object.fromEntries([...document.querySelectorAll("${LIVE}.m-item")].map((b) => [b.dataset.k, b.querySelector("i")?.textContent ?? ""]))`);
          },
          put = (mode, map, n, name, at) => P.eval(`Save.keep(Lab.save(Lab.fight("${map}", ${n}), { mode: "${mode}", at: ${at}, info: { name: "${name}", mis: "" } })); 0`),
          none = { campaign: "", skirmish: "", hotseat: "", online: "" },
          T = Date.now() - 1e6;
        await P.eval(`Lab.prof("fresh"); 0`);
        assert.deepEqual(await see(), none, "nichts gespeichert: kein Continue, keine Hinweise");
        await put("camp", "k1", 5, "Low Light", T);
        assert.deepEqual(await see(), { resume: "Low Light, round 6.", ...none });
        await put("ai", "k2", 3, "Twin Lakes", T + 1e3);
        await put("hot", "tea", 1, "Tea Break", T + 2e3);
        assert.deepEqual(await see(), { resume: "Tea Break, round 2.", ...none, campaign: "Round 6 waiting", skirmish: "Round 4 waiting" });
        // Fernpartien: Auch sie kann die letzte gewesen sein. Gesagt wird, wessen Befehle fehlen
        const mail = (id, name, at, sent) =>
          P.eval(`(() => { const S = Lab.fight("k1", 2); Save.keepNet("${id}", Lab.save(S, { mode: "net", at: ${at}, info: { name: "${name}" }, net: { kind: "letter", id: "${id}", sent: ${sent} && { rd: S.rd - ${sent == 2 ? 1 : 0}, l: [], code: "x", out: ${sent == 3 ? 0 : 1} } } })) })(); 0`);
        await mail("aaaaaa", "Six Lamps", T + 3e3, 1);
        assert.deepEqual(await see(), { resume: "Six Lamps, round 3. Waiting for their orders.", campaign: "Round 6 waiting", skirmish: "Round 4 waiting", hotseat: "Round 2 waiting", online: "" });
        await mail("bbbbbb", "Green Valley", T + 500, 0);
        assert.equal((await see()).online, "Your orders are due", "in einer anderen Fernpartie ist man dran");
        await mail("bbbbbb", "Green Valley", T + 4e3, 2);
        assert.deepEqual([(await see()).resume, (await see()).online], ["Green Valley, round 3. Your orders are due.", ""], "die versiegelten Befehle gehören zur Runde davor");
        await mail("bbbbbb", "Green Valley", T + 5e3, 3);
        assert.equal((await see()).resume, "Green Valley, round 3. Your letter is due.", "versiegelt, aber noch nicht abgeschickt");
        await P.eval("App.calls.length = 0; 0");
        await P.clickOn(LIVE + "[data-k=resume]");
        assert.deepEqual(await P.eval("App.calls.filter((c) => c[0] == 'resume')"), [["resume", "bbbbbb"]]);
        await P.eval(`Lab.prof("mid"); 0`);
      });
      await t.test("Neu beginnen: Gefragt wird nur, wenn genau dieser Platz belegt ist, und erst ab Runde 2. „Continue“ steht daneben", async () => {
        const PUT = { camp: ["k1", "Low Light"], ai: ["k2", "Twin Lakes"], hot: ["tea", "Tea Break"] },
          put = (k, n) => P.eval(`Save.keep(Lab.save(Lab.fight("${PUT[k][0]}", ${n}), { mode: "${k}", gid: "${k}", info: { name: "${PUT[k][1]}", mis: "" } })); 0`),
          asked = () => P.eval(`document.querySelector(".m-ask:not([inert]) p")?.textContent ?? ""`),
          begun = () => P.eval(`App.calls.filter((c) => /^(play|mission)$/.test(c[0])).length`),
          start = async (page) => {
            await show(page);
            await P.eval("App.calls.length = 0; 0");
            await P.clickOn(LIVE + "[data-k=start]");
            return [await asked(), await begun()];
          };
        for (const [page, kind, what, at] of [["skirmish", "ai", "skirmish", "skirmish"], ["hotseat", "hot", "two-player battle", "hotseat"], ["mission", "camp", "mission", "campaign"]]) {
          const more = () => P.eval(`(() => { const b = document.querySelector("${LIVE}[data-do=resume]"); return b && [b.getAttribute("aria-label"), b.matches(".bt.main")] })()`);
          await P.eval(`Lab.prof("fresh"); 0`);
          for (const k in PUT) if (k != kind) await put(k, 5);
          assert.deepEqual(await start(page), ["", 1], page + ": Was in den anderen Plätzen liegt, bleibt ja da");
          await open(at);
          assert.equal(await more(), null, at + ": keine Partie dieser Art, kein „Continue“");
          await put(kind, 0);
          assert.deepEqual(await start(page), ["", 1], page + ": In Runde 1 ist noch nichts verloren");
          await put(kind, 3);
          assert.deepEqual(await start(page), [`${PUT[kind][1]} is waiting in round 4. One ${what} is kept at a time, and the new one takes its place.`, 0]);
          await P.clickOn(".m-ask:not([inert]) [data-do=no]");
          await P.waitFor(`!document.querySelector(".m-ask:not([inert])")`);
          assert.equal(await begun(), 0, page + ": „Keep it“ behält sie");
          await P.clickOn(LIVE + "[data-k=start]");
          await P.clickOn(".m-ask:not([inert]) [data-do=yes]");
          await P.waitFor(`App.calls.some((c) => /^(play|mission)$/.test(c[0]))`);
          await open(at);
          assert.deepEqual(await more(), [`Continue ${PUT[kind][1]}, round 4`, true], at);
          await P.clickOn(LIVE + "[data-do=resume]");
          assert.deepEqual(await P.eval("App.calls.filter((c) => c[0] == 'resume')"), [["resume", kind]]);
        }
        // Alles löschen nennt jede Partie, die dabei verloren geht
        await P.eval(`Lab.prof("mid"); 0`);
        await put("camp", 5);
        await put("hot", 1);
        await open("settings");
        await P.clickOn(LIVE + "[data-do=wipe]");
        assert.equal(await asked(), "This removes 3 finished missions, all medals and records, your mission in round 6, your skirmish in round 7, your two-player battle in round 2 and 2 online games. Settings stay. There is no way back.");
        await P.clickOn(".m-ask:not([inert]) [data-do=yes]");
        await P.waitFor("!Save.last()");
        await load("page=title&prof=mid"); // die Meldung danach steht sonst noch über den nächsten Seiten
      });
      await t.test("Einsatzbefehl: In jeder Breite liegt jede Stufe des Gegners frei neben dem Startknopf", async () => {
        await size(1280, 800);
        await show("mission");
        const bad = [];
        for (const [h, u] of [[800, 1], [620, 1.15], [400, 1]])
          for (let w = h < 500 ? 560 : 480; w <= 1420; w += 47) {
            await size(w, h, u);
            await sleep(110); // so lange wartet die Seite, bis sie die Karte in neuer Größe zeichnet
            bad.push(...(await P.eval("Kit.reach(false)")).map((x) => `${w}×${h} ×${u}: ${x}`));
          }
        assert.deepEqual(bad, []);
      });
      await t.test("Einsatzbefehl mit Tasten: Der Pfeil rollt das Blatt bis ans Ende, danach führt er weiter", async () => {
        await size(1024, 480);
        await show("mission");
        const leaf = `document.querySelector("${LIVE}.m-leaf")`,
          at = () => P.eval(`(() => { const e = ${leaf}; return [document.activeElement === e, Math.round(e.scrollTop), e.scrollHeight - e.clientHeight] })()`);
        assert.equal(await P.eval("document.activeElement.dataset.k"), "start", "Der Startknopf hat den Fokus");
        for (let i = 0; i < 3 && !(await at())[0]; i++) await P.key("Tab");
        let [on, y, max] = await at();
        assert.ok(on && y == 0 && max > 60, `Tab erreicht das Blatt, es läuft über: ${[on, y, max]}`);
        for (let i = 0; i < 60 && y < max - 1; i++) {
          await P.key("ArrowDown");
          // Der Browser rollt weich: erst weiterdrücken, wenn das Blatt steht. Sonst ist es beim nächsten Druck schon am Ende
          await sleep(40);
          await P.eval(`(async () => { const e = ${leaf}; for (let i = 0, n = 0, p = -1; i < 90 && n < 4; i++) { await new Promise(requestAnimationFrame); n = e.scrollTop == p ? n + 1 : 0; p = e.scrollTop; } })()`);
          [on, y] = await at();
          assert.ok(on, "Fokus bleibt beim Rollen auf dem Blatt");
        }
        assert.ok(y >= max - 1, `unten angekommen: ${y} von ${max}`);
        await P.key("ArrowDown");
        assert.equal((await at())[0], false, "danach geht der Fokus weiter");
        await size(1280, 800);
      });
      await t.test("Gefecht: Beim allerersten Mal liegt die kleinste Karte auf dem Tisch, danach die letzte Wahl", async () => {
        const first = async (prof) => {
          await P.eval(`Lab.prof("fresh"); ${prof}; 0`);
          await open("skirmish");
          return P.eval(`document.querySelector('${LIVE}.m-index [aria-checked="true"]').dataset.v`);
        };
        assert.equal(await first(""), await P.eval("Gen.list.reduce((a, b) => (b.w * b.h < a.w * a.h ? b : a)).id"));
        await P.clickOn(LIVE + "[data-k=map-lamp]");
        await open("title");
        await open("skirmish");
        assert.equal(await P.eval(`document.querySelector('${LIVE}.m-index [aria-checked="true"]').dataset.v`), "lamp", "wer gewählt hat, findet seine Wahl wieder");
        assert.equal(await first("Save.prof.best = { k2: { rounds: 20, lvl: 1 } }"), "k1", "schon ein Gefecht gewonnen");
        assert.equal(await first("Save.prof.last = { map: 'chim' }"), "chim");
        assert.equal(await first("Save.prof.last = { map: 'weg' }"), "k1", "die Karte gibt es nicht mehr");
      });
      await t.test("Gefecht: Die Zeile unter den Regeln sagt, worum es geht", async () => {
        const hint = () => text(".m-hint p"),
          step = (k, d = 1) => P.clickOn(`${LIVE}[data-do=step][data-v=${k}][data-d="${d}"]`);
        await P.eval(`Lab.prof("fresh"); 0`);
        await open("skirmish");
        assert.equal(await hint(), HQ + " Printed rules for this chart. Change what you like.");
        await step("mode");
        assert.equal(await hint(), LAMPS(60));
        await step("goal");
        assert.equal(await hint(), "Points from radar stations that end the game.");
        await open("skirmish");
        assert.equal(await hint(), LAMPS(80) + " Two rules differ from the printed ones.", "neu geöffnet gelten die eigenen Regeln weiter");
        await step("mode");
        assert.equal(await hint(), HQ);
        await step("limit");
        assert.equal(await hint(), "After round 32 the stronger side wins.");
        // Eine andere Karte, eine neue Zufallskarte: wieder zuerst die Siegbedingung
        for (const go of ["[data-k=map-k1]", "[data-k=map-rnd]", "[data-do=roll]"]) {
          if (go != "[data-k=map-k1]") await step("fog");
          await P.clickOn(LIVE + go);
          assert.ok((await hint()).startsWith(HQ), go);
        }
      });
      await t.test("Gefecht: Auf breiten Schirmen rückt beim Umstellen nichts unter dem Zeiger weg", async () => {
        const bad = [];
        for (const [w, h] of [[1280, 800], [1366, 650], [1920, 1080]]) {
          await size(w, h);
          for (const m of ["tea", "k1"]) {
            await P.eval(`Lab.prof("fresh"); Save.prof.last = { map: "${m}" }; 0`);
            await open("skirmish");
            const l = await P.eval(`(async () => {
              const q = (s) => document.querySelector("${LIVE}" + s), bad = [],
                keys = [...document.querySelectorAll("${LIVE}[data-step]")].map((e) => e.dataset.step),
                arrow = (k) => q("[data-do=step][data-v=" + k + "][data-d='1']"),
                at = () => [q(".m-view"), ...keys.map(arrow)].map((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round).join() }),
                was = at();
              for (const k of [...keys, "mode"]) {
                arrow(k).click();
                await new Promise((r) => requestAnimationFrame(r));
                const now = at(), i = now.findIndex((x, i) => x != was[i]), t = q(".m-table"), s = q(".m-hint p").getBoundingClientRect();
                if (i >= 0) bad.push(k + " verschiebt " + (i ? keys[i - 1] : "die Seekarte") + ": " + was[i] + " → " + now[i]);
                if (t.scrollHeight > t.clientHeight || s.bottom > t.getBoundingClientRect().bottom) bad.push(k + ": der Satz ist nicht ganz zu sehen");
              }
              return bad;
            })()`);
            bad.push(...l.map((x) => `${m} ${w}×${h}: ${x}`));
          }
        }
        assert.deepEqual(bad, []);
        await size(1280, 800);
      });
      await t.test("Reiter: Der gewählte ist beim Öffnen und nach dem Wählen ganz zu sehen", async () => {
        const bad = [],
          see = async (sel, where) => {
            const r = await P.eval(`(() => {
              const b = document.querySelector('${LIVE}${sel}'), r = b.getBoundingClientRect(), s = b.parentNode.getBoundingClientRect();
              let e = b.parentNode.parentNode;
              while (e && !e.scrollLeft) e = e.parentNode;
              return r.left < Math.max(0, s.left) - 1 || r.right > Math.min(innerWidth, s.right) + 1 || r.top < s.top - 1 || r.bottom > Math.min(innerHeight, s.bottom) + 1 ? b.textContent + " abgeschnitten" : e ? "rollt mit: " + e.className : "";
            })()`);
            if (r) bad.push(where + r);
          };
        for (const [w, h] of [[390, 844], [844, 390], [320, 568], [1280, 800], [1366, 650]]) {
          await size(w, h, 1, w < 900);
          for (const m of ["k1", "k5", "chim"]) {
            await P.eval(`Lab.prof("fresh"); Save.prof.last = { map: "${m}" }; 0`);
            await open("skirmish");
            await see('.m-index [aria-checked="true"]', `${w}×${h} offen `);
          }
          for (const m of ["rnd", "tea"]) {
            await P.eval(`document.querySelector("${LIVE}[data-k=map-${m}]").click(); 0`);
            await see('.m-index [aria-checked="true"]', `${w}×${h} gewählt `);
          }
          await open("manual", '"keys"');
          await see('.m-tabs [aria-selected="true"]', `${w}×${h} Handbuch `);
          await P.eval(`document.querySelector("${LIVE}[data-k=tab-tides]").click(); 0`);
          await see('.m-tabs [aria-selected="true"]', `${w}×${h} Handbuch gewählt `);
          for (const k of await P.eval(`[...document.querySelectorAll("${LIVE}.m-tabs button")].map((b) => b.dataset.k.slice(4))`)) {
            await open("manual", JSON.stringify(k));
            await see('.m-tabs [aria-selected="true"]', `${w}×${h} Handbuch ${k} `);
            bad.push(...(await P.eval("Kit.loose()")).map((x) => `${w}×${h} Handbuch ${k}: ${x}`));
          }
        }
        assert.deepEqual(bad, []);
        await P.eval(`Lab.prof("mid"); 0`);
        await size(1280, 800);
      });
      await t.test("Pause: Eine Zeile sagt in jeder Mission und jedem Gefecht, worum es geht", async () => {
        const l = await P.eval(`(async () => {
          const L = [], see = (o) => { Game.start(o); Menu.open("pause"); return document.querySelector("${LIVE}.m-aim")?.textContent ?? null; };
          for (const m of Campaign.list) {
            const { M, opt } = m.make({}), S = Sim.create(M, { ...opt, co: m.co.map((x) => (Array.isArray(x) ? x[0] : x)) }), t = see({ mode: "camp", S, me: m.me, name: m.n, mis: m.id }), o = S.mis.obj.find((o) => o.main && o.st == "open");
            if (!o || !o.d || t != o.t + (o.of > 1 ? " " + o.n + "/" + o.of : "") + o.d) L.push(m.id + ": " + t);
          }
          // Hauptziel geschafft, nur noch Nebenziele offen; dann gar keins mehr
          const S = Sim.create(Campaign.list[0].make({}).M, Campaign.list[0].make({}).opt), side = { id: "x", t: "Side", d: " How.", st: "open" };
          S.mis = { ...S.mis, obj: [{ ...S.mis.obj[0], st: "done" }, side] };
          L.push(see({ mode: "camp", S, me: 1, mis: "light" }));
          S.mis.obj = [{ ...side, st: "done" }];
          L.push(see({ mode: "camp", S, me: 1, mis: "light" }));
          for (const opt of [{}, { limit: 24 }, { mode: "domination", goal: 80 }, { mode: "domination", goal: 60, limit: 32 }]) L.push(see({ mode: "ai", S: Lab.fight("tea", 0, { limit: 0, ...opt }), me: 1, name: "Tea Break", map: "tea" }));
          Menu.close();
          Game.start({ mode: "demo", S: Lab.fight("k2", 4), me: 0, lvl: 1, name: "Twin Lakes" });
          return L;
        })()`);
        assert.deepEqual(l, ["Side How.", null, HQ, HQ + " After round 24 the stronger side wins.", LAMPS(80), LAMPS(60) + " After round 32 the side with more points wins."]);
      });
      await t.test("Einstellungen: Jede hat ihren Schalter, leere Runden lassen sich anhalten", async () => {
        await open("settings");
        const miss = await P.eval(`Object.keys(Save.SET).filter((k) => !document.querySelector(["[data-do=flip][data-v=" + k + "]", "[data-opt=" + k + "]", "[data-do='opt." + k + "']"].map((s) => "${LIVE}" + s).join()))`);
        assert.deepEqual(miss, ["quiet"], "den Ton stellt der Knopf im Spiel ab");
        const flow = `${LIVE}[data-do=flip][data-v=flow]`,
          now = () => P.eval(`(() => { const b = document.querySelector("${flow}"); return [Save.get("flow"), b.getAttribute("aria-checked"), b.textContent, document.querySelector("${LIVE}#o-flow").firstChild.data] })()`);
        assert.deepEqual(await now(), [true, "true", "On", "Skip empty rounds"]);
        await P.clickOn(flow);
        assert.deepEqual(await now(), [false, "false", "Off", "Skip empty rounds"]);
        await P.clickOn(LIVE + "[data-do=defaults]");
        assert.deepEqual(await now(), [true, "true", "On", "Skip empty rounds"]);
      });
      await t.test("Einstellungen: Wer zum Blättern über einen Regler wischt, verstellt nichts", async () => {
        await size(390, 844, 1, 1);
        await open("settings");
        const at = () =>
            P.eval(`(() => {
              const r = document.querySelector("${LIVE}[data-opt=music]"), b = r.getBoundingClientRect();
              return { v: [+r.value, +r.style.getPropertyValue("--v"), +r.nextElementSibling.textContent, Save.get("music")], x: b.x, y: b.y + b.height / 2, w: b.width, top: document.querySelector("${LIVE}.m-opts").scrollTop };
            })()`),
          // Finger auf 30 % des Reglers aufsetzen und um dx, dy ziehen
          swipe = async (dx, dy) => {
            const { x, y, w } = await at(),
              x0 = x + w * 0.3;
            await P.touch("touchStart", [[x0, y]]);
            for (let i = 1; i <= 10 && (dx || dy); i++) {
              await P.touch("touchMove", [[x0 + (dx * i) / 10, y + (dy * i) / 10]]);
              await sleep(16);
            }
            await P.touch("touchEnd", []);
            for (let y0 = -1, y1; y0 !== (y1 = (await at()).top); y0 = y1) await sleep(120); // ausrollen lassen
          },
          home = [80, 0.8, 80, 0.8];
        assert.deepEqual((await at()).v, home);
        for (const [dx, dy] of [[0, -160], [0, 160], [30, -170], [-30, 170]]) {
          const { top } = await at();
          await swipe(dx, dy);
          const q = await at();
          assert.deepEqual(q.v, home, `Wischen um ${dx}, ${dy} lässt den Wert stehen`);
          assert.notEqual(q.top, top, `Wischen um ${dx}, ${dy} blättert`);
          await P.eval(`document.querySelector("${LIVE}[data-opt=music]").scrollIntoView({ block: "center" }); 0`);
        }
        const { top, w } = await at();
        await swipe(0, 0);
        assert.ok(Math.abs((await at()).v[0] - 30) <= 5, "Antippen stellt den Wert ein: " + (await at()).v);
        await swipe(w * 0.4, 0);
        const { v, top: top2 } = await at();
        assert.ok(Math.abs(v[0] - 70) <= 5 && v[1] == v[0] / 100 && v[2] == v[0] && v[3] == v[1], "Querziehen auch: " + v);
        assert.equal(top2, top);
        await P.eval("Save.set('music', Save.SET.music); 0");
        await size(1280, 800);
      });
      await t.test("Gefecht: jede Regel in jeder Stellung ergibt eine spielbare Partie", async () => {
        await P.eval(`Lab.prof("fresh"); 0`); // nichts gespeichert: Der Start fragt nicht nach
        await open("skirmish");
        const n = await P.eval(`(async () => {
          const L = [], start = document.querySelector("[data-k=start]");
          let n = 0;
          for (const k of [...document.querySelectorAll("[data-step]")].map((e) => e.dataset.step)) {
            const last = +document.querySelector("[data-step='" + k + "']").getAttribute("aria-valuemax");
            for (let i = 0; i <= last; i++) {
              document.querySelector("[data-do=step][data-v='" + k + "'][data-d='1']").click();
              App.calls.length = 0;
              start.click();
              const c = App.calls.find((x) => x[0] == "play")[1], M = Gen.list.find((m) => m.id == c.map).make(), S = Sim.create(M, c.opt);
              Sim.step(S, { 1: [], 2: [] });
              if (c.mode != "ai" || S.rd != 2 || S.co[1] != c.opt.co[0]) L.push(k + i);
              n++;
            }
          }
          if (L.length) throw new Error(L.join());
          return n;
        })()`);
        assert.ok(n > 25, "Stellungen geprüft: " + n);
        await P.clickOn("[data-do=reset], [data-k=start]");
      });
      await t.test("Zufallskarte: gleicher Code, gleiche Karte", async () => {
        await open("skirmish");
        await P.clickOn("[data-do=map][data-v=rnd]");
        const code = await P.eval("document.getElementById('m-code').value");
        await P.clickOn("[data-do=roll]");
        const other = await P.eval("document.getElementById('m-code').value");
        assert.notEqual(other, code);
        // Tippen, noch bevor das nächste Bild gezeichnet ist: Das neue Feld hört trotzdem schon zu
        await P.eval(`(() => { document.querySelector("[data-do=roll]").click(); const f = document.getElementById("m-code"); f.focus(); f.value = ${JSON.stringify(code.toLowerCase())}; f.dispatchEvent(new Event("input", { bubbles: true })); })()`);
        await P.eval("App.calls.length = 0, document.querySelector('[data-k=start]').click(), 0");
        const same = await P.eval(`(() => {
          const c = App.calls.find((x) => x[0] == "play")[1], t = (M) => JSON.stringify([M.w, M.h, M.T, M.U]);
          return [c.map, t(Gen.make(Gen.parse(c.map))) == t(Gen.make(Gen.parse(${JSON.stringify(code)}))), Sim.create(Gen.make(Gen.parse(c.map)), c.opt).U.length > 0];
        })()`);
        assert.deepEqual(same, [code, true, true]);
      });
      await t.test("Einsatzbefehl mit Tasten: Seitwärts in die Kartenliste führt der Pfeil zur gewählten Karte, und wieder heraus bleibt sie es", async () => {
        const at = () =>
          P.eval(`(() => {
            const a = document.activeElement, l = document.querySelector("${LIVE}.m-index");
            return [l.querySelector("[aria-checked=true]").dataset.v, l.contains(a) ? a.dataset.v : ""];
          })()`);
        for (const [left, right, map] of [
          ["ArrowLeft", "ArrowRight", "k1"],
          ["a", "d", "rnd"], // W A S D gelten im Menü wie die Pfeile
        ]) {
          await open("hotseat");
          await P.clickOn(`${LIVE}[data-k=map-${map}]`);
          // Beide Karten liegen verschieden hoch: Vom Kommandeur rechts aus ist höchstens eine davon die nächste
          await P.eval(`document.querySelector("${LIVE}[data-k=cast-0]").focus(); 0`);
          await P.key(left);
          assert.deepEqual(await at(), [map, map], "hinein");
          for (let i = 0; i < 3 && (await at())[1]; i++) await P.key(right);
          assert.deepEqual(await at(), [map, ""], "und heraus");
        }
        // In einem Textfeld bleiben es Buchstaben
        const [code, typed] = [await P.eval(`document.getElementById("m-code").value`), "dawsad"];
        await P.eval(`(() => { const f = document.getElementById("m-code"); f.focus(); f.select(); })()`);
        for (const k of typed) await P.key(k);
        assert.equal(await P.eval(`document.activeElement.id + document.activeElement.value.toLowerCase()`), "m-code" + typed);
        assert.notEqual(code, "");
      });
      await t.test("Einsatzbefehl mit Tasten: Runter geht es Karte für Karte, keine wird übersprungen", async () => {
        await open("hotseat");
        const maps = await P.eval(`[...document.querySelectorAll("${LIVE}.m-index [role=radio]")].map((b) => b.dataset.v)`),
          at = `document.activeElement.closest(".m-index") ? document.activeElement.dataset.v : ""`;
        assert.ok(maps.length > 12, maps.join());
        await P.eval(`(() => { const b = document.querySelector("${LIVE}.m-index [role=radio]"); b.focus(); b.click(); })()`);
        const seen = [await P.eval(at)];
        for (let i = 1; i < maps.length; i++) await P.key("ArrowDown"), seen.push(await P.eval(at));
        assert.deepEqual(seen, maps);
        for (let i = 1; i < maps.length; i++) await P.key("ArrowUp"), seen.push(await P.eval(at));
        assert.deepEqual(seen.slice(maps.length), maps.slice(0, -1).reverse(), "und wieder hinauf");
      });
      for (const [pg, w, h, map] of [["hotseat", 1600, 900, "rnd"], ["hotseat", 1366, 768, "k1"], ["skirmish", 1600, 900, "k1"], ["skirmish", 1024, 768, "rnd"]])
        await t.test(`Einsatzbefehl mit Tasten (${pg}, ${w} × ${h}, ${map}): Quer über das Blatt verstellt nichts, und alles ist zu erreichen`, async () => {
          await size(w, h);
          try {
            await open(pg);
            await P.clickOn(`${LIVE}[data-k=map-${map}]`);
            // Jedes Bedienelement bekommt eine Nummer; die Kartenliste und die Regeln merken sich, was sie sind
            const all = await P.eval(`(() => {
                const l = [...document.querySelectorAll("${LIVE}button, ${LIVE}input, ${LIVE}[tabindex='0']")].filter((e) => !e.disabled && e.offsetParent && !e.closest("[aria-hidden=true]"));
                return l.map((e, i) => ((e.dataset.spot = i), { i, name: e.dataset.step || e.dataset.k || e.id || e.dataset.do, list: !!e.closest(".m-index"), on: e.getAttribute("aria-checked") == "true", step: !!e.dataset.step }));
              })()`),
              state = () => P.eval(`JSON.stringify([...document.querySelectorAll("${LIVE}[aria-checked=true], ${LIVE}[data-step]")].map((e) => (e.dataset.k || e.dataset.step) + "=" + e.textContent.trim()))`),
              // In schmalen Fenstern liegt die Kartenliste quer
              flat = await P.eval(`(([a, b]) => a.offsetTop == b.offsetTop)(document.querySelectorAll("${LIVE}.m-index [role=radio]"))`),
              was = await state(),
              seen = new Set([all.findIndex((e) => e.name == "start")]);
            // Von Start aus überallhin. In der Kartenliste wählen die Pfeile, auf einer Regel verstellen links und rechts: Das ist gewollt
            for (const i of seen)
              for (const k of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
                const e = all[i],
                  side = /Left|Right/.test(k);
                if ((e.list && side == flat) || (e.step && side) || (e.name == "m-code" && side)) continue;
                await P.eval(`(() => { const e = document.querySelector("[data-spot='${i}']"); e.focus({ preventScroll: true }); e.scrollIntoView({ block: "nearest" }); })()`);
                // In kleinen Fenstern rollt der Pfeil erst das Blatt, bevor er weiterführt
                let to = i;
                for (let n = 0; n < (flat && !side ? 24 : 1) && to == i; n++) await P.key(k), (to = await P.eval(`+(document.activeElement.dataset.spot ?? -1)`));
                assert.ok(to >= 0, `${e.name} ${k}: Der Fokus ist weg`);
                assert.equal(await state(), was, `${e.name} ${k} verstellt etwas`);
                seen.add(to);
              }
            assert.deepEqual(
              all.filter((e) => !seen.has(e.i) && (!e.list || e.on)).map((e) => e.name),
              [],
              "nicht zu erreichen",
            );
            // Die Regeln hängen aneinander: von der ersten bis zur letzten nur mit ↓, und keine kommt zweimal
            const rules = await P.eval(`(() => {
                const l = [...document.querySelectorAll("${LIVE}.m-rules [data-step]")], b = (e) => e.getBoundingClientRect(), m = Math.min(...l.map((e) => b(e).left));
                l.filter((e) => b(e).left < m + 40).sort((x, y) => b(x).top - b(y).top)[0].focus();
                return l.map((e) => e.dataset.step);
              })()`),
              name = () => P.eval(`document.activeElement.dataset.step || document.activeElement.dataset.k || ""`),
              way = [await name()];
            for (let i = 1; i < rules.length; i++) await P.key("ArrowDown"), way.push(await name());
            assert.deepEqual([...way].sort(), [...rules].sort(), way.join());
            await P.key("ArrowDown");
            assert.ok(!rules.includes(await name()), "hinter der letzten Regel geht es weiter");
          } finally {
            await size(1280, 800);
          }
        });
      await t.test("Kommandeure: Wahl gilt, wer schon drüben steht, tauscht", async () => {
        await open("skirmish");
        await P.clickOn("[data-k=cast-0]");
        await P.clickOn("[data-do=take][data-v=stahl]");
        const co = await P.eval("(App.calls.length = 0, document.querySelector('[data-k=start]').click(), App.calls.find((x) => x[0] == 'play')[1].opt.co)");
        assert.deepEqual(co, ["stahl", "holt"]);
        await P.eval(`Lab.prof("mid"); 0`);
      });
      await t.test("Personalakten: Pfeile und W A S D sehen sich nur um, erst Enter oder Leertaste wählt und schließt", async () => {
        // Blatt offen (ein geschlossenes blendet noch aus)? Wer ist gewählt, und auf wem steht der Fokus?
        const at = () =>
          P.eval(`(() => {
            const f = document.querySelector(".m-over:not(.m-gone) .m-files"), a = document.activeElement;
            return f && [f.querySelector("[aria-checked=true]").dataset.v, a.closest(".m-files") ? a.dataset.v : ""];
          })()`);
        for (const [way, ok] of [
          [["ArrowDown", "ArrowRight"], "Enter"],
          [["s", "d"], " "],
        ]) {
          await open("hotseat");
          await P.clickOn("[data-k=cast-0]");
          const [was, first] = await at(),
            met = [first];
          assert.equal(first, was, "Der Fokus beginnt bei dem, der gewählt ist");
          for (const k of way) {
            await P.key(k);
            const l = await at();
            assert.ok(l, k + " schließt das Blatt");
            assert.equal(l[0], was, k + " ändert die Wahl");
            assert.ok(l[1] && !met.includes(l[1]), `${k} geht weiter: ${met} → ${l[1]}`);
            met.push(l[1]);
          }
          await P.key(ok);
          assert.equal(await at(), null, `„${ok}“ schließt das Blatt`);
          assert.equal(await P.eval("document.activeElement.dataset.k"), "cast-0", "Der Fokus ist wieder, wo er herkam");
          assert.equal(await P.eval("(App.calls.length = 0, document.querySelector('[data-k=start]').click(), App.calls.find((x) => x[0] == 'play')[1].opt.co[0])"), met.at(-1));
          await P.eval(`Lab.prof("mid"); 0`);
        }
      });
      await t.test("Handbuch: jede Einheit mit den Werten aus den Daten, Suche findet", async () => {
        await open("manual", '"units"');
        const miss = await P.eval(`Object.keys(UN).filter((k) => {
          const e = document.querySelector("[data-u='" + k + "']"), d = UN[k];
          if (!e) return true;
          const t = e.querySelector(".m-stats").textContent.replace(/\\s/g, "");
          return !(t.includes("Move" + d.mv) && t.includes("HP" + d.hp) && t.includes("Defence" + d.d) && e.textContent.includes(d.n) && (d.off || e.textContent.replace(/,/g, "").includes(d.c)));
        })`);
        assert.deepEqual(miss, []);
        await P.eval(`(() => { const f = document.getElementById("m-find"); f.value = "submarine"; f.dispatchEvent(new Event("input", { bubbles: true })); })()`);
        assert.ok(await P.eval("[...document.querySelectorAll('.m-entry')].filter((e) => e.offsetParent).length") >= 1);
        assert.ok(await P.eval("[...document.querySelectorAll('.m-entry')].filter((e) => e.offsetParent).length < Object.keys(UN).length"));
      });
      await t.test("Handbuch: Das Kleingedruckte sagt, was die Regeln machen, und die Suche findet es", async () => {
        await open("manual", '"basics"');
        const [T, R] = await P.eval(`(() => {
          const T = Object.fromEntries([...document.querySelectorAll("${LIVE}.m-fine .m-list > div")].map((e) => [e.querySelector("dt").textContent, e.querySelector("dd").textContent])),
            S = Lab.fight("k1", 0, { co: [null, null] }),
            [T1, I1] = ["K", "T"].map((k) => S.U.find((u) => u.k == k && u.p == 1) || { ...S.U.find((u) => u.p == 1), k });
          return [T, { foot: Rules.digMax(S, I1), tank: Rules.digMax(S, T1), hover: Rules.digMax(S, { ...T1, k: Object.keys(UN).find((k) => UN[k].mc == "hover") }), star: [4, 5, 24, 25].map((x) => Rules.stars({ x })) }];
        })()`);
        const W = "no one two three four five".split(" ");
        assert.deepEqual(Object.keys(T), ["Several on one target", "Victory", "Healing and repairs", "Digging in", "Experience", "Transports", "Zones of control", "What both sides know", "Rescue"]);
        // Wer an der Reihe ist, sagt die Reihenfolge der Befehle, und nach dem Ende des Ziels geschieht niemandem mehr etwas
        assert.deepEqual(queue(), [{ shot: [2], hp: [1, 1], dead: true }, { shot: [4], hp: [1, 1], dead: true }]);
        assert.match(T["Several on one target"], /in the order you gave them\. The moment a target is destroyed, .* holds fire: no shot, no return fire, nothing lost\./);
        assert.match(T["Digging in"], new RegExp(`up to ${W[R.foot]} on foot and ${W[R.tank]} on wheels`));
        assert.equal(R.hover, 0, "Luftkissen gräbt sich nicht ein");
        assert.deepEqual(R.star, [0, 1, 4, 5], "ein Stern je fünf Punkte, höchstens fünf");
        assert.match(T.Experience, /^Every five points .* Five is the most/);
        // Wer wo wie viel zurückbekommt, wie im Text
        assert.deepEqual(mends(), {
          plain: 0,
          hq: 2,
          airfield: 2,
          city: 1,
          factory: 1,
          radar: 1,
          theirs: 0,
          engineer: 2,
          "their engineer": 0,
          "moved next to an engineer": 2,
          "moved into a city": 0,
          "city and engineer": 2,
          "in the water next to an engineer": -3,
          harbor: 2,
          "ship by a rig": 2,
          "ship by their rig": 0,
          "aircraft on a rig": 2,
          "aircraft by a carrier": 2,
          "aircraft in the open": 0,
        });
        assert.match(T["Healing and repairs"], /held still and held fire gets 2 HP back in your headquarters or on your airfield, 1 in your city, factory or radar station\. .*: 2 HP for land units next to an engineer, for ships in your harbour or next to an oil rig, for aircraft on your airfield, on an oil rig or next to a carrier\. Only the best .* a land unit in the water recovers nothing/);
        // Übersetzen: wer hineinpasst, in welcher Folge es geschieht, was mit der Ladung wird
        const F = ferry();
        assert.deepEqual(F.fits, { APC: [2, "foot"], Skylifter: [2, "foot"], "Landing ship": [2, "land"] });
        assert.match(T.Transports, /^An APC or a Skylifter takes two infantry units, a landing ship any two land units except a Behemoth or another transport\./);
        assert.deepEqual([F.crossed, F.early, F.lost], [true, true, true]);
        assert.match(T.Transports, /everybody boards, then the transport moves, then passengers get off\. So give the transport its move first, .* Lose the transport, and you lose everyone aboard\.$/);
        assert.match(await P.eval(`[...document.querySelectorAll("${LIVE}.m-plates p")].map((e) => e.textContent).join("\\n")`), /Only an order from their commander can still change it\. In fog, so can somebody you can’t see\./);
        // Die Suche findet sie
        const find = (w) =>
          P.eval(`(() => { const f = document.getElementById("m-find"); f.value = ${JSON.stringify(w)}; f.dispatchEvent(new Event("input", { bubbles: true })); return [...document.querySelectorAll("${LIVE}.m-fine dt")].filter((e) => e.offsetParent).map((e) => e.textContent) })()`);
        for (const [n, l] of [
          ["Several on one target", "overkill reserve order destroyed fight"],
          ["Victory", "conquest domination win wins victory lose limit goal"],
          ["Healing and repairs", "heal healing repair repairs mend engineer recover"],
          ["Digging in", "dig digs"],
          ["Experience", "star veteran"],
          ["Transports", "transport transports load unload unloading board boarding aboard embark ferry carry cargo passengers apc skylifter ashore"],
          ["Zones of control", "zones"],
          ["What both sides know", "crates fog"],
          ["Rescue", "rescue drown"],
          ["Dashed brass", "objective zone brass"],
          ["The staff", "staff fill missing"],
          ["Empty rounds", "skip empty itself"],
          ["Blue and orange", "range reach blue"],
        ])
          for (const w of l.split(" ")) assert.ok((await find(w)).includes(n), `Suche nach „${w}“ findet „${n}“`);
        await find("");
      });
      await t.test("Pause: Kann der Browser nicht speichern, heißt der Knopf nur Leave und fragt nach", async () => {
        await P.eval("App.calls.length = 0; 0");
        await open("pause");
        assert.deepEqual([await text("[data-do=leave]"), await text(".m-err")], ["Save and leave", null]);
        await P.clickOn(LIVE + "[data-do=leave]");
        assert.equal(await calls("leave"), 1, "mit Speicher ohne Rückfrage");
        // Kein Platz mehr: So verhalten sich auch private Fenster
        await P.eval(`window.set_ = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error("voll") }; Save.store(); 0`);
        try {
          assert.equal(await P.eval("Save.ok"), false);
          await open("pause");
          assert.equal(await text("[data-do=leave]"), "Leave");
          assert.match(await text(".m-err"), /won’t keep your progress/);
          await P.eval("Kit.still(), 0");
          assert.deepEqual(await P.eval("[...Kit.spill(), ...Kit.reach(false)]"), []);
          await P.clickOn(LIVE + "[data-do=leave]");
          await P.waitFor("!!document.querySelector('.m-ask:not([inert])')");
          assert.equal(await calls("leave"), 1, "erst fragen");
          await P.clickOn(".m-ask:not([inert]) [data-do=no]");
          await P.waitFor("!document.querySelector('.m-ask:not([inert])')");
          assert.deepEqual([await calls("leave"), await P.eval("Menu.page")], [1, "pause"], "Keep playing lässt alles, wie es ist");
          await P.clickOn(LIVE + "[data-do=leave]");
          await P.clickOn(".m-ask:not([inert]) [data-do=yes]");
          await P.waitFor("App.calls.filter((c) => c[0] == 'leave').length == 2");
        } finally {
          await P.eval("Storage.prototype.setItem = set_; Save.store(); 0");
        }
      });
      await t.test("Auswertung: Sieg, Niederlage, Zweispieler, Mission", async () => {
        for (const [k, re] of [
          ["win", /victory/i],
          ["lose", /defeat/i],
          ["hot", /victory|wins/i],
        ]) {
          await open("result", `Lab.result("${k}")`);
          assert.match(await P.eval("document.querySelector('#menu .m-page:not([inert]) .m-report').innerHTML"), re, k);
        }
        // Unentschieden und Rundenlimit: niemand hat gewonnen, oder die Punkte entscheiden
        for (const [k, stamp, why, main] of [
          ["draw", "Draw", "Time ran out with nothing between you, round 6.", "Rematch"],
          ["hot-draw", "Draw", "Time ran out with nothing between you, round 6.", "Play again"],
          ["wiped-draw", "Draw", "Nobody left standing, round 6.", "Rematch"],
          ["points", "Victory", "Time ran out. You led by 41 points to 28, round 6.", "Rematch"],
        ]) {
          await open("result", `Lab.result("${k}")`);
          const r = await P.eval(`(() => {
            const q = (s) => document.querySelector("${LIVE}" + s);
            return [q(".m-stamp").getAttribute("aria-label"), q(".m-lead").textContent, q("footer .main").textContent, document.querySelectorAll("${LIVE}.m-pair .won").length, document.querySelectorAll("${LIVE}.m-pair .m-photo").length, !!q(".m-graph"), !!q(".m-numbers"), !!q(".m-vets")];
          })()`);
          assert.deepEqual(r, [stamp, why, main, k == "points" ? 1 : 0, 2, true, true, true], k);
        }
        await open("result", 'Lab.result("light-lose")');
        await P.eval(`document.querySelector("#menu [data-do=skip]")?.click(); 0`);
        assert.match(await P.eval("document.querySelector('#menu .m-page:not([inert]) .m-report').innerHTML"), /defeat/i);
      });
      /** Was an den Beschriftungen des Stärkeverlaufs nicht stimmt: zu klein, außerhalb oder übereinander. */
      const labels = `(() => {
        const v = document.querySelector("${LIVE}.m-graph svg"), B = v.getBoundingClientRect(), k = B.width / v.viewBox.baseVal.width, bad = [],
          l = [...v.querySelectorAll("text")].map((t) => [t.textContent, t.getBoundingClientRect(), parseFloat(getComputedStyle(t).fontSize) * k]);
        l.forEach(([t, b, px], i) => {
          if (px < 11) bad.push(t + " hat nur " + px.toFixed(1) + " px");
          if (b.left < B.left - 1 || b.right > B.right + 1 || b.top < B.top - 1 || b.bottom > B.bottom + 1) bad.push(t + " ragt hinaus");
          for (const [o, c] of l.slice(i + 1)) if (b.left < c.right - 1 && c.left < b.right - 1 && b.top < c.bottom - 2 && c.top < b.bottom - 2) bad.push(t + " liegt auf " + o);
        });
        return bad;
      })()`;
      await t.test("Auswertung: Der Stärkeverlauf ist in jeder Breite zu lesen, der Zeiger trifft die Runde", async () => {
        const bad = [];
        for (const kind of ["hot", "light", "points"]) {
          await open("result", `Lab.result("${kind}")`);
          await P.eval(`document.querySelector("#menu [data-do=skip]")?.click(); 0`);
          for (const [w, h, u] of [[1280, 800, 1], [320, 568, 1], [390, 844, 1], [390, 844, 1.3], [844, 390, 1], [768, 1024, 1], [1920, 1080, 1.15]]) {
            await size(w, h, u, w < 900);
            await sleep(160); // die offene Seite zeichnet kurz nach dem letzten Größenwechsel neu
            const l = await P.eval(`(async () => {
              const v = document.querySelector("${LIVE}.m-graph svg"), B = v.getBoundingClientRect(), bad = ${labels};
              // Der Zeiger über der Zahl einer Runde liest genau diese Runde ab: die erste, eine mittlere und die letzte
              const rounds = [...v.querySelectorAll('text[text-anchor="middle"]')];
              for (const e of [rounds[0], rounds[rounds.length >> 1], rounds[rounds.length - 1]]) {
                const b = e.getBoundingClientRect(), x = b.x + b.width / 2;
                v.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: B.y + 40 }));
                // Mit „Less motion“ steht alles erst nach zwei, drei Bildern an seinem Platz
                const off = () => { const c = v.querySelector(".cross .c1").getBoundingClientRect(); return Math.abs(c.x + c.width / 2 - x) > 1.5; };
                for (let i = 0; i < 90 && (i < 3 || off()); i++) await new Promise((r) => requestAnimationFrame(r));
                const tip = document.querySelector("${LIVE}.m-tip"), r = tip.getBoundingClientRect();
                if (tip.querySelector("b").textContent != (e.textContent == "Start" ? "At the start" : "Round " + e.textContent)) bad.push("Runde " + e.textContent + " liest " + tip.querySelector("b").textContent);
                if (off()) bad.push("Fadenkreuz neben Runde " + e.textContent);
                if (r.left < -1 || r.right > innerWidth + 1) bad.push("Ablesung ragt hinaus bei " + e.textContent);
              }
              return bad;
            })()`);
            bad.push(...l.map((x) => `${kind} ${w}×${h} ×${u}: ${x}`));
          }
        }
        assert.deepEqual(bad, []);
        await size(1280, 800);
      });
      await t.test("Auswertung: Auch wenn beide fast gleichauf enden, überdecken sich ihre Endwerte nicht", async () => {
        const bad = [];
        for (const [w, h] of [[1280, 800], [320, 568]]) {
          await size(w, h, 1, w < 900);
          // Ganz oben im Bild, in der Mitte und ganz unten, einmal liegt der eine vorn und einmal der andere
          for (const [a, b] of [[3000, 2990], [2920, 2820], [2820, 2920], [3000, 3000], [2560, 3000], [1500, 1400], [560, 0], [100, 420], [60, 0], [0, 0]]) {
            await open("result", `((r) => ((r.S.hist = [[3000, 3000], [2800, 2600], [${a}, ${b}]]), r))(Lab.result("hot"))`);
            await P.eval(`document.querySelector("#menu [data-do=skip]")?.click(); 0`);
            await sleep(60);
            const who = await P.eval(`[...document.querySelectorAll("${LIVE}.m-graph .who")].map((e) => [e.textContent, e.nextElementSibling.textContent.replace(/\\D/g, ""), e.getBoundingClientRect().top])`),
              what = `${w}×${h}, ${a} zu ${b}`;
            bad.push(...(await P.eval(labels)).map((x) => `${what}: ${x}`));
            assert.deepEqual(who.map((x) => x.slice(0, 2)), [["Meridian", String(a)], ["Cinder", String(b)]], what);
            if (a != b && who[0][2] < who[1][2] != a > b) bad.push(what + ": Wer mehr hat, steht unten");
          }
        }
        assert.deepEqual(bad, []);
        await size(1280, 800);
      });
      await t.test("Online: Einladung schreiben, einfügen, annehmen; laufende Partien öffnen und löschen", async () => {
        await open("online");
        await P.clickOn("[data-do=setup]");
        await P.clickOn("[data-k=start]");
        await P.waitFor("!!document.getElementById('m-out')");
        const text = await P.eval("document.getElementById('m-out').value");
        assert.match(text, /TW3/);
        // Schon jetzt eine angefangene Partie. Wer zurückgeht, ohne die Einladung je kopiert zu haben, behält keine
        assert.equal(await P.eval("Save.nets().length"), 3);
        await P.key("Escape");
        assert.equal(await P.eval("Save.nets().length"), 2);
        await P.clickOn("[data-k=start]");
        await P.waitFor("!!document.getElementById('m-out')");
        await P.clickOn("[data-do=copy]");
        await P.key("Escape");
        assert.equal(await P.eval("Save.nets().length"), 3, "kopiert ist kopiert");
        await P.key("Escape");
        await P.waitFor("!!document.getElementById('m-in')");
        assert.match(await P.eval("document.querySelector('.m-running').innerText"), /Copy the invitation[^]*Copy the letter for round 4|Copy the letter for round 4[^]*Copy the invitation/);
        await P.eval("Save.keepNet(Save.nets().find((s) => s.net.code).net.id, null), 0");
        const paste = (s) => P.eval(`(() => { const f = document.getElementById("m-in"); f.value = ${JSON.stringify(s)}; f.dispatchEvent(new Event("input", { bubbles: true })); })()`);
        await paste("hello there");
        assert.match(await P.eval("document.querySelector('.m-err').textContent"), /code/i);
        await paste("Fancy a game? " + text);
        await P.eval("App.calls.length = 0; 0");
        await P.clickOn("[data-do=accept]");
        await P.waitFor("App.calls.some((c) => c[0] == 'play')");
        assert.deepEqual(await P.eval("App.calls.filter((c) => c[0] == 'play').map((c) => [c[1].mode, c[1].me])"), [["net", 2]]);
        const n = await P.eval("Save.nets().length");
        assert.equal(n, 2);
        // „Continue“ ist der Hauptknopf jeder Zeile, „Delete“ steht daneben. Bei den Six Lamps ist der Brief schon unterwegs
        await P.eval(`(() => { const s = Save.nets().find((s) => s.net.id == "a7"); s.net.sent.out = 1; s.at = Date.now(); Save.keepNet("a7", s) })(); 0`);
        await open("online");
        const rows = await P.eval(`[...document.querySelectorAll("${LIVE}.m-running li")].map((l) => [l.querySelector("h3").textContent, ...[...l.querySelectorAll("button")].map((b) => (b.matches(".main") ? "*" : "") + b.textContent.trim())])`);
        assert.deepEqual(rows, [["Green Valley", "*Continue", "Delete"], ["Six Lamps", "*Continue", "Copy the letter for round 4", "Delete"]], "wo man selbst dran ist, zuerst");
        for (const id of ["a7", "c2"]) {
          await P.eval("App.calls.length = 0; 0");
          await P.clickOn(`${LIVE}.m-running [data-k=net-${id}]`);
          assert.deepEqual(await P.eval("App.calls.filter((c) => c[0] == 'resume')"), [["resume", id]]);
        }
        await P.clickOn("[data-do=scrap]");
        await P.clickOn("[data-do=no]");
        assert.equal(await P.eval("Save.nets().length"), 2);
        await P.waitFor("!document.querySelector('.m-ask')");
        await P.clickOn("[data-do=scrap]");
        await P.clickOn("[data-do=yes]");
        await P.waitFor("Save.nets().length == 1");
      });
      await t.test("Einheitenbilder werden nachgezeichnet, sobald die Grafikkarte wieder da ist", async () => {
        const all = (c) => `[...document.querySelectorAll("${LIVE}canvas[data-unit]")].filter((c) => { const b = c.getBoundingClientRect(); return b.width && b.bottom > 0 && b.top < innerHeight }).${c}`,
          ink = "some((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v) => v))";
        // Ohne Grafikkarte liefert View.icon leere Bilder
        await P.eval("window.icon_ = View.icon; View.icon = (k, p, n) => Object.assign(document.createElement('canvas'), { width: n, height: n }); 0");
        await open("manual", '"units"');
        await P.waitFor(all("length > 1 && ") + all("every((c) => c.dataset.ok)"));
        assert.equal(await P.eval(all(ink)), false, "solange leer");
        await P.eval("View.icon = icon_; dispatchEvent(new Event('pictures')); 0");
        await P.waitFor(all(ink.replace("some", "every")));
      });
      await t.test("Fremder Text in Spielständen und Einladungen bleibt Text", async () => {
        await P.eval(`(() => {
          const X = '<img src=x onerror="window.hit_=1">', g = Save.game();
          Lab.prof("mid");
          window.X_ = X;
          Save.prof.best = { k1: { rounds: X, lvl: X }, tea: { rounds: 3, lvl: 9 } };
          const s = Save.game(), bad = (s) => Object.assign(s, { at: Date.now() + 5, info: { ...s.info, name: X }, S: { ...s.S, rd: X } });
          Save.keep(bad(s));
          for (const n of Save.nets()) Save.keepNet(n.net.id, bad(n));
          window.read_ = Net.read;
          Net.read = () => ({ kind: "invite", setup: { map: "k1", host: 1, name: X, opt: { mode: "domination", goal: X, limit: X } } });
        })()`);
        const seen = {};
        for (const p of ["title", "skirmish", "online"]) {
          await open(p);
          if (p == "online") {
            await P.eval(`(() => { const f = document.getElementById("m-in"); f.value = "TW3"; f.dispatchEvent(new Event("input", { bubbles: true })); })()`);
            await P.waitFor(`!!document.querySelector("${LIVE}[data-do=accept]")`);
          }
          seen[p] = await P.eval(`[document.querySelectorAll("[src]:not(script)").length, document.querySelector("${LIVE}").textContent.includes("<img")]`);
        }
        await sleep(60);
        assert.deepEqual(seen, { title: [0, true], skirmish: [0, true], online: [0, true] }, "kein Element daraus, der Name steht als Text da");
        assert.equal(await P.eval("window.hit_ || 0"), 0);
        await P.eval("Net.read = read_; Lab.prof('mid'); 0");
      });
      await t.test("Briefbogen einer Fernpartie: unter einer Menüseite taub und unsichtbar, danach wieder da", async () => {
        await P.eval(`Menu.close(); document.body.insertAdjacentHTML("beforeend", '<div id="letter"><button>Copy</button></div>'); document.querySelector("#letter button").focus(); 0`);
        const now = () => P.eval(`(() => { const e = document.getElementById("letter"); return [e.inert, e.contains(document.activeElement)] })()`),
          clear = (v) => P.waitFor(`getComputedStyle(document.getElementById("letter")).opacity == ${v}`, 2000);
        await clear(1);
        assert.deepEqual(await now(), [false, true]);
        await open("pause");
        assert.deepEqual(await now(), [true, false]);
        await clear(0);
        await P.clickOn(LIVE + "[data-do=resume]"); // liegt unter dem Bogen und ist trotzdem zu treffen
        await P.waitFor("!Menu.page");
        assert.deepEqual(await now(), [false, true], "der Fokus kommt zurück");
        await open("pause");
        await P.key("Escape");
        await P.waitFor("!Menu.page");
        assert.deepEqual(await now(), [false, true], "auch mit Escape");
        await clear(1);
        await P.eval(`document.getElementById("letter").remove(); 0`);
      });
      assert.deepEqual(faults(P), []);
    } finally {
      await B.close();
    }
  });
});
