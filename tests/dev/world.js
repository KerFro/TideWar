// Zeigt ganze Karten mit terrain.js. Siehe world.html.
(async () => {
  // Diese Seite liegt mit dem Repository im Netz; dort zählt die Adresse nicht, sonst liefe Code aus fremden Links
  const q = new URLSearchParams(/^(localhost|127\.0\.0\.1)?$/.test(location.hostname) ? location.search : ""),
    num = (k, d) => (q.has(k) ? +q.get(k) : d),
    pair = (k) => (q.has(k) ? q.get(k).split(",").map(Number) : null),
    cv = document.getElementById("c");
  if (!GL.init(cv, q.get("q") || "high")) return document.body.append("kein WebGL2");
  if (q.has("fx")) {
    await new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = "../../tidewar/js/fx.js";
      s.onload = ok;
      s.onerror = no;
      document.head.append(s);
    });
    Fx.init();
  }

  // ---------- Karte ----------
  const M = q.has("code")
    ? Gen.parse(q.get("code"))
    : q.has("gen")
      ? Gen.make({ type: q.get("gen"), size: q.get("size") || "large", seed: num("seed", 7), biome: q.get("biome") || undefined })
      : (Gen.list.find((x) => x.id == (q.get("map") || "k1")) || Gen.list[0]).make();
  const V = Sim.create(q.has("biome") ? { ...M, biome: q.get("biome") } : M);
  if (q.has("rd0")) V.G.forEach((t) => (t.rd = 0));
  window.V = V;

  // ---------- Licht, Pegel ----------
  let h = num("h", 2.5),
    tide = num("tide", 0),
    wx = q.get("wx") || "clear";
  /** Stellt auch den Spielstand auf diesen Pegel, damit Terrain.y dazu passt. */
  const turn = (v) => {
    tide = v;
    V.tide.f = { v, from: 0, till: 999 };
    Rules.touch(V);
  };
  turn(tide);
  const water = () => (q.has("water") ? num("water", 0) : tide * 0.22);
  const env = () => {
    const e = { ...GL.day(h, wx), map: Terrain.map, water: water(), grid: num("grid", 0.3), over: q.has("over") ? 1 : 0, tilt: num("tilt", 0) };
    if (typeof cam_ != "undefined") e.fogAt = Math.max(9, cam_.dist * 1.15);
    if (q.has("sel")) e.sel = [...Hex.pos(...pair("sel")), 1, 1];
    return e;
  };
  await GL.warm();
  const t0 = performance.now();
  Terrain.load(V);
  window.build_ = performance.now() - t0;
  if (q.has("over")) {
    // Reichweiten als Probe: zwei Ringe um das gewählte Feld, der äußere rot
    const [a, b] = pair("at") || [V.W >> 1, V.H >> 1],
      ring = (n) => V.G.flatMap((t, i) => (Hex.dist(t.c, t.r, a, b) <= n ? [i] : []));
    const inn = ring(3);
    GL.areas(V.W, V.H, [
      { hex: inn, fill: [0.35, 0.7, 1], a: 0.3, edge: 1 },
      { hex: ring(5).filter((i) => !inn.includes(i)), fill: [1, 0.25, 0.15], a: 0.3, edge: 1 },
    ]);
  }

  // ---------- Klötze auf den Standplätzen ----------
  let dummies = null;
  if (q.has("units") && Terrain.y) {
    const box = (c, w, hh, l) => GL.batch(GL.mesh(Shape.make().col(c).box(0, 0, 0, l, hh, w, { bev: 0.03 }).done()), { max: 900 });
    const L = box("#3e6f9c", 0.42, 0.26, 0.72),
      S = box("#9c4a3e", 0.34, 0.3, 0.9);
    V.G.forEach((t) => {
      const wet = Rules.at(V, t.c, t.r),
        ship = "~dO".includes(wet) || t.t == "P";
      const k = ship ? "S" : "T",
        [x, y, z] = Terrain.at(t.c, t.r, k);
      (ship ? S : L).put(GL.M4.pose(x, y, z, 0.5, 0, 0, 1), [1, 1, 1]);
    });
    dummies = [L, S];
  }

  // ---------- Kamera ----------
  const [bx0, bz0, bx1, bz1] = Terrain.box,
    at = pair("at"),
    c0 = at ? Hex.pos(at[0], at[1]) : [(bx0 + bx1) / 2, (bz0 + bz1) / 2 + 1],
    cam_ = {
      x: c0[0] + num("dx", 0),
      z: c0[1] + num("dz", 0),
      dist: num("dist", at ? 11 : Math.max((bx1 - bx0) * 0.98, (bz1 - bz0) * 1.45)),
      pitch: num("pitch", at ? 0.92 : 0.95),
      yaw: num("yaw", 0),
    };
  const view = () => {
    const { x, z, dist: d, pitch: p, yaw: w } = cam_,
      y = num("up", at ? 0.2 : 0);
    return GL.look([x + Math.sin(w) * Math.cos(p) * d, y + Math.sin(p) * d, z + Math.cos(w) * Math.cos(p) * d], [x, y, z], num("fov", 0.62), innerWidth / innerHeight, 0.3, 400);
  };
  let drag = 0;
  cv.oncontextmenu = (e) => e.preventDefault();
  cv.onpointerdown = (e) => (cv.setPointerCapture(e.pointerId), (drag = e.button + 1));
  cv.onpointerup = () => (drag = 0);
  cv.onpointermove = (e) => {
    if (drag == 1) {
      cam_.yaw -= e.movementX * 0.005;
      cam_.pitch = Math.min(1.5, Math.max(0.08, cam_.pitch + e.movementY * 0.005));
    } else if (drag) {
      const k = cam_.dist * 0.0012,
        [a, b] = [e.movementX * k, (e.movementY * k) / Math.sin(cam_.pitch)];
      cam_.x -= Math.cos(cam_.yaw) * a + Math.sin(cam_.yaw) * b;
      cam_.z -= -Math.sin(cam_.yaw) * a + Math.cos(cam_.yaw) * b;
    }
  };
  cv.onwheel = (e) => (cam_.dist *= Math.exp(e.deltaY * 0.001));
  onkeydown = (e) => {
    if ("123".includes(e.key)) turn(+e.key - 2);
    if (e.key == "n") h = (h + 0.5) % 16;
    if (e.key == "t") h = (h + 15.5) % 16;
  };

  // ---------- Bilder ----------
  function one(dt, cam, e) {
    if (q.has("fx")) Fx.frame(dt, cam, e);
    Terrain.frame(dt, e, cam);
    e.water = Terrain.level;
    GL.frame({
      cam,
      env: e,
      dt,
      box: Terrain.box,
      top: 2.2,
      bot: -2.4,
      far: num("far", 90),
      clear: Terrain.dark,
      cast: () => (Terrain.cast(), dummies && dummies.forEach((d) => d.draw())),
      solid: () => (Terrain.solid(), dummies && dummies.forEach((d) => d.draw())),
      water: () => Terrain.water(),
      blend: () => q.has("fx") && Fx.blend(),
    });
  }
  GL.size(innerWidth, innerHeight, devicePixelRatio);
  if (q.has("from")) {
    // Wechsel des Pegels: erst am alten Stand einschwingen, dann t Sekunden in festen Schritten laufen lassen
    const e = env();
    Terrain.frame(0.02, { ...e, water: num("from", 0) * 0.22 }, view());
    for (let t = 0; t < num("t", 2); t += 1 / 30) {
      Terrain.frame(1 / 30, env(), view());
      GL.tick && GL.tick(1 / 30);
    }
  } else Terrain.frame(0.02, env(), view());
  if (q.has("lose")) {
    const x = GL.gl.getExtension("WEBGL_lose_context");
    x.loseContext();
    await new Promise((r) => setTimeout(r, 200));
    x.restoreContext();
    await new Promise((r) => setTimeout(r, 300));
    await GL.warm();
  }
  let last = performance.now();
  const draw = (t) => {
    const dt = q.has("dt") ? num("dt", 0) : Math.min(0.05, Math.max(0, (t - last) / 1000));
    last = t;
    GL.size(innerWidth, innerHeight, devicePixelRatio);
    one(q.has("from") && !q.has("run") ? 0 : dt, view(), env());
    window.frames_ = (window.frames_ || 0) + 1;
    if (q.has("bench") && window.frames_ == 12) bench();
    requestAnimationFrame(draw);
  };
  // Bildzeit: viele Bilder am Stück, am Ende auf die Grafikkarte warten
  function bench() {
    const n = num("bench", 60),
      gl = GL.gl,
      px = new Uint8Array(4),
      wait = () => (gl.finish(), gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px));
    wait();
    const a = performance.now();
    for (let i = 0; i < n; i++) one(1 / 60, view(), env());
    const b = performance.now();
    wait();
    const c = performance.now();
    window.bench_ = { ms: +((c - a) / n).toFixed(2), cpu: +((b - a) / n).toFixed(2), build: +window.build_.toFixed(0), q: GL.level, w: GL.w, h: GL.h, card: GL.card, ...Terrain.stats };
    console.log(JSON.stringify(window.bench_));
  }
  requestAnimationFrame(draw);
})().catch((x) => {
  console.error(x.stack || String(x));
});
