// 3D-Darstellung der Partie (Bauplan §17): stellt den gezeigten Stand auf und führt Ereignisse vor.
// Figuren: army.js · Kamera und Kartenzeichen: stage.js · Landschaft: terrain.js · Effekte: fx.js
const Render = (() => {
  const { M4 } = GL,
    { PI, sin, cos, min, max, hypot, atan2 } = Math,
    lerp = (a, b, t) => a + (b - a) * t,
    wait = (ms) => Tween.wait(ms),
    LEVEL = { "-1": -0.22, 0: 0, 1: 0.22 }, // Pegel -> Wasserstand
    NORTH = "fmcFAPHLRO"; // Bauten und Bäume stehen im Norden, die Einheit davor
  let V = null,
    who = 1,
    W = 1,
    H = 1,
    ready = false,
    units = new Map(), // Kennung -> Figur
    falling = [], // Gefallene, die noch zu sehen sind
    crates = new Map(), // Feld -> { x, z, y, chute }
    mk = null, // letzte Markierungen
    idle = new Set(),
    sheetL = null,
    sheetR = null,
    stale = false, // Landschaft muss nach dem Ereignis nachziehen
    gen = 0; // zählt Aufstellungen: Abläufe einer alten dürfen die neue nicht anfassen
  const ix = (c, r) => r * V.W + c,
    snd = (n, c, r, o) => Sfx.at(n, c, r, o),
    top = (x, z) => max(Terrain.h(x, z), Terrain.level),
    lin = (hex) => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2)),
    hexOf = (f) => Hex.from(f.x, f.z);

  // ---------- Licht, Wetter, Tageszeit ----------
  const light = { from: null, to: null, now: null, t: 1, ms: 1, wx: "", key: "" };
  function mood(ms) {
    const wx = (V.wx && V.wx.k) || "clear",
      h = V.hour ?? Rules.dayRound(V) + 0.55, // der Vorspann stellt die Uhr frei
      key = h + wx + V.biome;
    if (key == light.key) return;
    light.key = key;
    const e = GL.day(h, wx, V.biome);
    if (!light.now || !ms) Object.assign(light, { now: e, to: e, t: 1 });
    else Object.assign(light, { from: light.now, to: e, t: 0, ms });
    if (wx != light.wx) {
      if (light.wx) Fx.weather(light.wx, 0);
      light.wx = wx;
      Fx.weather(wx, wx == "clear" ? 0 : 1, !ms);
    }
  }

  // ---------- Aufstellung ----------
  const shown = (u) => u.in == null && !Game.veiled(u);
  /** Standort einer Einheit: Mitte des Feldes, vor Bauten; große Schiffe zwischen ihren Feldern. */
  function place(u, k = u.k) {
    const [x, z] = Hex.pos(u.c, u.r);
    if (u.c2 != null) {
      const [a, b] = Hex.pos(u.c2, u.r2);
      return { x: (x + a) / 2, z: (z + b) / 2, y: max(Terrain.y(u.c, u.r, k), Terrain.y(u.c2, u.r2, k)), yaw: atan2(z - b, x - a) };
    }
    return { x, z: z + south(u.c, u.r, k), y: Terrain.y(u.c, u.r, k), yaw: ((u.f || 0) * PI) / 3 };
  }
  const south = (c, r, k) => (NORTH.includes(Rules.tile(V, c, r).t) ? (UN[k].fly ? 0.12 : 0.26) : 0);
  /** Mobile Brücke im Wasser zeigt sich ausgelegt. */
  const form = (u) => (UN[u.k].bridge && u.in == null && Rules.eff(V, Rules.tile(V, u.c, u.r)) == "~" ? "B2" : u.k);
  function seat(f, u, now) {
    const moved = f.c !== u.c || f.r !== u.r || f.c2 !== u.c2 || f.r2 !== u.r2;
    f.p = u.p;
    f.u = u;
    Object.assign(f, { c: u.c, r: u.r, c2: u.c2, r2: u.r2 });
    if (u.in == null && !f.busy && (moved || now || f.base == null)) {
      const q = place(u);
      if (moved || now) {
        f.x = q.x;
        f.z = q.z;
        f.yaw = q.yaw;
      }
      f.base = q.y;
    } else if (u.in == null && !f.busy && !UN[u.k].sea) f.base = Terrain.y(u.c, u.r, u.k);
    f.want = shown(u) ? 1 : 0;
    if (now) f.alpha = f.want;
    f.stun = Rules.stunned(V, u) ? 1 : 0;
    f.ground = Rules.aground(V, u) ? 1 : 0;
    const k = u.hp / Rules.mhp(u);
    if (Math.abs(k - f.hp) > 1e-6 || now) Army.health(f, k, now);
    f.num = u.hp;
    // Beschädigte Fahrzeuge und Schiffe qualmen
    if (!UN[u.k].foot && u.k != "k") {
      const s = f.want && u.in == null && k <= 0.5 ? (k <= 0.3 ? 2 : 1) : 0;
      if (s != f.smoke) {
        if (f.smoke) Fx.emit("dmg" + u.id, f.smoke == 2 ? "fire" : "smoke", null);
        f.smoke = s;
      }
    }
  }
  function sync(v, p, now) {
    V = v;
    who = p;
    const ids = new Set();
    for (const u of V.U) {
      ids.add(u.id);
      const k = form(u);
      let f = units.get(u.id);
      if (!f || (f.k != k && !f.busy)) {
        const q = u.in == null ? place(u) : { x: 0, z: 0, yaw: 0, y: 0 };
        const g = Army.figure(k, u.p, q.x, q.z, q.yaw, { id: u.id, base: q.y, alpha: f ? f.alpha : 0, hp: -1 });
        units.set(u.id, (f = g));
        seat(f, u, now || true);
        if (!now) f.alpha = 0;
      } else seat(f, u, now);
    }
    for (const [id, f] of units)
      if (!ids.has(id)) {
        units.delete(id);
        if (f.smoke) Fx.emit("dmg" + id, f.smoke == 2 ? "fire" : "smoke", null);
        if (f.dead && !f.gone) falling.push(f);
      }
    GL.sight(V.W, V.H, who ? Rules.vision(V, who) : null, now);
    if (stale || now) Terrain.sync(V);
    stale = false;
    // Kisten, die schon gelandet sind
    for (const b of V.box) {
      const i = ix(b.c, b.r);
      if (b.st && !crates.has(i)) crates.set(i, { ...pos(b.c, b.r), y: 0, chute: 0, a: 1 });
    }
    for (const i of crates.keys()) if (!V.box.some((b) => ix(b.c, b.r) == i) && !crates.get(i).drop) crates.delete(i);
    mood(now ? 0 : 2600);
  }
  const pos = (c, r) => {
    const [x, z] = Hex.pos(c, r);
    return { x, z };
  };
  /** Beendet alles, was gerade vorgeführt wird: Seine Abläufe gehen nicht weiter, und wer darauf wartet, ist frei. */
  function halt(keep) {
    gen++;
    Cinema.clear();
    Tween.drop();
    Fx.clear(keep, true);
    Stage.drop();
    going = null;
    crowd = [];
    for (const z of stage) z.ok();
  }
  /** Karte und Figuren frisch aufstellen. again: Die Grafikkarte wurde neu gestartet; Blick, Markierungen und Spuren bleiben. */
  function load(v, p, again) {
    const at = again && Render.cam.state(),
      old = again && mk;
    V = v;
    who = p;
    for (const f of units.values()) if (f.smoke) Fx.emit("dmg" + f.id, f.smoke == 2 ? "fire" : "smoke", null);
    units = new Map();
    falling = [];
    crates = new Map();
    mk = null;
    Army.renew();
    light.key = light.wx = "";
    light.now = null;
    halt(again);
    Tags.clear();
    GL.areas(V.W, V.H, []);
    sheetL.clear();
    Stage.bounds(V.W, V.H);
    Terrain.load(V);
    Fx.soil = soil(V.biome);
    sync(V, p, true);
    home(p || 1, 0);
    if (again) {
      Render.cam.restore(at, 0);
      marks(old);
    }
  }
  /** Staub und Erdbrocken in der Farbe der Landschaft: Wegfarbe, in Wüste und Eis mit Sand und Schnee vermischt. */
  function soil(biome) {
    const L = Terrain.LOOK[biome] || Terrain.LOOK.temperate,
      k = { desert: 0.5, arctic: 0.6 }[biome] || 0,
      g = lin(L.grass[0]);
    return lin(L.road).map((x, i) => lerp(x, g[i], k));
  }

  // ---------- Markierungen ----------
  const LINE = {};
  const dry = (x, z) => min(1, max(0, (Terrain.h(x, z) - Terrain.level) * 10)),
    /** Liegt hier Schnee? 1 am Boden der Arktis, 0 über Wasser und in jeder anderen Landschaft. */
    white = (x, z) => (V.biome == "arctic" ? dry(x, z) : 0);
  /** Wie hell ist der Boden unter einer Figur? 1 Schnee, 0.5 Sand, 0 Gras und Wasser. Unterwegs geht es weich über. */
  function pale(f, dt) {
    const { c, r } = hexOf(f),
      t = Rules.tile(V, c, r),
      k = V.biome == "arctic" ? 1 : V.biome == "desert" || (t && "bs".includes(Rules.eff(V, t))) ? 0.5 : 0,
      to = k && k * dry(f.x, f.z);
    return (f.pale = f.pale == null ? to : f.pale + (to - f.pale) * min(1, dt * 6));
  }
  /** Punkte einer Befehlslinie über dem Boden. */
  function trail(path, k) {
    const P = path.map(([c, r]) => {
        const [x, z] = Hex.pos(c, r);
        return [x, z + (k ? south(c, r, k) : 0), 0];
      }),
      C = Army.curve(P),
      n = Math.ceil(C.len / 0.16),
      L = [];
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * C.len,
        [x, z] = C.at(s);
      L.push([x, max(top(x, z), Terrain.h(x + 0.1, z), Terrain.h(x, z + 0.1)) + crest(x, z) + 0.05, z, s, white(x, z)]);
    }
    return L;
  }
  function marks(o) {
    mk = o;
    if (!V || !o) return;
    const A = [];
    for (const a of o.areas) {
      const t = Tags.AREA[a.kind];
      if (!t.l) {
        t.l = lin(t.fill);
        t.e = t.edge && lin(t.edge);
      }
      A.push({ hex: a.hex, fill: t.l, a: t.a, edge: t.e, dash: t.dash });
    }
    GL.areas(V.W, V.H, A);
    sheetL.clear();
    const K = Stage.KIND,
      h = (x, z) => top(x, z) + 0.05,
      hit = new Set();
    for (const l of o.lines) {
      const c = LINE[l.kind] || (LINE[l.kind] = lin(Tags.LINE[l.kind])),
        a = l.hint ? 0.95 : l.sel ? 0.95 : 0.62;
      if (l.kind == "attack") {
        const f = units.get(l.id),
          [c1, r1] = l.path[l.path.length - 1],
          e = figAt(c1, r1),
          [x, z] = e ? [e.x, e.z] : Hex.pos(c1, r1),
          s = f ? [f.x, f.y + 0.35, f.z] : [...Hex.pos(...l.path[0]), 0.5],
          d = [x, (e ? e.y : top(x, z)) + 0.3, z],
          len = hypot(d[0] - s[0], d[2] - s[2]);
        sheetL.band(Stage.arc(s, d, 0.18 + len * 0.13), l.sel ? 0.055 : 0.042, c, a, K.arc);
        const i = ix(c1, r1);
        if (!hit.has(i)) {
          hit.add(i);
          sheetL.disc(x, z, 0.74, h, c, l.sel ? 1 : 0.8, K.aim, 6, white(x, z));
        }
      } else {
        const f = units.get(l.id),
          L = trail(l.path, f ? f.k : null);
        if (L.length > 1) sheetL.band(L, 0.105, c, a, K.way);
        const e = L[L.length - 1];
        if (l.kind != "board") sheetL.disc(e[0], e[2], 0.3, h, c, a, K.goal, 4, e[4]);
      }
    }
    o.figs = o.ghosts.map((g) => {
      const u = { ...g },
        q = place(u, g.k),
        f = Army.figure(g.k, g.p, q.x, q.z, g.f >= 0 && u.c2 == null ? (g.f * PI) / 3 : q.yaw, { base: q.y, alpha: g.build ? 0.8 : 0.9, glow: white(q.x, q.z) });
      return f;
    });
    idle = new Set(Game.idle().map((u) => u.id));
  }
  const figAt = (c, r) => {
    for (const f of units.values()) if (f.want && f.u.in == null && ((f.c == c && f.r == r) || (f.c2 == c && f.r2 == r))) return f;
    return null;
  };

  // ---------- Ein Bild ----------
  const env = { hov: [-9, -9, 0, 0], sel: [-9, -9, 0, 0] };
  /** So hoch schlagen die Wellen hier höchstens; feste Linien liegen darüber. */
  const crest = (x, z) => Terrain.crest(x, z);
  /** Dünung am Ort (x, z): Schiffe und Ringe liegen auf den Wellen. */
  const swell = (x, z) => Terrain.swell(x, z);
  let marked = 1; // Sichtbarkeit der Kartenzeichen auf dem Boden
  const SCENE = { shade: [0.93, 1, 1.09], light: [1.05, 1, 0.94] }, // Farben der Szenen: kühle Schatten, warme Lichter
    tone = { shade: [1, 1, 1], light: [1, 1, 1] }; // zur Hälfte davon, zur Hälfte von der Stunde (sky.js)
  function frame(dt, rt = dt) {
    if (!V || !ready || GL.lost) return;
    if (light.t < 1) {
      light.t = min(1, light.t + (dt * 1000) / light.ms);
      const k = light.t;
      light.now = light.t >= 1 ? light.to : GL.mixEnv(light.from, light.to, k * k * (3 - 2 * k));
    }
    usher(dt);
    Stage.step(rt, Fx.shake, Game.phase == "play" && Game.mode != "demo" ? (Game.rush ? 14 : max(1, Game.rate)) : 1);
    const cam = Stage.cam,
      L = Object.assign(env, light.now);
    L.water = LEVEL[Rules.lvl(V)];
    L.map = Terrain.map;
    L.flash = Tween.calm() ? 0 : Fx.flash;
    L.open = Stage.open;
    // In Filmszenen treten Gitter und markierte Felder zurück
    marked += ((Stage.filming ? 0 : 1) - marked) * min(1, rt * 7);
    L.grid = (Save.get("grid") ? 0.34 : 0.1) * marked;
    L.over = marked;
    L.white = V.biome == "arctic" ? 1 : 0;
    L.fogAt = max(9, cam.dist * 1.15);
    // Unschärfe oben und unten nur aus der Nähe: Modellbau-Wirkung, ohne die Übersicht zu stören
    L.tilt = Tween.calm() ? 0 : Stage.filming ? 0.12 : 0.3 * max(0, min(1, (17 - Stage.now.d) / 9));
    // Szenen haben ein Objektiv: Schärfe, Blende, Verschluss
    if (Stage.filming) {
      ({ focus: L.focus, dof: L.dof, blur: L.blur } = Stage.lens);
      L.lens *= Stage.lens.lens * 2; // die Stunde gibt vor, wie sehr das Glas spiegelt; 0,5 ist die Vorgabe der Szenen
      for (const k in tone) {
        for (let i = 0; i < 3; i++) tone[k][i] = (SCENE[k][i] + L[k][i]) / 2;
        L[k] = tone[k];
      }
    } else {
      L.focus = L.dof = L.blur = L.lens = undefined;
      for (let i = 0; i < 3; i++) tone.shade[i] = L.shade[i] * (1 + (L.lift || 0));
      L.shade = tone.shade; // auf fast schwarzem Boden hebt die Karte ihre dunklen Töne, Szenen bleiben düster
    }
    const hov = mk && mk.hov,
      sel = mk && mk.sel;
    if (hov) L.hov = [hov.c, hov.r, Seat.on ? -1 : 1, mk.hovKind || 0];
    else L.hov[2] = 0;
    if (sel) L.sel = [sel.c, sel.r, 1, 0];
    else L.sel[2] = 0;
    Terrain.frame(dt, L, cam);
    L.water = Terrain.level;
    // Figuren
    falling = falling.filter((f) => !f.gone);
    Army.clear();
    sheetR.clear();
    const film = Stage.filming, // Szene oder Titel: nur das Schlachtfeld, keine Kartenzeichen
      plan = Game.phase == "plan",
      laid = Game.laid(),
      ring = Stage.KIND;
    // Ringe liegen auf dem Boden, fallen an Steilküsten aber nicht mit ab
    let foot = 0;
    const h = (x, z) => max(top(x, z), foot) + max(0, swell(x, z)) + 0.035;
    for (const f of units.values()) {
      if (f.u.in != null && !f.busy) continue;
      Army.step(f, dt);
      if (f.alpha <= 0.01) continue;
      Army.put(f);
      if (f.smoke) Fx.emit("dmg" + f.id, f.smoke == 2 ? "fire" : "smoke", [f.x, f.y + (f.q.m.h || 0.5) * 0.7, f.z], { size: 0.55 });
      const dig = f.u.dig | 0;
      if (dig && !f.dead && f.alpha > 0.3)
        Army.putThing(Army.thing("dig" + min(3, dig), V.biome), M4.pose(f.x, Terrain.h(f.x, f.z) + 0.01, f.z, f.yaw), 0, { alpha: f.alpha });
      if (f.dead || film) continue;
      const t = Army.team(f.p),
        r = UN[f.u.k].big ? 1.05 : 0.68,
        own = plan && f.p == Game.p,
        done = own && !idle.has(f.id), // hat seinen Befehl: Der Ring tritt zurück
        s = pale(f, rt), // auf Schnee und Sand sind die Ringe dunkler, satt und decken: Helle gingen darin unter
        kd = f.p == 1 ? ring.ring1 : f.p == 2 ? ring.ring2 : ring.ring0;
      foot = (f.base ?? 0) - 0.03;
      sheetR.disc(f.x, f.z, r, h, t.map((x) => lerp(x * 1.6 + 0.04, x * x * 1.9, s)), f.alpha * lerp(done ? 0.6 : 0.9, 1, s), kd, 4, s * (done ? 0.3 : 1));
      if (own && !done) sheetR.disc(f.x, f.z, r * 1.1, h, [1, 0.72, 0.3], 0.9 * f.alpha, ring.pulse, 4, s);
      // Lot: zu welchem Feld gehört, was da fliegt?
      const y = h(f.x, f.z),
        up = f.y - 0.05 - y;
      if (up > 0.5) sheetR.band([0, 0.1, 0.2, 0.5, 0.9, 1].map((k) => [f.x, y + up * k, f.z, up * k]), 0.028, t.map((x) => x * 2 + 0.1), 0.8 * f.alpha, ring.plumb);
    }
    const men = [];
    for (const f of units.values()) if (f.alpha > 0.1 && !f.dead && (f.u.in == null || f.busy)) men.push([f.x, f.z, f.alpha]);
    GL.crowd(men);
    for (const f of falling) {
      Army.step(f, dt);
      Army.put(f);
    }
    if (mk && mk.figs && laid) for (const f of mk.figs) (Army.step(f, dt), Army.ghost(f));
    for (const b of crates.values()) {
      const q = Army.thing("crate", V.biome),
        y = top(b.x, b.z) + b.y + (Terrain.h(b.x, b.z) < Terrain.level ? sin(GL.time * 1.6) * 0.02 : 0);
      Army.putThing(q, M4.pose(b.x, y, b.z, 0.5 + b.y * 0.3, 0, b.chute * sin(GL.time * 2.2) * 0.12), 0, { alpha: b.a });
      if (b.chute > 0.02) Army.putThing(Army.thing("chute", V.biome), M4.pose(b.x, y, b.z, 0.5 + b.y * 0.3, 0, b.chute * sin(GL.time * 2.2) * 0.12), 0, { alpha: b.chute });
    }
    Fx.frame(dt, cam, L);
    GL.frame({
      cam,
      env: L,
      dt,
      box: Terrain.box,
      top: 3.4,
      bot: -2.4,
      far: film ? 30 : cam.dist * 2.6 + 12,
      clear: Terrain.dark,
      cut: Stage.filming && Stage.lens.cut,
      cast: () => {
        Terrain.cast();
        Army.draw();
        Fx.cast();
      },
      solid: () => {
        Terrain.solid();
        Army.draw();
        Fx.solid();
      },
      water: () => Terrain.water(),
      blend: () => {
        sheetR.draw();
        if (laid) {
          sheetL.draw();
          Army.ghosts();
        }
        Fx.blend();
      },
      dense: film && Fx.dense,
    });
    // Schilder
    const l = [];
    if (!film) for (const f of units.values())
      if (f.alpha > 0.4 && !f.dead && f.u.in == null && f.num > 0) {
        const o = Object.create(f.u);
        o.hp = f.num;
        o.fig = f;
        l.push(o);
      }
    l.sort((a, b) => a.fig.z - b.fig.z);
    let cur = null;
    if (Seat.on && hov && !film) {
      const y = top(...Hex.pos(hov.c, hov.r)) + 0.05;
      cur = { c: hov.c, r: hov.r, kind: mk.hovKind, dim: Seat.aside, at: (x, z) => Stage.toScreen(x, y, z) };
    }
    Tags.draw(dt, V, l, (o) => Stage.toScreen(o.fig.x, o.fig.y + (o.fig.q.m.h || 0.5) + 0.2, o.fig.z), cur);
  }

  // ---------- Vorführen ----------
  const place3 = (c, r, up = 0.3) => {
      const [x, z] = Hex.pos(c, r);
      return [x, top(x, z) + up, z];
    },
    over = (f, up = 0.4) => () => Stage.toScreen(f.x, f.y + (f.q.m.h || 0.5) + up, f.z),
    at3 = (c, r, up = 0.6) => () => Stage.toScreen(...place3(c, r, up)),
    big = (f) => UN[f.u.k].big || f.u.k == "k";
  let going = null, // laufende Kamerafahrt dieses Takts
    crowd = []; // Gefechte dieses Takts: { e, p: Versprechen }
  // Worauf die Partie wartet: Auftritte und Kamerafahrten { p, t, ok }. Wird die Karte neu aufgebaut oder verlassen, sind sie
  // vorbei; geht einer verloren, läuft die Partie nach PATIENCE Sekunden Spielzeit weiter. Der längste braucht rund 9.
  const stage = new Set(),
    PATIENCE = 30;
  const staged = (p, what) =>
    new Promise((done) => {
      const z = { what, t: 0, ok: () => (stage.delete(z), done()) };
      stage.add(z);
      // Ein Bildfehler darf die Partie nie anhalten
      p.catch((x) => console.error(x)).then(z.ok);
    });
  function usher(dt) {
    for (const z of stage) {
      if ((z.t += dt) < PATIENCE) continue;
      console.error("Render: Auftritt endet nicht: " + JSON.stringify(z.what).slice(0, 200));
      z.ok();
    }
  }
  /** Wartet, bis die Kamera angekommen ist, höchstens aber ms. */
  const arrive = (ms) => (going ? Promise.race([going, wait(ms)]) : null);
  /** Takt beginnt: Kamera dorthin, wo gleich etwas passiert. O: je Ereignis, was davon zu sehen ist (play.js, seen). */
  function beat(l, _, O = []) {
    going = null;
    if (!V || Game.rush > 1) return null;
    Cinema.cover(l, V);
    crowd = [];
    const P = [],
      add = (c, r) => c >= 0 && P.push(Hex.pos(c, r)),
      vis = who ? Rules.vision(V, who) : null,
      seen = (c, r) => !vis || vis[ix(c, r)];
    let o = {};
    for (const [i, e] of l.entries()) {
      const u = e.id != null ? Rules.byId(V, e.id) : null,
        { on, hide } = O[i] || {};
      switch (e.e) {
        case "fight": {
          const a = Rules.byId(V, e.a),
            d = Rules.byId(V, e.d);
          for (const z of [a, d]) if (z && shown(z)) add(z.c, z.r);
          break;
        }
        case "move":
          if (!u || hide) break;
          if (u.in == null && (on ? on[0] : shown(u) || u.p == who)) add(u.c, u.r);
          e.path.forEach(([c, r], k) => (on ? on[k + 1] : u.p == who || (who ? seen(c, r) : !Game.veiled(u))) && add(c, r));
          break;
        case "spawn":
          add(e.u.c, e.u.r);
          if (e.why == "leviathan") o = { d: 13, ms: 900 };
          break;
        case "box":
        case "cap":
        case "ruin":
        case "contact":
        case "unload":
        case "omen":
        case "look":
          add(e.c, e.r);
          break;
        case "siege":
          add(e.c, e.r);
          break;
        case "hit":
        case "die":
        case "heal":
        case "stun":
        case "defect":
          if (u && shown(u)) add(u.c, u.r);
          break;
        case "power":
          if (e.c != null) add(e.c, e.r);
          break;
      }
    }
    if (!P.length) return null;
    going = Stage.focus(P, o);
    return staged(Promise.race([going, wait(1500)]), { beat: l[0].e });
  }

  // Stärke der Explosion je Einheit
  const SFXW = (f) => 0.6 + min(1, (UN[f.u.k].c || 300) / 700);
  async function fight(e, o) {
    const a = units.get(e.a),
      d = units.get(e.d);
    if (!a || !d) return;
    if (!crowd.scene && Cinema.wants(e, V, o)) {
      // Eine Szene je Takt; sie wartet, bis die übrigen Gefechte des Takts vorbei sind
      crowd.scene = e;
      await wait(1);
      await Promise.all(crowd.filter((x) => x.e !== e).map((x) => x.p));
      // Hat der Spieler inzwischen vorgespult, bleibt es beim Blick von oben
      if (!Game.rush) {
        await Cinema.battle(e, V, o);
        settle(a, e.ha, e.A);
        settle(d, e.hd, e.D);
        return;
      }
    } else if (o.n) await wait(o.n * 150);
    if (e.amb) Tags.pop(over(d, 0.75), "AMBUSH", "bad", { ms: 1.5 });
    else if (e.fl) Tags.pop(over(d, 0.75), e.fl > 1 ? "FLANKED ×" + e.fl : "FLANKED", "info", { ms: 1.3 });
    a.want = o.hA ? 0 : 1;
    // Gezielt wird schon, während die Kamera noch unterwegs ist
    await Promise.all([arrive(480), o.hA ? null : Army.aim(a, d.x, d.z), e.q ? Army.aim(d, a.x, a.z) : null]);
    Cinema.strike(e);
    if (!o.hA) Fx.shake < 0.3 && Stage.jolt(min(0.35, SFXW(a) * 0.12));
    await Promise.all([
      volley(a, d, { n: e.n, hp: e.hd, S: e.D, ds: e.ds, hide: o.hA }),
      e.q ? wait(130 + 40 * (e.ds || 1)).then(() => volley(d, a, { n: e.q, hp: e.ha, S: e.A, ds: e.ds, hide: o.hD })) : null,
    ]);
    a.aimTo = d.aimTo = 0;
    await wait(90);
  }
  /**
   * f feuert auf g. o: { n: Schaden, hp: Lebenspunkte danach, S: Zustand davor, ds: Abstand, hide: Schütze verborgen,
   * hit(): beim ersten Einschlag }. Verspricht sich mit dem letzten Einschlag.
   */
  function volley(f, g, o) {
    const { n, hp, S, ds: far = 1 } = o;
    if (!n && !AT(f.u.k, g.u.k)) return Promise.resolve();
    const dir = Army.face(f, g.x, g.z),
      h = hexOf(f);
    let first = true;
    const strike = () => {
      if (!first) return;
      first = false;
      Tags.pop(over(g), "−" + n, hp <= 0 ? "bad" : "hit", { big: n >= 5 || hp <= 0 });
      settle(g, hp, S);
      o.hit && o.hit();
    };
    return Army.fire(f, g, {
      far,
      // Verborgene Schützen: Geschosse kommen aus der Richtung, nicht vom Standort
      from: o.hide ? [g.x - cos(dir) * 3.4, g.y + 2, g.z - sin(dir) * 3.4] : null,
      sound: () => snd(Sfx.gun(f.u.k), h.c, h.r),
      hit: () => {
        Army.jolt(g, min(1, 0.25 + n / 9), dir);
        strike();
      },
    }).then(strike);
  }
  /** Untergang einer Figur, mit Klang und Erschütterung. Läuft je Figur nur einmal. */
  function fall(f, c = f.c, r = f.r) {
    if (f.fell) return f.fell;
    snd(Sfx.boom(f.u.k), c, r);
    if (big(f)) Stage.jolt(0.8);
    return (f.fell = Army.die(f));
  }
  /** Zeigt die neuen Lebenspunkte schon beim Einschlag, nicht erst nach dem Ereignis. */
  function settle(f, hp, S) {
    f.num = max(0, hp);
    Army.health(f, max(0, hp) / (S.mhp || 10));
  }

  async function drive(e, o) {
    const f = units.get(e.id),
      u = Rules.byId(V, e.id);
    if (!f || !u) return;
    let P = [];
    const node = ([c, r]) => {
      const [x, z] = Hex.pos(c, r);
      return [x, z + south(c, r, u.k), Terrain.y(c, r, u.k)];
    };
    const opt = { wait: (o.n || 0) * 90, seen: o.hide ? () => false : o.on ? Hex.along([[u.c, u.r], ...e.path], o.on) : null };
    if (u.c2 != null) {
      // Lange Schiffe: Bug und Heck laufen auf derselben Bahn; notfalls wird gewendet
      const [c, r] = e.path[0],
        fwd = Hex.adj(u.c, u.r, c, r);
      P = [fwd ? [u.c2, u.r2] : [u.c, u.r], fwd ? [u.c, u.r] : [u.c2, u.r2], ...e.path].map(node);
      const C = Army.curve(P),
        half = Hex.X / 2;
      opt.from = half;
      opt.to = C.len - half;
    } else if (u.in != null) {
      // steigt aus einem Transporter
      const v = units.get(u.in);
      P = [[v ? v.x : f.x, v ? v.z : f.z, v ? v.base ?? 0 : 0], ...e.path.map(node)];
    } else P = [[f.x, f.z, f.base ?? f.y], ...e.path.map(node)];
    const last = e.path[e.path.length - 1],
      // Zu hören ist nur, was zu sehen ist, und von dort, wo es zuerst auftaucht
      heard = opt.seen ? P.find((p) => opt.seen(p[0], p[1])) : P[Math.min(1, P.length - 1)];
    if (heard) {
      const h = Hex.from(heard[0], heard[1]);
      wait(opt.wait).then(() => snd(Sfx.motor(u.k), h.c, h.r));
    }
    if (e.on != null) {
      // an Bord: letztes Stück in den Transporter hinein
      const t = units.get(e.on);
      if (t) P[P.length - 1] = [t.x, t.z, t.base ?? 0];
      opt.step = (g, k) => k > 0.8 && ((g.s = lerp(1, 0.45, (k - 0.8) * 5)), (g.want = 0));
    }
    await Army.drive(f, P, opt);
    f.s = 1;
    if (e.on == null) {
      Object.assign(f, { c: last[0], r: last[1] });
      if (u.c2 != null) {
        const b = e.path.length > 1 ? e.path[e.path.length - 2] : Hex.adj(u.c, u.r, ...last) ? [u.c, u.r] : [u.c2, u.r2];
        Object.assign(f, { c2: b[0], r2: b[1] });
      }
    }
  }
  const ACT = {
    fight,
    move: drive,
    async unload(e, o) {
      const f = units.get(e.id),
        v = units.get(e.v);
      if (!f || !v) return;
      f.x = v.x;
      f.z = v.z;
      f.want = 1;
      f.alpha = 0;
      const [x, z] = Hex.pos(e.c, e.r),
        dz = south(e.c, e.r, f.u.k),
        y = Terrain.y(e.c, e.r, f.u.k);
      wait((o.n || 0) * 120).then(() => snd(Sfx.motor(f.u.k), e.c, e.r));
      await Army.drive(f, [[v.x, v.z, Math.max(v.base ?? 0, Terrain.level)], [x, z + dz, y]], { wait: (o.n || 0) * 120 });
      Object.assign(f, { c: e.c, r: e.r, base: y });
      Fx.crush(x, z + dz);
    },
    async hit(e, o) {
      const f = units.get(e.id);
      if (!f) return;
      await wait((o.n || 0) * (e.why == "strike" ? 120 : 45));
      const p = [f.x, f.y + 0.2, f.z],
        num = () => {
          Tags.pop(over(f), "−" + e.n, e.hp <= 0 ? "bad" : "hit", { big: e.n >= 5 });
          settle(f, e.hp, { mhp: Rules.mhp(f.u) });
          Army.jolt(f, 0.5);
        };
      if (e.why == "strike") {
        await Fx.shot("strike", [p[0] - 2, p[1] + 9, p[2] - 3], p, { ms: 420 });
        snd("boom-l", f.c, f.r);
      } else if (e.why == "mine") {
        Fx.burst("blast", p, { size: 0.9 });
        snd("boom-m", f.c, f.r);
      } else {
        Fx.burst("splash", [f.x, Terrain.level, f.z], { size: e.why == "wave" ? 1.2 : 0.6 });
        if (!o.n) snd(e.why == "wave" ? "wave" : "splash-s", f.c, f.r);
      }
      num();
      await wait(e.why == "flood" ? 260 : 340);
    },
    async die(e, o) {
      const f = units.get(e.id);
      if (!f) return;
      if (f.want || f.fell) {
        if (!f.fell) await wait((o.n || 0) * 60);
        await fall(f, e.c >= 0 ? e.c : f.c, e.c >= 0 ? e.r : f.r);
      } else f.gone = f.dead = 1;
    },
    async gone(e) {
      const f = units.get(e.id);
      if (!f) return;
      Fx.burst("rise", [f.x, f.y, f.z], { size: 0.8, col: [0.6, 0.9, 1] });
      f.dead = 1;
      await Tween.run(500, (k) => {
        f.lift = k * 1.2;
        f.want = f.alpha = 1 - k;
      });
      f.gone = 1;
    },
    async heal(e, o) {
      const f = units.get(e.id);
      if (!f) return;
      Fx.burst("heal", [f.x, f.y + 0.1, f.z], { size: 0.7 });
      Tags.pop(over(f), "+" + e.n, "heal");
      f.num = e.hp;
      Army.health(f, e.hp / Rules.mhp(f.u));
      if (!o.n) snd("heal", f.c, f.r);
      await wait(o.n ? 0 : 260);
    },
    async spawn(e, o) {
      // Die Einheit steht erst nach dem Ereignis in V: hier schon aufstellen, damit sie auftreten kann
      const u = e.u;
      if (u.in != null) return;
      const q = place(u),
        f = Army.figure(form(u), u.p, q.x, q.z, q.yaw, { id: u.id, base: q.y, u, c: u.c, r: u.r, c2: u.c2, r2: u.r2, num: u.hp, alpha: 0 });
      Army.health(f, u.hp / Rules.mhp(u), true);
      units.set(u.id, f);
      f.busy = 1;
      if (e.why == "leviathan" || u.k == "k") {
        Fx.burst("foam", [q.x, Terrain.level, q.z], { size: 2 });
        snd("roar", u.c, u.r);
        Stage.jolt(1);
        f.lift = -1.6;
        f.alpha = f.want = 1;
        await Tween.run(1500, (k) => (f.lift = -1.6 * (1 - k)), { ease: "back" });
        Fx.burst("splash", [q.x, Terrain.level, q.z], { size: 2.4 });
        await wait(500);
      } else if (e.why == "build") {
        await wait((o.n || 0) * 110);
        snd("build", u.c, u.r);
        Fx.burst("dust", [q.x, q.y, q.z], { size: 0.7 });
        f.want = 1;
        const y = u.c2 != null || !NORTH.includes(Rules.tile(V, u.c, u.r).t) ? 0 : 0.55;
        await Tween.run(
          460,
          (k) => {
            f.alpha = min(1, k * 2.4);
            f.s = 0.6 + 0.4 * k;
            f.z = q.z - y * (1 - k);
          },
          { ease: "out3" },
        );
      } else {
        await wait((o.n || 0) * 110);
        Fx.burst("rise", [q.x, q.y, q.z], { size: 0.9 });
        if (!o.n) snd("flag", u.c, u.r);
        f.want = 1;
        await Tween.run(420, (k) => (f.alpha = k));
      }
      f.busy = 0;
      f.lift = 0;
      f.s = 1;
      f.z = q.z;
      if (!UN[u.k].fly) Fx.crush(q.x, q.z);
    },
    async cap(e, o) {
      stale = true;
      const p = place3(e.c, e.r, 0.5);
      await wait((o.n || 0) * 140);
      Fx.burst("capture", p, { size: 1, col: Army.team(e.p).map((x) => x * 2 + 0.1) });
      snd("capture", e.c, e.r);
      await wait(o.n ? 120 : 420);
    },
    async siege(e) {
      Fx.burst("sparks", place3(e.c, e.r, 0.7), { size: 1.2 });
      Fx.emit("siege" + e.p, "smoke", place3(e.c, e.r, 0.9), { size: 1.1 });
      snd("siege", e.c, e.r);
      Tags.pop(at3(e.c, e.r, 1.1), "HQ UNDER SIEGE", "bad", { big: 1, ms: 1.8 });
      await wait(900);
    },
    relief(e) {
      Fx.emit("siege" + e.p, "smoke", null);
      Sfx.play("relief");
      return wait(300);
    },
    async ruin(e, o) {
      const p = place3(e.c, e.r, 0.3);
      snd("ruin", e.c, e.r);
      Fx.burst("dust", p, { size: 1 });
      await wait(260);
      if (o.hide) return void (stale = true); // was drin war, weiß nur, wer drin war
      if (e.k == "gold" || e.k == "relic") Fx.burst("coins", p, { size: 1 });
      if (e.k == "cp") Fx.burst("cp", p, { size: 1 });
      const t = { gold: "+" + e.n, cp: "+" + e.n + " CP", relic: "RELIC", militia: "SURVIVORS", ambush: "IT'S A TRAP", mine: "MINES" }[e.k];
      if (t) Tags.pop(at3(e.c, e.r), t, e.k == "gold" || e.k == "relic" ? "gold" : e.k == "cp" ? "cp" : e.k == "militia" ? "info" : "bad", { ms: 1.6 });
      stale = true;
      await wait(480);
    },
    async box(e, o) {
      const i = ix(e.c, e.r),
        [x, z] = Hex.pos(e.c, e.r);
      if (e.st == "call") {
        Fx.burst("sonar", place3(e.c, e.r, 0.05), { size: 1, col: [1, 0.8, 0.4] });
        snd("signal", e.c, e.r);
        Tags.pop(at3(e.c, e.r), "SUPPLY DROP IN 2", "gold", { ms: 1.6 });
        return wait(420);
      }
      if (e.st == "land") {
        const b = { x, z, y: 6.5, chute: 1, a: 1, drop: 1 };
        crates.set(i, b);
        snd("crate-fall", e.c, e.r);
        await Tween.run(1500, (k) => (b.y = 6.5 * (1 - k)));
        snd("crate-land", e.c, e.r);
        Fx.burst(Terrain.h(x, z) < Terrain.level ? "splash" : "land", [x, top(x, z), z], { size: 0.8 });
        Tween.run(500, (k) => (b.chute = 1 - k));
        b.drop = 0;
        return wait(200);
      }
      crates.delete(i);
      snd("crate-open", e.c, e.r);
      Fx.burst("box", place3(e.c, e.r, 0.2), { size: 1 });
      if (o.hide) return wait(300);
      const t = { gold: "+" + e.n, vet: "VETERAN CREW", cp: "+" + e.n + " CP", unit: "REINFORCEMENT", intel: "INTEL", mine: "BOOBY TRAP" }[e.k];
      if (t) Tags.pop(at3(e.c, e.r), t, e.k == "gold" ? "gold" : e.k == "cp" ? "cp" : e.k == "mine" ? "bad" : "info", { ms: 1.6 });
      return wait(520);
    },
    async power(e) {
      const co = CO[e.co],
        fx = co ? co.pw[e.i].fx : [];
      if (e.c != null) {
        const p = place3(e.c, e.r, 0.2);
        for (const f of fx) if (f.t == "stun") Fx.burst("emp", p, { size: 2 });
        for (const f of fx) if (f.t == "defect") Fx.burst("sonar", p, { size: 1.4 });
      }
      for (const f of fx) {
        if (f.t != "buff" && f.t != "heal") continue;
        const col = f.t == "heal" ? [0.5, 1, 0.6] : Army.team(e.p).map((x) => x * 1.6 + 0.35);
        for (const g of units.values())
          if (g.want && (f.foe ? g.p == 3 - e.p : g.p == e.p) && Rules.inG(g.u.k, f.c)) {
            g.glow = 1;
            Fx.burst("rise", [g.x, g.y, g.z], { size: 0.7, col });
          }
      }
      await wait(500);
    },
    async tide(e) {
      stale = true;
      const was = Terrain.level,
        to = LEVEL[e.v ?? 0];
      Sfx.play("bell");
      Sfx.play(to < was ? "ebb" : "flood", { delay: 0.25 });
      // Das Wasser braucht gut vier Sekunden für eine Stufe: Der Blick weitet sich und bleibt, bis man es steigen sieht
      if (!Stage.free && !Tween.calm()) Stage.go(null, null, { d: min(Stage.far, Stage.now.d * 1.25), ms: 1400 });
      await wait(2900);
    },
    async omen(e) {
      const p = place3(e.c, e.r, 0.05);
      snd("omen", e.c, e.r);
      Fx.burst("foam", p, { size: 1.6 });
      Fx.burst("sonar", p, { size: 2.2, col: [0.4, 0.8, 0.9] });
      Stage.jolt(0.4);
      await wait(1100);
    },
    look: () => wait(500),
    stun(e, o) {
      const f = units.get(e.id);
      if (!f) return;
      Fx.burst("sparks", [f.x, f.y + 0.4, f.z], { size: 0.7, col: [0.5, 0.9, 1] });
      Tags.pop(over(f), "STUNNED", "info");
      if (!o.n) snd("stun", f.c, f.r);
      return wait(320);
    },
    async defect(e) {
      const f = units.get(e.id);
      if (!f) return;
      snd("defect", f.c, f.r);
      Fx.burst("capture", [f.x, f.y + 0.3, f.z], { size: 1, col: Army.team(e.p).map((x) => x * 2 + 0.1) });
      Tags.pop(over(f), "CHANGED SIDES", "info", { ms: 1.7 });
      f.fl = 1;
      f.p = e.p;
      await wait(800);
    },
    xp(e) {
      const f = units.get(e.id),
        u = Rules.byId(V, e.id);
      if (!f || !u || Rules.stars({ x: e.x }) <= Rules.stars(u)) return;
      Tags.pop(over(f, 0.6), ["", "SEASONED", "VETERAN", "ELITE", "ACE", "LEGEND"][Rules.stars({ x: e.x })], "gold", { wait: 420, ms: 1.6 });
      wait(420).then(() => {
        Fx.burst("levelup", [f.x, f.y + 0.3, f.z], { size: 0.8 });
        snd("star", f.c, f.r);
      });
    },
    name(e) {
      const f = units.get(e.id);
      if (f) Tags.pop(over(f, 0.95), "“" + e.nm + "”", "gold", { wait: 700, ms: 2 });
    },
    dig(e) {
      const f = units.get(e.id);
      if (f && e.v > (f.u.dig || 0)) Fx.burst("dust", [f.x, f.y, f.z], { size: 0.5 });
    },
    fizzle(e) {
      const f = units.get(e.id);
      if (e.k) {
        Tags.pop(at3(e.c, e.r), { yard: "YARD BLOCKED", fund: "NO FUNDS", lost: "YARD LOST" }[e.why], "bad", { ms: 1.6 });
        return wait(300);
      }
      if (!f) return;
      Tags.pop(over(f), { range: "OUT OF RANGE", stun: "STUNNED", aground: "AGROUND", unload: "NO ROOM", way: "NO WAY" }[e.why] || "NO EFFECT", "info", { ms: 1.4 });
      return wait(300);
    },
    contact(e) {
      const f = units.get(e.id);
      if (f) Tags.pop(over(f, 0.7), "CONTACT", "bad", { big: 1 });
      snd("ambush", e.c, e.r);
      return wait(420);
    },
    terrain() {
      stale = true;
    },
    own() {
      stale = true;
    },
    reveal(e) {
      if (!who || e.p == who) Sfx.play("reveal");
      return wait(200);
    },
    round() {
      return wait(120);
    },
    async win(e) {
      const h = V.G.find((t) => t.t == "H" && t.o == 3 - e.p);
      if (e.why != "hq" || !h) return wait(500);
      const p = place3(h.c, h.r, 0.5);
      await Promise.race([Stage.focus([[p[0], p[2]]], { d: 11, ms: 900, force: 1 }), wait(1000)]);
      for (let i = 0; i < 5; i++) {
        Fx.burst(i == 4 ? "big" : "blast", [p[0] + sin(i * 2.4) * 0.6, p[1], p[2] + cos(i * 2.4) * 0.5 - 0.2], { size: i == 4 ? 1.8 : 0.9 });
        snd(i == 4 ? "boom-l" : "boom-m", h.c, h.r);
        await wait(i == 4 ? 900 : 230);
      }
    },
  };
  /** Führt ein Ereignis vor. v ist der Stand davor. Erfüllt sich immer, spätestens wenn die Karte neu aufgebaut wird. */
  function play(e, v, o = {}) {
    if (!ready || !V || !v || !ACT[e.e]) return Promise.resolve();
    V = v;
    const my = gen,
      p = (async () => {
        // Erst ankommen, dann zuschlagen; Züge beginnen schon während der Fahrt
        if (!"fight move xp name dig".includes(e.e)) await arrive(700);
        if (my == gen) await ACT[e.e](e, o);
      })();
    if (e.e == "fight") crowd.push({ e, p: p.catch(() => {}) });
    return staged(p, e);
  }

  // ---------- Kamera nach außen ----------
  function home(p, ms = 700) {
    const d = min(Stage.far, 21),
      at = Rules.heart(V, p, ...Stage.span(d));
    if (!at) return Stage.go((Stage.box.x0 + Stage.box.x1) / 2, (Stage.box.z0 + Stage.box.z1) / 2, { d: Stage.far, ms });
    return Stage.go(...at, { d, yaw: 0, tilt: 0, ms });
  }
  const cam = {
    to(c, r, o = {}) {
      const [x, z] = Hex.pos(c, r);
      return Stage.go(x, z, { ms: o.ms ?? 420, d: o.zoom ? 21 / o.zoom : undefined, yaw: o.yaw });
    },
    pan: Stage.pan,
    /** Schiebt das Bild in ms um Punkte weiter. */
    shift: Stage.shift,
    /** Liegt rechts ein Blatt über der Karte, darf sie um dessen Breite px weiter nach links rücken. */
    slack: Stage.slack,
    get busy() {
      return Stage.busy;
    },
    zoom: Stage.zoom,
    turn: Stage.turn,
    tilt: Stage.tilt,
    home,
    all: (ms = 700) => Stage.go((Stage.box.x0 + Stage.box.x1) / 2, (Stage.box.z0 + Stage.box.z1) / 2, { d: Stage.far, yaw: 0, tilt: 0, ms }),
    state: Stage.state,
    restore: Stage.restore,
    get yaw() {
      return Stage.now.yaw;
    },
  };
  /** Feld unter dem Bildpunkt. Fliegende Einheiten trifft man auch am Himmel. */
  function pick(x, y) {
    if (!V) return null;
    const g = Stage.toGround(x, y, top),
      h = g && Hex.from(g[0], g[1]),
      ok = h && h.c >= 0 && h.r >= 0 && h.c < V.W && h.r < V.H;
    if (ok && figAt(h.c, h.r)) return h;
    for (const f of units.values()) {
      if (f.alpha < 0.5 || f.u.in != null || !(UN[f.u.k].fly || big(f))) continue;
      const s = Stage.toScreen(f.x, f.y + (f.q.m.h || 0.4) / 2, f.z);
      if (s && hypot(s[0] - x, s[1] - y) < s[2] * 0.42) return { c: f.c, r: f.r };
    }
    return ok ? h : null;
  }
  function project(c, r, up = 0) {
    if (!V) return null;
    const f = figAt(c, r),
      [x, z] = f ? [f.x, f.z] : Hex.pos(c, r),
      s = Stage.toScreen(x, (f ? f.y : top(x, z)) + up, z);
    return s && s[0] > -80 && s[1] > -80 && s[0] < W + 80 && s[1] < H + 80 ? [s[0], s[1]] : null;
  }
  /** Woher ein Geräusch kommt: links/rechts nach Bildlage, leiser mit der Entfernung. */
  function ear(c, r) {
    const [x, z] = Hex.pos(c, r),
      s = Stage.toScreen(x, 0, z);
    if (!s) return { pan: 0, gain: 0.2 };
    const u = (s[0] / W) * 2 - 1,
      v = (s[1] / H) * 2 - 1,
      off = max(0, hypot(u, v) - 1);
    return { pan: max(-0.85, min(0.85, u * 0.75)), gain: (1 / (1 + off * 1.6)) * lerp(1, 0.6, min(1, Stage.now.d / 45)) };
  }

  return {
    kind: "3d",
    /** Startet WebGL2; false, wenn der Browser es nicht kann. Danach await warm(). */
    init(cv) {
      const g = Save.get("gfx");
      if (!GL.init(cv, g, () => Render.resize(innerWidth, innerHeight, devicePixelRatio || 1))) return false;
      sheetL = Stage.sheet();
      sheetR = Stage.sheet();
      // Donner folgt dem Blitz: nah sofort und hart, fern später und dumpf
      Fx.onbolt = (x, z) => {
        const h = Hex.from(x, z),
          d = hypot(x - Stage.now.x, z - Stage.now.z),
          far = d > 14;
        if (V && (Game.S ? Game.mode != "demo" : Film.active)) wait(far ? 900 : 60 + d * 30).then(() => snd(far ? "thunder-far" : "thunder-near", h.c, h.r));
      };
      GL.onback = () => {
        if (V && View === Render) load(V, who, true);
        // Einheitenbilder der Oberfläche, die in der Zwischenzeit leer geblieben sind
        dispatchEvent(new Event("pictures"));
      };
      return true;
    },
    /** Baut die Karte von S schon einmal auf, in Häppchen: Vor dem ersten Bild soll das Menü jeden Druck sofort beantworten.
        Lädt inzwischen jemand eine andere Karte, bleibt es dabei. */
    async prep(S) {
      const it = Terrain.ahead(S);
      for (let end = false; !end; ) {
        await new Promise((r) => setTimeout(r));
        if (V) return;
        for (const t = performance.now(); !end && performance.now() - t < 12; ) end = it.next().done;
      }
    },
    /** Shader und Modelle vorbereiten; tick(Anteil 0..1). Der Treiber übersetzt länger, als die Modelle brauchen: soon läuft,
        sobald load() möglich ist, damit in der Wartezeit schon die Karte entsteht. */
    async warm(tick = () => {}, soon = () => {}) {
      const at = [0, 0],
        part = (i) => (k) => ((at[i] = k), tick((at[0] + at[1]) / 2)),
        shaders = GL.warm(part(0));
      await Army.warm(part(1));
      await GL.oven();
      Fx.init();
      Army.world.swell = swell;
      soon();
      await shaders;
      ready = true;
    },
    resize(w, h, dpr) {
      W = w;
      H = h;
      GL.size(w, h, GL.dots(GL.level, w, h, dpr));
      Stage.size(w, h);
    },
    load,
    sync: (v, p) => {
      if (v !== V && (v.W != V?.W || v.n != V?.n)) return load(v, p);
      sync(v, p);
    },
    frame,
    marks,
    beat,
    play,
    pick,
    project,
    icon: (...a) => (ready ? Army.icon(...a) : null), // vorher müsste das Menü auf die Shader warten
    ear,
    rect: () => (Stage.cam ? Stage.rect() : []),
    cam,
    /** Von der Oberfläche verdeckte Ränder in CSS-Punkten; ohne p nur lesen. */
    pad: (p) => ({ ...Object.assign(Stage.pad, p) }),
    /** Eine andere Darstellung übernimmt: Hier läuft nichts weiter, und niemand wartet mehr darauf. */
    leave: () => halt(),
    /** Harter Schnitt im Vorspann: Der geänderte Stand gilt sofort, und nichts aus dem Bild davor läuft weiter. */
    cut() {
      halt();
      Terrain.cut();
      Terrain.frame(0, { ...env, water: LEVEL[Rules.lvl(V)] }, null); // Figuren sollen gleich auf dem neuen Wasserstand stehen
      sync(V, who, true);
    },
    /** Licht und Wetter sofort nach dem Stand richten; V.hour (0…16) geht der Runde vor. */
    light: () => mood(0),
    /** Neue Phase: Der Spieler hat die Kamera noch nicht selbst angefasst. */
    phase: () => (Stage.free = false),
    volley,
    fall,
    get units() {
      return units;
    },
    /** Hat der Spieler die Kamera seit Beginn des Abspielens selbst bewegt? */
    get free() {
      return Stage.free;
    },
    /** Nähe der Kamera 0 (ganze Karte) … 1 (dicht dran), für die Umgebungsgeräusche. */
    get near() {
      return max(0, min(1, 1 - (Stage.now.d - 6) / 34));
    },
    get env() {
      return env;
    },
  };
})();
