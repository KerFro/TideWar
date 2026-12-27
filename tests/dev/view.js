// Zeigt Modelle auf einer schlichten Bodenplatte im Licht des Spiels. Siehe view.html.
(async () => {
  // Diese Seite liegt mit dem Repository im Netz; dort zählt die Adresse nicht, sonst liefe Code aus fremden Links
  const q = new URLSearchParams(/^(localhost|127\.0\.0\.1)?$/.test(location.hostname) ? location.search : ""),
    num = (k, d) => (q.has(k) ? +q.get(k) : d),
    load = (f) =>
      new Promise((ok, no) => {
        const s = document.createElement("script");
        s.src = "../../tidewar/js/" + f + ".js";
        s.onload = ok;
        s.onerror = () => no(new Error(f + ".js fehlt"));
        document.head.append(s);
      });
  for (const f of (q.get("src") || "").split(",").filter(Boolean)) await load(f);
  const cv = document.getElementById("c");
  if (!GL.init(cv, q.get("q") || "high")) return document.body.append("kein WebGL2");
  const { M4 } = GL,
    TEAM = [[0.42, 0.42, 0.4], [0.055, 0.25, 0.62], [0.62, 0.075, 0.045]],
    get = q.get("get") ? new Function("k", "return " + q.get("get")) : (k) => (k == "demo" ? demo() : Models.unit(k)),
    list = (q.get("list") || "demo").split(","),
    cols = num("cols", Math.ceil(Math.sqrt(list.length * 1.6))),
    gap = num("gap", 2.2),
    ground = Shape.make()
      .col(q.get("ground") || "#6f7f58")
      .box(0, -0.2, 0, cols * gap + 3, 0.2, Math.ceil(list.length / cols) * gap + 3)
      .done({ ao: 0 }),
    G = GL.batch(GL.mesh(ground));
  G.put(M4.id());
  function demo() {
    const s = Shape.make();
    s.team(0.6).box(0, 0.12, 0, 1, 0.22, 0.56, { bev: 0.04, top: [0.8, 0.86] });
    s.team(0.75).box(-0.05, 0.34, 0, 0.44, 0.16, 0.36, { bev: 0.04, top: [0.8, 0.8] });
    s.col("#6b7074", "metal").cyl(0.12, 0.42, 0, 0.035, 0.6, 10, { ax: "x" });
    s.mir(() => {
      s.col("#26282a", "dark").box(0, 0, 0.3, 1.06, 0.2, 0.16, { bev: 0.05 });
      s.rep(6, (i) => s.col("#4a4c4e", "metal").cyl(-0.42 + i * 0.168, 0.1, 0.36, 0.075, 0.03, 12, { ax: "z", bev: 0.012 }));
    });
    s.col("#ffd9a0", "lamp").ball(0.46, 0.25, 0.18, 0.03, 8);
    // Baum, Haus und Boot als Werkstoffprobe
    s.at([-0.75, 0, 0.75], () => {
      s.col("#5b4330").cyl(0, 0, 0, 0.05, 0.4, 7, { r2: 0.03 });
      s.jitter(0.12).col("#4f7a35", "leaf").ball(0, 0.62, 0, 0.3, 9, { rough: 0.25 }).ball(0.14, 0.45, 0.12, 0.2, 8, { rough: 0.25 }).jitter(0);
    });
    s.at([0.55, 0, 0.8], () => {
      s.col("#cfc6b2").box(0, 0, 0, 0.44, 0.26, 0.34);
      s.col("#a04a34").side([[-0.26, 0.26], [0.26, 0.26], [0, 0.44]], -0.2, 0.2);
      s.col("#ffcf80", "lamp").box(0.221, 0.08, 0, 0.01, 0.1, 0.1);
      s.col("#8fb4c4", "glass").box(-0.221, 0.08, 0, 0.01, 0.1, 0.1);
    });
    s.at([0.1, 0.12, -0.85], () => {
      s.team(0.55).hull([[0.75, 0.02, 0.01, -0.05, 0.24], [0.45, 0.12, 0.07, -0.1, 0.2], [0, 0.16, 0.14, -0.1, 0.15], [-0.65, 0.13, 0.12, -0.08, 0.15]], { paint: "#7a2f28", stripe: 0.02 });
      s.col("#b9bdb8").box(-0.1, 0.15, 0, 0.4, 0.14, 0.18, { bev: 0.02, top: [0.8, 0.9] });
      s.col("#777c80", "metal").cyl(-0.15, 0.29, 0, 0.012, 0.35, 6);
    });
    s.team(0.6).at([-0.9, 0.0, -0.6], () => s.col("#999", "metal").cyl(0, 0, 0, 0.012, 0.9, 6));
    s.team(0.7).col([190, 0, 0], "flag").plate([[-0.9, 0.85, -0.6], [-0.45, 0.85, -0.6], [-0.45, 0.6, -0.6], [-0.9, 0.6, -0.6]], [0, 0, 1], 1);
    return { parts: [{ mesh: s.done() }] };
  }
  // Teile samt Elternteilen zusammensetzen
  const items = list.map((k, i) => {
    const m = get(k),
      x = ((i % cols) - (cols - 1) / 2) * gap,
      z = (Math.floor(i / cols) - (Math.ceil(list.length / cols) - 1) / 2) * gap,
      el = document.createElement("b");
    el.textContent = k;
    if (!q.has("clean")) document.body.append(el);
    const it = { k, m, x, z, el, b: m.parts.map((p) => GL.batch(GL.mesh(p.mesh), { two: p.two })) };
    // Mit army.js (src=models,army) steht die Einheit in ihrer echten Haltung da
    if (typeof Army != "undefined" && typeof UN != "undefined" && UN[k] && !q.has("get")) {
      it.f = Army.figure(k, num("p", 1), x, z, num("dir", 0), { w: { h: () => 0, level: -9, swell: null }, t: 0, ph: i * 1.7 + 0.4, aim: num("aim", 0), aimTo: num("aim", 0), hurt: num("hurt", 0), rec: num("rec", 0), go: num("go", 0), fast: num("fast", 0) });
      if (q.has("js")) new Function("f", q.get("js"))(it.f);
    }
    return it;
  });
  window.items = items;
  let t0 = performance.now(),
    yaw = num("yaw", 0.6);
  const env0 = GL.day(num("h", 2.5), q.get("wx") || "clear");
  await GL.warm();
  function draw(t) {
    const dt = Math.min(0.05, (t - t0) / 1000);
    t0 = t;
    yaw += num("spin", 0) * dt;
    GL.size(innerWidth, innerHeight, devicePixelRatio);
    const d = num("dist", Math.max(3, cols * gap * 0.95)),
      p = num("pitch", 0.62),
      at = [num("x", 0), num("y", 0.3), num("z", 0)],
      cam = GL.look(
        [at[0] + Math.sin(yaw) * Math.cos(p) * d, at[1] + Math.sin(p) * d, at[2] + Math.cos(yaw) * Math.cos(p) * d],
        at,
        num("fov", 0.6),
      );
    if (typeof Army != "undefined") Army.clear();
    for (const it of items) {
      if (it.f) {
        it.b.forEach((b) => b.clear());
        if (num("live", 0)) Army.step(it.f, dt * num("live", 0));
        it.f.go += num("run", 0) * dt;
        Army.put(it.f, it.b);
        const s = GL.project(cam, it.x, 0, it.z + gap * 0.42);
        it.el.style.left = s[0] * 100 + "%";
        it.el.style.top = s[1] * 100 + "%";
        continue;
      }
      const root = M4.pose(it.x, it.m.alt && !q.has("flat") ? it.m.alt : 0, it.z, num("dir", 0), 0, 0, 1),
        W = [];
      it.m.parts.forEach((p, i) => {
        let L = M4.move(...(p.at && !p.at[0].length ? p.at : [0, 0, 0]));
        if (p.mv == "spin") L = M4.mul(L, M4.axis(p.ax || [0, 1, 0], GL.time * (p.sp || 6)));
        if (p.mv == "aim") L = M4.mul(L, M4.axis([0, 1, 0], -num("aim", 0)));
        W[i] = M4.mul(p.par == null || p.par < 0 ? root : W[p.par], L);
        it.b[i].clear();
        // mehrere Orte = mehrere Exemplare; Trupps stehen verteilt
        for (const c of p.at && p.at[0].length ? p.at : [[0, 0, 0]])
          for (const f of it.m.squad || [[0, 0]]) {
            let Q = p.at && p.at[0].length ? M4.mul(W[i], M4.move(...c)) : W[i];
            if (f[0] || f[1]) Q = M4.mul(M4.move(f[0], 0, f[1]), Q);
            it.b[i].put(Q, TEAM[num("p", 1)], { hurt: num("hurt", 0), ph: it.x, alpha: num("alpha", 1) });
          }
      });
      const s = GL.project(cam, it.x, 0, it.z + gap * 0.42);
      it.el.style.left = s[0] * 100 + "%";
      it.el.style.top = s[1] * 100 + "%";
    }
    const all = () => items.forEach((it) => it.b.forEach((b) => b.draw()));
    GL.frame({
      cam,
      env: { ...env0, map: [1, 1, 2, 2], grid: 0, vig: 0.25 },
      dt,
      top: 2,
      cast: () => (G.draw(), all()),
      solid: () => (G.draw(), all()),
    });
    window.frames_ = (window.frames_ || 0) + 1;
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
})().catch((x) => {
  console.error(x.stack || String(x));
});
