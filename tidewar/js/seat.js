// Ein Platz am geteilten Bildschirm (Bauplan §23): das Spiel in einem Rahmen, ganz mit der Tastatur bedient.
//
// Der Rahmen bekommt weder Maus noch Tastaturfokus; der Tisch (split.js) schickt Befehle mit Bedeutung: step ok back next menu
// ready undo hold map threat p1 p2 p3. Was davon gerade wohin führt, entscheidet sich hier:
//   map    der Cursor auf der Karte
//   aim    er springt von Ziel zu Ziel: Gegner in Reichweite oder Felder zum Ausladen
//   list   er wandert durch die Knöpfe einer Tafel: Bauliste, Schützen, Befehlsmenü
// Knöpfe drückt er wie eine Maus (click), deshalb gilt überall derselbe Weg wie sonst im Spiel (ACT in ui.js).
//
//   Seat.on           Nummer dieses Platzes; 0: Diese Seite ist keiner
//   Seat.start()      meldet sich beim Tisch · bar(v) Fortschritt beim Laden · ready() Das erste Bild steht
//   Seat.frame()      jedes Bild · rest: Der Platz ruht und zeichnet nichts
//   Seat.act() menu() Fußleiste und Befehlsmenü, von ui.js gezeichnet
const Seat = (() => {
  const on = Duo.seat,
    send = (m) => parent.postMessage(m, "*");
  if (!on) return { on: 0, rest: false };

  const { PI, abs, hypot } = Math,
    place = Duo.place(send);
  let L = {}, // Aufschriften der eigenen Tasten
    mate = "", // so weit ist der andere, siehe Duo.table
    rest = false,
    hold = false, // Am Tisch ist ein Menü offen
    wake = 0, // so viele Bilder noch, dann ist das Bild wieder frisch
    pick = null, // Cursor in einer Tafel: { box: dos | panel, a: data-a des Knopfs, n: der wievielte damit, i: Platz in der Reihe }
    from = null, // Feld vor dem letzten Schritt, falls aus zwei geraden ein schräger wird
    shown = null, // Knopf, der gerade hervorgehoben ist
    told = "", // Tafel und Knopf, zu denen die Fußleiste passt
    came = 0, // Runde, die schon angekündigt wurde
    seek = false, // Der Cursor sucht sich eine Stelle, sobald die Kamera ruht
    late = true, // Die Runde davor lief nicht hier, also stand auch nirgends, was jetzt kommt
    through = false; // Die Runde ist hier zu Ende gesehen, der andere schaut vielleicht noch

  // ---------- Vom Tisch ----------
  const HEAR = {
    deal(m) {
      came = 0;
      late = true;
      App.sit(() => place.sit(m, on), m.film);
    },
    do: (m) => (App.touch(), hold || rest || command(m)),
    calm(m) {
      hold = m.hold;
      if (rest && !m.rest) wake = 2;
      rest = m.rest;
    },
    keys: (m) => ((L = m.l), UI.kit.need("act panel")),
    set: (m) => Save.set(m.key, m.v),
    mate: (m) => ((mate = m.st), UI.kit.need("act")),
    pace: (m) => App.pace(m),
    flat: (m) => App.flat(m.t),
    toast: (m) => Game.toast(m.t, m.v),
  };
  function heard(e) {
    // Nur der eigene Tisch: Eine fremde Seite könnte das Spiel in einen Rahmen setzen. Aus einer Datei geöffnet hat niemand einen Ursprung
    if (e.source !== parent || !e.data || (e.origin != self.origin && location.protocol != "file:")) return;
    const m = e.data;
    HEAR[m.k] ? HEAR[m.k](m) : place.hear(m);
  }

  // ---------- Cursor ----------
  const say = (n) => Sfx.play(n),
    kit = () => UI.kit,
    aims = () => {
      const s = Game.sel;
      if (Game.phase != "plan" || !s) return null;
      if (s.un != null) return s.at.map(([c, r]) => ({ c, r }));
      return s.u && !s.foe && Game.role() == "A" && s.tg.length ? s.tg : null;
    },
    knobs = (b) => [...kit().E[b].querySelectorAll("button:not(.h-x)")].filter((n) => !n.disabled && n.offsetParent);
  /** Aus den Punkten l den nächsten in Richtung (x, y) von a aus; liegt dort keiner, den fernsten auf der anderen Seite. */
  function hop(l, a, x, y) {
    const n = hypot(x, y);
    let best = null,
      low = Infinity;
    for (const b of l) {
      const dx = b.x - a.x,
        dy = b.y - a.y,
        far = (dx * x + dy * y) / n, // in der Richtung
        off = abs(dx * y - dy * x) / n; // daneben
      if (hypot(dx, dy) < 1e-3) continue;
      const s = far > 1e-3 ? far + off * 2.2 : 1e6 + far - off;
      if (s < low) (low = s), (best = b);
    }
    return best;
  }
  const spot = (h) => {
    const [x, y] = Hex.pos(h.c, h.r);
    return { x, y, c: h.c, r: h.r };
  };
  /** Ein Schritt auf der Karte. Hoch und runter hat ein Sechseck kein Nachbarfeld: Gerade geht es über die Felder derselben
      Spalte, die abwechselnd links und rechts liegen. */
  function walk(x, y, fix) {
    const V = Game.phase == "plan" ? Game.S : Game.V,
      h = (fix && from) || Game.hov;
    if (!h) return home();
    from = h;
    const w = Math.atan2(y * 1.732, x),
      d = x ? Hex.DIR[h.r & 1][(Math.round(w / (PI / 3)) + 6) % 6] : [0, y],
      c = h.c + d[0],
      r = h.r + d[1];
    if (c >= 0 && r >= 0 && c < V.W && r < V.H) Input.point(c, r);
  }
  /** Abstand eines Felds von der Mitte des Bilds, Breite und Höhe gleich gewichtet: 1 = am Rand. */
  function off(h) {
    const p = View.project(h.c, h.r);
    return p ? hypot((p[0] / innerWidth - 0.5) * 2, (p[1] / innerHeight - 0.46) * 2) : 99;
  }
  const inside = (h) => off(h) < 0.62;
  /** Der Cursor beginnt dort, wo es etwas zu tun gibt, möglichst mitten im Bild; ohne Einheiten am Hauptquartier. */
  function home() {
    const V = Game.phase == "plan" ? Game.S : Game.V,
      l = Game.idle().length ? Game.idle() : V.U.filter((u) => u.p == on && u.in == null),
      u = [...l].sort((a, b) => off(a) - off(b))[0] || V.G.find((t) => t.t == "H" && t.o == on);
    if (u) Input.point(u.c, u.r, 1);
  }
  /** Bestes Ziel der gewählten Einheit: das befohlene, sonst das, was am meisten bringt. */
  function best(l) {
    const u = Game.sel.u,
      q = u && Game.orderOf(u);
    if (!u) return l[0];
    const worth = (e) => {
      const f = Game.fore(u, e);
      if (!f) return -1;
      const v = UN[e.k].c / Rules.mhp(e);
      return Math.min(f.n, f.had) * v * (f.had > 0 && f.rest <= 0 ? 1.6 : 1) - f.q * (UN[u.k].c / Rules.mhp(u)) * 0.6;
    };
    return l.find((e) => q && q.t == "a" && q.e === e.id) || [...l].sort((a, b) => worth(b) - worth(a))[0];
  }
  let aim = null, // Feld, auf dem das Zielen eines Kommandeursbefehls begann
    seen = "", // Lage, in der schon nachgesehen ist
    room = 0; // Breite der Karteikarte oben rechts
  /** In einer Hälfte nehmen die Blätter in den oberen Ecken viel Platz weg: Verdeckt eins den Cursor, rückt die Karte beiseite,
      am rechten Kartenrand auch über ihn hinaus. Ebenso, wenn die Gefechtsvorschau auf dem eigenen Schützen liegt. */
  function clear() {
    const h = Game.hov,
      { dos, side, fore } = kit().E,
      k = h && Game.phase == "plan" ? [h.c, h.r, dos.hidden || dos.offsetHeight, side.offsetHeight, fore.hidden || fore.dataset.at].join() : "";
    if (k == seen || (k && View.cam.busy)) return;
    seen = k;
    const was = room;
    View.cam.slack((room = k && !dos.hidden ? innerWidth - dos.offsetLeft : 0));
    if (was && !room) View.cam.shift(0, 0, 280);
    const p = k && View.project(h.c, h.r),
      m = innerWidth * 0.055, // gut ein halbes Feld
      under = (e) => !e.hidden && p[0] > e.offsetLeft - m && p[0] < e.offsetLeft + e.offsetWidth + m && p[1] < e.offsetTop + e.offsetHeight + m;
    if (!p) return;
    const x = under(dos) ? dos.offsetLeft * 0.6 - p[0] : 0,
      y = Math.max(kit().miss, !x && under(side) ? side.offsetTop + side.offsetHeight + m * 1.6 - p[1] : 0);
    if (x || y) View.cam.shift(x, y, 280);
  }
  /** Der Cursor dorthin, wo die Einheit u nach ihren Befehlen steht: Von dort steigen ihre Leute aus. */
  function port(u) {
    const [i] = Plan.end(Game.S, Game.l, u);
    Input.point(i % Game.S.W, (i / Game.S.W) | 0);
  }
  /** Nach einer Auswahl springt der Cursor dorthin, wo es weitergeht. */
  function lead() {
    const s = Game.sel,
      l = aims();
    pick = null;
    if (l) {
      const t = best(l);
      Input.point(t.c, t.r);
    } else if (s && Game.phase == "plan" && (s.site || (s.foe && s.by && s.by.length))) enter("dos");
  }
  /** Der Cursor wechselt in die Tafel b, auf den Knopf a, wenn es ihn gibt. */
  function enter(b, a) {
    pick = { box: b, a: a || "", i: 0 };
  }
  /** Knöpfe mit derselben Wirkung: Zwei Befehle desselben Schiffs führen beide zu ihm. */
  const same = (l, a) => l.filter((x) => x.dataset.a == a);
  /** Hält den hervorgehobenen Knopf fest, auch wenn die Tafel neu gezeichnet wurde. */
  function glow() {
    let n = null;
    if (pick) {
      const l = knobs(pick.box),
        find = (f) => l.findIndex(f);
      if (l.length) {
        const s = same(l, pick.a);
        let i = l.indexOf(s[Math.min(pick.n || 0, s.length - 1)]);
        // Nichts mehr rückgängig zu machen: Dann liegt das Wiederholen am nächsten, und umgekehrt
        if (i < 0 && TWIN[pick.a]) i = find((x) => x.dataset.a == TWIN[pick.a]);
        if (i < 0) i = pick.a ? Math.min(pick.i, l.length - 1) : Math.max(0, find((x) => x.matches(".h-set") || /^unload:/.test(x.dataset.a) || (/^build:/.test(x.dataset.a) && x.getAttribute("aria-disabled") != "true")));
        n = l[i];
        pick.a = n.dataset.a;
        pick.i = i;
      } else if (kit().E[pick.box].hidden) pick = null;
    }
    const at = pick ? [pick.box, n && n.dataset.a, n && n.className].join() : "";
    if (at != told) (told = at), kit().need("act"); // Die Fußleiste sagt, was die Tasten hier bewirken
    if (n === shown && (!n || n.classList.contains("h-cursor"))) return;
    if (shown) shown.classList.remove("h-cursor");
    shown = n;
    if (!n) return;
    n.classList.add("h-cursor");
    n.scrollIntoView({ block: "nearest" });
    kit().point(n);
  }
  function step({ x, y, d, fix }) {
    if (pick) {
      // In Tafeln zählt nur die zuletzt gedrückte Taste
      const [a, b] = d || [x, y],
        l = knobs(pick.box).map((n) => {
          const R = n.getBoundingClientRect();
          return { x: R.left + R.width / 2, y: R.top + R.height / 2, h: R.height / 2, n };
        }),
        at = l.find((k) => k.n === shown) || l[0],
        // Seitwärts nur in derselben Zeile: In einer einfachen Liste führte rechts sonst irgendwohin
        to = at && hop(b ? l : l.filter((k) => abs(k.y - at.y) < at.h), at, b ? 0 : a, b);
      if (to) {
        pick.a = to.n.dataset.a;
        pick.n = same(l.map((k) => k.n), pick.a).indexOf(to.n);
        say("hover");
        glow();
      }
      else if (!at) sheet().scrollBy({ top: b * 80, behavior: "smooth" }); // eine Tafel nur zum Lesen
      return;
    }
    const l = aims();
    if (l && Game.hov) {
      const at = spot(Game.hov),
        [a, b] = fix || !d ? [x, y] : d,
        to = l.length > 1 && hop(l.map(spot), at, a, b);
      if (to) Input.point(to.c, to.r);
      return;
    }
    walk(x, y, fix);
  }

  // ---------- Befehle ----------
  /** Was OK auf dem Feld unter dem Cursor bewirkt: [Art, Aufschrift]. Danach richten sich ok() und die Fußleiste. */
  function verb() {
    const h = Game.hov,
      o = h && Game.look(h.c, h.r),
      s = Game.sel,
      plan = Game.phase == "plan",
      M = plan && Game.role() == "M";
    if (!o) return ["", "Select"];
    const u = o.u,
      site = plan && Game.yard(o.t);
    if (plan && s && s.u && !s.foe && s.u.p == on) {
      const self = u && u.id === s.u.id,
        q = Game.orderOf(s.u),
        [c, r] = q && q.t == "m" && q.on == null ? q.path[q.path.length - 1] : [];
      // Wer Leute an Bord hat, entlässt sie dort, wo er steht oder nach seinem Befehl ankommt
      if (M && (self || (c == h.c && r == h.r)) && Plan.riders(Game.S, Game.l, s.u).some((x) => !Game.l.some((q) => q.t == "u" && q.id === x.id))) return ["more", "Unload"];
      if (self) return M && site && Plan.leaving(Game.l, u) ? ["", "Build"] : ["more", "More"];
      if (o.move) return ["", o.move.on != null ? "Board" : "Go there"];
    }
    if (u) return ["", u.p == on ? "Select" : plan && !M ? "Target" : "Look"];
    return site ? [M ? "" : "late", M ? "Build" : "Look"] : ["", "Look"];
  }
  function ok() {
    if (pick) {
      if (!shown) return;
      const a = shown.dataset.a,
        was = kit().open,
        l = JSON.stringify(Game.l);
      shown.click();
      if (!pick) return;
      if (pick.box == "panel") {
        if (kit().open != was) kit().open ? enter("panel") : (pick = null);
        else if (/^(jump|alert):/.test(a)) {
          // Die Karte zeigt jetzt die Stelle, und dort geht es weiter
          const [c, r] = a[0] == "j" ? a.slice(5).split(",").map(Number) : [Game.sel.c, Game.sel.r];
          kit().shut();
          Input.point(c, r, 1);
          lead();
        }
        if (Game.sel && Game.sel.pw != null) kit().shut(), lead();
      } else if (a.startsWith("build:")) {
        // Gebaut ist gebaut: zurück auf die Karte
        if (JSON.stringify(Game.l) != l) Game.cancel(), (pick = null);
      } else if (!a.startsWith("hit:")) {
        // Beim Verteilen der Schützen geht es in der Liste weiter, sonst auf der Karte
        pick = null;
        if (aims()) lead();
      }
      return;
    }
    const h = Game.hov,
      was = Game.sel,
      [k] = verb();
    if (!h) return home();
    // Die gewählte Einheit noch einmal: was sie außer Ziehen und Schießen kann
    if (k == "more" && knobs("dos").length) return say("tick"), enter("dos");
    if (k == "late") Game.toast("You can only build in the round in which you move.", "no");
    Input.act(h.c, h.r);
    // Einer ist von Bord: zurück zum Schiff, vielleicht kommt noch jemand
    if (was && was.un != null && Game.sel && Game.sel.u) port(Game.sel.u);
    else if (Game.sel && Game.sel !== was) lead();
  }
  function back() {
    const { open, sure } = kit(),
      s = Game.sel;
    if (sure || open) {
      UI.back();
      pick = null;
      // Aus einer Tafel des Befehlsmenüs geht es dorthin zurück, wo sie aufgerufen wurde
      if (open && open != "cmd" && !sure) kit().show("cmd"), enter("panel", "panel:" + open);
      return;
    }
    if (pick && s && s.u && !s.foe) return say("tick"), void (pick = null);
    if (s) {
      say("tick");
      pick = null;
      // Aus der Zielwahl geht es zurück zur Einheit
      const c = s.u && aims() ? s.u : null;
      Game.cancel();
      if (s.v) Game.pickUnit(s.v), port(s.v);
      if (c) Input.point(c.c, c.r);
    }
  }
  /** Gegner, die der gewählte Kommandeursbefehl treffen kann, vom Feld a aus der nächste zuerst. */
  function prey(a) {
    const turn = CO[Game.S.co[on]].pw[Game.sel.pw].fx.some((f) => f.t == "defect");
    return Rules.foes(Game.S, on)
      .filter((u) => !turn || Sim.defectable(Game.S, on, u))
      .sort((u, v) => Hex.dist(u, a) - Hex.dist(v, a) || u.id - v.id);
  }
  /** Nächste Einheit ohne Befehl, vom Cursor aus gesehen; beim Zielen eines Kommandeursbefehls der nächste Gegner. */
  function next() {
    if (!Game.planning()) return;
    pick = null;
    if (kit().open) kit().shut();
    if (Game.sel && Game.sel.pw != null) {
      const l = prey(aim || Game.hov || { c: 0, r: 0 }),
        h = Game.hov,
        u = l[(l.findIndex((u) => h && u.c == h.c && u.r == h.r) + 1) % l.length];
      return u ? (say("select"), Input.point(u.c, u.r, 1)) : Game.toast("Nobody in sight to aim at.");
    }
    const s = Game.next(false, Game.hov);
    if (!s) return Game.toast(Game.role() == "A" && !Game.l.length ? "Nobody has a target in range." : "Every unit has its orders.");
    say("select");
    Input.point(s.c, s.r, 1);
    lead();
  }
  function ready() {
    if (Game.phase == "wait") return void (mate != "ready" && Game.unseal() && say("undo"));
    if (!Game.planning()) return;
    pick = null;
    if (kit().open) kit().shut();
    UI.end(kit().sure);
  }
  const DO = {
    ok,
    back,
    next,
    ready,
    menu() {
      const { open, show } = kit();
      if (!Game.S || Game.phase == "over") return;
      if (!open) Game.cancel();
      show(open || "cmd");
      open ? (pick = null) : enter("panel");
    },
    undo() {
      if (pick && pick.box == "dos") pick = null;
      const was = Game.l;
      if (!Game.undo()) return;
      say("undo");
      // Der Cursor zeigt, wessen Befehl zurück ist: Oft liegt das Feld längst außerhalb des Bilds
      const q = was.find((x) => !Game.l.includes(x)) || Game.l.find((x) => !was.includes(x)),
        at = q && (q.u != null ? Rules.byId(Game.S, q.u) : q);
      if (at && at.c != null && !pick) Input.point(at.c, at.r, 1);
    },
    hold() {
      if (Game.phase != "plan") return;
      if (!(Game.sel && Game.sel.u && !Game.sel.foe) && Game.hov) {
        const u = Game.unitAt(Game.hov.c, Game.hov.r);
        if (u && u.p == on) Game.pickUnit(u);
      }
      const u = Game.sel && !Game.sel.foe && Game.sel.u;
      if (!u) return Game.toast("Choose one of your units first.", "no");
      pick = null;
      UI.toggle(Game.orderOf(u) ? "drop" : "hold");
    },
    map: () => Input.overview(),
    threat: () => UI.toggle("danger"),
    in: () => View.cam.zoom(1.25, innerWidth / 2, innerHeight / 2),
    out: () => View.cam.zoom(0.8, innerWidth / 2, innerHeight / 2),
    p1: () => power(0),
    p2: () => power(1),
    p3: () => power(2),
    staff: () => UI.toggle("staff"),
    hq() {
      const t = Game.S.G.find((t) => t.t == "H" && t.o == on);
      if (t) say("select"), Input.point(t.c, t.r, 1), View.cam.to(t.c, t.r, { ms: 420 });
    },
    pause: () => send({ k: "menu" }),
  };
  /** Befehl aus einer Zeile des Befehlsmenüs. */
  function run(c) {
    kit().shut();
    pick = null;
    DO[c]();
  }
  function power(i) {
    if (Game.phase != "plan") return;
    if (!Game.S.co[on]) return Game.toast("There is no commander here to ask.", "no");
    if (kit().open) kit().shut(), (pick = null);
    const W = CO[Game.S.co[on]].pw,
      w = W[i],
      was = Game.l.find((q) => q.t == "p" && q.i != i);
    if (Game.power(i) && Game.l.some((q) => q.t == "p" && q.i == i)) Game.toast(`${w.n}${was ? ` instead of ${W[was.i].n}` : ""}: ${w.d}`);
    // Gezielt wird auf Gegner, also beginnt der Cursor beim nächsten
    if (Game.sel && Game.sel.pw === i) {
      pick = null;
      if (!Game.hov) home();
      aim = Game.hov;
      if (aim && prey(aim).length) next();
    }
  }
  function command(m) {
    if (!Game.S) return;
    if (Cinema.active) return void (/^(ok|back|next|ready)$/.test(m.c) && Cinema.skip());
    if (Game.phase == "play") return void (m.c == "ok" || m.c == "next" ? Game.skip(1) : m.c == "ready" && Game.skip(2));
    // Auf die Rückfrage vor dem Abschließen antwortet nur dieselbe Taste noch einmal; mit allem anderen geht das Planen weiter
    if (kit().sure && !/^(ready|back)$/.test(m.c)) kit().sure = 0;
    if (m.c == "step") step(m);
    else DO[m.c] && DO[m.c]();
  }

  // ---------- Fußleiste ----------
  // Aufschrift von OK auf einem Knopf, dessen data-a so beginnt
  const TWIN = { undo: "redo", redo: "undo" },
    KNOB = { build: "Build", unload: "Unload", stay: "Keep aboard", hold: "Stay put", drop: "Withdraw", remove: "Withdraw", clear: "Withdraw", jump: "Show", alert: "Show", again: "Watch" },
    sheet = () => kit().E[pick.box].querySelector(".scroll") || kit().E[pick.box];
  const kbd = (t) => `<kbd>${kit().esc(t)}</kbd>`,
    key = (c) => kbd(L[c] || ""),
    cross = () => kbd((L.up == "↑" ? ["left", "up", "down", "right"] : ["up", "left", "down", "right"]).map((c) => L[c] || "").join("")),
    tip = (k, t, turns) => `<span class="h-key">${k}<span${turns ? ' class="h-verb"' : ""}>${t}</span></span>`;
  /** Was die Tasten gerade bewirken, und ob man fertig ist. */
  function act() {
    const { E, put, hide, many, ic, emb, sure, open } = kit(),
      k = Game.phase,
      s = Game.sel,
      foe = FACTION[3 - on].s,
      M = Game.S && Game.S.mp == on;
    let l = [],
      r = "";
    if (k == "plan") {
      const I = Game.idle(),
        n = I.length,
        u = s && !s.foe && s.u,
        still = u && Game.holds(u),
        // X lässt sie stehen oder nimmt zurück, was befohlen ist
        hold = u && (still || Game.orderOf(u) ? [[key("hold"), "Withdraw"]] : I.some((x) => x.id === u.id) ? [[key("hold"), M ? "Stay put" : "Hold fire"]] : []);
      if (sure) l = [[key("next"), "Show me"], [key("back"), "Not yet"]];
      else if (pick) {
        const a = shown ? shown.dataset.a : "",
          t = /^hit:/.test(a) ? (shown.matches(".h-set") ? "Withdraw" : "Attack") : KNOB[a.replace(/:.*/, "")] || "Confirm",
          b = sheet();
        l = [...(shown ? [[cross(), "Choose"], [key("ok"), !M && t == "Stay put" ? "Hold fire" : t]] : b.scrollHeight > b.clientHeight + 4 ? [[cross(), "Read on"]] : []), [key("back"), "Back"]];
      } else if (s && s.pw != null) l = [[cross(), "Aim"], [key("ok"), "Confirm"], [key("next"), "Next target"], [key("back"), "Back"]];
      else if (s && s.un != null) l = [[cross(), "Other hex"], [key("ok"), "Go ashore"], [key("back"), "Back"]];
      else if (aims()) l = [[cross(), "Targets"], [key("ok"), "Attack"], ...hold, [key("back"), "Back"]];
      else if (u) l = [[cross(), "Cursor"], [key("ok"), verb()[1], 1], ...hold, [key("back"), "Back"]];
      else l = [[cross(), "Cursor"], [key("ok"), verb()[1], 1], [key("next"), "Next unit"], [key("menu"), "Commands"]];
      const calm = Game.S.U.some((x) => x.p == on && Game.holds(x));
      r = `<div class="h-ready">${key("ready")}<span><b>${sure ? "Commit anyway" : "Ready"}</b><small class="num">${n ? `${many(n, "unit")} without orders` : Game.l.length ? many(Game.l.length, "order") + " given" : calm ? "Everyone stands by" : "Nothing to order"}</small></span></div>`;
    } else if (k == "wait") {
      const go = mate == "ready"; // Beide sind so weit, gleich läuft die Runde
      if (!go) l = [[key("ready"), "Not yet, let me think"], [cross(), "Look around"], [key("menu"), "Commands"]];
      r = `<div class="h-ready h-done">${ic("check")}<span><b>Ready</b><small>${go ? "So is " + foe : foe + " is still planning"}</small></span></div>`;
    } else if (k == "play" && !through) l = [[key("ok"), "Next"], [key("ready"), "Skip the round"]];
    else if (k == "play" && mate == "watch") r = `<div class="h-ready h-done">${ic("eye")}<span><b>One moment</b><small>${foe} is still watching</small></span></div>`;
    put(E.act, `<div class="h-legend">${l.map((x) => tip(...x)).join("")}</div>` + (k == "plan" && mate == "ready" ? `<div class="h-mate">${emb(3 - on)}${ic("check")}<span>${foe} is ready</span></div>` : "") + r);
    // In kleinen Fenstern nimmt der Haken des anderen den Aufschriften den Platz: Dann rücken sie zusammen
    const b = E.act.firstChild;
    b.classList.remove("h-tight");
    if (b.scrollWidth > b.clientWidth) b.classList.add("h-tight");
    E.act.dataset.k = k;
    hide(E.sure, !(k == "plan" && sure));
    if (k == "plan" && sure)
      put(E.sure, `<p><b>${many(sure, "unit has", "units have")} no orders.</b> ${Game.role() == "M" ? `${sure == 1 ? "It stays" : "They stay"} put. Land units dig in.` : `${sure == 1 ? "It holds its" : "They hold their"} fire.`}</p>`);
  }

  // ---------- Befehlsmenü ----------
  /** Alles, wofür es keine eigene Taste braucht, dazu die Tasten zum Nachlesen. */
  function menu() {
    const { bt, ic, alerts } = kit(),
      plan = Game.planning(),
      n = plan ? Game.idle().length : 0,
      co = Game.S.co || [],
      go = (a, i, t, k = "", off) => bt(a, "h-line2 h-cmd", `${i.startsWith("<") ? i : ic(i)}<span>${t}</span>${k}`, off ? "disabled" : ""),
      num = (n) => ` <span class="dim num">${n}</span>`;
    return [
      "Commands",
      (plan
        ? go("seat:next", "next", "Next unit without orders" + num(n), key("next"), !n) +
          go("seat:staff", "chat", "Let your staff fill in the rest", "", !n) +
          (co[on] ? go("panel:co", "cp", "Commander orders", ["p1", "p2", "p3"].map(key).join("")) : "") +
          go("panel:orders", "flag", "Orders given" + num(Game.l.length), "", !Game.l.length) +
          go("undo", "undo", "Undo", key("undo"), !Game.canUndo()) +
          go("redo", "redo", "Redo", "", !Game.canRedo()) +
          alerts.map(([a, i, t]) => go(a, i, t)).join("") +
          go("seat:threat", "target", Game.danger ? "Hide enemy reach" : "Show enemy reach", key("threat"))
        : "") +
        go("seat:map", "map", "Whole map, and back", key("map")) +
        go("seat:in", "plus", "Closer, farther", key("in") + key("out")) +
        go("seat:hq", "star", "Go to your headquarters") +
        go("panel:tide", "tide-mid", "Tide and weather") +
        (co[3 - on] ? go("panel:foe", "eye", "Enemy commander") : "") +
        go("panel:goals", "flag", "Objectives") +
        go("panel:log", "log", "Battle log") +
        go("seat:pause", "menu", "Pause, save, settings", `<kbd>Esc</kbd>`),
    ];
  }

  // ---------- Anbindung ----------
  function start() {
    addEventListener("message", heard);
    // Der Ton gehört dem Tisch: Er mischt beide Plätze
    Sfx.play = (n, o) => void send({ k: "snd", n, o });
    Sfx.at = (n, c, r, o = {}) => {
      const e = View.ear ? View.ear(c, r) : { pan: 0, gain: 1 },
        g = (o.gain ?? 1) * e.gain;
      if (g > 0.02) send({ k: "snd", n, o: { ...o, pan: (o.pan || 0) + e.pan, gain: g, far: 1 - Math.max(0, Math.min(1, e.gain)) } });
    };
    Game.on("start", () => ((mate = ""), (pick = null), (hold = false)));
    Game.on("round", () => ((through = true), kit().need("act")));
    Game.on("phase", (k) => {
      through = false;
      from = null;
      if (k != "plan") pick = null;
      if (k != "plan" || came == Game.S.rd) return;
      came = Game.S.rd;
      const M = Game.role() == "M";
      if (late) kit().banner({ k: "line", p: on, i: kit().SIGN[M ? "M" : "A"], t: M ? "You move" : "You attack", s: `Round ${came}. ${M ? "They attack." : "They move."}`, hold: 1500 });
      late = false;
      seek = true;
    });
    Game.on("missed", () => (late = true));
    Game.on("sel", () => kit().need("act panel"));
    Game.on("hover", () => kit().need("act"));
    Game.on("crash", () => send({ k: "lost" }));
    send({ k: "hello" });
  }
  let done = 0; // gemeldeter Anteil des Ladens
  return {
    on,
    start,
    act,
    menu,
    run,
    /** Aufschrift der eigenen Taste für den Befehl c. */
    key,
    bar(v) {
      if (v - done < 0.02 && v < 1) return;
      done = v;
      send({ k: "load", v });
    },
    ready: () => send({ k: "drawn" }),
    /** Akzent der Musik: Auch die spielt am Tisch, und wer nur die letzte Runde noch einmal ansieht, stört den anderen damit nicht. */
    sting: (n) => Game.encore || send({ k: "sting", n }),
    /** Diese Hälfte kommt nicht in Gang. */
    fail: () => send({ k: "fail" }),
    /** Hier geht es nur mit der flachen Karte weiter, siehe Split. t: was dazu zu sagen ist; weak: Es liegt am Gerät. */
    flat: (t, weak) => send({ k: "flat", t, weak }),
    /** Der Cursor steckt gerade in einer Tafel; der auf der Karte tritt zurück. */
    get aside() {
      return !!pick;
    },
    get rest() {
      return rest;
    },
    /** Am Tisch ist ein Menü offen: Auch das Abspielen in dieser Hälfte wartet. */
    get hold() {
      return hold;
    },
    frame() {
      if (seek && !View.cam.busy && !Cinema.active) {
        seek = false;
        if (Game.phase == "plan" && !(Game.hov && inside(Game.hov))) home();
      }
      glow();
      clear();
      if (wake && !--wake) send({ k: "awake" });
    },
    /** Für die Selbsteinstellung der Grafik: an den anderen Platz · ins Profil. */
    share: (m) => send({ k: "pace", ...m }),
    note: (name, o) => send({ k: "note", name, o }),
  };
})();
