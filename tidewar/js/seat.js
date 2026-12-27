// Ein Platz am geteilten Bildschirm (Bauplan §23): das Spiel in einem Rahmen, ganz mit der Tastatur bedient.
//
// Der Rahmen bekommt weder Maus noch Tastaturfokus; der Tisch (split.js) schickt, was die Tasten bedeuten: step ist ein Schritt, go
// die Aktionstaste angetippt, up left right down sie mit einer Richtung dazu, und bei wheel hält sie jemand. Wohin ein Schritt
// führt, hängt davon ab, wo der Cursor steckt:
//   map    auf der Karte, von Feld zu Feld
//   aim    er springt von Ziel zu Ziel: Gegner in Reichweite oder Felder zum Ausladen
//   list   er wandert durch die Knöpfe einer Tafel: Bauliste, Schützen, Befehlsmenü
// Knöpfe drückt er wie eine Maus (click), deshalb gilt überall derselbe Weg wie sonst im Spiel (ACT in ui.js).
//
// Was die Aktionstaste gerade bewirkt, steht an einer einzigen Stelle: ways(). Daraus entstehen die Fußleiste und das Rad um den
// Cursor, und genau das geschieht dann auch.
//
//   Seat.on           Nummer dieses Platzes; 0: Diese Seite ist keiner
//   Seat.start()      meldet sich beim Tisch · bar(v) Fortschritt beim Laden · ready() Das erste Bild steht
//   Seat.frame()      jedes Bild · rest: Der Platz ruht und zeichnet nichts
//   Seat.act() menu() Fußleiste mit Rad und Befehlsmenü, von ui.js gezeichnet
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
    past = null, // Lage vor dem letzten Schritt { h, pick, sel, open, sure }, falls er schon zur Aktionstaste gehörte oder schräg gemeint war
    wheel = false, // Das Rad ist offen
    deaf = false, // Die letzte Richtung hat darin gewählt: Solange sie gehalten wird, steuert sie nicht auch noch den Cursor
    when = 0, // So spät war es, als die Taste gedrückt wurde, deren Befehl gerade ausgeführt wird
    shut = { t: "", on: -1e9, at: -1e9 }, // → mit der Aktionstaste: was es zuletzt bewirkte, seit wann das zu sehen ist und wann es zuletzt kam, siehe way()
    lit = "", // Befehl, dessen Taste in der Fußleiste gleich aufleuchtet
    shown = null, // Knopf, der gerade hervorgehoben ist
    told = "", // Tafel und Knopf, zu denen die Fußleiste passt
    came = 0, // Runde, die schon angekündigt wurde
    seek = false, // Der Cursor sucht sich noch eine Stelle, siehe settle()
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
      if (hold || rest) spread(false);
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
  /** Aus den Punkten l den nächsten in Richtung (x, y) von a aus; liegt dort keiner, den fernsten auf der anderen Seite. arc: Auf der
      Karte liegt am nächsten, wohin der kleinste Bogen führt, der in dieser Richtung losgeht. So bleibt mit den vier Richtungen kein
      Ziel zwischen anderen unerreichbar. Rund um einen Transporter ist er überallhin gleich groß: Dann geht es geradeaus. In Tafeln
      zählt die Zeile mehr. */
  function hop(l, a, x, y, arc) {
    const n = hypot(x, y);
    let best = null,
      low = Infinity;
    for (const b of l) {
      const dx = b.x - a.x,
        dy = b.y - a.y,
        far = (dx * x + dy * y) / n, // in der Richtung
        off = abs(dx * y - dy * x) / n; // daneben
      if (hypot(dx, dy) < 1e-3) continue;
      const s = far > 1e-3 ? far + (arc ? (off * off) / far + off * 0.1 : off * 2.2) : 1e6 + far - off;
      if (s < low) (low = s), (best = b);
    }
    return best;
  }
  const spot = (h) => {
    const [x, y] = Hex.pos(h.c, h.r);
    return { x, y, c: h.c, r: h.r };
  };
  /** Wo ein Schritt beginnt. Wird aus zwei geraden ein schräger (fix), beginnt er, wo der erste begann. */
  const base = (fix) => (fix && past && past.h) || Game.hov;
  /** Ein Schritt auf der Karte. Hoch und runter hat ein Sechseck kein Nachbarfeld: Gerade geht es über die Felder derselben
      Spalte, die abwechselnd links und rechts liegen. */
  function walk(x, y, fix) {
    const V = Game.phase == "plan" ? Game.S : Game.V,
      h = base(fix);
    if (!h) return home();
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
      if (!f || f.idle) return -1e6; // Dort ist schon alles getan
      const v = UN[e.k].c / Rules.mhp(e);
      return Math.min(f.n, f.had) * v * (f.had > 0 && f.rest <= 0 ? 1.6 : 1) - f.q * (UN[u.k].c / Rules.mhp(u)) * 0.6;
    };
    return l.find((e) => q && q.t == "a" && q.e === e.id) || [...l].sort((a, b) => worth(b) - worth(a))[0];
  }
  /** Zu Rundenbeginn kommt der Cursor, sobald die Kamera ruht, dorthin, wo es etwas zu tun gibt, wenn er nicht ohnehin mitten im Bild
      steht. Wer schon vorher loslegt (now), behält ihn, sonst spränge er ihm unter den Fingern weg; nur wenn er gar nicht zu sehen
      ist, kommt er auch dann. Liefert, ob er gesprungen ist. */
  function settle(now) {
    if (!seek) return false;
    seek = false;
    const h = Game.hov,
      p = h && View.project(h.c, h.r),
      seen = now ? p && p[0] > 0 && p[1] > 0 && p[0] < innerWidth && p[1] < innerHeight : h && inside(h);
    if (Game.phase != "plan" || seen) return false;
    home();
    return true;
  }
  let seen = "", // Lage, in der schon nachgesehen ist
    room = 0; // Breite der Karteikarte oben rechts
  /** In einer Hälfte nehmen die Blätter in den oberen Ecken viel Platz weg: Verdeckt eins den Cursor, rückt die Karte beiseite,
      am rechten Kartenrand auch über ihn hinaus. Ebenso, wenn die Gefechtsvorschau auf dem eigenen Schützen liegt. */
  function clear() {
    if (Input.far) return; // Wer die ganze Karte sehen will, sieht sie ganz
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
  function step({ x, y, d, fix, on: down }) {
    if (wheel) {
      // Das Rad ist offen: Die erste Richtung wählt darin
      if (!d || fix || (d[0] && d[1])) return;
      deaf = true;
      return way(d[1] < 0 ? "up" : d[1] ? "down" : d[0] < 0 ? "left" : "right");
    }
    if (d && !fix) (deaf = false), (past = { h: Game.hov, pick: pick && { ...pick }, sel: Game.sel, open: kit().open, sure: kit().sure });
    if (deaf) return;
    if (kit().sure) {
      if (down) return; // Er hält die Aktionstaste noch und hat zweimal gedrückt: Das ist keine Antwort
      kit().sure = 0; // Wer weitersteuert, plant weiter
    }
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
      else if (!at && b) sheet().scrollBy({ top: b * 80, behavior: "smooth" }); // eine Tafel nur zum Lesen
      else if (d && a < 0) back(); // Links neben der Liste liegt die Karte
      return;
    }
    const l = aims();
    if (l && Game.hov) {
      const at = spot(base(fix)),
        [a, b] = fix || !d ? [x, y] : d,
        to = l.length > 1 && hop(l.map(spot), at, a, b, true);
      if (to) Input.point(to.c, to.r);
      return;
    }
    walk(x, y, fix);
  }
  /** Nimmt den letzten Schritt zurück, samt allem, was er geschlossen hat: Die Richtung gehörte schon zur Aktionstaste. */
  function rewind() {
    if (!past) return;
    const { h, sel, open, sure } = past,
      still = kit().open == open && Game.sel == sel;
    if (kit().open != open) open ? kit().show(open) : kit().shut();
    if (Game.sel != sel) Game.select(sel);
    pick = past.pick;
    if (still) glow(); // Gedrückt wird der Knopf, auf dem er stand. Eine Tafel, die erst wieder aufgeht, zeichnet das nächste Bild
    if (h) Input.point(h.c, h.r, 1);
    if (sure) kit().sure = sure;
  }

  // ---------- Befehle ----------
  /** Hat der Transporter u jemanden an Bord, der noch nicht aussteigen soll? */
  const crew = (u) => Plan.riders(Game.S, Game.l, u).some((x) => !Game.l.some((q) => q.t == "u" && q.id === x.id));
  /** Was ein Tipp auf dem Feld unter dem Cursor bewirkt: [Art, Aufschrift]. Danach richten sich ok() und ways(). */
  function verb() {
    const h = Game.hov,
      o = h && Game.look(h.c, h.r),
      s = Game.sel,
      plan = Game.phase == "plan",
      M = plan && Game.role() == "M";
    if (!o) return ["", "Select"];
    if (plan && s && s.un != null) return ["", "Go ashore"];
    if (plan && s && s.pw != null) return ["", "Confirm"];
    const u = o.u,
      site = plan && Game.yard(o.t);
    if (plan && s && s.u && !s.foe && s.u.p == on) {
      const self = u && u.id === s.u.id,
        q = Game.orderOf(s.u),
        [c, r] = q && q.t == "m" && q.on == null ? q.path[q.path.length - 1] : [];
      // Wer Leute an Bord hat, entlässt sie dort, wo er steht oder nach seinem Befehl ankommt
      if (M && (self || (c == h.c && r == h.r)) && crew(s.u)) return ["more", "Unload…"];
      if (self) return M && site && Plan.leaving(Game.l, u) ? ["", "Build…"] : ["back", "Back"];
      if (o.move) return ["", o.move.on != null ? "Board" : "Go there"];
      if (M && !u && !site) return ["no", "Out of reach"];
    }
    if (u) return ["", u.p == on ? "Select" : plan && !M ? "Target" : "Look"];
    return site ? (M ? ["", "Build…"] : ["late", "Actions"]) : ["wheel", "Actions"];
  }
  function ok() {
    if (pick) {
      if (!shown) return back();
      const a = shown.dataset.a,
        at = pick,
        was = kit().open,
        old = Game.l,
        l = JSON.stringify(old);
      shown.click();
      if (TWIN[a]) {
        // Der Cursor zeigt, wessen Befehl es war: Oft liegt das Feld längst außerhalb des Bilds
        const q = old.find((x) => !Game.l.includes(x)) || Game.l.find((x) => !old.includes(x)),
          at = q && (q.u != null ? Rules.byId(Game.S, q.u) : q);
        if (at && at.c != null) Input.point(at.c, at.r, 1);
      }
      if (pick !== at) return; // Der Befehl hat den Cursor schon selbst dorthin gebracht, wo es weitergeht
      if (pick.box == "panel") {
        if (kit().open != was) kit().open ? enter("panel") : (pick = null);
        else if (/^(jump|alert):/.test(a)) {
          // Die Karte zeigt jetzt die Stelle, und dort geht es weiter
          const [c, r] = a[0] == "j" ? a.slice(5).split(",").map(Number) : [Game.sel.c, Game.sel.r],
            { u, v } = (a[0] == "a" && kit().alert) || {};
          kit().shut();
          if (v) return port(v), enter("dos", "stay:" + u.id); // Wer erst noch an Land geht, bleibt mit einem Tipp an Bord
          Input.point(c, r, 1);
          lead();
        }
        if (Game.sel && Game.sel.pw != null) kit().shut(), target();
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
    if (k == "late") Game.toast("You can only build in the round in which you move.", "no");
    if (k == "late" || k == "wheel") return spread(true);
    if (k == "back") return back();
    if (k == "no") return Game.toast(Game.why(was.u, h.c, h.r), "no");
    if (k == "more" && knobs("dos").length) return say("tick"), enter("dos");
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
  let aim = null; // Feld, auf dem das Zielen eines Kommandeursbefehls begann
  /** Gegner, die der gewählte Kommandeursbefehl treffen kann, vom Feld a aus der nächste zuerst. */
  function prey(a) {
    const turn = CO[Game.S.co[on]].pw[Game.sel.pw].fx.some((f) => f.t == "defect");
    return Rules.foes(Game.S, on)
      .filter((u) => !turn || Sim.defectable(Game.S, on, u))
      .sort((u, v) => Hex.dist(u, a) - Hex.dist(v, a) || u.id - v.id);
  }
  const mark = (u) => u && (say("select"), Input.point(u.c, u.r, 1));
  /** Ein Kommandeursbefehl will ein Ziel. Gezielt wird auf Gegner, also beginnt der Cursor beim nächsten; steht er schon auf
      einem, bleibt er dort. */
  function target() {
    pick = null;
    if (!Game.hov) home();
    aim = Game.hov || { c: 0, r: 0 };
    mark(prey(aim)[0]);
  }
  /** Der nächste Gegner dafür. */
  function hunt() {
    const l = prey(aim),
      h = Game.hov;
    mark(l[(l.findIndex((u) => h && u.c == h.c && u.r == h.r) + 1) % l.length]);
  }
  /** Wählt die eigene Einheit u: Jetzt zeigt die Karte, wohin sie ziehen oder worauf sie schießen kann. */
  function grasp(u) {
    Game.pickUnit(u);
    say("select");
    lead();
  }
  /** Nächste Einheit ohne Befehl, vom Cursor aus gesehen. */
  function next() {
    pick = null;
    if (kit().open) kit().shut();
    const s = Game.next(false, Game.hov);
    if (!s) return;
    say("select");
    Input.point(s.c, s.r, 1);
    lead();
  }
  function ready() {
    if (Game.phase == "wait") return void (mate != "ready" && Game.unseal() && say("undo"));
    if (Game.planning()) UI.end(kit().sure);
  }
  /** Ganze Karte, und zurück. */
  function sight() {
    Input.overview();
    seen = "";
    say("tab");
  }
  /** Freie Werften, in denen das Geld für etwas reicht, vom Cursor aus die nächste zuerst. */
  function yards() {
    const S = Game.S,
      h = Game.hov || { c: 0, r: 0 };
    return Plan.sites(S, on, Game.l)
      .filter((t) => Game.yard(t) && Rules.yard(S, t, on).some((k) => Rules.price(S, on, k) <= Game.funds(on)))
      .sort((a, b) => Hex.dist(a, h) - Hex.dist(b, h));
  }
  /** Öffnet die Bauliste der Werft t. */
  function site(t) {
    Game.pickSite(t);
    say("select");
    Input.point(t.c, t.r, 1);
    lead();
  }
  /** Lebenspunkte, um die es bringt, wenn die eigene Einheit u in dieser Runde nichts tut. */
  function mends(u) {
    if (u.hp >= Rules.mhp(u)) return 0;
    const S = Plan.after(Game.S, on, Game.l).S,
      x = Rules.byId(S, u.id);
    if (!x || x.in != null) return 0;
    // Wer zieht, ist nicht mehr dort, wo es etwas gibt; wer nur schießt, bleibt im Hafen und neben dem Pionier
    return Rules.mend(S, x, true) - (Game.role() == "M" ? 0 : Rules.mend(S, x, false));
  }
  /** Was die eigene Einheit u außer Ziehen und Schießen kann, als Eintrag für ways(). Nichts, wenn es da gerade nichts gibt. */
  function other(u) {
    const M = Game.role() == "M",
      held = () => Game.sel && Game.sel.u && Game.sel.u.id === u.id;
    if (M && crew(u))
      return {
        i: "flag",
        t: "Unload…",
        s: "who is aboard",
        f() {
          if (!held()) Game.pickUnit(u);
          say("tick");
          enter("dos");
        },
      };
    if (Game.orderOf(u) || Game.holds(u))
      return {
        i: "undo",
        t: "Withdraw",
        s: "its order",
        f() {
          const sel = held();
          if (Game.drop(u)) say("undo");
          if (sel) Game.pickUnit(u), lead();
        },
      };
    if (!Game.idle().some((x) => x.id === u.id)) return null;
    const hp = mends(u);
    return {
      i: hp ? "heal" : M ? (UN[u.k].land ? "dig" : "lock") : "cross",
      t: hp ? "Repair" : M ? "Stay put" : "Hold fire",
      s: hp ? `+${hp} HP, ${M ? "stays put" : "holds fire"}` : M && UN[u.k].land ? "and dig in" : "this round",
      f() {
        if (Game.hold(u)) say("order");
        if (held()) Game.cancel(); // fertig mit ihr, wie nach jedem Befehl
      },
    };
  }
  /** Der letzte Befehl, der auf das Feld h führt, als Eintrag für ways(): So ist gleich zurückgenommen, was eben danebenging. */
  function undo(h) {
    const u = Game.unitAt(h.c, h.r),
      at = (c, r) => c == h.c && r == h.r,
      q = [...Game.l].reverse().find((q) => (q.t == "m" ? at(...q.path[q.path.length - 1]) : q.t == "a" ? u && q.e === u.id : at(q.c, q.r)));
    return q && { i: "undo", t: "Withdraw", s: { m: "the move", a: "the attack", u: "the landing", b: "the order", p: "the power" }[q.t], f: () => Game.remove(q) && say("undo") };
  }
  /** Öffnet die Liste aller Befehle. */
  function list() {
    if (Game.sel) Game.cancel();
    kit().show("cmd");
    enter("panel");
  }
  /** Alles, was die Aktionstaste gerade bewirkt: angetippt (go) und mit jeder Richtung. i Zeichen, t Aufschrift, s Zusatz, f Wirkung;
      off sagt, warum es gerade nicht geht. Die Richtungen behalten ihren Sinn: ↑ zieht oder greift an, ← ist alles andere, was hier
      zu tun ist, → schließt ab, ein Stück oder die ganze Runde, und ↓ zeigt die Karte. */
  function ways() {
    const { sure, SIGN } = kit(),
      k = Game.phase,
      s = Game.sel,
      h = Game.hov;
    if (k != "plan" && k != "wait") return {};
    const M = Game.role() == "M",
      sign = SIGN[M ? "M" : "A"],
      o = h && Game.look(h.c, h.r),
      out = { i: "back", t: "Back", f: back },
      down = Input.far ? { i: "zoom", t: "Back in", s: "at the cursor", f: sight } : { i: "map", t: "Whole map", s: "and back in", f: sight };
    if (sure) {
      const go = { i: "eye", t: "Show me", s: "the next of them", f: () => ((kit().sure = 0), next()) };
      return { go, up: go, left: { i: "cross", t: "Not yet", s: "keep planning", f: back }, right: { i: "end", t: "Commit anyway", s: "they do nothing", f: ready }, down };
    }
    if (pick) {
      const go = shown ? { i: "check", t: knob(shown), f: ok } : { ...out },
        l = pick.box == "dos" && s && s.site ? yards().filter((t) => t.c != s.site.c || t.r != s.site.r) : [];
      return { go, up: shown && go, left: l.length ? { i: "build", t: "Next yard", s: Rules.called(Game.S, l[0], l[0].t), f: () => site(l[0]) } : null, right: out, down };
    }
    const [kind, t] = verb(),
      tap = { t, f: ok },
      all = { i: "menu", t: "Commands…", s: "everything else", f: list };
    if (k == "wait") return { go: tap, left: all, right: s ? out : mate == "ready" ? null : { i: "undo", t: "Not yet", s: "let me think", f: ready }, down };
    if (s && s.pw != null) {
      const go = { i: "target", ...tap };
      return { go, up: go, left: prey(h || { c: 0, r: 0 }).length > 1 ? { i: "next", t: "Next target", f: hunt } : null, right: out, down };
    }
    if (s && s.un != null) {
      const go = { i: "flag", ...tap };
      return { go, up: go, right: out, down };
    }
    const mine = s && s.u && !s.foe && s.u.p == on ? s.u : null,
      u = o && o.u && o.u.p == on ? o.u : null, // die eigene Einheit unter dem Cursor
      idle = Game.idle(),
      free = u && idle.some((x) => x.id === u.id),
      n = idle.filter((x) => !mine || x.id !== mine.id).length,
      none = !M && !Game.l.length && !n,
      go = aims() ? { i: "attack", t: "Attack", f: ok } : tap,
      far = {
        i: sign,
        t: mine ? "Next unit" : M ? "Move" : "Attack",
        s: n > 1 ? `next of ${n} units` : n ? "one unit left" : none ? "no target in range" : "all set",
        f: next,
        off: n ? "" : none ? "Nobody has a target in range." : `Every ${mine ? "other " : ""}unit has its orders.${mine ? "" : ` ${L.go} + ${L.right} when you are done.`}`,
      };
    if (M && yards().length) Object.assign(all, { i: "build", t: "Build…", s: "and all commands" });
    return {
      go,
      up:
        aims() || (mine && o && o.move && kind != "more") // Wer angekommen ist und nur noch jemanden absetzt, hat seinen Zug schon
          ? { ...go, i: sign }
          : !mine && u && (free || (!n && (Game.orderOf(u) || Game.holds(u))))
            ? { i: sign, t: M ? "Move" : "Attack", s: free ? "this unit" : "this unit again", f: () => grasp(u) }
            : far,
      left:
        (mine
          ? other(mine)
          : M && o && Game.yard(o.t) && (!o.u || Plan.leaving(Game.l, o.u))
            ? { i: "build", t: "Build…", s: Rules.called(Game.S, o.t, o.t.t), f: () => site(o.t) }
            : (u && other(u)) || (h && undo(h))) || all,
      right: s ? out : { i: "end", t: "Ready", s: idle.length ? `${idle.length} without orders` : "all set", f: ready },
      down,
    };
  }
  /** Führt aus, was die Aktionstaste mit der Richtung c gerade bedeutet. */
  function way(c) {
    const w = ways()[c];
    spread(false);
    if (c == "right") {
      // → heißt je nach Lage „zurück“ oder „fertig“: Wer zweimal schnell zurückwill oder darauf hämmert, soll nicht abschließen.
      // Zurück geht es immer
      const t = w ? w.t : "",
        gap = when - shut.at;
      shut.at = when;
      if (t != shut.t && w && w.f != back && (gap < 300 || when - shut.on < (kit().sure ? 350 : 600))) return;
      shut.t = t;
      shut.on = performance.now(); // Erst jetzt ändert sich, was es bewirkt, auch wenn der Druck schon länger her ist
    }
    if (!w) return say("deny");
    lit = c;
    kit().need("act");
    w.off ? Game.toast(w.off, "no") : w.f();
  }
  /** Öffnet oder schließt das Rad: rund um den Cursor in jeder Richtung, was sie mit der Aktionstaste bewirkt. */
  function spread(v) {
    if (wheel == v || (v && !/^(plan|wait)$/.test(Game.phase))) return;
    wheel = v;
    if (v) say("tab");
    kit().need("act");
  }
  // Zeilen des Befehlsmenüs, für die es sonst keinen Knopf gibt
  const DO = {
    yard: (v) => site(Rules.tile(Game.S, ...v.split(",").map(Number))),
    staff: () => UI.toggle("staff"),
    threat: () => UI.toggle("danger"),
    here: () => Game.hov && (say("select"), Game.select({ tile: Rules.tile(Game.S, Game.hov.c, Game.hov.r), ...Game.hov })),
    in: () => View.cam.zoom(1.25, innerWidth / 2, innerHeight / 2),
    out: () => View.cam.zoom(0.8, innerWidth / 2, innerHeight / 2),
    hq() {
      const t = Game.S.G.find((t) => t.t == "H" && t.o == on);
      if (t) say("select"), Input.point(t.c, t.r, 1), Input.far || View.cam.to(t.c, t.r, { ms: 420 });
    },
    pause: () => send({ k: "menu" }),
  };
  /** Befehl aus einer Zeile des Befehlsmenüs. */
  function run(a) {
    const [c, v] = a.split(":");
    // Näher heran will man oft mehr als ein Mal: Dafür bleibt es offen
    if (!/^(in|out)$/.test(c)) kit().shut(), (pick = null);
    DO[c](v);
  }
  function command(m) {
    if (!Game.S) return;
    const { c } = m;
    when = performance.now() - (m.age || 0);
    if (Cinema.active) return void (/^(go|right)$/.test(c) && Cinema.skip());
    if (Game.phase == "play") return void (c == "go" ? Game.skip(1) : c == "right" && Game.skip(2));
    // Was dort geschähe, wohin er eben erst gesprungen ist, hat niemand gemeint: Dann zeigt er sich nur
    if (settle(true) && /^(step|go|left)$/.test(c)) return;
    if (c == "step") return step(m);
    if (c == "wheel") return spread(true);
    if (c == "go") {
      const was = wheel;
      spread(false);
      if (was && !m.over) return say("tick"); // Noch ein Tipp schließt das Rad
    } else if (m.fix) {
      // Die Richtung kam einen Wimpernschlag vor der Aktionstaste und hat schon etwas bewegt: Das gehörte nicht dazu
      if (deaf) return;
      rewind();
    }
    way(c);
  }

  // ---------- Fußleiste und Rad ----------
  // Aufschrift eines Knopfs, dessen data-a so beginnt
  const TWIN = { undo: "redo", redo: "undo" },
    KNOB = { build: "Build", unload: "Unload", stay: "Keep aboard", hold: "Stay put", drop: "Withdraw", remove: "Withdraw", clear: "Withdraw", jump: "Show", alert: "Show", again: "Watch", panel: "Open", seat: "Choose" },
    sheet = () => kit().E[pick.box].querySelector(".scroll") || kit().E[pick.box];
  /** Was ein Tipp auf dem Knopf n einer Tafel bewirkt. */
  function knob(n) {
    const a = n.dataset.a;
    if (/^(hit|build|power):/.test(a) && n.matches(".h-set, .h-p-plan")) return "Withdraw";
    if (a.startsWith("hit:")) return "Attack";
    if (a == "hold" && Game.role() != "M") return "Hold fire";
    return KNOB[a.replace(/:.*/, "")] || "Confirm";
  }
  const kbd = (t) => Split.kbd(t),
    WAYS = ["up", "left", "right", "down"];
  /** Unten steht immer, was die Aktionstaste gerade bewirkt, angetippt und mit jeder Richtung: links ←, in der Mitte ↑ über ↓, rechts →
      und dort auch, ob man fertig ist. */
  function act() {
    const { E, put, hide, many, ic, emb, sure } = kit(),
      k = Game.phase,
      foe = FACTION[3 - on].s,
      W = ways(),
      n = k == "plan" ? Game.idle().length : 0,
      tip = (c, w = W[c]) => (w ? `<span class="h-key h-at-${c}${w.off ? " h-off" : ""}" data-w="${c}">${kbd(c == "go" ? L.go || "" : "+" + (L[c] || ""))}<span>${w.t}</span></span>` : ""),
      done = (i, b, s) => `<div class="h-ready h-done">${ic(i)}<span><b>${b}</b><small>${s}</small></span></div>`;
    const up = W.up != W.go && W.up; // In Listen bewirkt ↑ dasselbe wie der Tipp: Das muss nicht zweimal dastehen
    let l = tip("go", wheel ? { t: "Close" } : W.go) + tip("left") + (up || W.down ? `<span class="h-col">${tip("up", up)}${tip("down")}</span>` : ""),
      r = "";
    if (k == "plan") {
      const end = W.right.t != "Back",
        calm = Game.S.U.some((x) => x.p == on && Game.holds(x)),
        s = n ? `${many(n, "unit")} without orders` : Game.l.length ? many(Game.l.length, "order") + " given" : calm ? "Everyone stands by" : "Nothing to order";
      r = `<div class="h-ready${end ? "" : " h-step"}" data-w="right">${kbd("+" + (L.right || ""))}<span><b>${W.right.t}</b>${end ? `<small class="num">${s}</small>` : ""}</span></div>`;
      if (mate == "ready") r = `<div class="h-mate">${emb(3 - on)}${ic("check")}<span>${foe} is ready</span></div>` + r;
    } else if (k == "wait") {
      // Sind beide so weit, läuft gleich die Runde
      if (mate == "ready") l = "";
      r = tip("right") + done("check", "Ready", mate == "ready" ? "So is " + foe : foe + " is still planning");
    } else if (k == "play" && !through) l = tip("go", { t: "Next" }) + tip("right", { t: "Skip the round" });
    else if (k == "play" && mate == "watch") r = done("eye", "One moment", foe + " is still watching");
    put(E.act, `<div class="h-legend">${l}</div>${r}`);
    // In kleinen Fenstern nimmt der Haken des anderen den Aufschriften den Platz: Dann rücken sie zusammen
    const b = E.act.firstChild;
    b.classList.remove("h-tight");
    if (b.scrollWidth > b.clientWidth) b.classList.add("h-tight");
    E.act.dataset.k = k;
    const key = lit && E.act.querySelector(`[data-w="${lit}"] kbd`);
    if (key) key.animate([{ background: "#efe5cf", color: "#0a1722" }, {}], 320);
    lit = "";
    hide(E.sure, !(k == "plan" && sure));
    if (k == "plan" && sure)
      put(E.sure, `<p><b>${many(sure, "unit has", "units have")} no orders.</b> ${Game.role() == "M" ? `${sure == 1 ? "It stays" : "They stay"} put. Land units dig in.` : `${sure == 1 ? "It holds its" : "They hold their"} fire.`}</p>`);
    hide(E.wheel, !wheel);
    if (!wheel) return;
    put(E.wheel, `<i></i>` + WAYS.map((c) => (W[c] ? `<div class="h-way h-to-${c}${W[c].off ? " h-off" : ""}">${kbd(L[c] || "")}${ic(W[c].i)}<span><b>${W[c].t}</b>${W[c].s ? `<small>${W[c].s}</small>` : ""}</span></div>` : "")).join(""));
    hang();
  }
  /** Das Rad hängt am Cursor, aber immer ganz im Bild und über der Fußleiste. Gehört es zu einer Tafel, steht es mitten auf der Karte. */
  function hang() {
    const { E, u } = kit(),
      p = (!pick && !kit().sure && Game.hov && View.project(Game.hov.c, Game.hov.r)) || [innerWidth / 2, innerHeight * 0.45],
      at = (v, a, b) => Math.round(Math.max(a, Math.min(b, v)));
    E.wheel.style.transform = `translate(${at(p[0], 250 * u, innerWidth - 250 * u)}px,${at(p[1], 108 * u, innerHeight - 160 * u)}px)`;
  }

  // ---------- Befehlsmenü ----------
  /** Alles, was es außer den vier Richtungen gibt und gerade geht. Was am ehesten zu tun ist, steht oben. */
  function menu() {
    const { bt, ic, esc, alerts } = kit(),
      { S, hov: h } = Game,
      plan = Game.planning(),
      n = plan ? Game.idle().length : 0,
      co = S.co || [],
      go = (a, i, t, k = "") => bt(a, "h-line2 h-cmd", `${ic(i)}<span>${t}</span>${k}`),
      num = (n) => ` <span class="dim num">${n}</span>`,
      way = (d) => (d ? `${d} ${d > 1 ? "hexes" : "hex"} away` : "right here");
    return [
      "Commands",
      (plan
        ? yards()
            .map((t) => go(`seat:yard:${t.c},${t.r}`, "build", `Build at the ${Rules.called(S, t, t.t).toLowerCase()}` + (h ? num(way(Hex.dist(t, h))) : "")))
            .join("") +
          (co[on] ? go("panel:co", "cp", "Commander orders" + num(`${Math.floor(S.cp[on])} CP`)) : "") +
          (n ? go("seat:staff", "chat", "Let your staff fill in the rest" + num(n)) : "") +
          (Game.l.length ? go("panel:orders", "flag", "Orders given" + num(Game.l.length)) : "") +
          (Game.canUndo() ? go("undo", "undo", "Undo") : "") +
          (Game.canRedo() ? go("redo", "redo", "Redo") : "") +
          alerts.map(([a, sign, t]) => bt(a, "h-line2 h-cmd", `${sign}<span>${esc(t)}</span>`)).join("") +
          go("seat:threat", "target", Game.danger ? "Hide enemy reach" : "Show enemy reach")
        : "") +
        (h ? go("seat:here", "eye", "About this hex") : "") +
        go("seat:in", "plus", "Closer") +
        go("seat:out", "minus", "Farther") +
        go("seat:hq", "star", "Go to your headquarters") +
        go("panel:tide", "tide-mid", "Tide and weather") +
        (co[3 - on] ? go("panel:foe", "eye", "Enemy commander") : "") +
        go("panel:goals", "flag", "Objectives") +
        go("panel:log", "log", "Battle log") +
        go("seat:pause", "menu", "Pause, save, settings", kbd("Esc")),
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
    Game.on("start", () => ((mate = ""), (pick = null), (hold = wheel = false)));
    Game.on("round", () => ((through = true), kit().need("act")));
    Game.on("phase", (k) => {
      through = wheel = false;
      past = null;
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
      if (!View.cam.busy && !Cinema.active) settle();
      glow();
      clear();
      // In der Übersicht tritt beiseite, was nur Karte verdeckt; steckt der Cursor in einer Tafel, wird sie gebraucht
      document.getElementById("hud").classList.toggle("h-bare", Input.far && !pick);
      if (wheel) hang();
      if (wake && !--wake) send({ k: "awake" });
    },
    /** Für die Selbsteinstellung der Grafik: an den anderen Platz · ins Profil. */
    share: (m) => send({ k: "pace", ...m }),
    note: (name, o) => send({ k: "note", name, o }),
  };
})();
