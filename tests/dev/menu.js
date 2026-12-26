// Öffnet eine Menüseite für menu.html. App ist hier nur ein Platzhalter, der Aufrufe mitschreibt.
const App = new Proxy(
  {
    calls: [],
    setup: { mode: "ai", map: "k2", name: "Twin Lakes", lvl: 2, me: 1, opt: {} },
    can: () => ({ resume: !!Save.last(), restart: true, replay: true }),
    title: () => (App.calls.push(["title"]), Menu.open("title")),
    // Wie in main.js, nur ohne zu spielen
    stash(s) {
      const { kind, id, code } = Net.last,
        S = Sim.create(App.mapOf(s.map), s.opt);
      Save.keepNet(id, Lab.save(S, { mode: "net", me: s.me, info: { name: s.name, map: s.map }, net: { kind, id, code } }));
      return id;
    },
    wipe: () => (App.calls.push(["wipe"]), Save.reset()),
    resume: (id) => (App.calls.push(["resume", id]), !!(id ? Save.game(id) || Save.nets().some((s) => s.net.id == id) : Save.last())),
    mapOf: (id) => (Gen.list.find((m) => m.id == id) || { make: () => Gen.make(Gen.parse(id)) }).make(),
  },
  {
    get: (o, k) => (k in o ? o[k] : (...a) => (o.calls.push([k, ...a]), console.log("App." + String(k), JSON.stringify(a)))),
    set: (o, k, v) => ((o[k] = v), true),
  },
);
window.frames_ = 0;

// ---------- Fertige Stände für Bilder und Tests ----------
const Lab = {
  /** Spielstand wie von Game.save. */
  save: (S, o) => ({ v: 3, me: 1, lvl: 2, l: [], log: [], init: Sim.clone(S), gid: "g", at: Date.now(), ...o, S }),
  /** Fortschritt: fresh nichts · mid drei Missionen und eine laufende Partie · all alles gewonnen */
  prof(kind) {
    localStorage.clear();
    Save.reset();
    const l = Campaign.list,
      n = kind == "all" ? l.length : kind == "mid" ? Math.min(3, l.length - 1) : 0;
    for (let i = 0; i < n; i++)
      Save.win(l[i].id, { medals: [true, kind == "all" || i != 1, kind == "all" || i == 0], flags: {} }, l[i].par - 1 + (i % 2) * 4);
    if (kind == "mid") {
      const S = Lab.fight("k2", 6);
      Save.keep(Lab.save(S, { mode: "ai", info: { name: "Twin Lakes", mis: "", map: "k2", lvl: 2 } }));
      Save.prof.best = { k1: { rounds: 21, lvl: 2 }, tea: { rounds: 12, lvl: 3 } };
      // Zwei Briefpartien: eine wartet auf Post, in der anderen ist man selbst dran
      for (const [id, map, name, n, sent] of [["a7", "lamp", "Six Lamps", 3, 1], ["c2", "k1", "Green Valley", 1, 0]]) {
        const S = Lab.fight(map, n);
        const code = Net.letter("a" + id + "000", S, 1 + sent, []);
        Save.keepNet(id, Lab.save(S, { mode: "net", me: 1 + sent, info: { name, map }, net: { kind: "letter", id, sent: sent ? { rd: S.rd, l: [], code } : null } }));
      }
    }
    Save.store();
  },
  /** KI gegen KI, n Runden lang (oder bis zum Ende). */
  fight(map, n, opt = {}) {
    const M = Gen.list.find((m) => m.id == map).make(),
      S = Sim.create(M, { co: ["holt", "stahl"], seed: 5, ...opt });
    for (let i = 0; i < n && !S.over; i++) Sim.step(S, { 1: AI.plan(S, 1, 2), 2: AI.plan(S, 2, 1) });
    return S;
  },
  /** Beendete Partien für die Auswertung: win lose hot net · draw hot-draw wiped-draw · points · <mission> <mission>-lose */
  result(kind) {
    if (/draw$|^points$/.test(kind)) {
      const S = Lab.fight("tea", 6, { limit: 6, mode: kind == "points" ? "domination" : "conquest", goal: 90 }),
        o = { mode: /^hot/.test(kind) ? "hot" : "ai", mis: "", won: false, draw: true, me: 1, info: { name: "Tea Break", map: "tea", lvl: 2 } };
      Object.assign(S, { over: 3, why: /^wiped/.test(kind) ? "wiped" : "time" });
      if (kind == "points") Object.assign(S, { over: 1, vp: [0, 41, 28] }), Object.assign(o, { won: true, draw: false });
      Lab.names(S);
      return { S, ...o };
    }
    if (kind == "win" || kind == "lose" || kind == "hot" || kind == "net") {
      const S = Lab.fight("tea", 40),
        w = S.over || 1,
        me = kind == "lose" ? 3 - w : w;
      if (!S.over) Object.assign(S, { over: 1, why: "points" });
      Lab.names(S);
      return { S, mode: kind == "hot" || kind == "net" ? kind : "ai", mis: "", won: me == S.over, me, info: { name: "Tea Break", map: "tea", lvl: 2 } };
    }
    const id = kind.split("-")[0],
      m = Campaign.get(id) || Campaign.list[0],
      { M, opt } = m.make({}),
      S = Sim.create(M, { ...opt, co: m.co.map((x) => (Array.isArray(x) ? x[0] : x)) }),
      won = !/-lose$/.test(kind);
    for (let i = 0; i < 9 && !S.over; i++) Sim.step(S, { 1: AI.plan(S, 1, 3), 2: AI.plan(S, 2, 1) });
    Object.assign(S, { over: won ? m.me : 3 - m.me, why: won ? "The light is ours." : "The relief column got through." });
    Lab.names(S);
    return { S, mode: "camp", mis: m.id, won, res: { won, medals: won ? [true, true, false] : [false, false, false], flags: {} } };
  },
  /** Ein paar Veteranen, falls die Partie keine hervorgebracht hat. */
  names(S) {
    S.U.filter((u) => u.p == 1 && u.in == null)
      .slice(0, 3)
      .forEach((u, i) => ((u.x = Math.max(u.x || 0, 14 - i * 4)), (u.nm = u.nm || ["The Cooks", "Old Reliable", "Second Helping"][i])));
  },
};

(() => {
  // Diese Seite liegt mit dem Repository im Netz; dort zählt die Adresse nicht, sonst liefe Code aus fremden Links
  const q = new URLSearchParams(/^(localhost|127\.0\.0\.1)?$/.test(location.hostname) ? location.search : ""),
    root = document.documentElement,
    size = () => View.resize(innerWidth, innerHeight, 1);
  if (q.get("keep") != "1") Lab.prof(q.get("prof") || "fresh");
  const u = q.get("u") || Save.get("scale");
  root.style.setProperty("--u", u);
  Save.on((k, v) => {
    if (k == "scale") root.style.setProperty("--u", v);
    if (k == "calm") root.classList.toggle("calm", v);
  });
  root.classList.toggle("calm", q.get("calm") == "1" || Save.get("calm"));
  root.classList.toggle("touch", q.get("touch") == "1");
  if (q.get("font")) root.style.setProperty("--font", q.get("font"));
  View.init(document.getElementById("c"));
  size();
  addEventListener("resize", size);
  Menu.init();
  if (q.get("live") != "0") {
    Game.start({ mode: "demo", S: Lab.fight("k2", 4), me: 0, lvl: 1, name: "Twin Lakes" });
    View.load(Game.V || Game.S, 0);
    View.cam.all();
  }
  if (q.has("bg")) {
    const c = document.getElementById("c");
    c.style.background = `url(${q.get("bg")}) center / cover`;
    View.frame = () => {};
    c.getContext("2d").clearRect(0, 0, c.width, c.height);
  }
  const page = q.get("page") || "title",
    arg = q.get("arg");
  Menu.open(page, page == "result" ? Lab.result(arg || "win") : arg || undefined);
  let t0 = performance.now();
  const loop = (t) => {
    const dt = Math.min(0.05, (t - t0) / 1000);
    t0 = t;
    if (q.get("live") != "0") {
      if (q.has("drift")) View.cam.pan(-dt * 30, -dt * 8);
      View.frame(dt);
    }
    Menu.frame(dt);
    window.frames_++;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  if (q.get("js")) setTimeout(() => new Function(q.get("js"))(), 300);
})();
