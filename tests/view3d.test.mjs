// 3D-Darstellung im echten Browser: Feld und Bildpunkt passen zusammen, Figuren folgen dem Spielstand, der Nebel hält dicht,
// jedes Ereignis läuft zu Ende, keine Runde dauert zu lange. Die Zeit läuft von Hand (tick_), der Test hängt nicht am Bildtakt.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { chromePath, launch, serve } from "./lib/chrome.mjs";

const skip = chromePath() ? false : "kein Chrome oder Edge gefunden (CHROME_PATH setzen)";
let srv;
before(async () => (srv = skip ? null : await serve()));
after(() => srv?.close());

/** Eigener Browser je Test, damit sie nebeneinander laufen; f bekommt eval und besteht auf einer sauberen Konsole. */
function scene(name, query, f) {
  test(name, { skip, timeout: 90000 }, async () => {
    const { page, close } = await launch({ w: 900, h: 600 });
    try {
      await page.goto(`${srv.url}tests/dev/play3d.html?hand=1&gfx=low&${query}`);
      await page.waitFor("window.tick_", 40000);
      await page.eval(`window.run_ = async (stop, max = 90, dt = 0.05) => {
        // Bilder machen, bis stop() gilt; liefert, wie viele Sekunden man zusieht, oder -1, wenn nichts mehr vorangeht
        let t = 0, idle = performance.now();
        for (let i = 0; !stop(); i++) {
          const play = Game.phase == "play";
          tick_(play ? dt * Game.tempo : dt); // volle Runden laufen im Spiel von selbst schneller (main.js)
          if (play) { t += dt; idle = performance.now() }
          if (t > max || performance.now() - idle > 15000) return -1;
          if (i % 12 == 0) await new Promise((r) => setTimeout(r));
          else for (let k = 0; k < 12; k++) await null;
        }
        return t;
      };
      // Zeigt einen Stand als Partie, die auf Befehle wartet; die Tests führen darin einzelne Ereignisse vor
      window.show_ = (S) => {
        Game.start({ mode: "net", S, me: 1, link: { swap: () => new Promise(() => {}) } });
        return Game.S;
      };
      // Bilder mit je dt Sekunden, bis stop() gilt oder max Sekunden Spielzeit vorbei sind; liefert, ob stop() galt
      window.see_ = async (stop, { max = 40, dt = 0.1, each } = {}) => {
        for (let t = 0; t < max; t += dt) {
          if (stop && stop()) return true;
          tick_(dt);
          if (each) each(t);
          await new Promise((r) => setTimeout(r));
        }
        return !!(stop && stop());
      }; 0`);
      await f(page);
      assert.deepEqual(page.errors, [], "Fehler in der Konsole");
    } finally {
      await close();
    }
  });
}

test("Tageslauf: zu jeder Stunde, bei jedem Wetter und in jeder Landschaft stimmt das Licht, und nichts springt", () => {
  const Sky = new Function(readFileSync(new URL("../tidewar/js/sky.js", import.meta.url), "utf8") + ";return Sky")(),
    lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11,
    len = (d) => Math.hypot(...d),
    flat = (e) => Object.entries(e).filter(([k]) => k != "goal").flatMap(([, v]) => v);
  for (const biome of [undefined, "temperate", "tropic", "desert", "arctic", "volcanic"])
    for (const wx of ["clear", "rain", "storm", "fog", "snow", "dust"]) {
      let was = Sky.day(-0.05, wx, biome);
      for (let h = 0; h < 16; h += 0.05) {
        const e = Sky.day(h, wx, biome),
          say = `${biome} ${wx} ${h.toFixed(2)}`;
        assert.ok(flat(e).every(Number.isFinite), "Zahlen, " + say);
        for (const k of ["sun", "orb", "moon"]) assert.ok(Math.abs(len(e[k]) - 1) < 1e-6, k + ", " + say);
        assert.ok(e.sun[1] > 0.25, "Das Hauptlicht steht hoch genug für kurze Schatten, " + say);
        // So hell ist ein waagerechtes Feld im Bild: nachts dunkler, aber nie schwarz, am Tag nie ausgebrannt
        const f = (lum(e.sunC) * e.sun[1] + lum(e.sky)) * e.exp;
        assert.ok(f > 0.6 && f < 4.2, `Helligkeit ${f.toFixed(2)}, ` + say);
        for (const [k, tol] of [["sunC", 0.6], ["sky", 0.1], ["gnd", 0.1], ["fog", 0.2], ["exp", 0.06], ["sat", 0.05], ["vig", 0.05], ["lens", 0.05], ["rays", 0.1], ["shade", 0.05], ["light", 0.05], ["lift", 0.05], ["sh", 0.12], ["sun", 0.13]])
          [e[k]].flat().forEach((v, i) => assert.ok(Math.abs(v - [was[k]].flat()[i]) < tol, `${k} springt, ` + say));
        was = e;
      }
    }
  for (const [h, night] of [[0.55, 0], [4.55, 0], [7.55, 0], [11.55, 1], [12.55, 1]]) assert.ok(Math.abs(Sky.day(h).night - night) < 1e-6);
  // Auf fast schwarzem Boden hebt die Karte abends und nachts die dunklen Töne, mittags nicht und anderswo nie
  assert.deepEqual([4.55, 9.55, 12.55].map((h) => Sky.day(h, "clear", "volcanic").lift > 0.3), [false, true, true]);
  assert.equal(Sky.day(4.55, "clear", "volcanic").lift + Sky.day(12.55, "clear", "temperate").lift, 0);
  // Übergang zwischen zwei Stimmungen: an den Enden genau die eine und die andere, dazwischen erlischt das Hauptlicht, wenn es wandert
  const a = Sky.day(13.55, "clear", "tropic"),
    b = Sky.day(15.55, "rain", "tropic");
  for (const [t, c] of [[0, a], [1, b]]) flat(Sky.mix(a, b, t)).forEach((v, i) => assert.ok(Math.abs(v - flat(c)[i]) < 1e-9));
  const m = Sky.mix(a, b, 0.5);
  assert.ok(flat(m).every(Number.isFinite) && lum(m.sunC) < Math.min(lum(a.sunC), lum(b.sunC)));
});

describe("3D-Darstellung", { concurrency: 3 }, () => {
  scene("Feld und Bildpunkt passen in jeder Kameralage zusammen", "map=k2&js=Game.S.U.length=0;Rules.touch(Game.S);View.sync(Game.S,1,true)", async (page) => {
    const r = await page.eval(`(() => {
      const V = Game.S, bad = [];
      let n = 0;
      const test = (name) => {
        for (let i = 0; i < 3; i++) tick_(0.5);
        for (let r = 0; r < V.H; r++) for (let c = 0; c < V.W; c++) {
          const p = View.project(c, r);
          if (!p || p[0] < 4 || p[1] < 4 || p[0] > innerWidth - 4 || p[1] > innerHeight - 4) continue;
          n++;
          const h = View.pick(p[0], p[1]);
          if (!h || h.c != c || h.r != r) bad.push(name + " " + c + "," + r + " -> " + (h ? h.c + "," + h.r : "nichts"));
        }
      };
      View.cam.home(1, 0); test("Heimat");
      View.cam.all(0); test("ganz");
      View.cam.to(12, 8, { ms: 0, zoom: 1.6 }); test("nah");
      for (const a of [0.7, 1.9, 3.1, -1.2]) { View.cam.to(12, 8, { ms: 0, zoom: 1.2 }); View.cam.turn(a - View.cam.yaw); test("gedreht " + a); }
      View.cam.tilt(0.6); test("flach");
      View.cam.tilt(-1.5); test("steil");
      return { n, bad };
    })()`);
    assert.ok(r.n > 900, r.n + " Felder geprüft");
    // Berge und Klippen verdecken in flacher Sicht das Feld dahinter: Das darf vorkommen, aber nur selten
    assert.ok(r.bad.length <= r.n * 0.02, `${r.bad.length} von ${r.n} daneben: ${r.bad.slice(0, 6).join(" | ")}`);
  });

  scene("Kamera: bleibt über der Karte, merkt sich ihren Stand, sieht vor wie zurück gleich viel", "map=k3", async (page) => {
    const r = await page.eval(`(() => {
      const out = [], B = Stage.box, step = (n = 8) => { for (let i = 0; i < n; i++) tick_(0.2) };
      for (const [x, y] of [[9e4, 9e4], [-9e4, -9e4], [9e4, -9e4]]) {
        View.cam.pan(x, y); step();
        const s = Stage.now;
        out.push(s.x >= B.x0 - 3 && s.x <= B.x1 + 3 && s.z >= B.z0 - 3 && s.z <= B.z1 + 3 && Number.isFinite(s.d));
      }
      for (const f of [1e9, 1e-9]) { View.cam.zoom(f, 100, 100); step(); out.push(Stage.now.d > 3 && Stage.now.d < 90) }
      View.cam.to(9, 7, { ms: 0, zoom: 1.4 }); step();
      const a = View.cam.state(), p = View.project(9, 7);
      View.cam.turn(1); View.cam.pan(300, 200); View.cam.zoom(0.5, 9, 9); step();
      View.cam.restore(a, 0); step();
      const q = View.project(9, 7);
      return { out, off: Math.hypot(p[0] - q[0], p[1] - q[1]) };
    })()`);
    assert.deepEqual(r.out, [true, true, true, true, true]);
    assert.ok(r.off < 1.5, "Stand wiederhergestellt, Abweichung " + r.off);
  });

  scene("Grafikkarte neu gestartet: Karte, Figuren, Markierungen, Spuren und Blick sind wieder da", "map=k1", async (page) => {
    await page.eval(`(() => {
      View.cam.to(8, 6, { ms: 0, zoom: 1.5 });
      View.cam.turn(0.6);
      for (let i = 0; i < 20; i++) tick_(0.1);
      Fx.mark("crater", [...Hex.pos(8, 6), 0].slice(0, 1)[0], 9);
      const u = Game.S.U.find((u) => u.p == 1 && !UN[u.k].fly);
      window.full_ = (c) => {
        const x = Object.assign(document.createElement("canvas"), { width: c.width, height: c.height }), g = x.getContext("2d");
        g.drawImage(c, 0, 0);
        return g.getImageData(0, 0, x.width, x.height).data.some((v, i) => i % 4 == 3 && v > 8);
      };
      window.back_ = 0;
      addEventListener("pictures", () => back_++);
      Game.select(u.id);
      View.marks(Game.marks());
      tick_(0.1);
      window.was_ = { cam: View.cam.state(), n: View.units.size, marks: Fx.stats.marks, px: View.project(8, 6) };
      window.ext_ = GL.gl.getExtension("WEBGL_lose_context");
      ext_.loseContext();
    })()`);
    await page.waitFor("GL.lost", 5000);
    // Ein Einheitenbild, das ohne Grafikkarte verlangt wird, bleibt leer, aber nicht für immer
    const lost = await page.eval(`tick_(0.1); const lost_ = full_(View.icon("W", 1, 96)); ext_.restoreContext(); lost_`);
    await page.waitFor("!GL.lost && back_", 5000);
    assert.deepEqual([lost, await page.eval(`full_(View.icon("W", 1, 96))`)], [false, true], "Einheitenbild nach dem Neustart");
    const r = await page.eval(`(async () => {
      for (let i = 0; i < 12; i++) { tick_(0.1); await new Promise((r) => setTimeout(r, 20)) }
      const p = View.project(8, 6);
      return { n: View.units.size - was_.n, marks: Fx.stats.marks - was_.marks, off: Math.hypot(p[0] - was_.px[0], p[1] - was_.px[1]), err: GL.gl.getError() };
    })()`);
    assert.deepEqual([r.n, r.marks, r.err], [0, 0, 0]);
    assert.ok(r.off < 2, "Blick versetzt um " + r.off);
  });

  scene("Jedes Ereignis wird vorgeführt und endet", "map=k1", async (page) => {
    const r = await page.eval(`(async () => {
      const S = Situ.army("temperate", { day: 3 }), late = [];
      S.box = [{ c: 9, r: 5, st: 1, at: 0 }];
      const V = show_(S), { shots, rest } = Situ.events(V);
      // Jede Waffe einmal, alle zugleich; danach jedes andere Ereignis für sich
      for (const l of [shots, ...rest.map((e) => [e])]) {
        let end = false;
        const b = View.beat(l, V);
        Promise.all([b, ...l.map((e, n) => View.play(e, V, { n, of: l.length }))]).then(() => (end = true));
        if (!(await see_(() => end, { max: 28 }))) late.push(l[0].e + (l[0].why || l[0].k || ""));
      }
      return { n: shots.length + rest.length, late };
    })()`);
    assert.deepEqual(r.late, []);
    assert.ok(r.n > 80, "geprüfte Ereignisse: " + r.n);
  });

  scene("Kein Auftritt bleibt hängen: Einheit fehlt, Kamera gezogen, neue Partie, andere Güte oder Ansicht", "map=k1", async (page) => {
    const r = await page.eval(`(async () => {
      const late = {},
        // Störung je Lauf: am Ereignis selbst, am Ausschnitt o oder mittendrin nach at Bildern; stop: danach steht die Uhr
        ways = {
          "Einheit fehlt": { e: (e) => ["id", "a", "d", "by", "on"].forEach((k) => e[k] != null && (e[k] = 99999)) },
          "Transporter fehlt": { e: (e) => e.e == "unload" && (e.v = 99999) },
          "verdeckt": { o: { hA: true, hD: true, hide: true } },
          "mittendrin gelöscht": { at: 3, f: (V) => ((V.U = []), Rules.touch(V), View.sync(V, 1)) },
          "Uhr geleert": { at: 3, f: () => Tween.clear() },
          "auf der Übersichtskarte gezogen": { at: 1, again: 1, f: (V, i) => View.cam.to(i % 16, i % 12) },
          "geschwenkt und gezoomt": { at: 1, again: 1, f: (V, i) => (View.cam.pan(20, -10), View.cam.zoom(i % 2 ? 1.1 : 0.9, 400, 300)) },
          "neue Partie": { at: 3, stop: 1, f: () => show_(Situ.army("temperate")) },
          "andere Güte": { at: 3, stop: 1, f: (V) => View.load(V, 1) },
          "andere Ansicht": { at: 3, stop: 1, f: () => View.leave() },
        };
      for (const way in ways) {
        const w = ways[way], S = Situ.army("temperate", { day: 3 });
        S.box = [{ c: 9, r: 5, st: 1, at: 0 }];
        const V = show_(S), { shots, rest } = Situ.events(V), l = [...shots, ...rest], open = new Set(["Takt", ...l]);
        View.cam.to(1, 1, { ms: 0, zoom: 2 });
        if (w.e) l.forEach(w.e);
        Promise.resolve(View.beat(l, V)).then(() => open.delete("Takt"));
        l.forEach((e, n) => View.play(e, V, { n: n % 5, of: 5, ...w.o }).then(() => open.delete(e)));
        for (let i = 0; i < 120 && open.size; i++) {
          if (w.at && (i == w.at || (w.again && i > w.at))) w.f(V, i);
          if (w.stop && i >= w.at) {
            for (let k = 0; k < 5; k++) await new Promise((ok) => setTimeout(ok));
            break;
          }
          await see_(null, { max: 0.2, dt: 0.2 });
        }
        if (open.size) late[way] = [...open].map((e) => (e.e ? e.e + ":" + (e.why || e.st || e.k || "") : e)).slice(0, 8);
      }
      return late;
    })()`);
    assert.deepEqual(r, {});
  });

  scene("Kampfszene: Neubeginn, Ansichtswechsel und Vorspulen beenden sie sauber, davor wie mittendrin", "map=k1&scenes=all", async (page) => {
    const r = await page.eval(`(async () => {
      const bad = [], free = [false, false, 1, false],
        st = () => [Cinema.active, Stage.filming, Cinema.rate, document.body.classList.contains("cine")],
        is = (name, want = free) => String(st()) != String(want) && bad.push(name + ": " + st());
      // Zwei Gefechte zugleich: Eins wird zur Szene und wartet erst das andere ab
      const start = () => {
        const V = show_(Situ.army("temperate", { day: 3 })), l = Situ.events(V).shots.filter((e) => /[KL]/.test(e.A.k)).slice(0, 2), s = { V, l, open: 2 };
        View.beat(l, V);
        l.forEach((e, n) => View.play(e, V, { n, of: 2 }).then(() => s.open--));
        return s;
      };
      for (const when of ["davor", "mittendrin", "im Schuss"])
        for (const [how, f] of [["Neubeginn", () => show_(Situ.army("desert"))], ["Ansichtswechsel", () => View.leave()], ["andere Güte", (s) => View.load(s.V, 1)]]) {
          const s = start(), name = how + " " + when;
          await see_(null, { max: 0.3, dt: 0.05 });
          if (Cinema.active) bad.push(name + ": Szene beginnt zu früh");
          if (when != "davor" && !(await see_(() => Cinema.active))) bad.push(name + ": keine Szene");
          if (when != "davor") await see_(null, { max: when == "mittendrin" ? 0.4 : 1.6, dt: 0.05 });
          f(s);
          is(name + ", sofort");
          await see_(null, { max: 0.1 });
          if (s.open) bad.push(name + ": " + s.open + " Auftritte offen");
          await see_(null, { max: 6, each: () => is(name + ", danach") });
        }
      // Danach läuft die nächste Szene wieder ganz normal
      const s = start(), on = await see_(() => Cinema.active), end = await see_(() => !s.open);
      is("nächste Szene am Ende");
      // Vorspulen, während die Szene noch wartet: Es bleibt beim Blick von oben
      const q = start();
      let scene = 0;
      await see_(null, { max: 0.2, dt: 0.05 });
      Game.rush = 2;
      const done = await see_(() => !q.open, { each: () => (scene += Cinema.active) });
      Game.rush = 0;
      return { bad: bad.slice(0, 8), on, end, done, scene };
    })()`);
    assert.deepEqual(r, { bad: [], on: true, end: true, done: true, scene: 0 });
  });

  scene("Neubeginn mitten in der Salve: In der neuen Partie knallt nichts mehr nach", "map=k1", async (page) => {
    const r = await page.eval(`(async () => {
      const log = [], spy = (o, k, n) => { const f = o[k]; o[k] = (...a) => (log.push(n + " " + (a[0]?.e || a[0])), f(...a)) };
      for (const [o, k, n] of [[Tags, "pop", "Zahl"], [Fx, "shot", "Geschoss"], [Fx, "burst", "Effekt"], [Sfx, "at", "Klang"], [Stage, "jolt", "Stoß"]]) spy(o, k, n);
      const out = [];
      for (const wait of [0.2, 0.6, 1.1, 1.8]) {
        const V = show_(Situ.army("temperate", { day: 3 })), { shots } = Situ.events(V);
        View.beat(shots, V);
        shots.forEach((e, n) => View.play(e, V, { n: n % 5, of: 5 }));
        log.length = 0;
        await see_(null, { max: wait, dt: 0.05 });
        const before = log.length;
        show_(Situ.army("desert"));
        log.length = 0;
        await see_(null, { max: 5 });
        out.push([before, [...log]]);
      }
      return out;
    })()`);
    assert.ok(r.some(([n]) => n > 30), "es wurde gar nicht geschossen: " + r.map((x) => x[0]));
    assert.deepEqual(r.map((x) => x[1]), [[], [], [], []]);
  });

  scene("Züge: zu sehen und zu hören nur auf den offenen Feldern, die Kamera bleibt weg von Verborgenem", "map=k1", async (page) => {
    const r = await page.eval(`(async () => {
      const out = {}, at = Sfx.at;
      for (const [name, on, hide] of [["alles", null], ["Mitte", [0, 1, 1, 1, 0, 0]], ["Anfang", [1, 1, 0, 0, 0, 0]], ["Ende", [0, 0, 0, 1, 1, 1]], ["nichts", null, true]]) {
        const S = Situ.army("temperate", { day: 3 }), u = S.U.find((u) => u.k == "K" && u.p == 2), T = S.U.find((u) => u.k == "T" && u.p == 1);
        S.U = [u, T];
        Object.assign(u, { c: 4, r: 1 });
        const V = show_(S), e = { e: "move", id: u.id, path: [5, 6, 7, 8, 9].map((c) => [c, 1]), f: 0 }, o = { on: on && on.map(Boolean), hide }, heard = [], seen = [];
        View.cam.to(14, 5, { ms: 0, zoom: 2 });
        View.phase(); // der Spieler hat die Kamera noch nicht selbst angefasst
        tick_(0.05);
        if (on || hide) View.units.get(u.id).alpha = View.units.get(u.id).want = on && on[0] ? 1 : 0;
        const cam = JSON.stringify(View.cam.state());
        Sfx.at = (n, c, r) => heard.push([c, r].join());
        let end = false;
        const b = View.beat([e], V, [o]);
        View.play(e, V, o).then(() => (end = true));
        await see_(() => end, { dt: 0.03, each: () => { const f = View.units.get(u.id); seen.push([Hex.from(f.x, f.z).c - 4, f.alpha]) } });
        Sfx.at = at;
        const max = [0, 1, 2, 3, 4, 5].map((k) => Math.max(...seen.filter((x) => x[0] == k).map((x) => x[1])));
        out[name] = { end, heard, moved: JSON.stringify(View.cam.state()) != cam, max: max.map((v) => +v.toFixed(2)), last: +seen.at(-1)[1].toFixed(2) };
      }
      return out;
    })()`);
    const { alles, Mitte, Anfang, Ende, nichts } = r;
    for (const k in r) assert.ok(r[k].end, k + " endet nicht");
    assert.ok(alles.max.every((v) => v > 0.9), "offene Fahrt: " + alles.max);
    // Beim Übergang blendet die Figur kurz über; mitten im verborgenen Stück ist nichts mehr da
    assert.ok(Mitte.max[0] < 0.6 && Mitte.max[2] > 0.8 && Mitte.max[5] < 0.1 && Mitte.last < 0.05, "Mitte: " + JSON.stringify(Mitte));
    assert.ok(Anfang.max[0] > 0.9 && Anfang.max[4] < 0.1 && Anfang.last < 0.05, "Anfang: " + JSON.stringify(Anfang));
    assert.ok(Ende.max[0] < 0.05 && Ende.max[1] < 0.05 && Ende.last > 0.8, "Ende: " + JSON.stringify(Ende));
    assert.deepEqual([nichts.max, nichts.heard, nichts.moved], [[0, 0, 0, 0, 0, 0], [], false]);
    // Der Motor klingt von dort, wo die Einheit zuerst auftaucht
    assert.deepEqual([alles.heard, Mitte.heard, Ende.heard], [["5,1"], ["5,1"], ["7,1"]]);
    assert.ok(alles.moved && Ende.moved, "die Kamera geht zu offenen Zügen");
  });

  scene("Weniger Bewegung: kein Wackeln, keine Blitze, Schnitte statt Fahrten", "map=k1&scenes=all", async (page) => {
    const run = (calm) =>
      page.eval(`(async () => {
        document.documentElement.classList.toggle("calm", ${calm});
        const out = {}, eye = () => [...Stage.cam.eye, ...Stage.cam.at], far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
        const V = show_(Situ.army("temperate", { day: 3 }));
        await see_(null, { max: 1 });
        // Fahrt
        let a = eye();
        View.cam.home(2, 2200);
        tick_(0.01);
        out.go = far(a, eye());
        await see_(null, { max: 3 });
        // Erschütterung
        a = eye();
        out.jolt = 0;
        Stage.jolt(1);
        await see_(null, { max: 0.6, dt: 0.03, each: () => (out.jolt = Math.max(out.jolt, far(a, eye()))) });
        await see_(null, { max: 2 });
        // Gewitter: Geblitzt wird, aber das Bild leuchtet nicht auf
        Fx.weather("storm", 1);
        out.bolt = out.flash = 0;
        await see_(null, { max: 40, each: () => ((out.bolt = Math.max(out.bolt, Fx.flash)), (out.flash = Math.max(out.flash, View.env.flash))) });
        Fx.weather("clear", 0);
        // Titelfahrt
        Cinema.title(true);
        tick_(0.05);
        a = eye();
        await see_(null, { max: 3 });
        out.title = far(a, eye());
        Cinema.title(false);
        // Kampfszene: verschiedene Kamerastände
        const e = Situ.events(V).shots.find((e) => e.A.k == "K"), set = new Set();
        let end = false, slow = 1;
        View.play({ ...e, hd: 0 }, V, {}).then(() => (end = true));
        out.end = await see_(() => end, { dt: 0.05, each: () => Cinema.active && (set.add(eye().map((v) => v.toFixed(3)).join()), (slow = Math.min(slow, Cinema.rate))) });
        out.cuts = set.size;
        out.slow = slow;
        return out;
      })()`);
    const a = await run(true),
      b = await run(false);
    assert.ok(a.end && b.end, "Szene endet nicht");
    // Zum Vergleich ohne die Einstellung: Alles bewegt sich, sonst prüft der Test nichts
    assert.ok(b.go < 0.5 && b.jolt > 0.05 && b.flash > 0.2 && b.title > 0.2 && b.cuts > 20 && b.slow < 1, "ohne: " + JSON.stringify(b));
    assert.ok(a.go > 3, "die Fahrt ist ein Schnitt: " + a.go);
    assert.ok(a.bolt > 0.2, "es gab gar keinen Blitz");
    assert.deepEqual([a.jolt < 1e-6, a.flash, a.title < 1e-6, a.slow], [true, 0, true, 1], "mit: " + JSON.stringify(a));
    assert.ok(a.cuts <= 6, "Kamerastände in der Szene: " + a.cuts);
  });

  scene("Kampfszenen: Schütze und Ziel sind zu sehen, überall auf der Karte", "map=k2", async (page) => {
    const r = await page.eval(`(async () => {
      const out = {}, bad = [];
      let slow = 0;
      for (const id of ["k1", "k2", "k3", "cold", "chim"]) {
        const M = Gen.list.find((x) => x.id == id);
        if (!M) { bad.push("Karte fehlt: " + id); continue }
        const S = Sim.create(M.make(), { seed: 2 }), z = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(77);
        S.U.length = 0;
        Rules.touch(S);
        View.load(S, 0);
        tick_(0.1);
        const w = [0, 0, 0];
        let n = 0, low = 0;
        for (let i = 0; i < 4000 && n < 70; i++) {
          // Zwei zufällige Gegner in Schussweite, jeder auf Gelände, das er betreten kann
          const pick = (l) => l[Math.floor(z() * l.length)], ks = Object.keys(UN).filter((k) => k != "k" && UN[k].cl != "u"), a = pick(ks), d = pick(ks);
          const c = Math.floor(z() * S.W), q = Math.floor(z() * S.H), at = pick(Hex.disk(S.W, S.H, c, q, 3));
          const ok = (k, c, r) => Rules.step(S, k, Rules.ix(S, c, r), Rules.ix(S, c, r), 0) < 90;
          if ((at[0] == c && at[1] == q) || UN[a].big || UN[d].big || !ok(a, c, q) || !ok(d, ...at)) continue;
          const fig = (k, p, c, r) => {
            const [x, z] = Hex.pos(c, r), t = Rules.tile(S, c, r).t;
            return Army.figure(k, p, x, z + ("cFAPHLR".includes(t) ? (UN[k].fly ? 0.12 : 0.26) : 0), 0, { base: Terrain.y(c, r, k), u: { k, c, r } });
          };
          const A = fig(a, 1, c, q), D = fig(d, 2, ...at);
          for (const f of [A, D]) f.y = f.base + (UN[f.u.k].fly ? 0.9 : 0);
          A.yaw = Math.atan2(D.z - A.z, D.x - A.x); D.yaw = A.yaw + Math.PI;
          const t0 = performance.now(), s = Cinema.shots(A, D);
          slow = Math.max(slow, performance.now() - t0);
          n++;
          w[0] += s.a; w[1] += s.d; w[2] += s.hit;
          if (s.d < 0.4 || s.hit < 0.4 || s.a < 0.2) low++;
        }
        out[id] = [n, low, ...w.map((v) => +(v / n).toFixed(2))];
      }
      return { out, bad, slow: Math.round(slow) };
    })()`);
    console.log("  Anteil sichtbar (Karte: Paare, davon schlecht, Schütze, Ziel, Einschlag): " + JSON.stringify(r.out) + ", langsamste Suche " + r.slow + " ms");
    assert.deepEqual(r.bad, []);
    for (const [id, [n, low, a, d, hit]] of Object.entries(r.out)) {
      assert.ok(n >= 50, id + ": nur " + n + " Paare");
      assert.ok(low <= n * 0.05, `${id}: ${low} von ${n} Szenen schlecht einzusehen`);
      assert.ok(a > 0.8 && d > 0.85 && hit > 0.9, id + ": " + [a, d, hit]);
    }
  });

  // Taucht die Kamera zwischen die Figuren, wird das Modell auf dem Kartentisch zur Welt: ringsum See, darüber Himmel
  scene("Offene See: Kampfszene und Titelbild öffnen das Modell und schließen es wieder", "map=k1&scenes=all", async (page) => {
    const r = await page.eval(`(async () => {
      const V = show_(Situ.army("temperate", { day: 3 })), l = [], out = { start: Stage.open };
      await see_(null, { max: 0.5 });
      const e = Situ.events(V).shots.find((e) => e.A.k == "K");
      let end = false;
      View.play({ ...e, hd: 0 }, V, {}).then(() => (end = true));
      out.end = await see_(() => end, { dt: 0.04, each: () => l.push(Stage.open) });
      out.top = Math.max(...l);
      // Einmal auf, einmal zu, ohne Sprung dazwischen
      const d = l.map((v, i) => (i ? v - l[i - 1] : 0)), first = l.indexOf(out.top), last = l.lastIndexOf(out.top);
      out.up = d.slice(0, first + 1).every((v) => v >= -1e-6);
      out.down = d.slice(last + 1).every((v) => v <= 1e-6);
      await see_(null, { max: 0.5 });
      out.after = [Stage.open, Stage.filming];
      Cinema.title(true);
      tick_(0.05);
      out.title = Stage.open;
      Cinema.title(false);
      tick_(0.05);
      out.closed = [Stage.open, Stage.filming];
      return out;
    })()`);
    assert.deepEqual(r, { start: 0, end: true, top: 1, up: true, down: true, after: [0, false], title: 1, closed: [0, false] });
  });

  scene("Objektiv: Beim Schnitt sitzt die Schärfe sofort, sonst wandert sie ohne Sprung zum neuen Ziel", "map=k1", async (page) => {
    const r = await page.eval(`(() => {
      const o = { eye: [10, 1.2, 10], at: [20, 0.4, 10], fov: 0.6, open: 1 };
      const see = (focus, cut, n = 1) =>
        Array.from({ length: n }, (_, i) => {
          Stage.film({ ...o, focus }, cut && !i);
          tick_(1 / 60);
          return Stage.lens.focus;
        });
      const [a] = see(2, true), way = see(8, false, 120), [b] = see(3, true), [c] = see([13, 0.9, 10], true);
      Stage.film(null);
      tick_(1 / 60);
      return { a, soft: way[0] < 2.5, up: way.every((v, i) => !i || v >= way[i - 1]), end: +way.at(-1).toFixed(2), b, c: +c.toFixed(1) };
    })()`);
    assert.deepEqual(r, { a: 2, soft: true, up: true, end: 8, b: 3, c: 3 });
  });

  scene("Auftakt: erst ein Bild von den eigenen Leuten, dann ohne Ruck hinauf zur Karte; überspringen geht sofort", "map=k1", async (page) => {
    const r = await page.eval(`(async () => {
      show_(Situ.army("temperate", { day: 3 }));
      const out = {}, me = 1, size = [innerWidth, innerHeight];
      Stage.pad.l = 140; // Leiste am Rand: Auch die verschobene Bildmitte muss am Ende stimmen
      View.cam.home(me, 0);
      tick_(1 / 60);
      // Verglichen wird, wo drei Punkte der Karte im Bild landen
      const at = [[-3, 0.2, -2], [3, 0.2, 0], [0, 0.6, 3]].map(([x, y, z]) => [Stage.now.x + x, y, Stage.now.z + z]),
        spots = () => at.flatMap((q) => (Stage.toScreen(...q) || [1e4, 1e4]).slice(0, 2)),
        goal = spots(), way = [];
      let end = false;
      Cinema.intro(me, ["Testfeld", "Dawn. Low tide."]).then(() => (end = true));
      out.began = Cinema.opening && Cinema.active && Stage.filming;
      await see_(null, { max: 1.2, dt: 1 / 30 });
      out.name = document.querySelector("#cine .k-place b").textContent;
      out.open = Stage.open;
      // Mindestens eine eigene Figur oder das Hauptquartier steht groß im Bild
      const all = [...Render.units.values()].filter((f) => f.p == me && f.u.in == null).map((f) => [f.x, f.y + 0.2, f.z]);
      for (const t of Game.V.G) if (t.t == "H" && t.o == me) { const [x, z] = Hex.pos(t.c, t.r); all.push([x, 0.7, z]); }
      out.seen = all.some((q) => { const s = Stage.toScreen(...q); return s && s[2] > 55 && s[0] > size[0] * 0.2 && s[0] < size[0] * 0.9 && s[1] > size[1] * 0.2 && s[1] < size[1] * 0.85 });
      out.end = await see_(() => end, { max: 6, dt: 1 / 60, each: () => Stage.filming && way.push(spots()) });
      out.after = [Stage.filming, Stage.open, Cinema.active, Cinema.opening];
      tick_(1 / 60);
      const off = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
      out.last = off(way.at(-1), goal) < 1;
      out.map = off(spots(), goal) < 0.1;
      // Ruhige Fahrt: Auf dem letzten Stück bewegt sich nichts mehr weit, und kein Bild springt aus der Reihe
      const d = way.slice(-90).map((v, i, l) => (i ? off(v, l[i - 1]) : 0)).slice(1);
      out.smooth = Math.max(...d) < 60 && d.every((v, i) => !i || !(i + 1 in d) || v < 2 + 2 * Math.max(d[i - 1], d[i + 1]));
      // Zweiter Lauf: ein Druck kürzt ab
      end = false;
      Cinema.intro(me, ["Testfeld", ""]).then(() => (end = true));
      await see_(null, { max: 0.3, dt: 1 / 60 });
      Cinema.skip();
      let n = 0;
      for (; !end && n < 60; n++) tick_(Cinema.rate / 60, 1 / 60), await new Promise((r) => setTimeout(r));
      out.skip = end && n < 45;
      // Dritter Lauf: Die Karte wird mittendrin gewechselt, nichts bleibt stehen
      Cinema.intro(me, ["Testfeld", ""]);
      await see_(null, { max: 0.5 });
      show_(Situ.army("desert", { day: 3 }));
      await see_(null, { max: 0.5 });
      out.gone = [Stage.filming, Cinema.active, Cinema.opening, Cinema.rate, document.querySelector("#cine").className];
      Stage.pad.l = 0;
      return out;
    })()`);
    assert.deepEqual(r, {
      began: true, name: "Testfeld", open: 1, seen: true, end: true, after: [false, 0, false, false], last: true, map: true, smooth: true, skip: true, gone: [false, false, false, 1, ""],
    });
  });

  scene("Schlussbild: Die Kamera geht zu den Siegern und bleibt dort, bis die Auswertung davor liegt", "map=k2", async (page) => {
    const r = await page.eval(`(async () => {
      // Fußvolk von Seite 1 steht auf dem gegnerischen Hauptquartier
      const S = Game.S, h = S.G.find((t) => t.t == "H" && t.o == 2), u = S.U.find((u) => u.p == 1 && UN[u.k].cap), out = {};
      S.U = S.U.filter((o) => o == u || o.c != h.c || o.r != h.r);
      Object.assign(u, { c: h.c, r: h.r });
      h.o = 1;
      Rules.touch(S);
      show_(S);
      View.cam.all(0);
      tick_(0.02);
      let stop = null, done = false;
      Cinema.finale(1, ["Victory", "Testfeld, round 3."]).then((f) => ((stop = f), (done = true)));
      await see_(() => done, { max: 8, dt: 1 / 30 });
      const [x, z] = Hex.pos(h.c, h.r), s = Stage.toScreen(x, 0.4, z);
      out.there = done && s && s[2] > 60 && s[0] > innerWidth * 0.2 && s[0] < innerWidth * 0.9;
      await see_(null, { max: 0.5 });
      out.stays = [Stage.filming, Stage.open, Cinema.opening, document.querySelector("#cine .k-place b").textContent];
      stop();
      tick_(0.02);
      out.over = [Stage.filming, Stage.open, Cinema.active, document.querySelector("#cine").className];
      return out;
    })()`);
    assert.deepEqual(r, { there: true, stays: [true, 1, true, "Victory"], over: [false, 0, false, ""] });
  });

  for (const part of [0, 1, 2])
    scene(`Kranfahrt: Auftakt und Schlussbild führen nie durch einen Baum oder ein Haus (${part + 1}/3)`, "map=k1", async (page) => {
      const r = await page.eval(`(async () => {
        const bad = [];
        let n = 0;
        for (const [i, m] of Gen.list.slice(0, 9).entries())
          if (i % 3 == ${part})
            for (const p of [1, 2]) {
              const S = Sim.create(m.make(), { co: ["holt", "stahl"], seed: 7, cp: [6, 6] }),
                h = S.G.find((t) => t.t == "H" && t.o == 3 - p),
                u = S.U.find((u) => u.p == p && UN[u.k].cap);
              show_(S);
              for (const what of ["intro", "finale"]) {
                if (what == "finale") {
                  if (!h || !u) continue;
                  S.U = S.U.filter((o) => o == u || o.c != h.c || o.r != h.r);
                  Object.assign(u, { c: h.c, r: h.r });
                  h.o = p;
                  Rules.touch(S);
                  show_(S);
                }
                View.cam.home(p, 0);
                tick_(0.02);
                let end = null, last = null, hit = 0;
                const run = Cinema[what](p, ["Test", ""]);
                if (!run) continue;
                run.then((f) => (end = f || (() => {})));
                for (let t = 0; !end && t < 8; t += 1 / 30) {
                  tick_(1 / 30);
                  const e = Stage.cam.eye;
                  if (Stage.filming && last && e[1] < 5 && !Terrain.sight(e[0], e[2], 1)(last, e)) hit++;
                  last = Stage.filming ? [...e] : null;
                  await null;
                }
                await new Promise((r) => setTimeout(r));
                if (!end) bad.push(m.id + " " + what + " " + p + " endet nicht");
                else end();
                tick_(0.02);
                n++;
                if (hit) bad.push(m.id + " " + what + " für Seite " + p + ": " + hit + " Bilder mitten in etwas");
              }
            }
        return { n, bad };
      })()`);
      assert.ok(r.n >= 9, r.n + " Fahrten");
      assert.deepEqual(r.bad, []);
    });

  scene("Ganz nah: Die Kamera steht nie im Berg", "map=k2", async (page) => {
    const r = await page.eval(`(() => {
      let low = 9, n = 0;
      for (const t of Game.V.G) {
        if (t.t != "m") continue;
        const [x, z] = Hex.pos(t.c, t.r);
        for (let i = 0; i < 8; i++) {
          const w = (i * Math.PI) / 4;
          Stage.go(x - Math.sin(w) * 3, z - Math.cos(w) * 3, { ms: 0, d: 0.1, yaw: w, tilt: -0.3 });
          Stage.step(0.001, 0);
          const e = Stage.cam.eye;
          low = Math.min(low, e[1] - Terrain.h(e[0], e[2]));
          n++;
        }
      }
      return { n: n >= 16, near: Stage.now.d, clear: low > 0.6 };
    })()`);
    assert.deepEqual(r, { n: true, near: 3.4, clear: true });
  });

  scene("Titelregie: Das Motiv steht frei neben dem Menü, die Einstellungen wechseln, Gefechte kommen ins Bild", "map=k1&scenes=off", async (page) => {
    const r = await page.eval(`(async () => {
      const V = show_(Situ.army("temperate", { day: 3 })), bad = [], seen = new Set();
      Cinema.title(true);
      for (let n = 0; n < 6; n++) {
        await see_(null, { max: 0.3 });
        const s = Cinema.reel, q = s && Stage.toScreen(...(s.f ? [s.f.x, s.f.y + (s.f.q.m.h || 0.5) * 0.45, s.f.z] : s.p));
        seen.add(s && (s.f ? s.f.u.id : s.p.join()));
        // rechts der Mitte, weder am Rand noch unter dem Schriftzug
        if (!q || q[0] < innerWidth * 0.55 || q[0] > innerWidth * 0.8 || q[1] < innerHeight * 0.35 || q[1] > innerHeight * 0.75) bad.push([s && s.m.id, q]);
        if (s) s.t = 99;
        if (!(await see_(() => Cinema.reel != s, { max: 3 }))) bad.push("kein Wechsel");
      }
      const melt = !!document.querySelector("canvas#melt"), e = Situ.events(V).shots.find((e) => e.A.k == "K");
      // Ein Gefecht unterbricht das Porträt, danach geht es mit dem nächsten weiter
      Cinema.reel.t = 5;
      View.beat([e], V);
      const fight = Cinema.reel.e === e;
      let end = false;
      View.play(e, V, {}).then(() => (end = true));
      await see_(() => end);
      const on = await see_(() => !Cinema.reel.e, { max: 12 });
      Cinema.title(false);
      tick_(0.05);
      return { bad, many: seen.size >= 5, melt, fight, end, on, after: [Cinema.reel, Stage.filming, Stage.open, Cinema.rate, Cinema.active] };
    })()`);
    assert.deepEqual(r, { bad: [], many: true, melt: true, fight: true, end: true, on: true, after: [null, false, 0, 1, false] });
  });

  scene("Bei jedem Wetter trägt jedes Fahrzeug sichtbar die Farbe seiner Seite, auch im Schneetreiben und im Sandsturm", "map=k1", async (page) => {
    const r = await page.eval(`(async () => {
      const v = document.querySelector("#c"), c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true }), out = [];
      c.width = innerWidth;
      c.height = innerHeight;
      const S = Sim.create(Situ.chart(Array(7).fill(".".repeat(14)), "arctic"), { fog: 0, wx: 0, tide: 0 }), L = [..."KLMGWAF"];
      L.forEach((k, i) => [1, 2].forEach((p) => S.U.push({ id: S.nid++, k, p, c: 1 + i * 2 - (i > 5 ? 1 : 0), r: p * 2, hp: UN[k].hp, x: 0, dig: 0, f: p == 2 ? 3 : 0 })));
      Rules.touch(S);
      S.hour = 5;
      const shot = (wx) => {
        S.wx = { k: wx };
        View.load(S, 0);
        View.cut();
        return S.U.map((u) => {
          View.cam.to(u.c, u.r, { ms: 0, zoom: 3 });
          for (let i = 0; i < 3; i++) tick_(0.2);
          g.drawImage(v, 0, 0, c.width, c.height);
          const [x, y] = View.project(u.c, u.r), d = g.getImageData(x - 70, y - 60, 140, 90).data;
          let n = 0;
          // Schatten im Schnee sind bläulich, die Seitenfarbe ist viel satter; im Sand ist nichts anderes blau
          for (let j = 0; j < d.length; j += 4) if (u.p == 1 ? d[j + 2] > 40 && d[j + 2] > d[j] * (wx == "dust" ? 1.2 : 2) : d[j] > 40 && d[j] > d[j + 1] * 1.5) n++;
          return n;
        });
      };
      for (const lvl of ["low", "high", "ultra"]) {
        GL.setLevel(lvl);
        View.resize(innerWidth, innerHeight, 1);
        const base = shot("clear");
        for (const wx of ["snow", "dust", "fog", "rain", "storm"]) shot(wx).forEach((n, i) => out.push({ wx, id: [lvl, wx, UN[S.U[i].k].n, S.U[i].p].join(" "), base: base[i], part: n / base[i] }));
      }
      return out;
    })()`);
    const low = (k) => ((Math.min(...r.filter((e) => e.wx == k).map((e) => e.part)) * 100) | 0) + " %";
    console.log(`  Seitenfarbe gegenüber klarem Wetter mindestens: Schnee ${low("snow")}, Sand ${low("dust")}, Nebel ${low("fog")}, Regen ${low("rain")}, Sturm ${low("storm")}`);
    assert.equal(r.length, 210);
    for (const e of r) {
      assert.ok(e.base > 300, "bei klarem Wetter kaum Farbe: " + JSON.stringify(e));
      // Nebelbänke ziehen darüber hinweg, und Gewitterlicht ist blau: Beide dürfen mehr schlucken
      assert.ok(e.part > (/fog|storm/.test(e.wx) ? 0.2 : 0.55), "Seitenfarbe verschwunden: " + JSON.stringify(e));
    }
  });

  scene("Auch nachts, im Regen und im Nebel heben sich alle Figuren vom Boden ab", "map=k1", async (page) => {
    const r = await page.eval(`(async () => {
      const v = document.querySelector("#c"), c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true }), out = {};
      c.width = innerWidth;
      c.height = innerHeight;
      const S = Sim.create(Situ.chart(Array(5).fill(".".repeat(14)), "temperate"), { fog: 0, wx: 0, tide: 0 });
      [..."TKLMGWA"].forEach((k, i) => [1, 2].forEach((p) => S.U.push({ id: S.nid++, k, p, c: 1 + i * 2 - (i > 5 ? 1 : 0), r: p, hp: UN[k].hp, x: 0, dig: 0, f: p == 2 ? 3 : 0 })));
      Rules.touch(S);
      const grab = (u) => {
        tick_(0);
        g.drawImage(v, 0, 0, c.width, c.height);
        const [x, y] = View.project(u.c, u.r);
        return g.getImageData(x - 60, y - 55, 120, 80).data;
      };
      for (const wx of ["clear", "rain", "fog", "storm"]) {
        S.hour = 12; // Mitternacht (sky.js)
        S.wx = { k: wx };
        View.load(S, 0);
        View.cut();
        out[wx] = S.U.map((u) => {
          View.cam.to(u.c, u.r, { ms: 0, zoom: 3 });
          for (let i = 0; i < 6; i++) tick_(0.2);
          // Dasselbe Bild mit und ohne die Figur; ihr Ring bleibt
          const f = Render.units.get(u.id), a = grab(u), s = f.s;
          f.s = 0;
          const b = grab(u);
          f.s = s;
          let n = 0, d = 0;
          for (let j = 0; j < a.length; j += 4) {
            const q = Math.abs(a[j] - b[j]) + Math.abs(a[j + 1] - b[j + 1]) + Math.abs(a[j + 2] - b[j + 2]);
            if (q > 24) n++, (d += q / 3);
          }
          return d / Math.max(n, 1);
        });
      }
      return out;
    })()`);
    const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
    console.log("  Abstand der Figuren vom Boden nachts, im Mittel (0–255): " + Object.entries(r).map(([k, l]) => k + " " + mean(l).toFixed()).join(", "));
    for (const [k, l] of Object.entries(r)) {
      assert.equal(l.length, 14);
      assert.ok(mean(l) > 39, `${k}: im Mittel nur ${mean(l).toFixed(1)}`);
      assert.ok(Math.min(...l) > 23, `${k}: eine Figur nur ${Math.min(...l).toFixed(1)}`);
    }
  });

  scene("Ringe, Befehle, Schemen und Reichweiten heben sich von jedem Boden ab, auch von Schnee und Sand", "map=k1", async (page) => {
    const r = await page.eval(`(async () => {
      const v = document.querySelector("#c"), c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true }), out = [];
      c.width = innerWidth;
      c.height = innerHeight;
      const step = (n) => { for (let i = 0; i < n; i++) tick_(0.2); },
        grab = (col, row) => {
          tick_(0);
          g.drawImage(v, 0, 0, c.width, c.height);
          const [x, y] = View.project(col, row);
          return g.getImageData(x - 60, y - 45, 120, 90).data;
        };
      for (const [name, t, biome] of [["Schnee", ".", "arctic"], ["Wüste", ".", "desert"], ["Strand", "b", "temperate"], ["Gras", ".", "temperate"], ["Wasser", "~", "arctic"]])
        for (const hour of [5, 8.4, 12]) {
          const S = Sim.create(Situ.chart(Array(7).fill(t.repeat(14)), biome), { fog: 0, wx: 0, tide: 0 }), k = t == "~" ? "Z" : "T", mid = [4, 3];
          S.U.push({ id: S.nid++, k, p: 1, c: 2, r: 3, hp: UN[k].hp, x: 0, dig: 0, f: 0 }, { id: S.nid++, k, p: 2, c: 11, r: 3, hp: UN[k].hp, x: 0, dig: 0, f: 3 });
          Rules.touch(S);
          S.hour = hour;
          S.wx = { k: "clear" };
          Game.start({ mode: "ai", S, me: 1, lvl: 1 });
          View.load(Game.V, 0);
          View.cut();
          if (!(await see_(() => Game.phase == "plan", { max: 5 }))) return "keine Planung";
          // Wie stark sich veränderte Bildpunkte im Mittel unterscheiden (0–255), und wie viele es sind
          const say = (what, a, b) => {
              let n = 0, d = 0;
              for (let j = 0; j < a.length; j += 4) {
                const q = Math.abs(a[j] - b[j]) + Math.abs(a[j + 1] - b[j + 1]) + Math.abs(a[j + 2] - b[j + 2]);
                if (q > 24) n++, (d += q / 3);
              }
              out.push({ what, name, hour, d: d / Math.max(n, 1), n });
            },
            show = (areas, lines, ghosts = []) => (View.marks({ areas, lines, ghosts }), step(3)),
            [A, B] = Game.S.U;
          for (const [u, what] of [[A, "ring1"], [B, "ring2"]]) {
            // Dasselbe Bild mit und ohne Ring, die Figur selbst bleibt weg
            const f = Render.units.get(u.id), s = f.s;
            View.cam.to(u.c, u.r, { ms: 0, zoom: 2 });
            f.s = 0;
            show([], []);
            const a = grab(u.c, u.r);
            f.alpha = f.want = 0;
            const none = grab(u.c, u.r);
            say(what, a, none);
            if (u == B) (show([], [{ kind: "attack", id: A.id, path: [[2, 3], [11, 3]] }]), say("aim", grab(u.c, u.r), none));
            f.alpha = f.want = 1;
            f.s = s;
          }
          View.cam.to(...mid, { ms: 0, zoom: 2 });
          show([], []);
          const none = grab(...mid), hex = Hex.disk(14, 7, ...mid, 1).map(([c, r]) => r * 14 + c);
          for (const kind of ["go", "hit", "unload"]) (show([{ kind, hex }], []), say("Feld " + kind, grab(...mid), none));
          for (const kind of ["move", "board", "unload"]) (show([], [{ kind, id: A.id, path: [2, 3, 4, 5, 6].map((c) => [c, 3]) }]), say("Linie " + kind, grab(...mid), none));
          show([], [], [{ id: A.id, k, p: 1, c: 4, r: 3, f: 0 }]);
          say("Schemen", grab(...mid), none);
        }
      return out;
    })()`);
    const kinds = [...new Set(r.map((e) => e.what))];
    console.log("  Abstand der Zeichen vom Boden, geringster Wert (0–255): " + kinds.map((k) => k + " " + Math.min(...r.filter((e) => e.what == k).map((e) => e.d)).toFixed()).join(", "));
    assert.equal(r.length, 150);
    for (const e of r) {
      const snow = e.name == "Schnee",
        [d, n] = /Feld/.test(e.what) ? [snow ? 18 : 11, 9000] : /Linie/.test(e.what) ? [snow ? 38 : 24, 1000] : /ring/.test(e.what) ? [snow ? 48 : 23, 1800] : [snow ? 33 : 20, 1000];
      assert.ok(e.d > d && e.n > n, `kaum zu sehen (soll ${d}, ${n}): ` + JSON.stringify(e));
    }
  });

  scene("Dünung: Die Höhe der Wellen ist zu jeder Zeit bekannt, läuft stetig und hält jeden Zeitschritt aus", "map=k1", async (page) => {
    const r = await page.eval(`(() => {
      const out = { bad: 0, jump: 0, high: 0 }, spots = [[3.1, 4.7], [9.4, 1.2], [14.9, 12.3], [-7.7, 20.4], [260.3, -91.8]];
      let t = 50;
      const at = (wind) => (Sea.frame(t, { wind }), spots.map(([x, z]) => Sea.swell(x, z, 2)));
      // Glatte Schritte treffen genau die Grenze zwischen zwei vorgerechneten Kacheln, dazu Sprünge, Rücksprünge und Wetterwechsel
      for (const dt of [0, 0.01, 0.02, 0.04, 0.05, 0.08, 0.1, 0.16, 0.2, 0.32, 0.48, 1.3, -0.4])
        for (let i = 0; i < 300; i++) {
          t += dt;
          if (at(i < 150 ? [0.3, 0.15] : [0.9, 0.5]).some((y) => !Number.isFinite(y) || Math.abs(y) > 0.7)) out.bad++;
        }
      for (const wind of [[0.2, 0.1], [1, 0.6]]) {
        let a = at(wind);
        for (let i = 0; i < 900; i++) {
          t += 1 / 60;
          const b = at(wind);
          for (const k in b) (out.jump = Math.max(out.jump, Math.abs(b[k] - a[k]))), (out.high = Math.max(out.high, Math.abs(b[k])));
          a = b;
        }
      }
      return out;
    })()`);
    assert.equal(r.bad, 0, "unbrauchbare Höhen: " + r.bad);
    assert.ok(r.high > 0.05, "bei Sturm hebt sich nichts: " + r.high);
    assert.ok(r.jump < 0.012, "Sprung von Bild zu Bild: " + r.jump);
  });

  scene("Offene See: in jeder Güte, bei jedem Licht und Wetter heil, und am Rand der Karte ist keine Kante", "map=k1", async (page) => {
    const r = await page.eval(`(async () => {
      const bad = [], v = document.querySelector("#c"), c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true });
      c.width = innerWidth;
      c.height = innerHeight;
      const sea = (row, biome) => Sim.create(Situ.chart(Array(9).fill(row.repeat(14)), biome), { fog: 0, wx: 0, tide: 0 }),
        shot = (n = 3) => {
          for (let i = 0; i < n; i++) tick_(0.2);
          g.drawImage(v, 0, 0, c.width, c.height);
          return g.getImageData(0, 0, c.width, c.height).data;
        },
        look = (S, h, wx, film) => {
          S.hour = h;
          S.wx = { k: wx };
          View.cut();
          Stage.film(film);
          return shot();
        };
      let n = 0, worst = 0;
      for (const lvl of ["low", "mid", "high", "ultra"]) {
        GL.setLevel(lvl);
        View.resize(innerWidth, innerHeight, 1);
        const S = sea("d", "temperate"), say = (x) => bad.push(lvl + ": " + x);
        View.load(S, 0);
        for (const [h, wx] of [[4, "clear"], [9.2, "clear"], [12, "clear"], [12.5, "storm"], [3, "fog"], [15, "clear"]])
          for (const open of [1, 0.6, 0.15]) {
            const d = look(S, h, wx, { eye: [12, 0.9, 18.4], at: [13, 0.6, 0], fov: 0.7, open }), row = (y) => {
              let s = 0;
              for (let x = 0; x < c.width; x += 3) { const j = (y * c.width + x) * 4; s += d[j] + d[j + 1] + d[j + 2] }
              return s / c.width;
            };
            let zero = 0;
            for (let j = 0; j < d.length; j += 4) if (!d[j] && !d[j + 1] && !d[j + 2]) zero++;
            n++;
            // Ungültige Zahlen im Shader ergeben rein schwarze Punkte; ist die Welt offen, gibt es kein Schwarz
            if (open == 1 && zero) say(zero + " schwarze Punkte um " + h + " Uhr, " + wx);
            if (open == 1 && row(40) < 20) say("kein Himmel um " + h + " Uhr, " + wx);
            const e = GL.gl.getError();
            if (e) say("WebGL-Fehler " + e);
          }
        // Rand über flachem Wasser: Drinnen und draußen dieselbe Farbe
        for (const [row, biome] of [["~", "temperate"], ["w", "desert"], ["~", "arctic"], ["d", "tropic"]]) {
          const S = sea(row, biome);
          View.load(S, 0);
          const z = Terrain.box[3], d = look(S, 5, "clear", { eye: [12, 3.2, z + 1.4], at: [12.1, 0, z - 0.4], fov: 0.7, open: 1 }),
            mean = (off) => {
              const s = [0, 0, 0];
              let k = 0;
              for (let x = 10.6; x < 13.4; x += 0.02) for (let o = 0.03; o < 0.16; o += 0.02) {
                const p = Stage.toScreen(x, Terrain.level, z + Math.sign(off) * o);
                const j = (Math.round(p[1]) * c.width + Math.round(p[0])) * 4;
                if (!(d[j + 3] > 0)) continue;
                for (let i = 0; i < 3; i++) s[i] += d[j + i];
                k++;
              }
              return s.map((v) => v / k);
            },
            a = mean(-1), b = mean(1), gap = a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.reduce((s, v) => s + v, 0);
          worst = Math.max(worst, gap);
          if (!(gap < 0.2)) say("Kante bei " + row + " " + biome + ": innen " + a.map(Math.round) + ", außen " + b.map(Math.round));
        }
      }
      Stage.film(null);
      return { n, bad, worst };
    })()`);
    console.log(`  ${r.n} Bilder, größter Farbsprung am Kartenrand ${(r.worst * 100).toFixed(0)} %`);
    assert.equal(r.n, 72);
    assert.deepEqual(r.bad, []);
  });

  scene("Farbstich und Linse der Stunde kommen im Bild an: auf der Karte ganz, aufgehellt und ohne Linse, in Szenen neben deren eigenem", "map=k3", async (page) => {
    const r = await page.eval(`(() => {
      const F = GL.frame, out = [];
      let env;
      GL.frame = (o) => ((env = o.env), F(o));
      Game.S.wx = Game.V.wx = { k: "clear", n: 9 };
      for (const [h, biome] of [[4.55], [9.55], [9.55, "volcanic"]]) {
        Game.S.hour = Game.V.hour = h;
        if (biome) Game.S.biome = Game.V.biome = biome; // nur für das Licht
        const e = Sky.day(h, "clear", Game.V.biome), [x, z] = Hex.pos(8, 6), row = { hour: [...e.shade, ...e.light], lift: 1 + e.lift, glass: e.lens };
        for (const [k, film] of [["map", null], ["film", { eye: [x, 3, z + 8], at: [x, 0, z], open: 1 }]]) {
          Stage.film(film);
          View.cut();
          tick_(0.05);
          row[k] = [...env.shade, ...env.light];
          row[k + "Lens"] = env.lens || 0;
        }
        out.push(row);
      }
      GL.frame = F;
      Stage.film(null);
      return out;
    })()`);
    const own = r.map((q) => q.film.map((v, i) => +(2 * v - q.hour[i]).toFixed(6))); // Anteil der Szene
    for (const q of r) {
      assert.deepEqual(q.map, q.hour.map((v, i) => (i < 3 ? v * q.lift : v)));
      assert.equal(q.mapLens, 0);
      assert.ok(Math.abs(q.filmLens - q.glass) < 1e-9 && q.glass > 0);
    }
    assert.notDeepEqual(r[0].hour, r[1].hour);
    assert.deepEqual(own[0], own[1]);
    assert.deepEqual(own[0], own[2]); // die Aufhellung gilt nur auf der Karte
    assert.ok(r[0].lift == 1 && r[2].lift > 1.3);
  });

  scene("Offene See: Wo Land am Kartenrand endet, liegt eine unregelmäßige Küste ohne Risse davor", "map=k1", async (page) => {
    const r = await page.eval(`(async () => {
      const v = document.querySelector("#c"), c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true }), out = [];
      c.width = innerWidth;
      c.height = innerHeight;
      // Alles Land rot gemalt: So ist es auf dem Bild sicher vom Wasser zu unterscheiden
      const red = (k, v) => (k == "water" || !(Array.isArray(v) ? v : [v]).every((q) => typeof q == "string") ? v : Array.isArray(v) ? v.map(() => "#d01810") : "#d01810");
      for (const lvl of ["low", "high"]) {
        GL.setLevel(lvl);
        View.resize(innerWidth, innerHeight, 1);
        for (const biome of ["temperate", "tropic", "desert", "arctic", "volcanic"]) {
          const was = Terrain.LOOK[biome];
          Terrain.LOOK[biome] = Object.fromEntries(Object.entries(was).map(([k, v]) => [k, red(k, v)]));
          const S = Sim.create(Situ.chart([...Array(8).fill("..............."), "...m....F...c.."], biome), { fog: 0, wx: 0, tide: 0 });
          View.load(S, 0);
          Terrain.LOOK[biome] = was;
          S.hour = 5;
          S.wx = { k: "clear" };
          View.cut();
          const z = Terrain.box[3];
          Stage.film({ eye: [12, 6.5, z + 2.6], at: [12, 0, z + 0.3], fov: 0.95, open: 1, lens: 0 }); // Farbsäume täuschten Land vor
          for (let i = 0; i < 3; i++) tick_(0.2);
          g.drawImage(v, 0, 0, c.width, c.height);
          const d = g.getImageData(0, 0, c.width, c.height).data,
            px = (x, y, o) => { const p = Stage.toScreen(x, y, z + o); return (Math.round(p[1]) * c.width + Math.round(p[0])) * 4 },
            hue = (x, o) => { const j = px(x, Terrain.level, o); return d[j] / (d[j + 2] + 1) },
            edge = [];
          let hole = 0;
          for (let x = 8; x <= 16; x += 0.05) {
            // Von See her (blau, die Sonne darin weiß, über Untiefen rötlich) bis zum ersten Land; von dort bis zum Block darf
            // kein Wasser mehr kommen
            let o = 2.4;
            while (o > -1 && hue(x, o) < 3) o -= 0.02;
            edge.push(o);
            for (let q = o - 0.1; q > -0.25; q -= 0.01) if (hue(x, q) < 0.9) hole++;
          }
          // Quer über den Rand gemittelt darf weder Fuge noch Farbwechsel zu sehen sein
          const L = [];
          for (let o = -0.24; o < 0.25; o += 0.02) {
            let s = 0;
            for (let x = 8; x <= 16; x += 0.05) s += d[px(x, Terrain.h(x, z), o)];
            L.push(s);
          }
          const seam = Math.max(...L.slice(3, -3).map((v, i) => Math.abs(v - (L[i] + L[i + 6]) / 2) / v));
          // Benachbarte Kacheln teilen sich jede Kante mit derselben Schrittweite
          const F = Terrain.skirt, I = F.find((f) => f.a > 0).i, J = F.find((f) => f.b > 0).j, E = new Map();
          let torn = 0, both = 0;
          for (const k of [...Terrain.tiles, ...F]) {
            const a = k.i, b = k.j, e = a < I ? Math.min(I, a + 16) : a + 16, f = b < J ? Math.min(J, b + 16) : b + 16;
            [[a, b, a, f], [e, b, e, f], [a, b, e, b], [a, f, e, f]].forEach((p, n) => {
              const id = p.join(), s = (k.e >> (2 * n)) & 3;
              if (E.has(id)) both++, (torn += E.get(id) != s);
              E.set(id, s);
            });
          }
          const m = edge.reduce((s, q) => s + q, 0) / edge.length;
          out.push({ id: lvl + " " + biome, min: Math.min(...edge), mean: m, rough: Math.sqrt(edge.reduce((s, q) => s + (q - m) ** 2, 0) / edge.length), hole, seam, torn, both, err: GL.gl.getError() });
        }
      }
      Stage.film(null);
      return out;
    })()`);
    for (const e of r) {
      const say = e.id + ": " + JSON.stringify(e);
      assert.ok(e.min > 0.1, "Die Küste reicht überall über den Block hinaus, " + say);
      assert.ok(e.mean < 1.6 && e.rough > 0.06, "Sie ist kein gerader Strich, " + say);
      assert.ok(e.hole < 4, "Kein Loch zwischen Land und Küste (ein Spritzer Gischt zählt nicht), " + say);
      assert.ok(e.seam < 0.025, "Der Rand des Blocks ist nicht zu sehen, " + say);
      assert.ok(!e.torn && e.both > 60, "Alle Kacheln passen aneinander, " + say);
      assert.equal(e.err, 0);
    }
    console.log("  Küste im Mittel " + (r.reduce((s, e) => s + e.mean, 0) / r.length).toFixed(2) + " vor dem Block, Streuung " + (r.reduce((s, e) => s + e.rough, 0) / r.length).toFixed(2) + ", Naht höchstens " + (Math.max(...r.map((e) => e.seam)) * 100).toFixed(1) + " %");
  });

  const game = (map, o, rounds) => async (page) => {
    const r = await page.eval(`(async () => {
      const bad = [], long = [], ev = {}, demo = ${!o.viewer};
      const S = Sim.create(Gen.list.find((x) => x.id == "${map}").make(), ${JSON.stringify(o)});
      let at = 0, open = null, over = false;
      Game.quit();
      Game.on("ev", (e) => { ev[e.e] = (ev[e.e] || 0) + 1 });
      // Zwischen den Runden hält die Partie an: beim Zuschauen in der Phase wait, sonst in der Planung
      Game.on("phase", (k) => {
        if (k == "over") over = true;
        if (k != (demo ? "wait" : "plan")) return null;
        at = Game.S.rd;
        return demo ? new Promise((ok) => (open = ok)) : null;
      });
      Game.start({ mode: demo ? "demo" : "ai", S, me: 1, lvl: 2, name: "Test" });
      await run_(() => at);
      const check = (rd) => {
        const V = Game.phase == "plan" ? Game.S : Game.V, who = Game.viewer, U = View.units;
        for (const u of V.U) {
          const f = U.get(u.id), hid = who && Rules.hid(V, u, who);
          if (!f) { bad.push(rd + ": ohne Figur " + u.k + u.id); continue }
          if (f.p != u.p) bad.push(rd + ": falsche Seite " + u.k + u.id);
          if (u.in != null || hid) { if (f.alpha > 0.03) bad.push(rd + ": sichtbar trotz " + (hid ? "Nebel " : "Transporter ") + u.k + u.id + " " + f.alpha.toFixed(2)); continue }
          const [x, z] = Hex.pos(u.c, u.r), [a, b] = u.c2 != null ? Hex.pos(u.c2, u.r2) : [x, z], d = Math.hypot(f.x - (x + a) / 2, f.z - (z + b) / 2);
          if (d > 0.45) bad.push(rd + ": steht falsch " + u.k + u.id + " " + d.toFixed(2));
          if (f.alpha < 0.95) bad.push(rd + ": unsichtbar " + u.k + u.id + " " + f.alpha.toFixed(2));
          if (Math.abs(f.y - f.base) > 4 || !Number.isFinite(f.y)) bad.push(rd + ": Höhe " + u.k + u.id + " " + f.y);
        }
        for (const id of U.keys()) if (!V.U.some((u) => u.id == id)) bad.push(rd + ": Figur ohne Einheit " + id);
      };
      let peak = 0;
      for (let i = 0; i < ${rounds} && !over; i++) {
        const rd = at;
        if (demo) open();
        else Game.advise(1), Game.end();
        const t = await run_(() => at > rd || over);
        if (t < 0) { bad.push("Runde " + rd + " hängt in " + Game.phase); break }
        long.push(+t.toFixed(1));
        for (let k = 0; k < 24; k++) { tick_(0.1); await null }
        check(rd);
        peak = Math.max(peak, Tween.n);
      }
      return { bad, long, ev, rd: Game.V.rd, peak, over: S.over };
    })()`);
    assert.deepEqual(r.bad.slice(0, 8), []);
    assert.ok(r.rd >= Math.min(rounds, 5), "nur Runde " + r.rd);
    const l = [...r.long].sort((a, b) => a - b);
    assert.ok(r.peak < 40, "offene Verläufe zwischen den Runden: " + r.peak);
    assert.ok(l[l.length >> 1] < 14, "Runden dauern zu lange (s): " + r.long);
    console.log(`  ${map}: ${r.long.length} Runden, je ${l[0]}–${l.at(-1)} s zum Zusehen, ${Object.keys(r.ev).length} Arten Ereignisse: ${Object.keys(r.ev).join(" ")}`);
  };
  scene("Partie im Nebel: Figuren folgen dem Spielstand, Verborgenes bleibt unsichtbar", "map=k1", game("k1", { co: ["holt", "stahl"], fog: 1, seed: 3, viewer: 1, fund: [600, 600] }, 8));
  scene("Partie als Zuschauer mit Leviathan, großen Schiffen und Wetter", "map=k2", game("k2", { co: ["okoro", "nyx"], fog: 0, seed: 9, wild: 1, fund: [900, 900], cp: [9, 9] }, 9));
  scene("Partie in der Wüste und im Eis", "map=cold", game("cold", { co: ["reyes", "brandt"], fog: 0, seed: 4, wx0: "snow", fund: [500, 500], cp: [6, 6] }, 7));
});
