// Testseite der klassischen Darstellung, Schalter siehe classic.html. Lab zeigt Lagen aus situ.js (auch für tests/classic.test.mjs).
window.frames_ = 0;
window.View = Classic;
if (typeof Sfx == "undefined") window.Sfx = { at() {}, play() {}, gun: () => "x", motor: () => "x", boom: () => "x", amb() {} };

const Lab = (() => {
  // Diese Seite liegt mit dem Repository im Netz; dort zählt die Adresse nicht, sonst liefe Code aus fremden Links
  const q = new URLSearchParams(/^(localhost|127\.0\.0\.1)?$/.test(location.hostname) ? location.search : ""),
    num = (k, d) => (q.has(k) ? +q.get(k) : d),
    $ = (id) => document.getElementById(id);
  let halt = false,
    own = false, // run() zeichnet selbst, die Bildschleife ruht
    mk = true,
    last = 0,
    played = 0,
    pulse = 0; // zählt alles, was die Partie meldet; daran ist Fortschritt zu erkennen

  const { air, chart, land, army, events } = Situ;
  const size = () => {
    Classic.resize(innerWidth, innerHeight, devicePixelRatio);
    Tags.size(innerWidth, innerHeight, devicePixelRatio);
  };
  /** Zeigt einen Stand als laufende Partie: Seite me plant, ohne Gegner. mode "hot": der Tisch zweier Spieler, der niemandem gehört. */
  function show(S, me = 1, mode = "net") {
    const wait = () => new Promise(() => {}); // Die Gegenseite schließt nie ab
    Game.start({ mode, S, me, lvl: 1, name: "Lab", link: { swap: wait, both: wait } });
  }
  /** Ein Bild von Hand: dt Spielzeit, rt echte Zeit für die Kamera, ft Spielzeit seit dem letzten gezeichneten Bild. */
  function step(dt, rt = dt, ft = dt) {
    Tween.step(dt);
    if (mk && Game.S) Classic.marks(Game.marks());
    mk = false;
    Classic.frame(ft, rt);
    window.frames_++;
  }
  const loop = (now) => {
    requestAnimationFrame(loop);
    const rt = Math.min(0.05, Math.max(0, now - last) / 1000);
    last = now;
    if (own) return;
    if (Game.phase == "play") played += rt;
    if (q.has("t") && played > num("t", 0)) halt = window.halt_ = true;
    step(halt ? 0 : rt * Game.rate * (Game.rush ? 30 : 1), rt);
  };
  const turn = () => new Promise((r) => ((bus.port1.onmessage = r), bus.port2.postMessage(0))),
    bus = new MessageChannel();
  /**
   * Macht Bilder von Hand, dt Spielzeit je Schritt, bis done() gilt; steps = feste Zahl von Schritten. Gezeichnet wird
   * nur jeder every-te. Hängt es, kommt false: idle Sekunden Spielzeit ohne jede Meldung der Partie. Die Wanduhr allein
   * zählt nicht, denn ein ausgelasteter Rechner ist nur langsam (5 s braucht es mindestens, für Überblendungen in echter Zeit).
   */
  async function run(done, { dt = 0.1, every = 1, steps = 0, idle = 40 } = {}) {
    let t = 0,
      mark = pulse,
      t0 = performance.now();
    own = true;
    try {
      for (let i = 1; steps ? i <= steps : !done(); i++) {
        if (pulse != mark) (mark = pulse), (t = 0), (t0 = performance.now());
        if (!steps && t > idle && performance.now() - t0 > 5000) return false;
        if (i % every) Tween.step(dt);
        else step(dt, Math.min(0.1, dt * every), dt * every);
        t += dt;
        await turn();
      }
    } finally {
      own = false;
    }
    return true;
  }
  /** Zeichnet, bis der Boden in Ruhe ist. */
  const settle = () => run(() => !Classic.stat.busy && !Classic.stat.tide, { dt: 0.05 });
  /** Wartet mit der laufenden Bildschleife, bis der Boden fertig gezeichnet ist. */
  const rest = async () => {
    for (let i = 0; i < 400; i++) {
      await new Promise(requestAnimationFrame);
      if (i > 2 && !Classic.stat.busy && !Classic.stat.tide) return;
    }
  };

  function boot() {
    for (const k of ["cb", "calm", "grid"]) if (q.has(k)) Save.prof.set[k] = q.get(k) != "0";
    Save.prof.set.scenes = q.get("scenes") || "off";
    if (!Classic.init($("c"))) throw new Error("keine 2D-Leinwand");
    Tags.init($("tags"));
    size();
    addEventListener("resize", size);
    Game.rate = num("rate", 1);
    Game.on("start", () => Classic.load(Game.V, Game.viewer));
    Game.on("phase shown", () => {
      Classic.sync(Game.phase == "plan" ? Game.S : Game.V, Game.viewer);
      mk = true;
    });
    Game.on("sel hover orders", () => (mk = true));
    Game.on("beat", (l, i, n, O) => ((window.beat_ = (window.beat_ || 0) + 1), Classic.beat(l, Game.V, O)));
    Game.on("ev", (e, o) => {
      window.ev_ = (window.ev_ || 0) + 1;
      return Classic.play(e, Game.V, o);
    });
    Game.on("round", () => (window.round_ = (window.round_ || 0) + 1));
    Game.on("over", () => (window.over_ = true));
    Game.on("start phase beat ev shown round over", () => void pulse++);
    Game.on("crash", (e) => console.error(e));
    const o = { lvl: q.has("lvl") ? num("lvl", 0) : null, day: q.has("day") ? num("day", 0) : null, wx: q.get("wx") },
      sheet = q.get("sheet");
    if (q.has("blank")) {
      // nur bereitstellen, die Prüfung baut ihre Lagen selbst
    } else if (sheet == "icons") icons();
    else if (sheet == "units") show(army(q.get("biome") || "temperate", o));
    else if (sheet == "land") show(land(q.get("biome") || "temperate", o));
    else {
      const M = q.has("code") ? Gen.make(Gen.parse(q.get("code"))) : Gen.list.find((x) => x.id == (q.get("map") || "k1")).make(),
        S = Sim.create(M, { co: (q.get("co") || "holt,stahl").split(","), fog: num("fog", 0), seed: num("seed", 7), cp: [6, 6], ...JSON.parse(q.get("opt") || "{}") });
      for (let i = 0; i < num("rounds", 0) && !S.over; i++) Sim.step(S, { 1: AI.plan(S, 1, 2), 2: AI.plan(S, 2, 2) });
      air(S, o);
      Game.start({ mode: q.has("demo") ? "demo" : "ai", S, me: num("me", 1), lvl: 2, name: "Test" });
    }
    if (q.has("all")) Classic.cam.all(0);
    if (q.has("at") || q.has("k")) {
      const [c, r] = (q.get("at") || "8,6").split(",").map(Number),
        s = Classic.cam.state(),
        [x, z] = q.has("at") ? Hex.pos(c, r) : [s.x, s.z];
      Classic.cam.restore({ x, z, k: num("k", s.k) }, 0);
    }
    if (q.has("js")) new Function(q.get("js"))();
    if (q.has("play")) {
      Game.advise(1);
      setTimeout(() => Game.end(), 60);
    }
    pointer();
    requestAnimationFrame(loop);
  }
  /** Maus zum Ausprobieren: ziehen, Rad, klicken. */
  function pointer() {
    const c = $("c");
    let d = null,
      far = 0;
    c.onpointerdown = (e) => ((d = [e.clientX, e.clientY]), (far = 0));
    c.onpointermove = (e) => {
      if (!d) {
        const h = Classic.pick(e.clientX, e.clientY);
        return h && Game.phase == "plan" && Game.hover(h.c, h.r);
      }
      far += Math.abs(e.clientX - d[0]) + Math.abs(e.clientY - d[1]);
      Classic.cam.pan(e.clientX - d[0], e.clientY - d[1]);
      d = [e.clientX, e.clientY];
    };
    c.onpointerup = (e) => {
      const h = far < 6 && Classic.pick(e.clientX, e.clientY);
      d = null;
      if (h && Game.phase == "plan") Game.click(h.c, h.r);
    };
    c.onwheel = (e) => Classic.cam.zoom(Math.exp(-e.deltaY * 0.0014), e.clientX, e.clientY);
  }
  /** Alle Bilder für die Oberfläche nebeneinander. */
  function icons() {
    const o = document.createElement("div");
    o.id = "out";
    for (const n of [96, 48, 28])
      for (const p of [1, 2, 0]) {
        const l = document.createElement("div");
        for (const k of Object.keys(UN)) {
          const s = Classic.icon(k, p, n),
            c = document.createElement("canvas");
          c.width = c.height = n;
          c.getContext("2d").drawImage(s, 0, 0);
          l.append(c);
        }
        o.append(l);
      }
    document.body.append(o);
  }
  return { q, air, chart, land, army, events, show, step, run, settle, rest, size, boot, icons, set halt(x) { halt = x; }, get halt() { return halt; } };
})();
window.Lab = Lab;
Lab.boot();
