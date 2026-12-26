// Betrachter für Effekte: kleine Küste (Westen Land, Osten Wasser) mit eigener Höhenkarte. Schalter in fx.html.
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
  const cv = document.getElementById("c"),
    sheet = document.getElementById("s"),
    X = sheet.getContext("2d"),
    { M4 } = GL;

  // ---------- Küste ----------
  const W = 16,
    H = 11,
    MX = Hex.X * (W + 0.5),
    MZ = 1.5 * (H - 1) + 2,
    ss = (a, b, x) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    },
    height = (x, z) => {
      const d = x - 13.4 - 0.5 * Math.sin(z * 0.62) - 0.25 * Math.sin(z * 1.4 + 1),
        roll = 0.05 * Math.sin(x * 1.1 + z * 0.4) * Math.sin(z * 0.9) + 0.03 * Math.sin(x * 2.3) * Math.sin(z * 2.1),
        hill = 1.3 * Math.exp(-((x - 4.5) ** 2 + (z - 3.2) ** 2) / 2.2);
      let y = 0.42 + roll + hill;
      y += (0.1 - y) * ss(-1.8, -0.2, d);
      y += (-0.42 - y) * ss(-0.2, 1.6, d);
      return y + (-1.2 - y) * ss(3, 5.5, d);
    },
    AT = { land: [9, 7.5], sea: [19.6, 7.5], shore: [13.2, 7.5], hill: [4.5, 3.2], air: [9, 7.5] };
  // Nur ein Stellvertreter, damit Fx Bodenhöhe und Wasserstand kennt
  window.Terrain = { h: height, level: num("water", 0) };

  if (q.has("nofloat")) {
    const f = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (n) {
      return /color_buffer/.test(n) ? null : f.call(this, n);
    };
  }
  if (!GL.init(cv, q.get("q") || "high")) return document.body.append("kein WebGL2");
  const gl = GL.gl,
    pLand = GL.prog(
      "boden",
      `layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aN; out vec3 vP, vN;
      void main() { vP = aP; vN = aN; gl_Position = VP * vec4(aP, 1.); }`,
      `in vec3 vP, vN; out vec4 o;
      void main() {
        if (GLCAST > 0) { o = vec4(1.); return; }
        vec4 a = nz(vP.xz * .05), b = nz(vP.xz * .31), d = nz(vP.xz * 1.9), e = nz(vP.xz * .9 + .3);
        vec3 gr = mix(vec3(.36, .40, .22), vec3(.47, .48, .28), a.r) * (.9 + .2 * b.g) * (.86 + .28 * d.g);
        gr = mix(gr, vec3(.50, .43, .31) * (.88 + .24 * d.g), smoothstep(.55, .85, a.r * .4 + e.g * .6) * .7);
        vec3 sa = vec3(.72, .63, .47) * (.92 + .16 * d.g), ro = vec3(.42, .39, .35) * (.7 + .5 * b.g);
        vec3 c = mix(sa, gr, smoothstep(.14, .3, vP.y + (b.g - .5) * .1));
        vec3 n = normalize(vN);
        c = mix(c, ro, smoothstep(.86, .7, n.y));
        n = normalize(n + vec3(e.g - .5, 0., d.g - .5) * .22);
        c = pow(c, vec3(2.2)) * mix(1., .55, max(gndC.w, smoothstep(.06, -.02, vP.y - skyC.w)));
        c = mix(c, vec3(.8, .85, .9), wea.x * smoothstep(.3, .6, b.g + .3));
        c = lit(c, n, vP, mix(.92, .5, gndC.w), 0., 1.);
        o = vec4(haze(fow(hexes(c, vP.xz), vP.xz), vP), 1.);
      }`,
      { GLCAST: 0 },
    ),
    pLandCast = GL.prog(
      "boden-schatten",
      `layout(location = 0) in vec3 aP; void main() { gl_Position = VP * vec4(aP, 1.); }`,
      `out vec4 o; void main() { o = vec4(1.); }`,
    ),
    pSea = GL.prog(
      "wasser",
      `layout(location = 0) in vec3 aP; out vec3 vP; void main() { vP = vec3(aP.x, skyC.w, aP.z); gl_Position = VP * vec4(vP, 1.); }`,
      `in vec3 vP; out vec4 o;
      void main() {
        float d = vP.y - ground(vP.xz);
        if (d <= 0.) discard;
        vec2 a = texture(tWave, vP.xz * .13 + eye.w * vec2(.012, .005)).rg, b = texture(tWave, vP.zx * .31 - eye.w * vec2(.015, .011)).rg;
        vec3 n = normalize(vec3((a.x + b.x - 1.) * .32, 1., (a.y + b.y - 1.) * .32)), v = normalize(eye.xyz - vP);
        vec3 deep = pow(vec3(.07, .24, .32), vec3(2.2)), sh = pow(vec3(.20, .50, .50), vec3(2.2));
        vec3 c = lit(mix(sh, deep, smoothstep(.1, 1., d)), n, vP, .16, 0., 1.);
        float f = smoothstep(.10, .0, d + (nz(vP.xz * .8 + eye.w * .02).g - .5) * .12);
        c = mix(c, vec3(.75) * (skyC.rgb + sunC.rgb * .4), f * .7);
        o = vec4(haze(fow(hexes(c, vP.xz), vP.xz), vP), 1.);
        float al = clamp(.35 + d * 1.6, 0., .94);
        o = vec4(o.rgb * al, al);
      }`,
    ),
    NX = 200,
    NZ = 128;
  let vao, vaoSea, nIdx;
  GL.keep(() => {
    const px = (i) => -Hex.X + (i / NX) * (MX + 2 * Hex.X),
      pz = (j) => -1.5 + (j / NZ) * (MZ + 3),
      v = new Float32Array((NX + 1) * (NZ + 1) * 6),
      ix = new Uint32Array(NX * NZ * 6);
    let k = 0;
    for (let j = 0; j <= NZ; j++)
      for (let i = 0; i <= NX; i++) {
        const x = px(i),
          z = pz(j),
          e = 0.05,
          n = GL.V3.norm([height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)]);
        v.set([x, height(x, z), z, ...n], k);
        k += 6;
      }
    k = 0;
    for (let j = 0; j < NZ; j++)
      for (let i = 0; i < NX; i++) {
        const a = j * (NX + 1) + i;
        ix.set([a, a + NX + 1, a + 1, a + 1, a + NX + 1, a + NX + 2], k);
        k += 6;
      }
    nIdx = k;
    const buf = (vx, idx, st) => {
      const o = gl.createVertexArray();
      gl.bindVertexArray(o);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, vx, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      for (let i = 0; i < st / 3; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 3, gl.FLOAT, false, st * 4, i * 12);
      }
      gl.bindVertexArray(null);
      return o;
    };
    vao = buf(v, ix, 6);
    const [x0, x1, z0, z1] = [px(0), px(NX), pz(0), pz(NZ)];
    vaoSea = buf(new Float32Array([x0, 0, z0, x0, 0, z1, x1, 0, z0, x1, 0, z1]), new Uint32Array([0, 1, 2, 2, 1, 3]), 3);
    // Höhenkarte auf Platz 6
    const w = 256,
      h = 176,
      d = new Float32Array(w * h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++)
        d[j * w + i] = height(-Hex.X + ((i + 0.5) / w) * (MX + 2 * Hex.X), -1.5 + ((j + 0.5) / h) * (MZ + 3));
    GL.bind(6, GL.tex({ w, h, fmt: "r16f", data: d }));
  });
  const drawLand = (cast) => {
      gl.bindVertexArray(vao);
      (cast ? pLandCast : pLand).use();
      gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_INT, 0);
    },
    drawSea = () => {
      gl.bindVertexArray(vaoSea);
      pSea.use();
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_INT, 0);
    };

  // ---------- Panzer und Schiff als Maßstab ----------
  const items = [];
  if (q.has("unit") || q.has("mod")) {
    const tank = Shape.make(),
      ship = Shape.make();
    tank.team(0.6).box(0, 0.12, 0, 1, 0.22, 0.56, { bev: 0.04, top: [0.8, 0.86] });
    tank.team(0.75).box(-0.05, 0.34, 0, 0.44, 0.16, 0.36, { bev: 0.04, top: [0.8, 0.8] });
    tank.col("#6b7074", "metal").cyl(0.12, 0.42, 0, 0.035, 0.6, 10, { ax: "x" });
    tank.mir(() => tank.col("#26282a", "dark").box(0, 0, 0.3, 1.06, 0.2, 0.16, { bev: 0.05 }));
    ship.team(0.55).hull([[0.95, 0.02, 0.01, -0.05, 0.3], [0.55, 0.15, 0.09, -0.1, 0.24], [0, 0.2, 0.18, -0.1, 0.18], [-0.85, 0.16, 0.15, -0.08, 0.18]], { paint: "#7a2f28", stripe: 0.02 });
    ship.col("#b9bdb8").box(-0.1, 0.18, 0, 0.5, 0.2, 0.22, { bev: 0.02, top: [0.8, 0.9] });
    ship.col("#777c80", "metal").cyl(-0.15, 0.38, 0, 0.012, 0.4, 6);
    const put = (parts, x, y, z, yaw, p) => {
      const root = M4.pose(x, y, z, yaw),
        L = [];
      parts.forEach((s, i) => {
        const at = s.at && s.at[0].length ? s.at : [s.at || [0, 0, 0]],
          b = GL.batch(GL.mesh(s.mesh), { two: s.two });
        L[i] = M4.mul(s.par == null || s.par < 0 ? root : L[s.par], M4.move(...at[0]));
        for (const a of at) b.put(M4.mul(s.par == null || s.par < 0 ? root : L[s.par], M4.move(...a)), [[0.42, 0.42, 0.4], [0.055, 0.25, 0.62], [0.62, 0.075, 0.045]][p]);
        items.push(b);
      });
    };
    let land = [{ mesh: tank.done() }],
      sea = [{ mesh: ship.done() }];
    if (q.get("mod")) {
      await load("models");
      land = Models.unit(q.get("mod")).parts;
      if (q.get("mod2")) sea = Models.unit(q.get("mod2")).parts;
    }
    for (const [k, l, p] of [
      ["land", land, 1],
      ["sea", sea, 2],
    ]) {
      const [x, z] = AT[k];
      put(l, x, Math.max(height(x, z), Terrain.level), z, k == "sea" ? 0.4 : 0.2, p);
      put(l, x - 5.2, k == "sea" ? Math.max(height(x - 5.2, z), Terrain.level) : height(x - 5.2, z + 1.5), z + 1.5, -0.2, 3 - p);
    }
  }

  // ---------- Bild ----------
  const env = { ...GL.day(num("h", 2.5), q.get("wx") || "clear"), map: [W, H, MX, MZ], grid: num("grid", 0.12), water: Terrain.level },
    rows = (q.get("fx") || "blast").split(";").join(",").split(",").map((s) => {
      const m = /^(?:(burst|shot|emit|mark|wx|js):)?([^@*]+)(?:@(\w+))?(?:\*([\d.]+))?$/.exec(s);
      return { s, art: m[2] == "bolt" ? "bolt" : m[1] || "burst", kind: m[2], at: m[3] || q.get("at") || "land", size: +(m[4] || q.get("size") || 1) };
    }),
    times = (q.get("t") || "0.03,0.08,0.15,0.3,0.6,1,1.6").split(",").map(Number),
    cols = num("cols", times.length),
    opt = q.has("opt") ? JSON.parse(q.get("opt")) : {},
    n = rows.length * times.length,
    lines = Math.ceil(n / cols),
    dpr = devicePixelRatio,
    tw = Math.floor((innerWidth * dpr) / cols),
    th = Math.floor((innerHeight * dpr) / lines);
  if (q.has("fow")) {
    const V = new Uint8Array(W * H);
    for (let i = 0; i < V.length; i++) V[i] = i % W < 5 ? 1 : 0;
    GL.sight(W, H, V, true);
  }
  GL.areas(W, H, []);
  function camera(r) {
    const [x, z] = AT[r.at],
      d = num("d", 9),
      p = num("p", 0.9),
      yaw = num("yaw", 0),
      at = [x + num("x", 0), Math.max(height(x, z), Terrain.level) + num("y", 0.4) + (r.at == "air" ? 1.4 : 0), z + num("z", 0)];
    return GL.look(
      [at[0] + Math.sin(yaw) * Math.cos(p) * d, at[1] + Math.sin(p) * d, at[2] + Math.cos(yaw) * Math.cos(p) * d],
      at,
      num("fov", 0.55),
      tw / th,
    );
  }
  /** Startet den Effekt einer Zeile; liefert eine Funktion, die ihn je Schritt nachführt. */
  function begin(r) {
    const [x, z] = AT[r.at],
      y = Math.max(height(x, z), Terrain.level) + (r.at == "air" ? 1.6 : 0),
      o = { size: r.size, ...opt },
      len = num("len", 5.2);
    Fx.clear();
    Fx.seed(num("seed", 1));
    if (r.art == "burst") Fx.burst(r.kind, [x, y, z], o);
    if (r.art == "shot") {
      const f = [x - len, 0, z + num("dz", 1.5)];
      f[1] = r.kind == "torpedo" || r.kind == "depth" ? Terrain.level : Math.max(height(f[0], f[2]), Terrain.level) + num("up", 0.42);
      r.p = Fx.shot(r.kind, [f[0] + 0.7, f[1], f[2]], [x, y + num("ty", 0), z], opt);
      r.p.then(() => (r.hit = r.now));
    }
    if (r.art == "mark") Fx.mark(r.kind, x, z, { size: r.size, rot: 0.3, ...opt });
    if (r.art == "wx") Fx.weather(r.kind, r.size);
    if (r.art == "bolt") Fx.bolt(x, z);
    if (r.art == "js") new Function("x", "y", "z", "Fx", q.get("js"))(x, y, z, Fx);
    if (r.art != "emit") return () => {};
    const go = num("go", 0),
      ry = r.kind == "wake" ? Terrain.level : y + num("ey", 0.1);
    return (t) => {
      const a = q.has("turn") ? t * num("turn", 0) : 0,
        e = q.has("turn") ? [x + (Math.sin(a) * go) / num("turn", 1), ry, z + ((Math.cos(a) - 1) * go) / num("turn", 1)] : [x + (t - num("mid", 1)) * go, ry, z];
      Fx.emit("probe", r.kind, e, o);
    };
  }
  const paint = (cam, dt) =>
    GL.frame({
      cam,
      env: { ...env, flash: Fx.flash },
      dt,
      top: 3,
      cast: () => (drawLand(1), items.forEach((b) => b.draw()), Fx.cast()),
      solid: () => (drawLand(), items.forEach((b) => b.draw()), Fx.solid()),
      water: drawSea,
      blend: () => Fx.blend(),
      dense: () => Fx.dense(),
    });
  GL.size(tw, th, 1);
  sheet.width = cols * tw;
  sheet.height = lines * th;
  sheet.style.width = innerWidth + "px";
  // bk={"ball":{"up":3}} ändert Folgen vor dem Backen
  for (const [k, v] of Object.entries(JSON.parse(q.get("bk") || "{}"))) Object.assign(Fx.books[k], v);
  const t0 = performance.now();
  Fx.init();
  const t1 = performance.now();
  await GL.warm();
  const t2 = performance.now(),
    wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  wait();
  const t3 = performance.now();
  Fx.work(1e9);
  const t4 = performance.now();
  wait();
  console.log(`Fx.init ${(t1 - t0).toFixed(0)} ms, Shader ${(t2 - t1).toFixed(0)} ms, Backen ${(performance.now() - t3).toFixed(0)} ms (davon JS ${(t4 - t3).toFixed(0)}), auf ${GL.card}`);
  if (q.has("wx")) Fx.weather(q.get("wx"), num("wk", 1));

  if (q.has("book")) {
    // Folge aus dem Bildstapel: m=0 beleuchtet, 1 Deckkraft, 2 Richtung des Lichts, 3 Licht im Mittel, 4 Hitze, 5 Bewegung
    const pView = GL.prog(
      "stapel",
      GL.FULL,
      `in vec2 uv; out vec4 o; uniform highp sampler2DArray tA, tB; uniform vec4 v; uniform vec4 w; uniform vec3 hue;
      vec3 glut(float t) { t = clamp(t, 0., 1.15); float q = t * t; return vec3(15. * pow(t, 2.1), 9.2 * pow(t, 2.95), 4.2 * q * q * q * t) * smoothstep(.06, .36, t); }
      void main() {
        vec2 g = vec2(uv.x * v.x, (1. - uv.y) * v.y), f = vec2(fract(g.x), 1. - fract(g.y)); float l = floor(g.x) + floor(g.y) * v.x + w.x;
        vec3 bg = vec3(.16, .21, .12), c;
        if (l >= w.y) { o = vec4(.1, .1, .1, 1.); return; }
        vec4 a = texture(tA, vec3(f, v.z + l)), b = texture(tB, vec3(f, v.z + l));
        vec3 d = (a.rgb - .5) * 2., s = normalize(vec3(.6, .7, .35)), e = hue;
        c = e * (vec3(3.4, 3., 2.5) * max(0., 1. + dot(d, s)) * b.r + mix(vec3(.3, .27, .22), vec3(.46, .58, .78), .5 + .5 * d.y) * b.r) + glut(b.g * 1.15);
        c = mix(bg, c, a.a);
        c = c / (1. + max(c.r, max(c.g, c.b)) * .35);
        c = pow(c, vec3(1. / 2.2));
        int m = int(v.w + .5);
        if (m == 1) c = a.aaa; else if (m == 2) c = a.rgb; else if (m == 3) c = b.rrr; else if (m == 4) c = b.ggg; else if (m == 5) c = vec3(b.ba, .5);
        o = vec4(c, 1.);
      }`,
    );
    const S = Fx.stack,
      [first, cnt] = S.at[q.get("book")],
      i = Fx.books[q.get("book")].big ? 0 : 1,
      c = num("cols", 8),
      l = num("rows", Math.ceil(cnt / c));
    GL.size(innerWidth, innerHeight, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, innerWidth, innerHeight);
    gl.disable(gl.DEPTH_TEST);
    GL.bind(13, S.a[i], "array");
    GL.bind(14, S.b[i], "array");
    pView.use().set({ tA: 13, tB: 14, v: [c, l, first, num("m", 0)], w: [num("from", 0), cnt, 0, 0], hue: JSON.parse(q.get("hue") || "[0.13,0.12,0.11]") });
    GL.quad();
    sheet.width = innerWidth;
    sheet.height = innerHeight;
    X.drawImage(cv, 0, 0);
    cv.style.display = "none";
    window.frames_ = 99;
    return;
  }
  if (q.has("bench")) {
    // Rechenzeit bei vollem Vorrat: Fx.frame allein, dann das ganze Bild mit und ohne Partikel (bis die Karte fertig ist)
    const cam = camera(rows[0]),
      wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)),
      fill = () => {
        for (let i = 0; Fx.count < GL.q.parts * 0.98 && i < 400; i++)
          Fx.burst(["fireball", "splash", "dust", "blast"][i % 4], [5 + ((i * 1.7) % 9), 0.4, 3 + ((i * 2.3) % 8)], { size: 1 });
      },
      med = (l) => l.sort((x, y) => x - y)[l.length >> 1],
      cpu = [],
      fast = [], // Vorspulen: 14 Bilder auf einmal
      slow = [], // Zeitlupe
      full = [],
      none = [];
    let sum = 0;
    for (let i = 0; i < 260; i++) {
      fill();
      const t = performance.now();
      Fx.frame(1 / 60, cam, env);
      if (i > 59) cpu.push(performance.now() - t);
      sum += Fx.count;
      if (i % 10 == 0) await 0;
    }
    for (const [l, k] of [[fast, 14], [slow, 0.3]])
      for (let i = 0; i < 60; i++) {
        fill();
        const t = performance.now();
        Fx.frame(k / 60, cam, env);
        l.push(performance.now() - t);
      }
    for (const l of [full, none]) {
      if (l == none) Fx.clear();
      for (let i = 0; i < 40; i++) {
        l == full && fill();
        Fx.frame(1 / 60, cam, env);
        const t = performance.now();
        paint(cam, 1 / 60);
        wait();
        if (i > 9) l.push(performance.now() - t);
      }
    }
    const avg = cpu.reduce((x, y) => x + y, 0) / cpu.length;
    console.log(`${GL.level}: im Mittel ${(sum / 260) | 0} Partikel, Fx.frame ${med(cpu).toFixed(2)} ms (Mittel ${avg.toFixed(2)}), Vorspulen x14 ${med(fast).toFixed(2)} ms (höchstens ${fast[fast.length - 1].toFixed(1)}), Zeitlupe x0,3 ${med(slow).toFixed(2)} ms, Bild ${tw}x${th} ${med(full).toFixed(2)} ms, ohne Effekte ${med(none).toFixed(2)} ms`);
    window.frames_ = 99;
    return;
  }
  const STEP = 1 / 60;
  if (q.has("live")) {
    const r = rows[0],
      len = num("live", 3) || 3;
    cv.style.width = innerWidth + "px";
    sheet.remove();
    GL.size(innerWidth, innerHeight, dpr);
    let last = performance.now(),
      f = begin(r),
      now = 0;
    const loop = (t) => {
      const dt = Math.min(0.05, (t - last) / 1000) * num("speed", 1),
        cam = camera(r);
      last = t;
      now += dt;
      if (now > len) {
        now = 0;
        f = begin(r);
      }
      f(now);
      Fx.frame(dt, cam, env);
      paint(cam, dt);
      window.frames_ = (window.frames_ || 0) + 1;
      requestAnimationFrame(loop);
    };
    return requestAnimationFrame(loop);
  }
  let i = 0;
  for (const r of rows) {
    const cam = camera(r),
      f = begin(r);
    let steps = 0;
    for (const t of times) {
      // Lampen räumt erst GL.frame ab: Zwischenschritte dürfen keine ansammeln
      const lamp = GL.lamp;
      GL.lamp = () => {};
      for (; steps < Math.round(t / STEP); steps++) {
        r.now = (steps + 1) * STEP;
        f(r.now);
        Fx.frame(STEP, cam, env);
        if (steps % 6 == 0) await 0;
      }
      GL.lamp = lamp;
      Fx.frame(0, cam, env);
      paint(cam, STEP);
      X.drawImage(cv, 0, 0, tw, th, (i % cols) * tw, Math.floor(i / cols) * th, tw, th);
      if (!q.has("clean")) {
        const b = document.createElement("b");
        b.textContent = `${r.s} ${t}` + (r.hit ? ` Treffer ${r.hit.toFixed(2)}` : "") + (q.has("count") ? ` · ${Fx.count}` : "");
        b.style.left = ((i % cols) * tw) / dpr + "px";
        b.style.top = (Math.floor(i / cols) * th) / dpr + "px";
        document.body.append(b);
      }
      i++;
    }
  }
  cv.style.display = "none";
  window.frames_ = 99;
})().catch((x) => {
  console.error(x.stack || String(x));
});
