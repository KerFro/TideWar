// Start, Bildschleife, Partien beginnen und beenden, Speichern, Tonregie (Bauplan §18).
// Adresszusätze zum Testen: ?view=2d ?gfx=low|mid|high ?quick=k1 (sofort ins Gefecht) ?mission=id ?film ?mute
// ?intro (zu quick und mission: mit Auftakt)
let View = null; // Render (3D) oder Classic (2D)
const App = (() => {
  const $ = (id) => document.getElementById(id),
    Q = new URLSearchParams(location.search),
    clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
    has = (S, k) => S.U.some((u) => u.k == k),
    ended = () => Game.phase == "over";
  let setup = null, // Angaben der laufenden Partie, zum Neubeginnen
    done = null, // Ergebnis der letzten Partie für Auswertung und Wiederholung
    fresh = true, // Markierungen neu bestimmen
    cams = {}, // Kamerastand je Seite
    met = {}, // Seiten, die ihre Karte schon gesehen haben
    swift = false, // Die nächste Partie beginnt ohne Auftakt: zweiter Anlauf oder Sofortstart
    grand = true, // Diese Partie hat einen Auftakt
    keepT = 0,
    page = null,
    mute = Q.has("mute");

  // ---------- Darstellung ----------
  /** Welche Darstellung die Einstellung v meint. */
  const kind = (v) => (v == "auto" ? (Save.prof.weak ? "2d" : "3d") : v);
  const up = {}; // eingerichtet? Versprechen, sobald damit begonnen ist; 0 = geht in diesem Browser nicht
  let wish = 0; // zählt Wünsche nach einer Darstellung: Der letzte gilt, auch wenn ein früherer noch lädt
  function canvas(kind) {
    let c = $(kind == "3d" ? "c" : "c2");
    if (!c) {
      c = $("c").cloneNode(false);
      c.id = "c2";
      c.inert = !!Menu.page; // nicht vom Original erben: Wechselt die Karte im Menü, bliebe die neue sonst taub
      $("c").after(c);
    }
    return c;
  }
  /** Richtet die gewünschte Darstellung ein; ohne WebGL2 die klassische. tick(0..1) für den Ladebalken. */
  async function show(kind, tick = () => {}) {
    const my = ++wish,
      ready = async (v) => {
        up[v.kind] ??= v.init(canvas(v.kind)) ? Promise.resolve(v.warm && v.warm(tick)) : 0;
        return up[v.kind] !== 0 && (await up[v.kind], true);
      };
    let v = kind == "2d" ? Classic : Render;
    if (v === Render && !(await ready(v))) v = Classic;
    if (v === Render && GL.lost) {
      v = Classic;
      Game.toast("Your graphics card is not answering. Reload the page for the model table.", "warn");
    }
    if (v === Classic && !(await ready(v))) throw new Error("No way to draw in this browser.");
    if (my != wish || View === v) return;
    const was = View;
    View = v;
    if (was) {
      // Mitten im Geschehen: Die Partie wartet nicht länger auf das alte Bild, die Ränder der Oberfläche gelten weiter
      was.leave();
      v.pad(was.pad());
    }
    Input.bind(canvas(v.kind));
    for (const k of ["3d", "2d"]) {
      const c = $(k == "3d" ? "c" : "c2");
      if (c) c.hidden = k != v.kind;
    }
    size();
    if (Game.S) {
      View.load(Game.phase == "plan" ? Game.S : Game.V, Game.viewer);
      fresh = true;
    }
  }
  function size() {
    if (!View) return;
    const w = innerWidth,
      h = innerHeight,
      d = devicePixelRatio || 1;
    View.resize(w, h, d);
    Tags.size(w, h, d);
  }
  function settings(k, v) {
    const R = document.documentElement;
    if (!k || k == "calm") R.classList.toggle("calm", Save.get("calm") || matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (!k || k == "scale") R.style.setProperty("--u", Save.get("scale"));
    if (!k || k == "cb") R.classList.toggle("cb", !!Save.get("cb"));
    if (!k || k == "quiet") Snd.quiet = !!Save.get("quiet");
    if (!k || /^(music|sfx|amb)$/.test(k)) for (const b of ["music", "sfx", "amb"]) Snd.volume(b, mute ? 0 : Save.get(b));
    if (!k || k == "sfx") Snd.volume("ui", mute ? 0 : Save.get("sfx") * 0.85);
    if (k == "speed") Game.rate = v;
    if (k == "gfx" && GL.gl && !GL.lost) {
      GL.setLevel(v == "auto" ? GL.guess() : v);
      grace = 2; // „auto“ misst von vorn
      if (View.kind == "3d") {
        size();
        Game.S && View.load(Game.phase == "plan" ? Game.S : Game.V, Game.viewer);
      }
    }
    if (k == "view") {
      if (v == "auto" && Save.prof.weak) (Save.prof.weak = 0), Save.store(); // neu ausgesucht, neu messen
      busy(show(kind(v), bar));
    }
    if (k == "cb") Army.forget();
    fresh = true;
  }

  // ---------- Ladebild ----------
  const boot = $("boot"),
    bar = (k) => (boot.querySelector("i").style.width = Math.round(k * 100) + "%");
  /** Zeigt das Ladebild, bis p fertig ist. */
  async function busy(p) {
    boot.classList.remove("off");
    try {
      await p;
    } finally {
      boot.classList.add("off");
    }
  }

  // ---------- Partien ----------
  /** Karte zu einer Kennung (Gen.list) oder einem Kartencode. */
  function mapOf(id) {
    const m = Gen.list.find((x) => x.id == id);
    if (m) return m.make();
    const o = Gen.parse(String(id));
    if (!o) throw new Error("Unknown map: " + id);
    return Gen.make(o);
  }
  const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  function begin(o, s) {
    grand = !swift;
    swift = false;
    setup = s;
    done = null;
    cams = {};
    met = {};
    mark = { gid: s.net ? s.net.id : seed().toString(36), sig: "", at: 0 };
    Menu.close();
    Game.start(o);
    UI.show(o.mode != "demo");
  }
  /** Gefecht. s = { mode: ai|hot|net, map, opt, me, lvl, name, net } */
  function play(s) {
    const opt = { ...(s.opt || {}) };
    if (opt.seed == null) opt.seed = seed();
    const M = mapOf(s.map),
      o = { mode: s.mode || "ai", M, opt, me: s.me || 1, lvl: s.lvl || 2, name: s.name || M.n, map: s.map };
    if (o.mode == "net") {
      s = { ...s, net: s.net || (Net.last && { kind: Net.last.kind, id: Net.last.id }) };
      o.link = Net.link(s.net);
    }
    begin(o, { ...s, opt });
  }
  /** Gerade eröffnete Fernpartie sofort sichern: Die Einladung ist schon unterwegs, bevor hier jemand plant.
      Liefert ihre Kennung; resume() setzt sie fort. */
  function stash(s) {
    const M = mapOf(s.map),
      { kind, id, code } = Net.last,
      net = { kind, id, code };
    Save.keepNet(id, {
      ...Game.fold({ mode: "net", M, opt: s.opt, me: s.me, name: s.name || M.n, map: s.map, net }),
      setup: { ...s, net },
      gid: id,
      at: Date.now(),
    });
    return id;
  }
  /** Mission der Kampagne. o = { co: Kommandeur, lvl } */
  function mission(id, o = {}) {
    const m = Campaign.list.find((x) => x.id == id),
      { M, opt } = m.make(Save.prof.camp.flags),
      me = m.me || 1;
    if (o.co) {
      opt.co = [...(opt.co || m.co)];
      opt.co[me - 1] = o.co;
    }
    if (opt.seed == null) opt.seed = Hex.hash(id);
    begin({ mode: "camp", M, opt, me, lvl: o.lvl || 2, mis: id, name: m.n }, { mode: "camp", mission: id, ...o });
  }
  /** Gespeicherte Partie fortsetzen. id: ihre Art (camp, ai, hot) oder die Kennung einer Fernpartie, sonst die zuletzt gespielte. */
  function resume(id) {
    const s = id ? Save.game(id) || Save.nets().find((x) => x.net.id == id) : Save.last();
    if (!s) return false;
    setup = s.setup || null;
    done = null;
    cams = {};
    met = {};
    mark = { gid: s.gid || (s.net ? s.net.id : seed().toString(36)), sig: "", at: s.at || 1 };
    Menu.close();
    Game.resume(s, s.net ? Net.link(s.net) : null);
    mark.sig = print(Game.save()); // Fortsetzen allein ist noch keine Änderung
    UI.show(true);
    return true;
  }
  function restart() {
    if (!setup) return;
    swift = true;
    setup.mission ? mission(setup.mission, setup) : play(setup);
  }
  /** Zum Titel; die Partie bleibt gespeichert. */
  function leave() {
    keep(1);
    Game.quit();
    title();
  }
  function replay() {
    const d = done;
    if (!d || !d.log.length) return;
    Menu.close();
    Game.replay({ init: d.init, log: d.log, info: d.info });
    done = d;
    UI.show(true);
  }
  /** Fortschritt, Rekorde und alle laufenden Partien löschen, auch die auf dem Tisch. */
  function wipe() {
    Save.reset();
    if (!Game.S || Game.mode == "demo") return;
    clearTimeout(keepT);
    setup = done = null;
    Game.quit(1);
    title();
  }
  const can = () => ({
    resume: !!Save.last(),
    restart: !!setup && setup.mode != "net",
    replay: !!(done && done.log.length),
  });
  /** Titelbild: Dahinter spielt die KI gegen sich selbst. */
  function title() {
    if (Game.mode != "demo" || !Game.S) demo();
    Menu.open("title");
  }
  function demo() {
    const l = ["k2", "k1", "k5", "k3"],
      co = Object.keys(CO),
      n = (seed() >>> 3) % 997;
    setup = null;
    UI.show(false);
    Game.start({
      mode: "demo",
      M: mapOf(l[n % l.length]),
      opt: { co: [co[n % co.length], co[(n + 3) % co.length]], seed: n + 1, dawn: [8, 7, 15, 0][n % 4], drops: 1, fund: [900, 900] },
      lvl: 2,
    });
  }

  // ---------- Vorspann ----------
  /** Beim ersten Blick auf die Kampagne läuft er von selbst; wer weniger Bewegung wünscht, startet ihn auf der Seite. */
  const unseen = () => !Save.prof.hints.film && !Object.keys(Save.prof.camp.done).length && !Tween.calm() && Film.able();
  /** Zeigt den Vorspann vor der Kampagnenseite. Danach läuft hinter dem Menü wieder die Vorführung. */
  async function film() {
    if (Film.active || !Film.able()) return;
    keep(1);
    Game.quit(1);
    UI.show(false);
    Cinema.title(false);
    Save.prof.hints.film = 1;
    Save.store();
    document.body.classList.add("in-film");
    grace = 2;
    if (await Film.play()) Tally.hit(Film.t < Film.len ? "film-weg" : "film-ganz");
    document.body.classList.remove("in-film");
    page = null; // Kamera und Musik richten sich neu nach der offenen Seite
    if (!Game.S) demo();
    if (Menu.page == "campaign") Menu.open("campaign");
  }

  // ---------- Speichern ----------
  // Die laufende Partie: Kennung, woran man eine Änderung erkennt, und wann sie zuletzt weiterging. Gespeichert wird mit
  // diesem Zeitpunkt; ein altes Fenster, das nur noch zugemacht wird, überschreibt damit keinen neueren Stand.
  let mark = { gid: "", sig: "", at: 0 };
  const print = (s) => (s ? JSON.stringify([s.S.rd, s.l, s.held, s.net]) : "");
  function keep(now) {
    clearTimeout(keepT);
    const f = () => {
      const s = Game.save();
      if (!s || ended()) return;
      const sig = print(s);
      if (mark.sig != sig) mark.at = Date.now();
      mark.sig = sig;
      Object.assign(s, { gid: mark.gid, at: mark.at, setup });
      if (s.net) Save.keepNet(s.net.id, s);
      else Save.keep(s);
    };
    if (now) f();
    else keepT = setTimeout(f, 250);
  }
  /** Ist dieselbe Partie in einem anderen Fenster weitergegangen, geht es hier mit dessen Stand weiter. */
  function rejoin() {
    if (document.hidden || !document.hasFocus()) return;
    Save.sync();
    if (!Game.S || !/^(ai|hot|net|camp)$/.test(Game.mode) || ended()) return;
    const id = Game.mode == "net" ? mark.gid : Game.mode,
      s = Save.peek(id);
    if (!s || s.gid != mark.gid || !(s.at > mark.at)) return;
    clearTimeout(keepT);
    if (resume(id)) return Game.toast("This battle went on in your other window. You are up to date.");
    Game.quit(1);
    title();
    Game.toast("This battle ended in your other window.");
  }
  /** Partie entschieden: Statistik, Rekorde, Auswertung. */
  async function over(S) {
    if (Game.mode == "demo") return setTimeout(() => Game.mode == "demo" && Game.phase == "over" && demo(), 4000);
    if (Game.mode == "replay") {
      const id = Game.id;
      await wait(900);
      return Game.id == id && done && Menu.open("result", done.res);
    }
    const { mode, me, info, log, init } = Game,
      id = Game.id,
      won = mode == "hot" ? S.over < 3 : S.over == me,
      rounds = S.last || S.rd,
      net = Game.save()?.net;
    clearTimeout(keepT);
    Save.end(mark.gid, mode);
    const res = mode == "camp" ? Campaign.result(S) : null;
    if (mode != "hot") {
      const s = S.stat[me],
        p = Save.prof.stat;
      p.games++;
      if (won) p.wins++;
      p.kills += s.kills;
      p.lost += s.lost;
      p.caps += s.caps;
      p.deal += Math.round(s.deal);
      p.rounds += rounds;
      if (won && mode == "ai" && info.map) {
        const b = Save.prof.best[info.map];
        if (!b || info.lvl > b.lvl || (info.lvl == b.lvl && rounds < b.rounds)) Save.prof.best[info.map] = { rounds, lvl: info.lvl };
      }
      Save.store();
    }
    if (res && res.won) Save.win(info.mis, res, rounds);
    done = { init, log: [...log], info, res: { S, mode, mis: info.mis, won, draw: S.over > 2, res, me, net } };
    // Hat die Mission ein Schlussgespräch, spielt das über dem Schlachtfeld; sonst bekommen die Sieger ein eigenes Bild
    const talk = mode == "camp" && Campaign.get(info.mis)?.[won ? "win" : "lose"]?.length;
    let end = null;
    if (talk || S.over > 2 || !staged()) await wait(1500);
    else {
      await wait(500);
      if (Game.id == id) end = await Cinema.finale(S.over, [mode == "hot" ? `${FACTION[S.over].s} wins` : won ? "Victory" : "Defeat", [info.name, `round ${rounds}`].filter(Boolean).join(", ") + "."]);
    }
    if (Game.id == id) Menu.open("result", done.res);
    if (end) end();
  }
  /** Darf die Kamera eigene Wege gehen? */
  const staged = () => View.kind == "3d" && Save.get("scenes") != "off" && !document.documentElement.classList.contains("calm");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- Verknüpfungen ----------
  const HOURS = "Morning Morning Morning Noon Noon Noon Afternoon Afternoon Evening Sunset Dusk Night Night Night Dawn Sunrise".split(" ");
  /** Ort und Stunde für den Auftakt: „Dawn. Low tide. Rain.“ */
  const scenery = (S) => [HOURS[Rules.dayRound(S)], S.tide.on && TIDEN[Rules.tideAt(S)], S.wx && S.wx.k != "clear" && WX[S.wx.k].n].filter(Boolean).map((x) => x + ".").join(" ");
  /** Erster Blick einer Seite auf eine Partie. Ist sie neu, beginnt sie mit einem Bild vom eigenen Hauptquartier (Cinema.intro);
      beim zweiten Anlauf und ohne Szenen nur mit der ganzen Karte und der Fahrt hinunter zu den eigenen Truppen. Wer etwas
      anfasst, übernimmt die Kamera sofort. */
  function descend(p) {
    if (met[p]) return;
    met[p] = 1;
    const film = Game.fresh && !Game.log.length && !document.documentElement.classList.contains("calm");
    if (film && grand && staged()) {
      View.cam.home(p, 0);
      const run = Cinema.intro(p, [Game.info.name || "Tidewar", scenery(Game.V)]);
      if (run) return run;
    }
    if (film) View.cam.all(0);
    View.cam.home(p, film ? 2200 : 700);
  }
  /** Wohin der Blick zu Beginn der Planung geht: an die Stelle s von der letzten Planung. Sind die Einheiten, die etwas
      tun können (sonst alle eigenen), inzwischen weitergezogen, rückt er nach: so weit, wie es sich lohnt. */
  function follow(s) {
    const I = Game.idle(),
      l = (I.length ? I : Game.V.U.filter((u) => u.p == Game.p && u.in == null)).map((u) => Hex.pos(u.c, u.r)),
      P = s.rect;
    if (!P || !l.length) return s;
    const mid = [0, 1].map((k) => P.reduce((a, q) => a + q[k], 0) / P.length),
      // Rand abziehen: Dort liegen Leisten und Übersichtskarte darüber
      Q = P.map((q) => q.map((v, k) => mid[k] + (v - mid[k]) * 0.75)),
      seen = (dx, dz) =>
        l.filter(([x, z]) =>
          Q.every(([ax, az], i) => {
            const [bx, bz] = Q[(i + 1) % Q.length];
            return (bx - ax) * (z - dz - az) - (bz - az) * (x - dx - ax) >= 0;
          }),
        ).length / l.length,
      // Ein Schwenk über ein halbes Bild (12) muss ein Drittel der Einheiten zusätzlich ins Bild bringen
      worth = (d) => seen(...d) - Math.hypot(...d) / 36;
    let best = [0, 0],
      n = worth(best);
    for (const [x, z] of l)
      for (const k of [0.25, 0.5, 0.75, 1]) {
        const d = [(x - mid[0]) * k, (z - mid[1]) * k],
          w = worth(d);
        if (w > n) (best = d), (n = w);
      }
    return { ...s, x: s.x + best[0], z: s.z + best[1] };
  }
  let own = 0; // wer gerade plant und die Kamera führt
  const calm = (f) => (...a) => (Game.rush > 1 ? null : f(...a));
  function hook() {
    Game.on("start", () => {
      View.load(Game.V, Game.viewer);
      fresh = true;
      own = 0;
    });
    Game.on("phase", (k) => {
      const V = k == "plan" ? Game.S : Game.V,
        p = Game.viewer;
      let hold = null; // darauf wartet das Auftaktgespräch
      View.sync(V, p);
      fresh = true;
      if (own && k != "wait") cams[own] = { ...View.cam.state(), rect: View.rect() }; // Blick dessen, der eben geplant hat
      if (k == "pass") {
        // Das Gerät wechselt: Keiner sieht, wohin der andere zuletzt geschaut hat
        cams[p] ? View.cam.restore(cams[p], 0) : View.cam.home(p, 0);
        View.phase && View.phase();
      }
      if (k == "play") {
        // Beim Abspielen führt die Kamera; danach geht es zurück an die eigene Stelle
        if (p && !own) hold = descend(p); // Auftaktgespräch, noch hat niemand geplant
        View.phase && View.phase();
      }
      if (k != "wait") own = k == "plan" ? p : 0;
      if (k == "plan") {
        // Nach dem Auftaktgespräch schaut die Kamera noch dorthin, wovon zuletzt die Rede war
        if (!cams[p]) met[p] ? View.free || View.cam.home(p, 1100) : descend(p);
        else if (!View.free) View.cam.restore(follow(cams[p]), 700);
        View.phase && View.phase();
      }
      // Wer gleich nach dem Versiegeln schließt, soll nicht noch einmal versiegeln müssen
      if (Game.mode != "demo") keep(Game.mode == "net" && k == "wait");
      return hold;
    });
    Game.on("shown", (V) => {
      View.sync(V, Game.viewer);
      fresh = true;
    });
    Game.on("ev", calm((e) => void (e.e == "say" && e.at && View.cam.to(...e.at, { ms: 1100 })))); // Auftaktgespräch: zeigen, wovon die Rede ist
    Game.on("beat", calm((l, _, n, O) => View.beat(l, Game.V, O)));
    Game.on("ev", calm((e, o) => View.play(e, Game.V, o)));
    Game.on("start", () => (grace = 2));
    Game.on("sel hover orders marks", () => (fresh = true));
    Game.on("orders", () => keep());
    Game.on("over", over);
    // Fehler in Darstellung oder Oberfläche: melden und weiterspielen, die nächste Phase gleicht das Bild ab
    Game.on("error", (e) => console.error(e));
    Game.on("crash", (e) => {
      console.error(e);
      UI.show(false);
      Game.quit(1);
      title();
      Game.toast("Something broke. Your game is saved up to this round.", "warn");
    });
    Save.on(settings);
    // Browser verschlucken das Schließen; deshalb schon beim Verstecken sichern
    addEventListener("pagehide", () => keep(1));
    document.addEventListener("visibilitychange", () => (document.hidden ? keep(1) : rejoin()));
    addEventListener("focus", rejoin);
    addEventListener("storage", rejoin);
  }
  /** Brief der Gegenseite zu seiner Partie legen, die dafür geöffnet wird. Wirft, wenn sie nicht hier ist. */
  function deliver(text) {
    if (Net.id != Net.read(text).id && !resume(Net.read(text).id)) throw new Error("These orders belong to a game that is not on this device.");
    try {
      Net.arrive(text);
      if (Game.phase == "plan") Game.toast("Their letter is here. Seal your orders, then the round is played.");
    } catch (e) {
      Game.toast(e.message, "warn");
    }
  }
  /** Code in der Adresse (#TW3…): Einladung zeigen oder den Brief zur passenden Partie legen. Liefert false ohne Code. */
  function arrive() {
    if (!/TW3/.test(location.hash)) return false;
    let h = location.hash.slice(1);
    try {
      h = decodeURIComponent(h);
    } catch (x) {} // von einem Messenger verstümmelt; read() findet den Code vielleicht trotzdem
    history.replaceState(null, "", location.pathname + location.search);
    try {
      const q = Net.read(h);
      Film.stop();
      keep(1);
      if (q.kind == "invite") {
        // Dieselbe Einladung noch einmal geöffnet: angefangene Partie fortsetzen
        if (!resume(q.id)) {
          title();
          Menu.open("online", { code: h, guest: 1 });
        }
        return true;
      }
      deliver(h);
    } catch (e) {
      if (!Game.S || Game.mode == "demo") Menu.page || title();
      Game.toast(e.message, "warn");
    }
    return true;
  }

  // ---------- Zurück-Taste des Browsers ----------
  // Solange mehr als das Titelbild offen ist, liegt ein eigener Eintrag im Verlauf. „Zurück“ führt dann im Spiel eine Ebene
  // hinauf, wie Escape, statt die Seite zu verlassen.
  let fence = false;
  const inside = () => (Menu.page ? Menu.page != "title" : !!Game.S && Game.mode != "demo");
  function guard() {
    fence = true;
    try {
      history.pushState({ tidewar: 1 }, "");
    } catch (x) {} // in manchen Rahmen verboten
  }
  function popped() {
    if (/TW3/.test(location.hash)) return; // ein Brief, siehe arrive
    fence = false;
    if (Film.active) return Film.skip();
    inside() ? Input.back() : history.back();
  }

  // ---------- Bildschleife ----------
  let t0 = 0,
    halt = false,
    slow = 0, // s, die das Bild schon zu langsam ist
    grace = 2, // s Schonfrist: Laden und Kartenbau zählen nicht
    dark = 0, // s, die die Grafikkarte schon weg ist
    ticks = 0;
  function frame(t) {
    requestAnimationFrame(frame);
    const real = (t - t0) / 1000,
      rt = clamp(real, 0.001, 0.1);
    t0 = t;
    try {
      step(rt);
      pace(real);
    } catch (e) {
      // Ein Fehler in einem Bild darf die Schleife nicht beenden; melden, aber nicht 60-mal je Sekunde
      if (step.err !== e.message) console.error(e);
      step.err = e.message;
    }
    window.frames_ = ++ticks;
  }
  function step(rt) {
    if (Film.active) return Film.frame(rt);
    const demoing = Game.mode == "demo",
      play = Game.phase == "play";
    halt = play && !demoing && (Game.pause || !!Menu.page);
    const dt = rt * (play ? (halt ? 0 : Game.rush ? 14 : demoing ? 1 : Game.rate * (Cinema.active ? 1 : Game.tempo)) : 1) * Cinema.rate;
    Input.frame(rt);
    Tween.step(dt);
    if (Game.S && View) {
      if (fresh) {
        fresh = false;
        View.marks(Game.marks());
      }
      Cinema.frame(dt, rt);
      // Hinter einer deckenden Menüseite ruht die Darstellung (und mit ihr die Vorführung); das spart Strom
      if (!Menu.solid) View.frame(dt, rt), Cinema.after();
      if (!demoing) UI.frame(dt);
    }
    if (Menu.frame) Menu.frame(rt);
    if (page !== Menu.page) turned();
    if (!fence && inside()) guard();
    Ton.frame(rt);
  }
  /** Schauplatz des Schlussgesprächs: der nächste besondere Bau der Mission (Leuchtturm, Torhaus), falls es einen gibt. */
  function landmark() {
    if (!View || View.kind != "3d") return null;
    const { x, z } = Stage.now,
      far = (p) => Math.hypot(p[0] - x, p[1] - z);
    return Game.V.G.filter((t) => t.look).map((t) => Hex.pos(t.c, t.r)).sort((a, b) => far(a) - far(b))[0];
  }
  /** Eine andere Menüseite ist offen (oder keine mehr). */
  function turned() {
    page = Menu.page;
    if (page == "campaign" && unseen()) return void film();
    const demo = Game.mode == "demo",
      tale = page == "result" && !Menu.solid; // Schlussgespräch einer Mission über dem Schlachtfeld
    document.body.classList.toggle("in-menu", !!page);
    document.body.classList.toggle("in-tale", tale);
    $("tags").hidden = demo || tale;
    Cinema.title(demo || tale, tale, tale && landmark());
    // Hinter dem Titelbild tobt das Gefecht in der Ferne, die Musik steht vorn
    Snd.dim(demo ? 0.3 : tale ? 0.5 : 1);
    if (page == "title" && unseen()) Score.soon("film");
    Ton.cue();
  }
  /** Automatische Güte: Hält das Gerät keine 40 Bilder je Sekunde, geht es eine Stufe herunter. Schafft es auch mit der
      kleinsten keine 12, übernimmt die flache Karte. rt = wahre Dauer des letzten Bilds in s. */
  function pace(rt) {
    if (!View || View.kind != "3d" || document.hidden) return;
    // Treiber abgestürzt oder Grafikspeicher voll: Meist ist das Bild gleich wieder da. Sonst geht es flach weiter
    dark = GL.lost ? dark + Math.min(rt, 0.25) : 0;
    if (dark > 4) {
      dark = 0;
      busy(show("2d", bar));
      return void Game.toast("Your graphics card stopped answering, so you get the flat chart. Reload the page for the model table.", "warn");
    }
    if (GL.lost) return;
    const dt = Math.min(rt, 0.25), // ein einzelner langer Hänger ist noch kein langsames Gerät
      n = Save.get("gfx") == "auto" && !Q.has("gfx") && { high: "mid", mid: "low" }[GL.level],
      flat = GL.level == "low" && Save.get("view") == "auto" && !Q.has("view") && !Q.has("gfx");
    if (grace > 0) return void (grace -= dt);
    if (!n && !flat) return;
    slow = rt > (n ? 0.026 : 0.085) ? slow + dt : Math.max(0, slow - 1.5 * dt);
    if (slow < (n ? 2.5 : 4)) return;
    slow = 0;
    if (n) {
      GL.setLevel(n);
      return size();
    }
    Save.prof.weak = 1;
    Save.store();
    busy(show("2d", bar));
    Game.toast("The model table is too much for this device, so you get the flat chart. Settings, Picture, Map brings it back.", "info");
  }

  // ---------- Tonregie ----------
  const Ton = (() => {
    let heat = 0.2, // Hitze des Gefechts 0..1
      now = "",
      t = 0;
    const cue = () => {
      const p = Menu.page,
        S = Game.S && (Game.phase == "plan" ? Game.S : Game.V);
      let n = "title";
      if (p == "campaign") n = "camp";
      else if (p == "mission") n = "brief";
      else if (p == "result") n = done && done.res.won ? "win" : "lose";
      else if (S && Game.mode != "demo") {
        const wild = S.U.some((u) => u.k == "k" && (!Game.viewer || !Rules.hid(S, u, Game.viewer)));
        if (wild) n = "levi";
        else if (S.siege[1] || S.siege[2]) n = "siege";
        else if (Game.phase == "play" && Game.log.length) n = "battle";
        else if (Rules.wx(S).k == "storm" || (S.wx && S.wx.k == "storm")) n = "storm";
        else n = Rules.night(S) ? "night" : "plan";
      }
      if (n == now && Score.now == n) return; // nach dem Vorspann ist es still, obwohl die Seite dieselbe ist
      now = n;
      Score.cue(n);
    };
    const mood = () => {
      const S = Game.S && (Game.phase == "plan" ? Game.S : Game.V);
      if (!S) return;
      const p = Game.p || 1,
        // Eigene Bedrängnis: Stärke im Verhältnis zum sichtbaren Gegner
        sum = (q, l) => l.reduce((a, u) => a + (u.p == q ? (UN[u.k].c * u.hp) / Rules.mhp(u) : 0), 0),
        a = sum(p, S.U),
        b = sum(3 - p, Game.viewer ? Rules.foes(S, p) : S.U);
      Score.mood({
        role: Game.phase == "plan" ? Game.role() : S.mp == p ? "M" : "A",
        heat,
        night: !!Rules.night(S),
        tide: Rules.lvl(S),
        wx: S.wx ? S.wx.k : "clear",
        side: Game.viewer || 1,
        danger: clamp((S.siege[p] ? 0.6 : 0) + (b > 0 ? (b / (a + b) - 0.45) * 2 : 0), 0, 1),
      });
      Sfx.amb({ tide: Rules.lvl(S), wx: S.wx ? S.wx.k : "clear", night: !!Rules.night(S), biome: S.biome, zoom: View.near ?? 0.5 });
    };
    function init() {
      const st = (n) => Score.sting(n),
        mine = (p) => p == (Game.viewer || 1);
      Game.on("phase", (k) => {
        if (k == "plan") heat = Math.max(0.15, heat * 0.55);
        cue();
        mood();
      });
      Game.on("order", (q) => Sfx.play(q.t == "p" ? "confirm" : "order"));
      Game.on("toast", (_, k) => k == "no" && Sfx.play("deny"));
      Game.on("ev", (e, o) => {
        if (Game.rush > 1 || Game.mode == "demo") return null;
        if (e.e == "phase") st(e.k == "attack" ? "attack" : "move");
        if (e.e == "round") st("round");
        if (e.e == "cap" && e.p) st(mine(e.p) ? "capture" : mine(e.was) ? "lost" : "capture");
        if (e.e == "die" && UN[e.k].c >= 450) st(mine(e.p) ? "lost" : "kill");
        if (e.e == "power" || e.e == "tide" || e.e == "omen" || e.e == "siege") st(e.e);
        if (e.e == "fight") heat = Math.min(1, heat + 0.07 + e.n * 0.012);
        if (e.e == "die") heat = Math.min(1, heat + 0.08);
        return null;
      });
      Game.on("shown", () => {
        cue();
        mood();
      });
      Game.on("over", () => (now = ""));
    }
    function frame(rt) {
      t += rt;
      if (t < 1.5) return;
      t = 0;
      if (Game.phase != "play") heat *= 0.985;
      mood();
    }
    /** Rechnet Instrumente und Geräusche im Hintergrund vor. Ohne Ton (alte Browser) läuft das Spiel stumm weiter. */
    const warm = () => Promise.all([Score, Sfx].map((x) => x.ready && x.ready())).catch((e) => console.warn("Ton: " + e.message));
    return { init, cue, frame, warm };
  })();

  // ---------- Los ----------
  /** Sofortstart aus der Adresse (?quick, ?mission). Unsinn darin führt zum Titel. */
  function direct() {
    const n = (k, a, b, d) => (+Q.get(k) >= a && +Q.get(k) <= b ? Math.round(+Q.get(k)) : d);
    swift = (Q.has("quick") || Q.has("mission")) && !Q.has("intro");
    try {
      if (Q.has("film")) title(), Menu.open("campaign"), film();
      else if (Q.has("mission")) mission(Q.get("mission"), { lvl: n("lvl", 1, 4, 2) });
      else if (Q.has("quick"))
        play({
          mode: Q.get("mode") == "hot" ? "hot" : "ai",
          map: Q.get("quick"),
          opt: Sim.tame(JSON.parse(Q.get("opt") || "{}")),
          me: n("me", 1, 2, 1),
          lvl: n("lvl", 1, 4, 2),
        });
      else return false;
    } catch (e) {
      console.warn(e);
      swift = false;
      title();
      Game.toast("This address does not lead to a battle.", "warn");
    }
    return true;
  }
  async function start() {
    bar(0.03);
    if (Q.has("gfx")) Save.lend("gfx", Q.get("gfx"));
    Game.rate = Save.get("speed");
    settings();
    Tags.init($("tags"));
    // Erst die Darstellung, denn die Oberfläche meldet ihr beim Einrichten die verdeckten Ränder
    await show(Q.get("view") || kind(Save.get("view")), (k) => bar(0.05 + k * 0.9));
    UI.init();
    Menu.init();
    Input.init();
    hook();
    Tally.init();
    Ton.init();
    addEventListener("resize", size);
    matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change", () => settings("calm"));
    addEventListener("orientationchange", () => setTimeout(size, 250));
    addEventListener("hashchange", arrive);
    addEventListener("popstate", popped);
    Net.kinds(); // fragt schon einmal nach dem direkten Weg, die Antwort braucht einen Moment
    if (!direct() && !arrive()) title();
    bar(1);
    requestAnimationFrame((t) => {
      t0 = t;
      frame(t);
      // Erst wegblenden, wenn das erste Bild steht
      requestAnimationFrame(() => boot.classList.add("off"));
      // Klänge vorrechnen, solange der Spieler das Titelbild ansieht
      setTimeout(() => Ton.warm(), 400);
    });
  }
  // Ohne Ton (Rechte, alte Browser) darf nichts hängen: Fehler beim Start sichtbar machen
  addEventListener("load", () =>
    start().catch((e) => {
      console.error(e);
      Tally.hit("fehler");
      boot.classList.add("bad");
      boot.append(Object.assign(document.createElement("p"), { textContent: "TideWar could not start: " + e.message }));
    }),
  );

  return {
    play,
    mission,
    stash,
    deliver,
    wipe,
    resume,
    restart,
    leave,
    replay,
    film,
    can,
    title,
    mapOf,
    has,
    get setup() {
      return setup;
    },
    get done() {
      return done;
    },
  };
})();
