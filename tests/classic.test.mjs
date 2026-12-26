// Klassische 2D-Darstellung im echten Browser, ohne WebGL: Zeichnungen, Orte, Ereignisse, eine ganze Partie, Bildzeit.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { launch, serve } from "./lib/chrome.mjs";

let srv, b, page;
before(async () => {
  srv = await serve();
  b = await launch({ w: 1280, h: 800, dpr: 1, webgl: false });
  page = b.page;
  await page.goto(srv.url + "tests/dev/classic.html?blank=1");
  await page.waitFor("window.Lab && window.frames_ > 1", 40000);
});
after(async () => {
  await b?.close();
  srv?.close();
});
/** Führt f in der Seite aus und besteht darauf, dass die Konsole sauber bleibt. */
async function clean(f, ...a) {
  const n = page.errors.length,
    r = await page.eval(`(${f})(...${JSON.stringify(a)})`);
  assert.deepEqual(page.errors.slice(n), [], "Fehler in der Konsole");
  return r;
}

test("jede Einheit hat für jede Seite ein eigenes Bild", async () => {
  const r = await clean(async () => {
    const out = [],
      data = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    for (const k of Object.keys(UN)) {
      const [a, b] = [1, 2].map((p) => data(Classic.icon(k, p, 64)));
      let ink = 0,
        diff = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (a[i + 3] > 40) ink++;
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 2] - b[i + 2]) > 60) diff++;
      }
      out.push([k, ink, diff, Classic.icon(k, 1, 64) === Classic.icon(k, 1, 64)]);
    }
    return out;
  });
  assert.ok(r.length >= 32);
  for (const [k, ink, diff, same] of r) {
    assert.ok(ink > 300, `${k}: Bild ist fast leer (${ink})`);
    if (k != "k") assert.ok(diff > 40, `${k}: Seiten sehen gleich aus (${diff})`);
    assert.ok(same, `${k}: Bild wird nicht wiederverwendet`);
  }
});

test("alle Einheiten stehen auf der Karte, bei Tag, Nacht und mit anderen Farben", async () => {
  const n = await clean(async () => {
    const n = [];
    for (const o of [{ day: 2 }, { day: 11 }, { day: 5, wx: "storm" }]) {
      Save.prof.set.cb = o.day == 5;
      Lab.show(Lab.army("temperate", o));
      Classic.cam.all(0);
      await Lab.settle();
      n.push(Classic.stat.seen.length);
    }
    Save.prof.set.cb = false;
    return n;
  });
  for (const x of n) assert.ok(x >= 66, "gezeigte Einheiten: " + x);
});

test("alle Geländearten in allen Landschaften und Pegeln", async () => {
  const r = await clean(async () => {
    const out = {},
      c = document.getElementById("c"),
      spot = (h) => {
        const [x, y] = Classic.project(...h),
          d = devicePixelRatio;
        return [...c.getContext("2d").getImageData((x + 18) * d, (y - 14) * d, 1, 1).data].slice(0, 3);
      };
    for (const biome of Object.keys(BIOME))
      for (const lvl of [-1, 0, 1]) {
        Lab.show(Lab.land(biome, { lvl, day: 3 }));
        Classic.cam.all(0);
        if (!(await Lab.settle())) out.late = biome + lvl;
        out[biome + lvl] = { flat: spot([3, 1]), beach: spot([11, 5]), level: Classic.stat.level };
      }
    return out;
  });
  assert.equal(r.late, undefined, "Boden wird nicht fertig: " + r.late);
  const far = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
  for (const m of ["temperate", "tropic", "desert", "arctic", "volcanic"]) {
    assert.equal(r[m + -1].level, -1);
    assert.equal(r[m + 1].level, 1);
    assert.ok(far(r[m + -1].flat, r[m + 0].flat) > 40, m + ": Watt fällt nicht sichtbar trocken");
    assert.ok(far(r[m + 1].beach, r[m + 0].beach) > 40, m + ": Strand wird nicht sichtbar überspült");
  }
});

test("pick(project(c, r)) trifft dasselbe Feld, auch verschoben und gezoomt", async () => {
  const r = await clean(async () => {
    const M = Gen.list.find((m) => m.id == "k5").make(),
      bad = [];
    let n = 0;
    Lab.show(Sim.create(M, {}));
    const look = (name) => {
      for (let r = 0; r < M.h; r++)
        for (let c = 0; c < M.w; c++) {
          const p = Classic.project(c, r);
          if (!p || p[0] < 0 || p[1] < 0 || p[0] >= innerWidth || p[1] >= innerHeight) continue;
          n++;
          for (const [x, y] of [[0, 0], [0.4, 0.3], [-0.5, 0.2], [0.1, -0.6]]) {
            const k = Classic.stat.k,
              h = Classic.pick(p[0] + x * k, p[1] + y * k);
            if (!h || h.c != c || h.r != r) bad.push([name, c, r, h]);
          }
        }
    };
    const go = (s = 1) => {
      for (let i = 0; i < 40 * s; i++) Lab.step(1 / 30);
    };
    Classic.cam.all(0);
    go();
    look("ganz");
    Classic.cam.home(2, 300);
    go();
    look("Heimat");
    Classic.cam.zoom(1.9, 300, 200);
    go();
    look("nah");
    Classic.cam.pan(-310, 140);
    go();
    look("verschoben");
    Classic.pad({ l: 60, t: 90, r: 200, b: 40 });
    Classic.cam.to(8, 6);
    Lab.step(0.1);
    look("unterwegs");
    go();
    look("mit Rändern");
    const mid = Classic.project(8, 6);
    // Der Punkt unter dem Zeiger bleibt beim Zoomen liegen
    Classic.cam.to(17, 9, { ms: 0 });
    go();
    const p = Classic.project(15, 8);
    Classic.cam.zoom(1.4, ...p);
    go();
    const q = Classic.project(15, 8);
    const s = Classic.cam.state();
    Classic.cam.all(200);
    go();
    Classic.cam.restore(s, 200);
    go();
    const e = Classic.cam.state();
    Classic.pad({ l: 0, t: 0, r: 0, b: 0 });
    Classic.phase();
    return { n, bad: bad.slice(0, 5), slip: Math.hypot(p[0] - q[0], p[1] - q[1]), back: Math.abs(s.x - e.x) + Math.abs(s.z - e.z) + Math.abs(s.k - e.k), mid };
  });
  assert.deepEqual(r.bad, []);
  assert.ok(r.n > 900, "geprüfte Felder: " + r.n);
  assert.ok(r.slip < 1.5, "Zeigerpunkt rutscht beim Zoomen um " + r.slip);
  assert.ok(r.back < 1e-6, "Kamera nicht wiederhergestellt");
});

test("verborgene Einheiten bleiben verborgen, eigene Eingriffe in die Kamera werden gemerkt", async () => {
  const r = await clean(async () => {
    const S = Lab.army("temperate", {}),
      foe = S.U.find((u) => u.k == "s" && u.p == 2),
      mine = S.U.find((u) => u.p == 1 && u.k == "Z");
    S.fog = 1;
    S.U = [foe, mine];
    Rules.touch(S);
    Lab.show(S, 1, "ai");
    await Lab.settle();
    const seen = Classic.stat.seen,
      free = [Classic.free];
    Classic.cam.pan(20, 0);
    free.push(Classic.free);
    Classic.phase();
    free.push(Classic.free);
    return { hid: Game.veiled(foe), foe: seen.includes(foe.id), mine: seen.includes(mine.id), free, near: Classic.near };
  });
  assert.equal(r.hid, true);
  assert.equal(r.foe, false, "getauchtes U-Boot ist zu sehen");
  assert.equal(r.mine, true);
  assert.deepEqual(r.free, [false, true, false]);
  assert.ok(r.near >= 0 && r.near <= 1);
});

test("Vorführung und Wiederholung zeigen alles, zwei vor einem Schirm verrät getauchte U-Boote nicht", async () => {
  const r = await clean(async () => {
    const S = Lab.army("temperate", {}),
      subs = S.U.filter((u) => u.k == "s" || u.k == "Q"),
      out = {},
      at = Sfx.at,
      heard = [];
    S.fog = 1;
    S.U = [...subs, ...S.U.filter((u) => u.k == "Z")];
    Rules.touch(S);
    // Die Partie bleibt in der ersten Phase stehen, damit nur das Bild geprüft wird
    const off = Game.on("phase", (k) => (k == "wait" ? new Promise(() => {}) : null));
    for (const mode of ["demo", "replay"]) {
      if (mode == "demo") Game.start({ mode, S });
      else Game.replay({ init: S, log: [[[], []]], info: {} });
      await Lab.settle();
      out[mode] = S.U.every((u) => Classic.stat.seen.includes(u.id));
    }
    off();
    S.fog = 0;
    Lab.show(S);
    Game.viewer = 0;
    Classic.sync(Game.V, 0);
    // Fahrt eines Boots, das die Gegenseite nicht sieht: kein Bild, kein Motor, keine Kamera
    const u = Game.V.U.find((u) => Game.veiled(u)),
      e = u && { e: "move", id: u.id, path: [[u.c + 1, u.r], [u.c + 2, u.r]], f: 0 },
      cam = JSON.stringify(Classic.cam.state());
    out.sub = !!u;
    if (u) {
      Sfx.at = (n) => heard.push(n);
      Classic.beat([e], Game.V);
      let end = false,
        seen = false;
      Classic.play(e, Game.V, { vis: null, hide: true, n: 0, of: 1 }).then(() => (end = true));
      await Lab.run(() => ((seen = seen || Classic.stat.seen.includes(u.id)), end));
      Sfx.at = at;
      Object.assign(out, { end, seen, heard, still: JSON.stringify(Classic.cam.state()) == cam });
    }
    return out;
  });
  assert.equal(r.demo, true, "in der Vorführung fehlt eine Einheit");
  assert.equal(r.replay, true, "in der Wiederholung fehlt eine Einheit");
  assert.equal(r.sub, true, "kein verborgenes U-Boot zum Prüfen");
  assert.deepEqual([r.end, r.seen, r.heard, r.still], [true, false, [], true]);
});

test("Züge: zu sehen und zu hören nur auf den offenen Feldern; bei weniger Bewegung springt die Kamera", async () => {
  await page.resize(1280, 800);
  const r = await clean(async () => {
    const out = {},
      at = Sfx.at;
    for (const [name, on, hide] of [["alles", null], ["Mitte", [0, 1, 1, 1, 0, 0]], ["Ende", [0, 0, 0, 1, 1, 1]], ["nichts", null, true]]) {
      const S = Lab.army("temperate", { day: 3 }),
        u = S.U.find((u) => u.k == "K" && u.p == 2),
        T = S.U.find((u) => u.k == "T" && u.p == 1);
      S.U = [u, T];
      Object.assign(u, { c: 4, r: 1 });
      Lab.show(S);
      const V = Game.S,
        e = { e: "move", id: u.id, path: [5, 6, 7, 8, 9].map((c) => [c, 1]), f: 0 },
        o = { on: on && on.map(Boolean), hide },
        heard = [],
        seen = [];
      Classic.cam.to(14, 10, { ms: 0, zoom: 3 });
      Classic.phase();
      await Lab.run(null, { steps: 3 });
      const f = Classic.units.get(u.id),
        cam = JSON.stringify(Classic.cam.state());
      if (on || hide) f.alpha = f.want = on && on[0] ? 1 : 0;
      Sfx.at = (n, c, r) => heard.push([c, r].join());
      let end = false;
      Classic.beat([e], V, [o]);
      Classic.play(e, V, o).then(() => (end = true));
      await Lab.run(() => (seen.push([Hex.from(f.x, f.y).c - 4, f.alpha]), end), { dt: 0.03 });
      Sfx.at = at;
      const max = [0, 1, 2, 3, 4, 5].map((k) => Math.max(...seen.filter((x) => x[0] == k).map((x) => x[1])));
      out[name] = { end, heard, moved: JSON.stringify(Classic.cam.state()) != cam, max, last: seen.at(-1)[1] };
    }
    // Weniger Bewegung
    document.documentElement.classList.add("calm");
    Classic.cam.to(12, 4, { ms: 2000 });
    out.calm = JSON.stringify(Classic.cam.state());
    await Lab.run(null, { steps: 2, dt: 0.01 });
    out.there = Classic.project(12, 4);
    await Lab.run(null, { steps: 30 });
    out.then = Classic.project(12, 4);
    document.documentElement.classList.remove("calm");
    return out;
  });
  for (const k of ["alles", "Mitte", "Ende", "nichts"]) assert.ok(r[k].end, k + " endet nicht");
  assert.ok(r.alles.max.every((v) => v > 0.9), "offene Fahrt: " + r.alles.max);
  assert.ok(r.Mitte.max[0] < 0.6 && r.Mitte.max[2] > 0.8 && r.Mitte.max[5] < 0.1 && r.Mitte.last < 0.05, "Mitte: " + JSON.stringify(r.Mitte));
  assert.ok(r.Ende.max[0] < 0.05 && r.Ende.max[1] < 0.05 && r.Ende.last > 0.8, "Ende: " + JSON.stringify(r.Ende));
  assert.deepEqual([r.nichts.max, r.nichts.heard, r.nichts.moved], [[0, 0, 0, 0, 0, 0], [], false]);
  assert.deepEqual([r.alles.heard, r.Mitte.heard, r.Ende.heard], [["5,1"], ["5,1"], ["7,1"]]);
  assert.ok(r.alles.moved && r.Ende.moved, "die Kamera geht zu offenen Zügen");
  assert.ok(Math.hypot(r.there[0] - r.then[0], r.there[1] - r.then[1]) < 1, `Sprung statt Fahrt: ${r.there} und ${r.then}`);
});

test("jedes Ereignis wird vorgeführt und endet", async () => {
  await page.resize(640, 400);
  const r = await clean(async () => {
    const S = Lab.army("temperate", { day: 3 });
    S.box = [{ c: 9, r: 5, st: 1, at: 0 }];
    Lab.show(S);
    await Lab.settle();
    const V = Game.S,
      { shots, rest } = Lab.events(V),
      late = [];
    // Jede Waffe einmal, alle zugleich; danach jedes andere Ereignis für sich
    for (const l of [shots, ...rest.map((e) => [e])]) {
      let end = false;
      Classic.beat(l, V);
      Promise.all(l.map((e, n) => Classic.play(e, V, { n, of: l.length }))).then(() => (end = true));
      if (!(await Lab.run(() => end, { dt: 0.2, every: 4 }))) late.push(l[0].e + (l[0].why || l[0].k || ""));
    }
    return { n: shots.length + rest.length, late };
  });
  assert.deepEqual(r.late, []);
  assert.ok(r.n > 80, "geprüfte Ereignisse: " + r.n);
});

test("kein Auftritt bleibt hängen: Einheit fehlt, verdeckt oder gelöscht, Uhr geleert, neue Partie, Fehler im Bild", async () => {
  const r = await clean(async () => {
    const late = {},
      // Störung je Lauf: am Ereignis selbst, am Ausschnitt o oder mittendrin nach at Schritten
      ways = {
        "Einheit fehlt": { e: (e) => ["id", "a", "d", "by", "on"].forEach((k) => e[k] != null && (e[k] = 99999)) },
        "Transporter fehlt": { e: (e) => e.e == "unload" && (e.v = 99999) },
        "Schütze verdeckt": { o: { hA: true, hide: true, vis: null } },
        "Ziel verdeckt": { o: { hD: true, hide: true, vis: null } },
        "Zustand davor fehlt": { e: (e) => (delete e.A, delete e.D) },
        "mittendrin gelöscht": { at: 3, f: (V) => ((V.U = []), Rules.touch(V), Classic.sync(V, 1)) },
        "Uhr geleert": { at: 3, f: () => Tween.clear() },
        "Uhr ständig geleert": { at: 1, f: () => Tween.clear(), again: 1 },
        // Danach steht die Uhr: Die alten Versprechen müssen sich allein durch das Laden erfüllen
        "neue Partie": { at: 3, f: () => Lab.show(Lab.army("temperate", {})), stop: 1 },
      };
    for (const way in ways) {
      const w = ways[way],
        S = Lab.army("temperate", { day: 3 });
      S.box = [{ c: 9, r: 5, st: 1, at: 0 }];
      Lab.show(S);
      const V = Game.S,
        { shots, rest } = Lab.events(V),
        l = [...shots, ...rest],
        open = new Set(l);
      if (w.e) l.forEach(w.e);
      Classic.beat(l, V);
      l.forEach((e, n) => Classic.play(e, V, { n: n % 5, of: 5, ...w.o }).then(() => open.delete(e)));
      for (let i = 0; i < 90 && open.size; i++) {
        if (w.at && (i == w.at || (w.again && i > w.at))) w.f(V);
        if (w.stop && i >= w.at) {
          Lab.halt = true;
          for (let k = 0; k < 5; k++) await new Promise((ok) => setTimeout(ok));
          Lab.halt = false;
          break;
        }
        await Lab.run(null, { steps: 1, dt: 0.1, every: i % 3 ? 2 : 1 }); // jedes dritte Bild zeichnen
      }
      if (open.size) late[way] = [...open].map((e) => e.e + ":" + (e.why || e.st || e.k || "")).slice(0, 8);
    }
    // Ein Fehler in einem Verlauf darf die übrigen nicht mitreißen; gemeldet wird er einmal
    Lab.show(Lab.army("temperate", {}));
    const V = Game.S,
      T = V.U.find((u) => u.k == "T" && u.p == 1),
      { along } = Hex,
      { error } = console,
      said = [],
      done = [];
    console.error = (x) => said.push(String(x.message || x));
    const E = V.U.find((u) => u.k == "E" && u.p == 2);
    // „Wo ist sie zu sehen?“ wird in jedem Bild der Fahrt gefragt: Hier geht das mittendrin schief
    let asked = 0;
    Hex.along = () => () => {
      if (asked++ > 2) throw new Error("Probe");
      return true;
    };
    Classic.play({ e: "move", id: E.id, path: [[E.c, E.r + 1]], f: 0 }, V, { on: [true, true] }).then(() => done.push("mit Fehler"));
    Classic.play({ e: "heal", id: T.id, n: 2, hp: 10 }, V, { n: 0 }).then(() => done.push("ohne Fehler"));
    await Lab.run(null, { steps: 40, dt: 0.1, every: 99 });
    Hex.along = along;
    // Ein fremder Fehler mitten in der Fahrt: Die Uhr meldet ihn, die Fahrt läuft weiter, und die Figur steht danach richtig
    const e = { e: "move", id: T.id, path: [[T.c, T.r + 1]], f: 0 };
    let lost = true;
    Classic.play(e, V, {}).then(() => (lost = false));
    await Lab.run(null, { steps: 3, dt: 0.1 });
    Tween.run(50, () => {
      throw new Error("fremd");
    });
    Tween.step(0.1);
    await Lab.run(() => !lost, { dt: 0.2 });
    console.error = error;
    Sim.apply(V, e);
    Classic.sync(V, 1);
    const f = Classic.units.get(T.id),
      [x, y] = Hex.pos(T.c, T.r),
      off = Math.hypot(f.x - x, f.y - y);
    // Unentschieden: kein Hauptquartier brennt, auch kein herrenloses
    const M = Gen.list.find((m) => m.id == "k1").make(),
      fire = {};
    for (const p of [1, 2, 3]) {
      const S = Sim.create(M, { fog: 0 });
      if (p == 3) S.G.find((t) => t.t == "H").o = 0;
      Lab.show(S);
      let end = false,
        n = 0;
      Classic.play({ e: "win", p, why: "hq" }, Game.V, {}).then(() => (end = true));
      await Lab.run(() => ((n = Math.max(n, Classic.stat.parts)), end));
      fire[p] = n;
    }
    return { late, done, said, lost, off, fire };
  });
  assert.deepEqual(r.late, {});
  assert.deepEqual(r.done.sort(), ["mit Fehler", "ohne Fehler"]);
  assert.deepEqual(r.said, ["Probe", "fremd"]);
  assert.equal(r.lost, false, "Partie steht nach fremdem Fehler");
  assert.ok(r.off < 0.3, "Figur steht daneben: " + r.off);
  assert.ok(r.fire[1] > 10 && r.fire[2] > 10, "Sieg ohne Einschläge: " + JSON.stringify(r.fire));
  assert.equal(r.fire[3], 0, "Unentschieden mit Feuerwerk");
});

test("ganze Partie KI gegen KI läuft bis zum Ende, mit allen Ereignissen und vorgespult", async () => {
  await page.resize(640, 400);
  const r = await clean(async () => {
    const out = [],
      think = AI.think;
    AI.think = null; // am Stück rechnen statt in kleinen Scheiben neben dem Bild
    for (const [id, limit, rush] of [["k1", 9, 0], ["k3", 9, 2]]) {
      window.over_ = false;
      window.ev_ = 0;
      const off = Game.on("phase", (k) => void (rush && k == "play" && setTimeout(() => Game.skip(rush)))),
        t = performance.now();
      Game.start({ mode: "demo", M: Gen.list.find((m) => m.id == id).make(), opt: { limit, fog: 0, wild: 1, seed: 5, co: ["holt", "stahl"] }, lvl: 1 });
      // false erst, wenn 40 s Spielzeit lang nichts mehr geschieht; ein ausgelasteter Rechner macht den Test nur langsamer
      const ok = await Lab.run(() => window.over_, { dt: 0.3, every: 10 });
      off();
      out.push({ id, ok, ev: window.ev_, rd: Game.S && Game.S.rd, phase: Game.phase, acts: Classic.stat.acts, ms: Math.round(performance.now() - t) });
    }
    AI.think = think;
    return out;
  });
  for (const x of r) assert.ok(x.ok, "Partie hängt: " + JSON.stringify(x));
  console.log("  Partien", JSON.stringify(r));
  assert.ok(r[0].ev > 60, "vorgeführte Ereignisse: " + r[0].ev);
});

test("Partie im Nebel: Figuren folgen dem Spielstand, Verborgenes bleibt unsichtbar", async () => {
  const r = await clean(async () => {
    const bad = [],
      think = AI.think,
      S = Sim.create(Gen.list.find((m) => m.id == "k2").make(), { co: ["okoro", "nyx"], fog: 1, seed: 3, wild: 1, fund: [900, 900], cp: [9, 9] });
    AI.think = null;
    window.over_ = false;
    window.ev_ = 0;
    Game.start({ mode: "ai", S, me: 1, lvl: 2, name: "Test" });
    let rd = 0;
    for (; rd < 6 && !window.over_; rd++) {
      await Lab.run(() => Game.phase == "plan");
      await Lab.run(null, { steps: 12, dt: 0.1, every: 2 });
      const V = Game.S;
      for (const u of V.U) {
        const f = Classic.units.get(u.id),
          hid = u.in != null || Game.veiled(u),
          say = (t) => bad.push(`Runde ${V.rd}: ${u.k}${u.id} ${t}`);
        if (!f) {
          say("ohne Figur");
          continue;
        }
        if (f.p != u.p) say("falsche Seite");
        if (hid ? f.alpha > 0.03 : f.alpha < 0.95) say((hid ? "sichtbar trotz Nebel " : "unsichtbar ") + f.alpha);
        const [x, y] = Hex.pos(u.c, u.r),
          [a, b] = u.c2 != null ? Hex.pos(u.c2, u.r2) : [x, y],
          d = Math.hypot(f.x - (x + a) / 2, f.y - (y + b) / 2);
        if (!hid && !(d < 0.3)) say("steht daneben " + d);
      }
      for (const id of Classic.units.keys()) if (!V.U.some((u) => u.id == id)) bad.push(`Runde ${V.rd}: Figur ${id} ohne Einheit`);
      Game.advise();
      Game.end();
      if (!(await Lab.run(() => Game.phase == "plan" || window.over_, { every: 6 }))) return { bad: ["hängt in " + Game.phase], rd };
    }
    AI.think = think;
    return { bad: bad.slice(0, 8), rd, ev: window.ev_ };
  });
  assert.deepEqual(r.bad, []);
  assert.ok(r.rd >= 4 && r.ev > 40, JSON.stringify(r));
});

test("Bildzeit auf der größten Karte", async () => {
  await page.resize(1440, 900);
  const r = await clean(async () => {
    const S = Sim.create(Gen.list.find((m) => m.id == "k5").make(), { fog: 0 });
    for (let i = 0; i < 3; i++) Sim.step(S, { 1: AI.plan(S, 1, 1), 2: AI.plan(S, 2, 1) });
    Lab.show(S);
    const out = {};
    for (const [name, k] of [["alles", 0], ["nah", 60]]) {
      Classic.cam.all(0);
      if (k) Classic.cam.restore({ ...Classic.cam.state(), k }, 0);
      await Lab.settle();
      const js = [],
        all = [];
      for (let i = 0; i < 30; i++) {
        const t = performance.now();
        Lab.step(1 / 60);
        js.push(performance.now() - t);
        // Ein Bildpunkt lesen zwingt den Browser, das Bild wirklich fertigzustellen
        document.getElementById("c").getContext("2d").getImageData(1, 1, 1, 1);
        all.push(performance.now() - t);
      }
      // Das beste Zehntel: So zählen Bilder nicht, in denen ein anderes Programm den Kern hatte
      out[name] = [js, all].map((l) => +l.sort((a, b) => a - b)[3].toFixed(2));
    }
    return out;
  });
  console.log("  Bildzeit ms [Skript, mit Rastern]", JSON.stringify(r));
  // Ausgelastete Rechner messen beim Rastern Mondwerte, deshalb zählt nur das eigene Rechnen
  for (const k in r) assert.ok(r[k][0] < 10, `${k}: ${r[k][0]} ms je Bild`);
});
