// Startet eine Partie für hud.html. App ist hier nur ein Platzhalter, der Aufrufe mitschreibt.
const App = new Proxy({ calls: [], can: () => ({ resume: false, restart: true, replay: false }), setup: {} }, {
  get: (o, k) => (k in o ? o[k] : (...a) => (o.calls.push([k, ...a]), console.log("App." + String(k), JSON.stringify(a)))),
});
window.frames_ = 0;

// ---------- Fertige Lagen für Bilder und Tests: hud.html?…&js=Lab.attack() ----------
const Lab = {
  own: (f = () => true) => Game.S.U.filter((u) => u.p == Game.p && u.in == null && f(u)),
  px: (c, r, up = 0) => View.project(c, r, up),
  /** Eigene Einheit wählen: Kürzel oder Bedingung. */
  unit(k) {
    const l = Lab.own(typeof k == "function" ? k : (u) => !k || u.k == k);
    if (l[0]) View.cam.to(l[0].c, l[0].r), Game.pickUnit(l[0]);
    return l[0] && l[0].id;
  },
  /** Angriff vorbereiten: wählt Schütze mit Ziel und zeigt darauf (touch: anvisieren). */
  attack(touch) {
    const l = Lab.own()
      .flatMap((a) => Plan.targets(Game.S, Game.p, Game.l, a).map((d) => [Game.fore(a, d), a, d]))
      .sort((a, b) => b[0].n + b[0].q - a[0].n - a[0].q);
    if (!l.length) return null;
    const [f, a, d] = l[0];
    View.cam.to(d.c, d.r);
    Game.pickUnit(a);
    touch ? Game.click(d.c, d.r, { touch: 1 }) : Game.hover(d.c, d.r);
    return [a.id, d.id, f.n, f.q];
  },
  /** Fremde Einheit wählen, am liebsten eine, die mehrere treffen können. */
  foe() {
    const l = Rules.foes(Game.S, Game.p).map((d) => [Lab.own((a) => Plan.fore(Game.S, Game.p, Game.l, a, d)).length, d]);
    l.sort((a, b) => b[0] - a[0]);
    if (l[0]) View.cam.to(l[0][1].c, l[0][1].r), Game.pickUnit(l[0][1]);
  },
  site(t = "F") {
    const s = Game.S.G.find((x) => x.t == t && x.o == Game.p && !Rules.at(Game.S, x.c, x.r)) || Game.S.G.find((x) => x.t == t && x.o == Game.p);
    if (!s) return null;
    View.cam.to(s.c, s.r);
    Game.pickSite(s);
    return [s.c, s.r];
  },
  tile(f) {
    const t = Game.S.G.find((t) => (typeof f == "string" ? t.t == f : f(t)) && !Rules.at(Game.S, t.c, t.r));
    View.cam.to(t.c, t.r);
    Game.select({ tile: t, c: t.c, r: t.r });
  },
  /** Zwei eigene Schiffe ins Watt, das bald trockenfällt: Es warnt oben im Bild. */
  warn() {
    const S = Game.S,
      l = S.G.filter((t) => t.fl && !Rules.at(S, t.c, t.r));
    S.tide = { ...S.tide, intro: [[0, S.rd + 1]], loop: [[-1, 9]] };
    Lab.own((u) => UN[u.k].sea && !UN[u.k].big)
      .slice(0, 2)
      .forEach((u, i) => ((u.c = l[i].c), (u.r = l[i].r)));
    Rules.touch(S);
    Game.emit("orders");
    return Game.alerts().length;
  },
  /** Dialogfolge [[wer, Text, Stimmung], …]; Lab.told wird true, wenn alle weggeklickt sind. */
  say(...l) {
    Lab.told = false;
    l.reduce((w, [who, t, mood]) => w.then(() => Game.emit("ev", { e: "say", who, t, mood }, {})), Promise.resolve()).then(() => (Lab.told = true));
  },
  /** Spielt bis Runde n durch, eigene Befehle vom Stab; f läuft vor jedem Abschluss. */
  async rounds(n, f) {
    const nap = (ms) => new Promise((r) => setTimeout(r, ms));
    while (Game.S.rd < n && !Game.S.over) {
      if (Game.phase == "plan") {
        Game.advise(1);
        const a = Game.S.mis && Game.S.mis.ask;
        if (a && a.p == Game.p) Game.answer(0);
        f && f();
        Game.end();
      }
      for (let i = 0; i < 400 && Game.phase != "plan" && !Game.S.over; i++) {
        if (Game.phase == "play") Game.skip(2);
        if (UI.modal && Game.phase == "play") UI.back();
        await nap(15);
      }
    }
    await nap(120);
    return Game.S.rd;
  },
  ev: (e, o = {}) => void Game.emit("ev", e, o),
  ask: (a) => void Game.emit("ask", a),
};

// ---------- Platzhalter für art.js, solange es die Datei nicht gibt ----------
if (typeof Art == "undefined")
  window.Art = (() => {
    const wave = (y) => `M3 ${y}q2.25-3 4.5 0t4.5 0 4.5 0 4.5 0`,
      cloud = "M7 15a4 4 0 0 1 .5-8 5 5 0 0 1 9.300 1.200A3.500 3.500 0 0 1 17 15z",
      P = {
        attack: "M12 2v6M12 16v6M2 12h6M16 12h6M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14",
        move: "M3 12h16M13 5l7 7-7 7",
        build: "M4 20V10l5 3V10l5 3V5h5v15z",
        end: "M4 13l5 5L20 6",
        undo: "M8 4L3 9l5 5M3 9h11a6 6 0 0 1 0 12h-4",
        redo: "M16 4l5 5-5 5M21 9H10a6 6 0 0 0 0 12h4",
        "tide-low": wave(18),
        "tide-mid": wave(13) + wave(18),
        "tide-high": wave(8) + wave(13) + wave(18),
        "wx-clear": "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M19 5l-1 1M6 18l-1 1",
        "wx-rain": cloud + "M8 18l-1 3M12 18l-1 3M16 18l-1 3",
        "wx-storm": cloud + "M12 14l-3 4h4l-2 4",
        "wx-fog": "M4 8h12M7 12h13M4 16h11M9 20h9",
        "wx-snow": "M12 3v18M4 7.500l16 9M20 7.500l-16 9",
        "wx-dust": "M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h6",
        day: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10",
        night: "M19 14.500A8 8 0 1 1 9.500 5a6.500 6.500 0 0 0 9.500 9.500z",
        coin: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M14.500 9.500c-3-2-5 .500-5 2.500s2 4.500 5 2.500",
        cp: "M12 3l7.500 4.500v9L12 21l-7.500-4.500v-9z",
        star: "M12 3l2.700 6 6.300.600-4.800 4.200 1.400 6.200L12 16.700 6.400 20l1.400-6.200L3 9.600 9.300 9z",
        capture: "M6 21V4M6 5h11l-2.500 3.500L17 12H6",
        dig: "M4 15a8 8 0 0 1 16 0M7 19a5.500 5.500 0 0 1 10 0",
        eye: "M2.500 12s3.500-6 9.500-6 9.500 6 9.500 6-3.500 6-9.500 6-9.500-6-9.500-6M12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5",
        "eye-off": "M4 4l16 16M6 8c-2 1.700-3.500 4-3.500 4s3.500 6 9.500 6c1.500 0 3-.400 4-1M10 6.200c.700-.200 1.300-.200 2-.200 6 0 9.500 6 9.500 6s-.800 1.400-2.200 2.900",
        heal: "M12 5v14M5 12h14",
        supply: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8",
        flag: "M6 21V4M6 4c4-2 7 2 12 0v9c-5 2-8-2-12 0",
        lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3",
        check: "M4 12.500l5 5L20 6.500",
        cross: "M6 6l12 12M18 6L6 18",
        plus: "M12 5v14M5 12h14",
        minus: "M5 12h14",
        play: "M7 5l12 7-12 7z",
        pause: "M8 5v14M16 5v14",
        fast: "M4 6l7 6-7 6zM12 6l7 6-7 6z",
        skip: "M5 5l9 7-9 7zM18 5v14",
        back: "M15 5l-7 7 7 7",
        next: "M9 5l7 7-7 7",
        menu: "M4 7h16M4 12h16M4 17h16",
        sound: "M4 9.500v5h3.500L12 19V5L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11",
        mute: "M4 9.500v5h3.500L12 19V5L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5",
        copy: "M8 8h11v12H8zM5 16V4h11",
        skull: "M12 3a8 8 0 0 0-5 14v3h10v-3a8 8 0 0 0-5-14M9 11v1M15 11v1M12 15v1",
        clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8v4l3 2",
        target: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
        anchor: "M12 7v14M12 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4M8 10h8M4 14c0 4 4 7 8 7s8-3 8-7",
        boat: "M3 15h18l-3 5H6zM7 15v-5h7v5M10 10V5",
        plane: "M12 3v18M3 14l9-5 9 5M8.500 20l3.500-2 3.500 2",
        heli: "M3 5h15M10.500 5v3M5 14a5.500 5.500 0 0 1 5.500-6h2a5 5 0 0 1 4 3l5 1v2h-7a4 4 0 0 1-3 2H7a2 2 0 0 1-2-2M5 20h11",
        tank: "M3 14h18l-2 5H5zM7 14l1-4h7l1 4M15 11h7",
        soldier: "M12 4a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5M8 21v-6l-1-4h10l-1 4v6M12 15v6",
        truck: "M2 7h12v9H2zM14 10h4l4 3v3h-8M6.500 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4M17 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4",
        sub: "M3 15a4 4 0 0 1 4-3h10a4 4 0 0 1 4 3 4 4 0 0 1-4 3H7a4 4 0 0 1-4-3M11 12V8h3v4M14 6h-2v2",
        map: "M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14",
        book: "M5 4h13v16H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h11M9 8h5",
        chat: "M4 5h16v11h-9l-4 4v-4H4z",
        signal: "M12 13v8M8.500 9.500a5 5 0 0 1 7 0M5.500 6.500a9 9 0 0 1 13 0",
        warn: "M12 4l9 16H3zM12 10v5M12 17v1",
        drop: "M4 9a8 8 0 0 1 16 0M4 9l6 6M20 9l-6 6M9 15h6v5H9z",
        crate: "M4 7h16v13H4zM4 11h16M9 7v13M15 7v13",
        settings: "M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4",
        help: "M9 9a3 3 0 1 1 4 3c-1 .500-1 1.500-1 2.500M12 18v.500",
      },
      fill = "star play skip fast".split(" "),
      face = { holt: "#c9a184", okoro: "#7a5037", reyes: "#b98663", finch: "#d9b08f", stahl: "#cfa58a", brandt: "#d6b29a", nyx: "#d9c2b0", pell: "#c99b7c" };
    return {
      icon: (n) =>
        `<svg viewBox="0 0 24 24" fill="${fill.includes(n) ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.700" stroke-linejoin="round" stroke-linecap="round"><path d="${P[n] || P.help}"/></svg>`,
      face: (w, m) =>
        `<svg viewBox="0 0 240 280" preserveAspectRatio="xMidYMid slice"><rect width="240" height="280" fill="#24414f"/><path d="M20 280c0-70 50-90 100-90s100 20 100 90z" fill="#16283a"/><ellipse cx="120" cy="118" rx="52" ry="66" fill="${face[w] || "#b8a48c"}"/><path d="M60 100c0-60 120-60 120 0-20-20-100-20-120 0z" fill="#10202c"/><path d="M98 ${m == "grin" ? "146q22 18 44 0" : m == "worried" || m == "hurt" ? "156q22-16 44 0" : "150h44"}M88 118h20M132 118h20" stroke="#10202c" stroke-width="5" fill="none"/></svg>`,
      emblem: (p) =>
        `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="4">${
          p == 1
            ? '<circle cx="32" cy="32" r="26"/><path d="M12 35q5-7 10 0t10 0 10 0 10 0"/>'
            : p == 2
              ? '<path d="M32 4l28 28-28 28L4 32z"/><circle cx="32" cy="32" r="9"/><path d="M32 17v6M32 41v6M17 32h6M41 32h6"/>'
              : '<circle cx="32" cy="32" r="22"/>'
        }</svg>`,
      medal: () => "",
      logo: () => "",
    };
  })();

(() => {
  // Diese Seite liegt mit dem Repository im Netz; dort zählt die Adresse nicht, sonst liefe Code aus fremden Links
  const q = new URLSearchParams(/^(localhost|127\.0\.0\.1)?$/.test(location.hostname) ? location.search : ""),
    root = document.documentElement,
    co = (q.get("co") || "holt,stahl").split(",").map((k) => (k == "-" ? null : k)),
    has = (n) => {
      try {
        return new Function("return typeof " + n + " != 'undefined' && " + n)();
      } catch (e) {
        return null;
      }
    },
    size = () => {
      View.resize(innerWidth, innerHeight, 1);
      Tags.size(innerWidth, innerHeight, devicePixelRatio);
    };
  if (q.get("u")) root.style.setProperty("--u", q.get("u"));
  root.classList.toggle("calm", q.get("calm") == "1");
  if (q.get("tip") != "1") Save.prof.set.hints = false;
  if (q.get("noask") == "1") Save.prof.set.confirm = false;
  if (q.get("flow") != "1") Save.prof.set.flow = false; // Leere Runden laufen sonst von selbst weiter
  View.init(document.getElementById("c"));
  Tags.init(document.getElementById("tags"));
  size();
  addEventListener("resize", size);
  if (has("UI")) UI.init();
  if (has("Menu")) Menu.init();
  Game.on("start", () => View.load(Game.V, Game.viewer));
  Game.on("shown phase", () => Game.V && View.sync(Game.phase == "plan" ? Game.S : Game.V, Game.viewer));
  Game.on("ev", (e, o) => View.play(e, Game.V, o));
  if (!q.has("menu")) {
    const me = +(q.get("me") || 1),
      mode = q.get("mode") || (q.get("mis") ? "camp" : "ai"),
      num = q.get("map") == null || !isNaN(q.get("map"));
    let S;
    if (q.get("mis")) {
      const m = Campaign.get(q.get("mis")).make(Save.prof.camp.flags);
      S = Sim.create(m.M, m.opt);
    } else {
      const M = has("Gen") && Gen.list && !num ? Gen.list.find((m) => m.id == q.get("map")).make() : Maps.classic(+(q.get("map") || 0)),
        opt = { co, fog: +(q.get("fog") || 0), seed: +(q.get("seed") || 7), cp: [6, 5], ...JSON.parse(q.get("opt") || "{}") };
      S = Sim.create(M, opt);
    }
    for (let i = 0; i < +(q.get("rounds") || 0) && !S.over; i++) Sim.step(S, { 1: AI.plan(S, 1, 2), 2: AI.plan(S, 2, 2) });
    // Zu zweit ist diese Seite nur der Tisch. Statt der beiden Hälften plant der Stab, und jede Runde läuft groß
    const link = mode == "hot" && { both: async (S) => void [1, 2].forEach((p) => (Game.desk[p] = AI.plan(S, p, 2))), show: async () => false };
    Game.start({ mode, S, me, lvl: +(q.get("lvl") || 2), name: "Test", mis: q.get("mis") || "", link });
    if (has("UI")) UI.show(true);
  } else if (has("Menu")) Menu.open(q.get("menu") || "title");

  // Eingaben wie später input.js, nur das Nötigste
  const cv = document.getElementById("c"),
    at = (e) => View.pick(e.clientX, e.clientY);
  let finger = 0;
  addEventListener("pointerdown", (e) => root.classList.toggle("touch", !!(finger = e.pointerType == "touch")), true);
  cv.addEventListener("pointermove", (e) => {
    if (e.pointerType == "touch") return;
    if (e.buttons & 2 || e.buttons & 4) return View.cam.pan(e.movementX, e.movementY);
    const h = at(e);
    h ? Game.hover(h.c, h.r) : Game.hover(-1, -1);
  });
  cv.addEventListener("click", (e) => {
    const h = at(e);
    if (h && !(has("UI") && UI.modal)) Game.click(h.c, h.r, { touch: finger });
  });
  cv.addEventListener("wheel", (e) => View.cam.zoom(e.deltaY < 0 ? 1.1 : 0.9));
  cv.addEventListener("contextmenu", (e) => (e.preventDefault(), Game.cancel()));
  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || !has("UI")) return;
    if (e.key == "Escape") UI.back() || Game.cancel();
    if ((e.key == " " || e.key == "Enter") && !e.target.closest("button,input,a")) UI.advance();
  });
  let t0 = performance.now();
  const loop = (t) => {
    const dt = Math.min(0.05, (t - t0) / 1000);
    t0 = t;
    Tween.step(dt);
    if (Game.S) {
      View.marks(Game.marks());
      View.frame(dt);
      const V = Game.phase == "plan" ? Game.S : Game.V;
      Tags.draw(dt, V, V.U.filter((u) => u.in == null && !Game.veiled(u)), (u) => {
        const p = View.project(u.c, u.r, 0.6);
        return [p[0], p[1], View.cam.state().k];
      });
      if (has("UI")) UI.frame(dt);
    }
    if (has("Menu") && Menu.frame) Menu.frame(dt);
    window.frames_++;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  if (q.get("js")) setTimeout(() => new Function(q.get("js"))(), 300);
})();
