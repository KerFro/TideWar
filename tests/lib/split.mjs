// Zwei Spieler an einer Tastatur: Handgriffe für Tests am geteilten Bildschirm. Der Tisch ist die Seite selbst (P.eval), die beiden
// Plätze sind Rahmen darin, jeder mit eigenem Game, View, UI (D.seat). Gespielt wird mit echten Tastendrücken an die Seite.
import assert from "node:assert/strict";
import { sleep } from "./chrome.mjs";

/** Aufpasser für guard(). Er läuft auf beiden Plätzen und auf dem Tisch mit. Der Tisch (viewer 0) gehört keiner Seite: Solange die
    Hälften über ihm liegen, hat er keine Einheit zu nennen, auch nicht im Verborgenen für eine Vorlesehilfe. */
const GUARD = `(() => {
  const me = Game.viewer, hud = document.getElementById("hud"),
    ok = new Set(); // Einheiten, die diese Seite schon gesehen hat
  let t0 = 0;
  window.LEAK = new Set();
  window.READ = 0;
  const hid = (S, u) => !!me && u.p != me && Rules.hid(S, u, me),
    now = () => (Game.phase == "plan" ? Game.S : Game.V),
    late = (u) => !ok.has(u.id) || performance.now() - t0 > 600, // Was in der Runde eben noch zu sehen war, darf kurz ausblenden
    names = (e) => [...e.innerHTML.matchAll(/Q(\\d+)Q/g)].map((m) => +m[1]),
    see = () => {
      for (const S of [Game.S, Game.V])
        for (const u of S ? S.U : []) {
          u.nm = "Q" + u.id + "Q";
          if (me && S === now() && !hid(S, u)) ok.add(u.id);
        }
    };
  Game.on("ev", (e, o = {}) => {
    if (!me) return;
    if (e.A && !o.hA) ok.add(e.A.id);
    if (e.D && !o.hD) ok.add(e.D.id);
    if (e.u && !o.hide) ok.add(e.u.id);
    if (e.id != null && !o.hide) ok.add(e.id);
    see();
  });
  Game.on("start phase shown", () => ((t0 = performance.now()), see()));
  see();
  new MutationObserver(() => {
    if (me || Split.covers) for (const id of names(hud)) READ++, ok.has(id) || LEAK.add("nennt " + id + " (" + Game.phase + ")");
  }).observe(hud, { childList: true, subtree: true, attributes: true, characterData: true });
  if (!me) return 0;
  // Beim Planen steht nichts Verborgenes auf der Karte. Was während der Runde zu sehen ist, prüft tests/view3d.test.mjs
  const draw = Tags.draw;
  Tags.draw = (dt, V, l, ...a) => {
    if (/^(plan|wait)$/.test(Game.phase))
      for (const u of l) if (hid(now(), u) && late(u)) LEAK.add("zeigt das Schild von " + u.id);
    return draw(dt, V, l, ...a);
  };
  addEventListener("message", ({ data: m }) => {
    if (m && m.k != "play" && Array.isArray(m.l) && m.l.some((q) => q.u != null && Rules.byId(Game.S, q.u).p != me)) LEAK.add("bekommt fremde Befehle mit " + m.k);
  });
  /** Schlägt jede Tafel auf, dann zeigt und drückt der Cursor auf jedes Feld, auf dem etwas Verborgenes steht. Liefert, wie viele. */
  window.POKE = async () => {
    const l = Game.S.U.filter((u) => hid(Game.S, u)),
      live = [...hud.querySelectorAll(".h-dos, .h-look, .h-fore, .h-alerts, .sr[data-n]")],
      check = (u, how) => {
        UI.frame(0);
        for (const e of live) if (names(e).includes(u.id)) LEAK.add("verrät " + u.id + " beim " + how + " in " + e.className);
      };
    for (const k of ["cmd", "log", "orders", "co", "foe", "tide", "goals"]) UI.kit.show(k), UI.frame(0), await new Promise(requestAnimationFrame);
    UI.kit.shut();
    for (const u of l) {
      Input.point(u.c, u.r);
      check(u, "Zeigen");
      Input.act(u.c, u.r);
      check(u, "Drücken");
      Game.clear();
      Game.cancel();
      const f = View.units && View.units.get(u.id);
      if (f && (f.want > 0 || (f.alpha > 0.03 && late(u)))) LEAK.add("zeigt die Figur von " + u.id);
    }
    return l.length;
  };
  return 0;
})()`;

// ms: So lange zählt die Aktionstaste nach einem Wechsel nicht, und so lange muss sie ruhen, wenn jemand schon vor dem Wechsel darauf
// gehämmert hat (CALM und REST in split.js)
const SOON = 480;
/** ms: So lange zählt → nicht, wenn es inzwischen etwas anderes heißt als beim letzten Mal (way in seat.js). */
export const TWICE = 620;

/** P: ein Spieler aus player.mjs. */
export function split(P) {
  const D = {
    /** Wertet s auf dem Platz p aus; undefined, wenn es ihn nicht gibt. */
    seat: (p, s) => P.page.inside(`?seat=${p}`, s),
    /** Wartet, bis s auf dem Platz p gilt. */
    async until(p, s, ms = 20000) {
      for (const t0 = Date.now(); ; await sleep(40)) {
        const v = await D.seat(p, s);
        if (v) return v;
        if (Date.now() - t0 > ms) throw new Error(`Timeout auf Platz ${p}: ${s}`);
      }
    },
    /** Lage der Taste c (up left down right go) des Spielers p, etwa key(2, "go") → "Enter". */
    key: (p, c) => P.eval(`Object.keys(Split.KEYS[${p}]).find((k) => Split.KEYS[${p}][k] == "${c}")`),
    /** Spieler p gibt nacheinander Befehle: do(1, "+up", "right", "go"). right ist ein Schritt, go die Aktionstaste angetippt, +up sie
        mit einer Richtung dazu und hold so lange gehalten, bis das Rad aufgeht. */
    async do(p, ...l) {
      const K = P.page,
        go = await D.key(p, "go");
      for (const c of l) {
        const k = c == "hold" ? [go] : c[0] == "+" ? [go, await D.key(p, c.slice(1))] : [await D.key(p, c)],
          down = k.map((x) => K.down(x));
        if (c == "hold") await D.until(p, `!document.querySelector(".h-wheel").hidden`, 3000);
        // Sonst geht alles ohne Warten hinaus: Stockt die Seite, würde aus einem Antippen ein Halten
        await Promise.all([...down, ...k.reverse().map((x) => K.up(x))]);
        await sleep(90); // so lange braucht ein Mensch, und zwei Richtungen kurz hintereinander gälten als eine schräge
      }
      await D.drawn(p);
    },
    /** Zeichnet auf dem Platz p, was an der Oberfläche fällig ist. Sonst läse ein Test auf einem vollen Rechner manchmal noch das Bild
        von vor dem Befehl. */
    drawn: (p) => D.seat(p, `typeof UI != "undefined" && Game.S && UI.frame(0), 0`),
    /** Spielt Tasten mit genauen Abständen ab: [ms, "KeyW"] drückt, [ms, "-KeyW"] lässt los. Auf Hundertstel kommt es dabei an, und
        ein voller Rechner hielte sie sonst nicht ein. Der Tisch misst am Zeitstempel, also geht alles in einem Zug. t0: Von diesem
        Augenblick an zählen die ms, sonst von jetzt; so lässt sich auch spielen, dass etwas verspätet ankommt. */
    play: (l, t0 = "performance.now()") =>
      P.eval(`(() => {
        const t0 = ${t0};
        for (const [ms, k] of ${JSON.stringify(l)}) {
          const e = new KeyboardEvent(k[0] == "-" ? "keyup" : "keydown", { code: k.replace("-", ""), key: "x", bubbles: true, cancelable: true });
          Object.defineProperty(e, "timeStamp", { value: t0 + ms });
          dispatchEvent(e);
        }
      })()`),
    /** Spieler p meint die Aktionstaste mit der Richtung c, trifft die Richtung aber 20 ms zu früh. */
    async early(p, c) {
      const [k, go] = [await D.key(p, c), await D.key(p, "go")];
      await D.play([[0, k], [20, go], [90, "-" + k], [110, "-" + go]]);
      await sleep(90);
    },
    /** Was die Aktionstaste des Spielers p laut Fußleiste gerade bewirkt: { go, up, left, right, down }. */
    ways: (p) => D.seat(p, `(UI.frame(0), Object.fromEntries([...document.querySelectorAll(".h-act [data-w]")].map((e) => [e.dataset.w, (e.querySelector("b") || e.lastChild).textContent])))`),
    /** Spieler p geht zurück, bis nichts mehr gewählt und keine Tafel offen ist. */
    async back(p) {
      for (let i = 0; i < 6; i++) {
        const [on, sure] = await D.seat(p, "[!!(Game.sel || UI.kit.open), UI.kit.sure > 0]");
        if (!on && !sure) return;
        await D.do(p, sure ? "+left" : "+right");
      }
      assert.fail(`Platz ${p}: Es bleibt etwas offen`);
    },
    /** Spieler p öffnet die Liste aller Befehle: Dazu ist nichts gewählt, und unter dem Cursor liegt ein leeres Feld. */
    async menu(p) {
      await D.back(p);
      const h = await D.seat(p, `(() => {
        const ends = Game.l.map((q) => String(q.t == "m" ? q.path.at(-1) : q.c != null ? [q.c, q.r] : "")), at = Game.hov,
          free = (t) => !Rules.at(Game.S, t.c, t.r) && !Game.yard(t) && !ends.includes(t.c + "," + t.r);
        return Game.phase == "plan" && Game.S.G.filter(free).sort((a, b) => Hex.dist(a, at) - Hex.dist(b, at)).map((t) => [t.c, t.r])[0];
      })()`);
      if (h) await D.go(p, ...h);
      await D.do(p, "+left");
      await D.until(p, `UI.kit.open == "cmd" && !!document.querySelector(".h-panel .h-cursor")`, 3000);
    },
    /** Schreibt ab jetzt auf beiden Plätzen mit, welche Befehle der Tisch schickt. got(p) liefert die seit dem letzten Mal; damit keiner
        noch unterwegs ist, schickt der Tisch eine Marke hinterher. */
    async hear() {
      for (const p of [1, 2]) await D.seat(p, `window.GOT = []; addEventListener("message", ({ data: m }) => /^(do|mark)$/.test(m.k) && GOT.push(m)); 0`);
    },
    async got(p) {
      await P.eval(`document.querySelectorAll("#split iframe")[${p - 1}].contentWindow.postMessage({ k: "mark", c: "mark" }, "*"); 0`);
      await D.until(p, `GOT.at(-1)?.c == "mark"`, 5000);
      await D.drawn(p);
      return D.seat(p, "GOT.splice(0).slice(0, -1)");
    },
    /** Führt den Cursor des Spielers p mit den Richtungstasten auf das Feld (c, r). Springt er von Ziel zu Ziel und war er hier schon
        einmal, nimmt er eine andere Richtung, wie es jeder täte, der sieht, dass er im Kreis geht. */
    async go(p, c, r) {
      const been = new Set();
      for (let i = 0; i < 40; i++) {
        const [x, y] = await D.seat(p, "[Game.hov.c, Game.hov.r]");
        if (x == c && y == r) return;
        const v = y < r ? "down" : "up",
          h = x < c ? "right" : "left",
          [k = v] = [...(y == r ? [h] : x == c ? [v] : [v, h]), "left", "right", "up", "down"].filter((k) => !been.has([x, y, k].join()));
        been.add([x, y, k].join());
        await D.do(p, k);
      }
      assert.fail(`Platz ${p}: Der Cursor kommt nicht nach ${c},${r}`);
    },
    /** Spieler p schickt seine nächste Einheit ohne Befehl auf das nächste freie Feld in ihrer Reichweite. Liefert den Befehl. */
    async move(p) {
      await D.do(p, "+up");
      const [c, r] = await D.seat(p, `(() => {
        const { u, go } = Game.sel, W = Game.S.W, to = { c: u.c + 2, r: u.r };
        return [...go.keys()].map((i) => ({ c: i % W, r: (i / W) | 0 })).filter((h) => !Rules.at(Game.S, h.c, h.r)).sort((a, b) => Hex.dist(a, to) - Hex.dist(b, to)).map((h) => [h.c, h.r])[0];
      })()`);
      await D.go(p, c, r);
      await D.do(p, "go");
      const q = await D.seat(p, "Game.l.at(-1)");
      assert.deepEqual([q?.t, q?.path?.at(-1)], ["m", [c, r]], `Platz ${p}: Zug auf ${c},${r}`);
      return q;
    },
    /** Wandert in der offenen Tafel mit den Richtungstasten zum Knopf mit data-a = a und drückt ihn. */
    async press(p, a) {
      const way = `(() => {
        const n = document.querySelector(".h-cursor"), to = n && n.closest("[data-n]").querySelector('[data-a="${a}"]'), q = (e) => e.getBoundingClientRect();
        if (!n || !to || n === to) return n && n === to ? "" : "?";
        const y = q(to).y - q(n).y;
        return Math.abs(y) > 4 ? (y > 0 ? "down" : "up") : q(to).x > q(n).x ? "right" : "left";
      })()`;
      await D.until(p, `${way} != "?"`, 3000).catch(() => {});
      for (let i = 0; i < 30; i++) {
        const c = await D.seat(p, way);
        if (!c) return D.do(p, "go");
        assert.notEqual(c, "?", `Platz ${p}: Der Knopf ${a} ist nicht da`);
        await D.do(p, c);
      }
      assert.fail(`Platz ${p}: Der Cursor kommt nicht zum Knopf ${a}`);
    },
    /** Was der Stab dem Spieler p für seine Runde rät, in einer Reihenfolge, in der es das Spiel annimmt. */
    advice: (p) => D.seat(p, `(({ S, p }) => Plan.fix(S, p, AI.plan(S, p, 3, {}).filter((q) => q.t != "x")))(Game)`),
    /** Spieler p gibt die Befehle l, wie es ein Mensch mit fünf Tasten täte: Mit ↑ geht er von Einheit zu Einheit, steuert dorthin, wohin
        sie soll, und tippt. Was keinen Befehl hat, bleibt stehen. Tauschen zwei die Plätze, macht einer vorläufig Platz. Liefert, was
        gefehlt hat oder zu viel war. */
    async give(p, l) {
      const at = (h) => D.go(p, ...h),
        // Wählt die Einheit u dort, wo sie steht, auch wenn sie schon einen Befehl hat
        grab = async (u) => {
          await D.back(p);
          await at(await D.seat(p, `(({ c, r }) => [c, r])(Rules.byId(Game.S, ${u}))`));
          await D.do(p, "go");
          assert.equal(await D.seat(p, "Game.sel && Game.sel.u && Game.sel.u.id"), u, `Platz ${p}: Einheit ${u} wählen`);
        },
        // Wohin ein Befehl führt; der Weg dorthin darf ein anderer sein
        name = (q) => (q.t == "m" ? `m${q.u}>${q.on ?? q.path.at(-1)}` : q.t == "a" ? `a${q.u}>${q.e}` : q.t == "b" ? `b${q.c},${q.r}:${q.k}` : q.t == "u" ? `u${q.id}>${q.c},${q.r}` : `${q.t}${q.i}>${q.c},${q.r}`),
        fresh = async () => {
          await D.back(p);
          await D.menu(p);
        };
      for (const q of l.filter((q) => q.t == "p")) {
        await fresh();
        await D.press(p, "panel:co");
        await D.press(p, "power:" + q.i);
        if (q.c != null) await at([q.c, q.r]), await D.do(p, "go");
        // Sieht er dort niemanden, wird einmal nachgefragt
        if (await D.seat(p, "Game.sel && Game.sel.pw != null")) await D.do(p, "go");
      }
      const todo = new Map(l.filter((q) => /^[ma]$/.test(q.t)).map((q) => [q.u, q])),
        off = l.filter((q) => q.t == "u"),
        later = [], // machen vorläufig Platz und bekommen ihren Befehl am Schluss
        held = new Set();
      let idle = 0; // wie oft hintereinander nichts ging, weil das Feld noch besetzt ist
      await D.back(p);
      for (let i = 0; i < 200; i++) {
        await D.do(p, "+up");
        const u = await D.seat(p, "Game.sel && Game.sel.u && Game.sel.u.id");
        if (u == null) break; // Alle haben ihren Befehl
        const q = todo.get(u);
        if (q && q.t == "a") await at(await D.seat(p, `(({ c, r }) => [c, r])(Rules.byId(Game.S, ${q.e}))`));
        else if (q && (await D.seat(p, `!!(${q.on != null} ? Game.sel.on : Game.sel.go).get(${q.path.at(-1)[1]} * Game.S.W + ${q.path.at(-1)[0]})`))) await at(q.path.at(-1));
        else {
          // Auf dem eigenen Feld heißt ↑ „nächste Einheit“; wer nichts tun soll, bleibt ausdrücklich stehen
          if (!q && !off.some((x) => x.u == u) && !held.has(u) && /^(Stay put|Hold fire|Repair)$/.test((await D.ways(p)).left)) {
            held.add(u);
            await D.do(p, "+left");
            idle = 0; // Auch das ist ein Befehl: Es ging etwas
            continue;
          }
          if (idle++ <= (await D.seat(p, "Game.idle().length"))) continue;
          // Einmal herum, und nichts geht mehr: Einer von denen, die tauschen wollen, fährt erst einmal irgendwohin
          const ends = JSON.stringify([...todo.values()].map((q) => String(q.path?.at(-1))));
          for (const x of [...todo.values()].filter((q) => q.t == "m" && q.on == null)) {
            await grab(x.u);
            const h = await D.seat(p, `[...Game.sel.go.keys()].map((i) => [i % Game.S.W, (i / Game.S.W) | 0]).find(([c, r]) => !Game.unitAt(c, r) && !${ends}.includes(c + "," + r))`);
            if (!h) continue;
            await at(h);
            await D.do(p, "go");
            todo.delete(x.u);
            later.push(x);
            idle = 0;
            break;
          }
          if (idle) break;
          continue;
        }
        const w = await D.ways(p);
        assert.match(w.go, q.t == "a" ? /^Attack$/ : q.on != null ? /^Board$/ : /^Go there$/, `Platz ${p}: ${name(q)}`);
        await D.do(p, i % 2 ? "go" : "+up");
        idle = 0;
        todo.delete(u);
      }
      for (const q of later) {
        await grab(q.u);
        await at(q.path.at(-1));
        await D.do(p, "go");
      }
      for (const q of off) {
        // Erst den Transporter wählen: Fährt er von einem Flugplatz ab, böte ← sonst an, dort zu bauen
        await grab(q.u);
        await D.do(p, "+left");
        await D.press(p, "unload:" + q.id);
        await at([q.c, q.r]);
        await D.do(p, "go");
      }
      for (const q of l.filter((q) => q.t == "b")) {
        await fresh();
        await D.press(p, `seat:yard:${q.c},${q.r}`);
        await D.press(p, "build:" + q.k);
      }
      await D.back(p);
      const has = new Set((await D.seat(p, "Game.l")).map(name)),
        want = new Set(l.map(name));
      return { fehlt: [...want].filter((x) => !has.has(x)), extra: [...has].filter((x) => !want.has(x)), n: want.size };
    },
    /** Wartet, bis beide Plätze die Partie angenommen haben und ihr erstes Bild steht. */
    loaded: () => P.until(`Split.table && Split.table.up[1] && Split.table.up[2] && document.querySelectorAll("#split .s-here").length == 2`, 40000),
    /** Beide nehmen Platz und kürzen den Auftakt ab; danach planen beide, und jeder Cursor hat seinen ersten Platz gefunden. */
    async sit() {
      await D.loaded();
      await D.do(1, "go");
      await D.do(2, "go");
      await P.until(`Split.state == "halves"`, 5000);
      const t0 = Date.now();
      for (const p of [1, 2]) await D.until(p, `Cinema.opening && Cinema.skip(), Game.phase == "plan" && !Cinema.active && !!Game.hov && !View.cam.busy`);
      await sleep(Math.max(0, t0 + SOON - Date.now()));
    },
    rush: false, // true: Zu Rundenbeginn nicht abwarten, bis die Kamera ruht
    /** Beide planen die Runde rd (0: irgendeine), und die Hälften liegen wieder über dem Tisch. */
    async plan(rd = 0) {
      await P.until(`Game.phase == "over" || (Game.phase == "split" && Split.state == "halves" && (!${rd} || Game.S.rd == ${rd}))`, 60000);
      if ((await P.eval("Game.phase")) == "over") return false;
      for (const p of [1, 2]) await D.until(p, `Game.phase == "plan" && Game.S.rd == ${await P.eval("Game.S.rd")}`);
      await sleep(SOON);
      if (!D.rush) for (const p of [1, 2]) await D.until(p, "!View.cam.busy", 5000);
      return true;
    },
    /** Spieler p drückt die Aktionstaste mit →, bis er fertig ist: Vielleicht geht es damit erst zurück, kurz nach einem Wechsel zählt es
        nicht, und ohne Befehle wird nachgefragt. */
    async ready(p) {
      const rd = await P.eval("Game.S.rd"),
        done = `Split.table.st[${p}] == "ready" || Game.phase != "split" || Game.S.rd != ${rd}`;
      for (let i = 0; i < 8; i++) {
        if (await P.eval(done)) return;
        await D.do(p, "+right");
        for (const t0 = Date.now(); Date.now() - t0 < TWICE; await sleep(30)) if (await P.eval(done)) return;
      }
      assert.fail(`Spieler ${p} wird nicht fertig`);
    },
    /** Der Stab füllt die Befehle beider Seiten auf, beide sind fertig, die Runde wird vorgespult. */
    async round() {
      const rd = await P.eval("Game.S.rd");
      for (const p of [1, 2]) await D.seat(p, "Game.advise(1); 0");
      await D.ready(1);
      await D.ready(2);
      return D.skim();
    },
    /** Spult die laufende Runde vor, gleich ob der Tisch sie zeigt oder jeder Platz für sich. Die Rundenzahl sagt nicht, wann sie zu
        Ende ist: Sie steigt schon beim Ausrechnen, und laufen die Hälften, steht der Tisch weiter auf „split“. Liefert true, wenn beide
        wieder planen, und false am Ende der Partie. */
    async skim() {
      const skip = `Game.phase == "play" && Game.skip(2)`;
      for (const t0 = Date.now(); Date.now() - t0 < 30000; await sleep(30)) {
        if (await P.eval(`(${skip}, Game.phase == "over" || (Game.phase == "split" && Split.table.st[1] == "plan" && Split.table.st[2] == "plan"))`)) return D.plan();
        for (const p of [1, 2]) await D.seat(p, skip + "; 0");
      }
      assert.fail("Die Runde geht nicht zu Ende: " + (await P.eval("[Game.phase, Split.state, ...Split.table.st].join()")));
    },
    /** Ab jetzt läuft überall ein Aufpasser mit: Jede Einheit heißt „Q<Nummer>Q“, und was einer Seite verborgen ist, darf auf ihrem
        Platz nirgends vorkommen, weder in Tafeln, Protokoll und Vorlesetexten noch als Schild oder Figur. Danach gibt es auf jedem Platz
        POKE(), das danach stochert. leaks() liefert die Funde und wie viele Nennungen geprüft wurden. */
    async guard() {
      await P.eval(GUARD);
      for (const p of [1, 2]) await D.seat(p, GUARD);
    },
    async leaks() {
      const l = await P.eval(`[...LEAK].map((x) => "Der Tisch " + x)`);
      let n = 0;
      for (const p of [1, 2]) {
        l.push(...(await D.seat(p, `[...LEAK].map((x) => "Platz ${p} " + x)`)));
        n += await D.seat(p, "READ");
      }
      return [l, n];
    },
    /** Wie viele Bildpunkte verraten, was unter den Hälften liegt? Dort steckt im Wechsel Magenta und Grün, und ist alles dicht, sehen
        die Aufnahmen gleich aus. So lange hält alles still, sonst fiele jede Welle auf. Was an einer Uhr hängt (Titel, Meldungen), kommt
        und geht trotzdem: Deshalb zählt ein Punkt nur, wenn er jedem Wechsel folgt. */
    async bare() {
      const stop = `document.getAnimations().filter((a) => a.playState == "running" && (a.pause(), 1))`,
        rest = (on) => `dispatchEvent(new MessageEvent("message", { source: parent, origin: self.origin, data: { k: "calm", hold: ${on}, rest: ${on} } }))`,
        l = [];
      for (const p of [1, 2]) await D.seat(p, `${rest(true)}; window.STILL = ${stop}; 0`);
      await P.eval(`window.STILL = ${stop}; document.getElementById("split").insertAdjacentHTML("beforebegin", '<div id="flag" style="position:absolute;inset:0"></div>'); 0`);
      for (const c of ["#f0f", "#0f0", "#f0f", "#0f0"]) {
        await P.eval(`document.getElementById("flag").style.background = "${c}"; new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
        l.push((await P.page.shot()).toString("base64"));
      }
      await P.eval(`document.getElementById("flag").remove(); STILL.forEach((a) => a.play()); 0`);
      for (const p of [1, 2]) await D.seat(p, `STILL.forEach((a) => a.play()); ${rest(false)}; 0`);
      return P.eval(`(async () => {
        const l = await Promise.all(${JSON.stringify(l)}.map(async (s) => {
          const im = new Image();
          im.src = "data:image/png;base64," + s;
          await im.decode();
          const g = new OffscreenCanvas(im.width, im.height).getContext("2d");
          g.drawImage(im, 0, 0);
          return g.getImageData(0, 0, im.width, im.height).data;
        }));
        let n = 0;
        for (let i = 0; i < l[0].length; i += 4) {
          const [a, b, c, d] = l.map((p) => p[i] - p[i + 1] + p[i + 2]);
          if (Math.min(a, c) - Math.max(b, d) > 12) n++;
        }
        return n;
      })()`);
    },
    /** Die laufende Runde ist die letzte, und who gewinnt (3: niemand). Wartet auf die Auswertung. */
    async finish(who, why = "hq") {
      const s = `Game.S.over = ${who}; Game.S.why = "${why}"; 0`;
      await P.eval(s);
      for (const p of [1, 2]) await D.seat(p, s);
      for (const p of [1, 2]) await D.ready(p);
      await P.until(`(Game.phase == "play" && Game.skip(2), Cinema.active && Cinema.skip(), Menu.page == "result")`, 30000);
    },
    /** Tisch und Plätze kennen denselben Stand. */
    async same(what = "") {
      const q = `Net.print(Game.S)`,
        t = await P.eval(q);
      for (const p of [1, 2]) assert.equal(await D.seat(p, q), t, `Platz ${p} und Tisch, ${what}`);
    },
  };
  return D;
}
