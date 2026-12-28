// Lädt die Dateien des Spiels, ersetzt Fehlendes durch Platzhalter und zeigt eine Partie. Siehe play3d.html.
window.frames_ = 0;
(async () => {
  // Diese Seite liegt mit dem Repository im Netz; dort zählt die Adresse nicht, sonst liefe Code aus fremden Links
  const q = new URLSearchParams(/^(localhost|127\.0\.0\.1)?$/.test(location.hostname) ? location.search : ""),
    num = (k, d) => (q.has(k) ? +q.get(k) : d),
    pair = (k) => (q.has(k) ? q.get(k).split(",").map(Number) : null),
    load = (f) =>
      new Promise((ok) => {
        const s = document.createElement("script");
        s.src = "../../tidewar/js/" + f + ".js";
        s.onload = () => ok(true);
        s.onerror = () => ok(false);
        document.head.append(s);
      });
  const miss = [];
  for (const f of "data hex rules map mapgen sim plan ai campaign duo save glsl sky skin gl mats post shape models nature props ground sea flora meadow table terrain fx tween tags army stage view3d cinema film mini audio score sfx play art seat".split(" "))
    if (!(await load(f))) miss.push(f);
  await load("../../tests/dev/situ");
  if (miss.length) console.log("ohne: " + miss.join(" "));
  // Platzhalter für Teile, die noch entstehen
  const need = (o, n, f) => {
    if (typeof o[n] == "undefined") {
      o[n] = f;
      miss.push(n);
    }
  };
  if (typeof Sfx == "undefined") window.Sfx = { at() {}, play() {}, gun: () => "", motor: () => "", boom: () => "", amb() {} };
  need(Terrain, "sync", () => {});
  need(Terrain, "y", (c, r) => Math.max(Terrain.h(...Hex.pos(c, r)), Terrain.level));
  need(Fx, "shot", (k, a, b, o) => Tween.wait(o.ms || 300).then(() => Fx.burst("hit", b)));
  need(Fx, "emit", () => {});
  need(Fx, "weather", () => {});

  const soft = (o, n, f) => {
    const g = o[n];
    o[n] = (...a) => {
      try {
        return g(...a);
      } catch (e) {
        miss.push(a[0]);
        return f(...a);
      }
    };
  };
  const block = (l, h, w) => ({ parts: [{ mesh: Shape.make().team(0.7).box(0, 0, 0, l, h, w, { bev: 0.05 }).done() }], len: l, h, alt: 0, muzzle: [[l / 2, h, 0]] });
  soft(Models, "unit", (k) => ({ ...block(UN[k] && UN[k].big ? 2.6 : 0.8, 0.35, 0.4), alt: UN[k] && UN[k].fly ? 1.5 : 0 }));
  soft(Props, "get", () => block(0.4, 0.3, 0.4));
  window.miss_ = miss;

  window.View = Render;
  if (q.has("cb")) Save.prof.set.cb = true;
  Save.prof.set.scenes = q.get("scenes") || "off";
  if (!Render.init(document.getElementById("c"))) return document.body.append("kein WebGL2");
  if (q.has("gfx")) GL.setLevel(q.get("gfx"));
  Tags.init(document.getElementById("tags"));
  await Render.warm();
  const size = () => {
    Render.resize(innerWidth, innerHeight, devicePixelRatio);
    Tags.size(innerWidth, innerHeight, devicePixelRatio);
  };
  size();
  addEventListener("resize", size);
  Fx.seed && Fx.seed(5);

  const M = q.has("code") ? Gen.make(Gen.parse(q.get("code"))) : Gen.list.find((x) => x.id == (q.get("map") || "k1")).make(),
    S = Sim.create(M, { co: (q.get("co") || "holt,stahl").split(","), fog: num("fog", 0), seed: num("seed", 7), cp: [6, 6], ...JSON.parse(q.get("opt") || "{}") });
  for (let i = 0; i < num("rounds", 0) && !S.over; i++) Sim.step(S, { 1: AI.plan(S, 1, 2), 2: AI.plan(S, 2, 2) });
  let halt = false,
    mk = true;
  Game.rate = num("rate", 1);
  Game.on("start", () => View.load(Game.V, Game.viewer));
  Game.on("phase shown", () => (View.sync(Game.phase == "plan" ? Game.S : Game.V, Game.viewer), (mk = true)));
  Game.on("sel hover orders", () => (mk = true));
  const only = q.has("only") ? q.get("only").split(",") : null;
  Game.on("beat", (l, i, n, O) => (only && !l.some((e) => only.includes(e.e)) ? null : View.beat(l, Game.V, O)));
  Game.on("ev", (e, o) => {
    if (q.has("log")) console.log(JSON.stringify(e).slice(0, 180));
    return only && !only.includes(e.e) ? null : View.play(e, Game.V, o);
  });
  Game.start({ mode: q.get("mode") || "ai", S, me: num("me", 1), lvl: 2, name: "Test" });
  const cam = () => {
    const a = pair("at");
    if (q.has("all")) View.cam.all(0);
    else if (a) Stage.go(...Hex.pos(a[0], a[1]), { ms: 0, d: num("d", 14), yaw: (num("yaw", 0) * Math.PI) / 180, tilt: num("tilt", 0) });
    else if (q.has("d") || q.has("yaw") || q.has("tilt")) Stage.go(null, null, { ms: 0, d: num("d", 21), yaw: (num("yaw", 0) * Math.PI) / 180, tilt: num("tilt", 0) });
  };
  cam();
  if (q.has("title")) Cinema.title(true);
  if (q.has("js")) await new Function("return (async () => {" + q.get("js") + "})()")();
  let t = 0,
    last = performance.now();
  if (q.has("play")) {
    Game.on("beat", () => {
      window.beat_ = (window.beat_ || 0) + 1;
    });
    AI.plan && Game.advise(1);
    setTimeout(() => Game.end(), 60);
  }
  Game.on("round", () => (window.round_ = (window.round_ || 0) + 1));
  const draw = (now) => {
    requestAnimationFrame(draw);
    const rt = Math.min(0.05, Math.max(0, now - last) / 1000);
    last = now;
    if (Game.phase == "play") t += rt;
    if (q.has("t") && t > num("t", 0)) halt = true;
    tick(halt ? 0 : rt * Game.rate * (Game.rush ? 30 : 1) * Cinema.rate, halt ? 0 : rt);
    window.halt_ = halt;
  };
  /** Ein Bild: dt Spielzeit, rt echte Zeit. Tests rufen es bei hand=1 selbst auf und sind so vom Takt unabhängig. */
  const tick = (dt, rt = dt) => {
    Tween.step(dt);
    if (mk) View.marks(Game.marks());
    mk = false;
    Cinema.frame(dt, rt);
    View.frame(dt, rt);
    Cinema.after();
    window.frames_++;
  };
  window.tick_ = tick;
  if (!q.has("hand")) requestAnimationFrame(draw);
})().catch((x) => console.error(x.stack || String(x)));
