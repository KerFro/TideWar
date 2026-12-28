// Spielablauf: Auswahl, Befehle, Runden, Abspielen der Ereignisse.
//
// Ohne DOM. Darstellung (View), Oberfläche und Ton hängen sich mit Game.on(name, fn) ein; dadurch läuft
// eine ganze Partie auch in Node (tests/play.test.mjs). Liefert ein Zuhörer ein Versprechen, wartet das
// Abspielen darauf (Dialoge, Banner).
//
// Meldungen:
//   start          neue Partie · phase (phase) plan · split · wait · play · over
//   sel            Auswahl geändert · hover · orders Befehlsliste geändert · marks andere Markierungen auf der Karte
//   beat (l, i, n, O) nächster Takt des Abspielens (gleichzeitige Ereignisse, O: was davon verborgen ist) · ev (e, o) einzelnes sichtbares
//                  Ereignis, bevor es gilt · after (e, o) nachdem es gilt
//   round (rd) · missed Runde ausgeführt, aber hier nicht vorgeführt · ask (ask) Frage der Mission · toast (text, art) ·
//   over (S) · quit
//
// Zwei Spieler an einem Gerät (duo.js): Der Tisch führt die Partie (hot) und wartet, bis beide Plätze ihre Befehle versiegelt
// haben. Jeder Platz ist ein eigenes Spiel (duo), das für seine Seite plant und die Runde selbst nachrechnet.
const Game = (() => {
  const { byId, at, tile, cells } = Rules;
  const HK = {}; // Zuhörer je Meldung
  const NONE = Object.freeze([]);
  const X = {
    id: 0, // Nummer der Partie; laufende Abläufe alter Partien beenden sich daran
    S: null, // wahrer Stand zu Beginn der Runde (nach Sim.step schon der neue)
    V: null, // angezeigter Stand; hinkt S beim Abspielen hinterher
    mode: "", // ai · hot · duo · net · camp · demo · replay
    me: 1, // Seite dieses Geräts
    lvl: 2, // Stärke der KI
    p: 1, // Seite, die gerade plant
    viewer: 1, // wessen Sicht gezeigt wird; 0 = Zuschauer
    phase: "",
    l: [], // Befehle der planenden Seite
    sel: null, // siehe select()
    hov: null, // { c, r }
    danger: false, // Gefahrenkarte an
    rate: 1, // Abspieltempo aus den Einstellungen
    rush: 0, // 1 = diesen Takt, 2 = alles vorspulen
    tempo: 1, // Eile dieser Runde, siehe tempo()
    log: [], // je Runde [Befehle 1, Befehle 2] für Wiederholungen
    init: null, // Ausgangsstand für Wiederholungen
    info: null, // Angaben zur Partie: { map, mis, name, opt … }
    desk: null, // hot: { 1, 2 } Befehle beider Plätze, wie sie gerade stehen, auch halbfertige
    pause: false,
    encore: false, // die letzte Runde läuft mitten in der Planung noch einmal, siehe rerun()
    hurry: false, // Wiederholung ohne Vorführung zu Ende bringen, siehe finish()
  };
  let undoL = [],
    redoL = [],
    calm = new Set(), // Einheiten, die in dieser Planung mit Absicht ohne Befehl bleiben; nie verändern, nur ersetzen
    done = null, // beendet die laufende Planung
    link = null, // Verbindung zur Gegenseite: über das Netz (net.js) oder zum anderen Platz (duo.js)
    last = null, // letzte Runde { V: Stand davor, ev }; nach dem Laden erst auf Nachfrage, siehe past()
    kept = null, // geladene Befehle, bis ihre Planung beginnt
    brain = null; // laufende KI-Rechnung

  // ---------- Meldungen ----------
  const on = (n, f) => {
    for (const k of n.split(" ")) (HK[k] = HK[k] || []).push(f);
    return () => {
      for (const k of n.split(" ")) HK[k] = HK[k].filter((x) => x !== f);
    };
  };
  /** Fehler eines Zuhörers. Hört im Spiel jemand auf "error", wird er dort gemeldet, und die Partie läuft weiter:
      Eine misslungene Animation darf kein Gefecht kosten. Sonst (Tests) fliegt er wie gewohnt. */
  const oops = (e) => {
    if (!HK.error) throw e;
    for (const f of HK.error) f(e);
  };
  const emit = (n, ...a) => {
    const l = [];
    for (const f of HK[n] || NONE)
      try {
        const x = f(...a);
        if (x && x.then) l.push(x.then(null, oops));
      } catch (e) {
        oops(e);
      }
    return l.length ? Promise.all(l) : null;
  };
  const toast = (t, k = "info") => emit("toast", t, k);
  const phase = (k) => {
    X.phase = k;
    return emit("phase", k);
  };

  // ---------- Partie beginnen ----------
  const about = (o) => ({ name: o.name || "", mis: o.mis || "", map: o.map || null, lvl: o.lvl || 2 });
  /**
   * o: { mode, M: Karte, opt: Regeln für Sim.create, me, lvl, mis: Missionskennung, name, link,
   *      S: fertiger Stand (Spielstand laden), l, desk, log, init }
   */
  function start(o) {
    quit(1);
    const id = ++X.id;
    Object.assign(X, {
      S: o.S ? Sim.clone(o.S) : Sim.create(o.M, o.opt),
      fresh: !o.S || !!o.fresh,
      mode: o.mode,
      me: o.me || 1,
      lvl: o.lvl || 2,
      l: [],
      sel: null,
      hov: null,
      danger: false,
      rush: 0,
      log: o.log ? o.log.map((x) => x) : [],
      info: about(o),
      pause: false,
      encore: false,
      hurry: false,
    });
    X.init = o.init ? o.init : Sim.clone(X.S);
    link = o.link || null;
    last = null;
    X.V = Sim.clone(X.S);
    X.p = X.me;
    X.viewer = /^(demo|replay|hot)$/.test(X.mode) ? 0 : X.me;
    X.phase = "";
    undoL = [];
    redoL = [];
    X.desk = X.mode == "hot" ? { 1: Plan.fix(X.S, 1, (o.desk && o.desk[1]) || []), 2: Plan.fix(X.S, 2, (o.desk && o.desk[2]) || []) } : null;
    emit("start", o);
    kept = X.mode != "hot" && o.l && o.l.length ? Plan.fix(X.S, X.p, o.l) : null;
    X.run = run(id).catch((e) => {
      if (X.id != id) return;
      X.phase = "over";
      emit("crash", e);
      throw e;
    });
    return X.run;
  }
  /** Die letzte Runde { V: Stand davor, ev }, nach dem Laden aus dem Befehlsprotokoll nachgerechnet; null vor der ersten. */
  function past() {
    if (last || !X.log.length) return last;
    const S = Sim.clone(X.init);
    for (const [a, b] of X.log) last = { V: Sim.clone(S), ev: Sim.step(S, { 1: a, 2: b }) };
    return last;
  }
  /** Geht die bisherigen Runden aus dem Befehlsprotokoll durch, ohne sie vorzuführen: f(e, o, V) für jedes Ereignis, das Seite v
      gesehen hat, in der Reihenfolge der Vorführung; V ist der Stand davor, o wie bei „ev“. Nur die letzten n Runden, und auch
      von denen die letzten skip nicht. */
  function recall(v, f, skip = 0, n = 12) {
    const S = Sim.clone(X.init),
      L = skip ? X.log.slice(0, -skip) : X.log;
    L.forEach(([a, b], i) => {
      const V = i >= L.length - n && Sim.clone(S),
        ev = Sim.step(S, { 1: a, 2: b });
      if (V)
        for (const l of beats(ev)) {
          const o = l.map((e) => (e.e == "win" ? {} : seen(V, e, v)));
          l.forEach((e, k) => o[k] && f(e, o[k], V));
          l.forEach((e) => Sim.apply(V, e));
        }
    });
  }
  /** Beendet die laufende Partie, ohne zu speichern. */
  function quit(quiet) {
    if (!X.S) return;
    X.id++;
    brain = null;
    link && link.close && link.close();
    link = null;
    X.S = X.V = null;
    X.sel = X.hov = X.desk = kept = null;
    X.l = [];
    X.phase = "";
    done = null;
    if (!quiet) emit("quit");
  }

  // ---------- Hauptschleife ----------
  async function run(id) {
    const live = () => X.id == id;
    // Auftakt einer Mission: ein paar Worte, bevor zum ersten Mal geplant wird
    const m = X.mode == "camp" && X.fresh && Campaign.get(X.info.mis);
    if (m && m.open) {
      await phase("play");
      for (const l of m.open) if (live()) await emit("ev", { e: "say", mood: "neutral", ...l }, {});
    }
    while (live() && !X.S.over) {
      const o = await plans(live);
      if (!live()) return;
      const V0 = Sim.clone(X.S),
        rd = X.S.rd;
      X.log.push([o[1], o[2]]);
      const ev = Sim.step(X.S, { 1: o[1], 2: o[2] });
      last = { V: V0, ev };
      // Zu zweit an einem Gerät läuft die Runde entweder auf dem Tisch, groß und für beide, oder jeder sieht sie auf seinem Platz
      const away = X.mode == "hot" ? await link.show(X.S, X.log[X.log.length - 1], ev) : X.mode == "duo" ? !o.apart : X.hurry;
      if (!live()) return;
      if (away) {
        X.V = Sim.clone(X.S);
        emit("shown", X.V);
        if (!X.hurry) emit("missed");
      } else await show(live, Sim.clone(V0), ev, /^(hot|demo|replay)$/.test(X.mode) ? 0 : X.me);
      if (!live()) return;
      if (X.mode == "duo") link.seen(rd);
      emit("round", rd);
    }
    if (!live()) return;
    X.sel = null;
    X.viewer = X.mode == "hot" || !X.S.fog ? X.viewer : 0;
    await phase("over");
    if (live()) emit("over", X.S);
  }
  async function plans(live) {
    const { S, mode } = X,
      o = [null, [], []];
    if (mode == "replay") {
      o[1] = X.feed[S.rd - X.feed0]?.[0] || [];
      o[2] = X.feed[S.rd - X.feed0]?.[1] || [];
      if (S.rd - X.feed0 >= X.feed.length) X.S.over = X.S.over || 3;
      await phase("wait");
      return o;
    }
    if (mode == "demo") {
      X.viewer = 0;
      await phase("wait");
      o[1] = await think(1, live);
      o[2] = live() ? await think(2, live) : [];
      return o;
    }
    if (mode == "hot") {
      X.sel = null;
      X.viewer = 0;
      await phase("split");
      await link.both(S);
      if (!live()) return o;
      for (const p of [1, 2]) o[p] = Sim.check(S, p, X.desk[p]);
      X.desk = { 1: [], 2: [] };
      return o;
    }
    if (mode == "duo") {
      await link.turn(S); // beide beginnen zugleich
      for (let again = false; live(); again = true) {
        const l = await human(X.me, again);
        if (!live()) break;
        const w = link.swap(S, l);
        await phase("wait");
        const q = await w;
        if (q) {
          X.l = [];
          emit("orders");
          return Object.assign([null, ...q.l], { apart: q.apart }); // beide Seiten, wie sie auf dem Tisch liegen
        }
        kept = l; // doch noch nicht fertig, siehe unseal()
      }
      return o;
    }
    // Eine Seite plant hier, die andere rechnet die KI oder schickt sie über die Leitung
    const f = 3 - X.me,
      foe = mode == "net" ? null : think(f, live),
      // Nach dem Wiederöffnen einer Fernpartie sind die eigenen Befehle womöglich schon unterwegs
      sent = mode == "net" && link.sent ? link.sent(S.rd) : null;
    if (sent) {
      X.p = X.viewer = X.me;
      X.l = sent;
      kept = null;
    }
    o[X.me] = sent || (await human(X.me));
    if (!live()) return o;
    if (mode == "net") {
      const w = link.swap(S, X.me, o[X.me]);
      w.catch(() => {}); // gemeldet wird der Fehler unten beim Warten
      await phase("wait");
      o[f] = Sim.check(S, f, (await w) || []);
    } else {
      if (brain) await phase("wait");
      if (brain) brain.fast = 1;
      o[f] = await foe;
    }
    return o;
  }
  /** Lässt die Seite p planen, bis sie abschließt. again: Sie hat ihre versiegelten Befehle zurückgeholt und macht weiter. */
  function human(p, again) {
    X.p = p;
    X.viewer = p;
    X.l = kept || [];
    kept = null;
    X.sel = null;
    if (!again) {
      undoL = [];
      redoL = [];
      calm = new Set();
    }
    X.rush = 0;
    const w = new Promise((r) => (done = r));
    phase("plan");
    emit("orders");
    query(p);
    return w;
  }
  /** Stellt die offene Frage der Mission. */
  function query(p) {
    const a = X.S.mis && X.S.mis.ask;
    if (a && a.p == p && !X.l.some((q) => q.t == "x")) emit("ask", a);
  }
  /** KI rechnen lassen, in kurzen Stücken neben der Darstellung. */
  function think(p, live) {
    const S = Sim.clone(X.S),
      b = (brain = { fast: 0 });
    return new Promise((ok) => {
      const fin = (l) => {
        if (brain === b) brain = null;
        ok(l || []);
      };
      if (!AI.think) return fin(AI.plan(S, p, X.lvl));
      const g = AI.think(S, p, X.lvl),
        turn = () => {
          if (!live()) return fin([]);
          try {
            const t = now();
            do {
              const s = g.next();
              if (s.done) return fin(s.value);
            } while (now() - t < (b.fast ? 14 : 5));
          } catch (e) {
            // Eine Partie darf an der KI nie hängen bleiben
            console.error(e);
            return fin([]);
          }
          setTimeout(turn, b.fast ? 0 : 12);
        };
      turn();
    });
  }
  const now = () => (typeof performance == "undefined" ? 0 : performance.now());

  // ---------- Abspielen ----------
  // Ereignisse ohne eigenen Auftritt: hängen sich an den Takt davor
  const QUIET = new Set("fund cp vp xp name buff reveal own mis dig".split(" ")),
    // Was unmittelbar zu einem Gefecht gehört. Alles andere beendet die Reihe, sonst überholte es spätere Gefechte
    TIED = new Set("die name fund".split(" ")),
    tied = (e) => TIED.has(e.e) || (e.e == "fizzle" && e.why == "down"),
    // Was gleichzeitig passieren darf
    JOIN = new Set("move unload die gone heal hit spawn cap stun".split(" "));
  /** Ordnet Ereignisse zu Takten. Gefallene verschwinden direkt nach ihrem letzten Gefecht. */
  function beats(ev) {
    const l = [...ev];
    for (let i = 0; i < l.length; i++) {
      const e = l[i];
      if (e.e != "die") continue;
      let j = i - 1;
      while (j >= 0 && !(l[j].id === e.id || l[j].a === e.id || l[j].d === e.id || l[j].e == "phase" || l[j].e == "power")) j--;
      // nur über Gefechte hinweg vorziehen, damit nichts anderes seine Reihenfolge verliert
      let k = i;
      while (k > j + 1 && (l[k - 1].e == "fight" || tied(l[k - 1]))) k--;
      if (k < i) {
        l.splice(i, 1);
        l.splice(k, 0, e);
      }
    }
    const o = [];
    for (let i = 0; i < l.length; i++) {
      const e = l[i],
        b = o[o.length - 1],
        h = b && b.head;
      if (e.e == "fight" && !e.amb) {
        // Alle Gefechte bis zum nächsten andersartigen Ereignis auf einmal ordnen
        let j = i;
        while (j < l.length && (tied(l[j]) || (l[j].e == "fight" && !l[j].amb))) j++;
        o.push(...salvos(l.slice(i, j)));
        i = j - 1;
      } else if (b && QUIET.has(e.e)) b.push(e);
      else if (
        h &&
        h.e == e.e &&
        JOIN.has(e.e) &&
        !b.some((x) => x.id != null && x.e == e.e && x.id === e.id) &&
        (e.e != "move" || !h.on == !e.on) &&
        (e.e != "hit" || h.why == e.why) &&
        (e.e != "spawn" || h.why == e.why)
      )
        b.push(e);
      else {
        const n = [e];
        n.head = QUIET.has(e.e) ? null : e;
        o.push(n);
      }
    }
    return o;
  }
  /**
   * Fasst Gefechte zusammen, die gleichzeitig zu sehen sein sollen: bis zu drei, ohne gemeinsame Beteiligte und
   * nah genug für ein Bild. Gefechte derselben Einheit behalten ihre Reihenfolge. l beginnt mit einem Gefecht.
   */
  function salvos(l) {
    // Jedes Gefecht mit dem, was daran hängt (Verluste, Beförderungen)
    const I = [];
    for (const e of l) {
      if (e.e == "fight") I.push({ e, rest: [] });
      else I[I.length - 1].rest.push(e);
    }
    const cp = I.map((x) => x.e.cp),
      o = [];
    let n = 0;
    while (I.length) {
      const f = I[0].e,
        c = (f.A.c + f.D.c) / 2,
        r = (f.A.r + f.D.r) / 2,
        near = (u) => Math.abs(u.c - c) <= 5.5 && Math.abs(u.r - r) <= 4,
        used = new Set(),
        take = [];
      for (let i = 0; i < I.length && take.length < 3; i++) {
        const { e } = I[i];
        if (!used.has(e.a) && !used.has(e.d) && (!i || (near(e.A) && near(e.D)))) take.push(I[i]);
        // Auch Übergangenes sperrt seine Beteiligten, sonst würde es überholt
        used.add(e.a).add(e.d);
      }
      take.forEach((x) => I.splice(I.indexOf(x), 1));
      // Der Stand der Kommandopunkte steigt mit jedem Gefecht: in der neuen Reihenfolge weitergeben
      const b = take.map((x) => ({ ...x.e, cp: cp[n++] })),
        // Erst fällt das Ziel, dann heißt es, wer deshalb nicht mehr schießt
        late = (e) => e.e == "die" || e.e == "fizzle",
        d = take.flatMap((x) => x.rest.filter(late));
      take.forEach((x) => b.push(...x.rest.filter((e) => !late(e))));
      b.head = b[0];
      o.push(b);
      if (d.length) {
        d.head = d[0];
        o.push(d);
      }
    }
    return o;
  }
  /** Je mehr in einer Runde passiert, desto zügiger läuft sie ab: 1 bis 1,7. */
  function tempo(B) {
    const T = { fight: 1.4, move: 1.9, spawn: 0.8, cap: 0.7, box: 1.2, ruin: 0.9, die: 0.5, heal: 0.4, hit: 0.5 },
      t = B.reduce((s, b) => s + (b.head ? T[b.head.e] || 0 : 0), 0);
    return Math.min(1.7, Math.max(1, t / 8));
  }
  /** Ist die Einheit für die Zuschauerseite v verborgen? v = 0 (zwei Spieler vor einem Bildschirm): getauchte U-Boote,
      die der Gegner nicht sieht. Wiederholung und Vorführung zeigen alles. */
  const veiled = (S, u, v) => (!v && (X.mode == "replay" || X.mode == "demo") ? false : u.p ? Rules.hid(S, u, v || 3 - u.p) && (v ? true : UN[u.k].cl == "u") : v ? Rules.hid(S, u, v) : false);
  /** Welche Teile des Ereignisses darf die Seite v sehen? null = nichts. */
  function seen(V, e, v) {
    const vis = v ? Rules.vision(V, v) : null,
      see = (c, r) => !vis || !!vis[r * V.W + c],
      u = e.id != null ? byId(V, e.id) : null;
    switch (e.e) {
      case "fight": {
        const a = byId(V, e.a),
          d = byId(V, e.d),
          hA = !a || veiled(V, a, v),
          hD = !d || veiled(V, d, v);
        // Den Schützen im Nebel sieht man nicht, den Einschlag bei eigenen Einheiten schon
        return hA && hD ? null : { vis, hA: hA && !e.amb, hD };
      }
      case "move": {
        if (!u) return null;
        if (u.p == v) return { vis: null };
        // Unterwegs sieht man sie genau dort, wo sie auch stehend zu sehen wäre: nicht im Nebel, nicht im Wald, nicht
        // unter Wasser. on: je Feld, angefangen beim Standort. Ein unentdecktes U-Boot verrät sich durch die Fahrt nie
        const P = [[u.c, u.r], ...e.path],
          on = P.map(([c, r], i) => !veiled(V, { ...u, c, r, ...(u.c2 == null || !i ? null : { c2: P[i - 1][0], r2: P[i - 1][1] }) }, v));
        if (u.in != null) on[0] = on[1];
        if (!on.some((x) => x) || (UN[u.k].cl == "u" && !on[0])) return v ? null : { vis, hide: true };
        return { vis, on: on.every((x) => x) ? null : on };
      }
      case "die":
      case "gone":
      case "hit":
      case "heal":
      case "dig":
      case "xp":
      case "name":
      case "stun":
      case "defect":
        return u && !veiled(V, u, v) ? { vis } : null;
      case "fizzle":
        // Gescheiterte Befehle gehen den an, der sie gab (ohne Einheit: ein Bauauftrag); vom Gegner sieht man nur
        // verpuffte Angriffe. Schauen beide auf einen Bildschirm, verrät auch das kein unentdecktes U-Boot
        if (!v) return u && veiled(V, u, v) ? null : { vis };
        if ((u ? u.p : e.p) == v) return { vis };
        return u && (e.why == "stun" || e.why == "range") && !veiled(V, u, v) ? { vis } : null;
      case "contact":
        return u && (u.p == v || !veiled(V, u, v)) ? { vis } : null;
      case "unload":
        // Wer im Wald oder in der Stadt aussteigt oder dort zu den Waffen greift, ist dort schon in Deckung
        return u && (u.p == v || !veiled(V, { ...u, c: e.c, r: e.r }, v)) ? { vis } : null;
      case "spawn":
        return e.u.p == v || !veiled(V, e.u, v) ? { vis } : null;
      case "cap":
      case "siege":
      case "ruin":
      case "box":
        // Besitz, Belagerung, durchsuchte Ruinen und Nachschub sind öffentlich; wer dahintersteckt, bleibt verborgen (hide)
        return { vis, hide: !!u && veiled(V, u, v) };
      case "fund":
        return !v || e.p == v || !V.fog ? { vis } : null;
      case "reveal":
        return !v || e.p == v ? { vis } : null;
    }
    return { vis };
  }
  async function show(live, V, ev, viewer) {
    X.V = V;
    X.viewer = viewer;
    X.sel = null;
    X.rush = 0;
    await phase("play");
    const B = beats(ev);
    X.tempo = tempo(B);
    for (let i = 0; i < B.length && live(); i++) {
      const b = B[i],
        o = b.map((e) => (e.e == "win" ? {} : seen(V, e, viewer)));
      if (X.rush == 1) X.rush = 0;
      while (X.pause && live() && X.rush < 2) await new Promise((r) => setTimeout(r, 60));
      if (!live()) return; // in der Pause verlassen: womöglich läuft schon eine andere Partie
      if (o.some((x) => x)) {
        const w = [emit("beat", b.filter((_, k) => o[k]), i, B.length, o.filter((x) => x))];
        b.forEach((e, k) => o[k] && w.push(emit("ev", e, { ...o[k], n: k, of: b.length })));
        await Promise.all(w);
        if (!live()) return;
      }
      b.forEach((e, k) => {
        Sim.apply(V, e);
        if (o[k]) emit("after", e, o[k]);
      });
      emit("shown", V);
    }
    if (!live()) return;
    X.rush = 0;
    X.V = Sim.clone(X.S);
    emit("shown", X.V);
  }
  /** Zeigt mitten in der Planung noch einmal, was in der letzten Runde geschah. Befehle, Rückgängig und bewusst Wartende bleiben. */
  async function rerun() {
    const o = planning() && past(),
      { id, p, l } = X;
    if (!o) return false;
    const live = () => X.id == id;
    X.encore = true;
    kept = l; // damit save() die Befehle auch währenddessen sichert
    await show(live, Sim.clone(o.V), o.ev, p);
    if (!live()) return false;
    X.encore = false;
    kept = null;
    X.viewer = p;
    X.sel = null; // beim Zusehen Angeklicktes taugt nur zum Ansehen
    phase("plan");
    emit("orders");
    query(p);
    return true;
  }
  /** Bringt eine Wiederholung ohne weitere Vorführung zu Ende; danach meldet sich „over“ wie sonst. */
  function finish() {
    if (X.mode != "replay" || !X.S) return;
    X.hurry = true;
    X.rush = 2;
    emit("skip", 2);
  }

  // ---------- Auswahl ----------
  const planning = () => X.phase == "plan" && !!X.S;
  /** Liegen die eigenen Befehle auf der Karte? Am geteilten Bildschirm auch noch, während der andere weiterplant. */
  const laid = () => !!X.S && (X.phase == "plan" || (X.phase == "wait" && X.mode == "duo"));
  const role = (p = X.p) => Plan.role(X.S, p);
  /**
   * Wählt etwas aus. X.sel danach:
   *   { u, go: Map, on: Map, tg: [], c, r }   eigene Einheit (go/on: Ziele beim Ziehen, tg: Ziele beim Angriff)
   *   { u, foe: 1, go, by: [eigene Einheiten, die sie treffen können] }   fremde Einheit
   *   { site: Feld, list: [Kürzel] }          Bauplatz
   *   { v, un: id, at: [[c, r]…] }            Ausladen: Zielfeld wählen
   *   { pw: i, r, asked }                     Kommandeursbefehl: Ziel wählen (asked: Feld, bei dem schon einmal nachgefragt wurde)
   *   { tile: Feld }                          nur ansehen
   */
  function select(s) {
    X.sel = s;
    emit("sel");
    return s;
  }
  function pickUnit(u) {
    const { S, l } = X;
    if (!u) return select(null);
    if (u.p == X.p && planning()) {
      const m = Plan.moves(S, X.p, l, u);
      return select({ u, c: u.c, r: u.r, go: m.go, on: m.on, tg: Plan.targets(S, X.p, l, u) });
    }
    // Fremde Reichweiten nur nach dem, was der Betrachter weiß
    const V = Rules.known(X.phase == "plan" ? S : X.V, X.viewer),
      R = UN[u.k].mv ? Rules.reach(V, u) : null,
      go = new Map();
    if (R)
      for (let i = 0; i < R.D.length; i++) if (R.D[i] < Infinity && Rules.stand(V, u, i)) go.set(i, null);
    return select({
      u,
      foe: u.p == X.p ? 0 : 1,
      c: u.c,
      r: u.r,
      go,
      by: planning() && role() == "A" ? S.U.filter((a) => a.p == X.p && a.in == null && Plan.fore(S, X.p, l, a, u)) : [],
    });
  }
  /** Eigene Werft, in der sich etwas bauen lässt; in Missionen ohne Einkommen gibt es keine. */
  const yard = (t) => YARD[t.t] && t.o == X.p && (X.S.fund[X.p] > 0 || Rules.income(X.S, X.p) > 0);
  const pickSite = (t) => select({ site: t, c: t.c, r: t.r, list: Rules.yard(X.S, t, X.p) });
  /** Bereitet das Ausladen der Einheit id aus dem Transporter v vor. */
  function unload(v, id) {
    const at = Plan.unloads(X.S, X.p, X.l, v, id);
    if (!at.length) {
      toast("No free ground next to the transport.", "no");
      return null;
    }
    return select({ v, un: id, at, c: v.c, r: v.r });
  }
  /** Einheit auf dem Feld, die die aktuelle Sicht zeigt. */
  function unitAt(c, r) {
    const V = X.phase == "plan" ? X.S : X.V,
      u = V && at(V, c, r);
    return u && !(X.viewer ? Rules.hid(V, u, X.viewer) : veiled(V, u, 0)) ? u : null;
  }
  /** Klick oder Tipp auf ein Feld. o.touch: Angriffe erst beim zweiten Tippen bestätigen. */
  function click(c, r, o = {}) {
    const V = X.phase == "plan" ? X.S : X.V;
    if (!V || !tile(V, c, r)) return cancel();
    const t = tile(V, c, r),
      i = r * V.W + c,
      u = unitAt(c, r),
      s = X.sel;
    if (!planning()) return u ? pickUnit(u) : select({ tile: t, c, r });
    const { S, l, p } = X;

    if (s && s.pw != null) {
      if (Sim.powerOk(S, p, s.pw, c, r)) {
        if (s.asked != i && Plan.blind(S, p, s.pw, c, r)) {
          s.asked = i;
          toast("Nobody in sight there. Choose it again to go ahead.", "no");
          return s;
        }
        if (s.asked != null) toast(`${CO[S.co[p]].pw[s.pw].n} it is.`);
        put({ t: "p", i: s.pw, c, r });
        return select(null);
      }
      toast("Not a valid target.", "no");
      return s;
    }
    if (s && s.un != null) {
      if (s.at.some((x) => x[0] == c && x[1] == r)) {
        put({ t: "u", u: s.v.id, id: s.un, c, r });
        return pickUnit(byId(S, s.v.id));
      }
      select(null);
    }
    if (s && s.u && !s.foe && s.u.p == p) {
      if (u && u.id === s.u.id) {
        // Zweiter Klick: Bauplatz unter der Einheit oder Auswahl aufheben
        return yard(t) && role() == "M" && Plan.leaving(l, u) ? pickSite(t) : select(null);
      }
      const b = s.on.get(i),
        w = b ? b.path : s.go.get(i);
      if (w) {
        put(b ? { t: "m", u: s.u.id, path: w, on: b.v } : { t: "m", u: s.u.id, path: w });
        // Erst fahren, dann aussteigen: Wer Leute an Bord hat, bleibt gewählt, bis klar ist, wer am Ziel von Bord geht
        return Plan.riders(S, X.l, s.u).length ? pickUnit(s.u) : select(null);
      }
      if (u && s.tg.some((e) => e.id === u.id)) {
        if (o.touch && s.aim !== u.id) return select({ ...s, aim: u.id });
        put({ t: "a", u: s.u.id, e: u.id });
        return select(null);
      }
    }
    // Gegner gewählt, dann eigene Einheit: greift ihn an oder zieht den Befehl zurück
    if (s && s.foe && u && s.by.some((a) => a.id === u.id)) {
      const q = Plan.find(l, u);
      if (q && q.e === s.u.id) drop(u);
      else put({ t: "a", u: u.id, e: s.u.id });
      return pickUnit(byId(S, s.u.id));
    }
    if (u) {
      if (u.p == p && Plan.leaving(l, u) && yard(t) && s && s.u === u) return pickSite(t);
      return pickUnit(u);
    }
    if (role() == "M" && yard(t)) return pickSite(t);
    if (s && s.tile === t) return select(null);
    // Knapp daneben: Die Einheit bleibt gewählt, und der Spieler erfährt, warum es nicht geht. Noch einmal zeigt das Feld
    if (s && s.u && !s.foe && s.u.p == p && role() == "M" && s.no !== i && close(s.u, c, r)) {
      toast(why(s.u, c, r), "no");
      return select({ ...s, no: i });
    }
    return select({ tile: t, c, r });
  }
  /** Feld, das ein Spieler für erreichbar halten könnte: nah an der Einheit oder als Ziel der Mission markiert. */
  const close = (u, c, r) =>
    Hex.dist(u, { c, r }) <= Math.max(1, UN[u.k].mv) + 2 || !!zoneAt(X.S, c, r);
  const zoneAt = (S, c, r) => ((S.mis && S.mis.zones) || []).find((z) => z.hex.some((h) => h[0] == c && h[1] == r)) || null;
  /** Die Einheit am Satzanfang: ihr Name oder ihre Gattung. */
  const who = (u) => u.nm || "The " + (u.as || UN[u.k].n).toLowerCase();
  /** Warum u in dieser Runde nicht auf das Feld kommt, in einem Satz. */
  function why(u, c, r) {
    const { S, p, l } = X,
      V = Plan.view(S, p, l),
      v = byId(V, u.id) || u,
      i = r * S.W + c,
      t = S.G[i],
      fits = (lv, j = i, k = i, dir = 0) => Rules.step(V, u.k, j, k, dir, lv) < 90,
      // In wie vielen Runden der Pegel f erfüllt; der Fahrplan steht fest
      when = (f) => Array.from({ length: 12 }, (_, n) => n + 1).find((n) => f(Rules.tideAt(V, S.rd + n))),
      soon = (n) => (n == 1 ? "next round" : `in ${n} rounds`);
    if (Rules.stunned(V, v)) return `Blacked out until round ${v.st}.`;
    if (Rules.aground(V, v)) {
      const n = when((lv) => lv >= 0);
      return `Aground.${n ? ` The water is back ${soon(n)}.` : ""}`;
    }
    if (!fits(Rules.lvl(V))) {
      const n = when((lv) => fits(lv)),
        wet = Rules.eff(V, t) == "~";
      if (n && UN[u.k].sea) return wet ? `Too shallow for a submarine. High tide ${soon(n)}.` : `Too dry for a ship. It floods ${soon(n)}.`;
      if (n) return `Under water. It falls dry ${soon(n)}.`;
      return `${who(u)} cannot enter ${Rules.called(V, t).toLowerCase()}.`;
    }
    if (Plan.taken(S, p, l, u).has(i)) return "Another unit is heading there.";
    // Ohne den Gegner gerechnet: Sperrt er den Weg, oder ist es einfach zu weit?
    if (Rules.reach({ ...V, U: V.U.filter((x) => x.p == p) }, v).D[i] < Infinity) return "The enemy bars the way.";
    return Hex.path(S.W, S.H, u.r * S.W + u.c, i, (j, k, dir) => (fits(Rules.lvl(V), j, k, dir) ? 1 : 99))
      ? "Too far for this round."
      : "There is no way across right now.";
  }
  function hover(c, r) {
    const V = X.phase == "plan" ? X.S : X.V,
      h = V && tile(V, c, r) ? { c, r } : null;
    if (h ? X.hov && X.hov.c == c && X.hov.r == r : !X.hov) return;
    X.hov = h;
    emit("hover", h);
  }
  function cancel() {
    if (X.sel && X.sel.aim != null) return select({ ...X.sel, aim: null });
    return select(null);
  }

  // ---------- Befehle ----------
  /** Neuer Stand der Planung, mit einem Schritt widerrufbar: Befehle l und wer mit Absicht keinen hat. */
  const keep = (l, c = calm) => {
    if (c === calm && l.length == X.l.length && l.every((q, i) => q === X.l[i])) return false;
    undoL.push([X.l, calm]);
    redoL = [];
    X.l = l;
    calm = c;
    emit("orders");
    return true;
  };
  /** Wer bewusst wartet, ohne die Einheit id. */
  const less = (id) => (calm.has(id) ? new Set([...calm].filter((x) => x !== id)) : calm);
  /** Nimmt einen Befehl auf. */
  function put(q) {
    if (!planning()) return false;
    const l = Plan.add(X.S, X.p, X.l, q),
      ok = l.some((x) => x.t == q.t && x.u === q.u && x.k == q.k && x.i === q.i && x.id === q.id),
      // Was der neue Befehl verdrängt, ohne es einfach zu ersetzen
      gone = X.l.filter((x) => !l.includes(x) && !Plan.replaces(q, x));
    if (!ok) {
      toast("That order is not possible right now.", "no");
      return false;
    }
    if (gone.length)
      toast(
        gone.every((x) => x.t == "u" && x.u === q.u)
          ? `${gone.length > 1 ? "They stay" : who(byId(X.S, gone[0].id)) + " stays"} aboard. Choose again who goes ashore at the new place.`
          : "Another order no longer fits and was removed.",
        "warn",
      );
    keep(l, less(q.u));
    emit("order", q);
    return true;
  }
  /** Zieht den Befehl einer Einheit zurück, auch den, stehen zu bleiben. */
  const drop = (u) => planning() && keep(Plan.drop(X.S, X.p, X.l, u.id), less(u.id));
  /** Lässt eine Einheit bewusst stehen oder das Feuer einstellen: Sie zählt dann nicht mehr als vergessen (idle). Ein
      Befehl für den Spielkern ist das nicht. Noch einmal nimmt es zurück. */
  function hold(u) {
    if (!planning() || !u || u.p != X.p) return false;
    if (calm.has(u.id)) return drop(u);
    const l = Plan.drop(X.S, X.p, X.l, u.id);
    // Wer ohnehin nichts tun kann, braucht das nicht
    return Plan.idle(X.S, X.p, l).some((x) => x.id === u.id) && keep(l, new Set(calm).add(u.id));
  }
  /** Zieht einen bestimmten Befehl zurück. */
  const remove = (q) => planning() && keep(Plan.remove(X.S, X.p, X.l, q));
  const clear = () => planning() && keep([], calm.size ? new Set() : calm);
  function undo() {
    if (!planning() || !undoL.length) return false;
    redoL.push([X.l, calm]);
    [X.l, calm] = undoL.pop();
    select(null);
    emit("orders");
    return true;
  }
  function redo() {
    if (!planning() || !redoL.length) return false;
    undoL.push([X.l, calm]);
    [X.l, calm] = redoL.pop();
    select(null);
    emit("orders");
    return true;
  }
  /** Bauauftrag auf dem gewählten oder angegebenen Bauplatz. */
  function build(k, t = X.sel && X.sel.site) {
    if (!t || !planning()) return false;
    const old = X.l.find((q) => q.t == "b" && q.c == t.c && q.r == t.r);
    if (old && old.k == k) return remove(old);
    const rest = old ? Plan.remove(X.S, X.p, X.l, old) : X.l;
    if (Rules.price(X.S, X.p, k) > Plan.funds(X.S, X.p, rest)) {
      toast("Not enough funds.", "no");
      return false;
    }
    if (!Plan.sites(X.S, X.p, rest).some((s) => s.c == t.c && s.r == t.r)) {
      toast("The yard is blocked. Move the unit away first.", "no");
      return false;
    }
    return put({ t: "b", k, c: t.c, r: t.r });
  }
  /** Kommandeursbefehl i: sofort, mit Zielwahl oder zurücknehmen. */
  function power(i) {
    if (!planning()) return false;
    const { S, p } = X,
      w = CO[S.co[p]] && CO[S.co[p]].pw[i],
      q = X.l.find((q) => q.t == "p");
    if (!w) return false;
    if (q && q.i == i) return remove(q);
    if (X.sel && X.sel.pw == i) return cancel();
    if (S.cp[p] < w.c) return toast(`${w.n} needs ${w.c} CP.`, "no"), false;
    if (w.role != "*" && w.role != role()) {
      toast(`${w.n} works only while you ${w.role == "M" ? "move" : "attack"}.`, "no");
      return false;
    }
    const idle = Plan.dud(S, p, X.l, i);
    if (idle) return toast(idle, "no"), false;
    if (w.aim) return !!select({ pw: i, r: w.r || 0 });
    return put({ t: "p", i });
  }
  /** Antwort auf eine Frage der Mission. */
  const answer = (i) => put({ t: "x", i });
  /** Lässt die KI allen Einheiten ohne Befehl einen Vorschlag machen, rund um das, was der Spieler schon geplant hat. Wen sie
      stehen lässt, der soll stehen bleiben. Geld gibt der Stab nur mit all aus, Kommandeursbefehle nie. */
  function advise(all) {
    if (!planning()) return 0;
    const { S, p, l } = X,
      { S: T, by, hurt } = Plan.after(S, p, l),
      // In einer Mission drängt der Stab zu den eigenen markierten Feldern
      z = T.mis && !(T.mis.goal && T.mis.goal[p]) ? (T.mis.zones || []).filter((z) => !z.p || z.p == p).flatMap((z) => z.hex) : [];
    if (z.length) T.mis.goal = { ...T.mis.goal, [p]: z };
    for (const id of calm) by.add(id);
    const more = AI.plan(T, p, 3, { w: { pow: 0, slip: 1e9, save: 1, stay: 0.5 }, by, hurt }).filter((q) => q.t != "p" && q.t != "x" && (q.t != "b" || all));
    // Alles auf einmal: Oft macht einer das Feld frei, auf das der Nächste zieht
    let o = Plan.fix(S, p, [...l, ...more]);
    if (!l.every((q) => o.includes(q))) o = l;
    for (const q of more) {
      if (o.includes(q)) continue;
      const m = Plan.add(S, p, o, q);
      if (m.length > o.length) o = m;
    }
    const still = Plan.idle(S, p, o).filter((u) => !calm.has(u.id));
    keep(o, still.length ? new Set([...calm, ...still.map((u) => u.id)]) : calm);
    select(null);
    return o.length - l.length;
  }
  /** Planung abschließen. */
  function end() {
    if (!planning() || !done) return false;
    const a = X.S.mis && X.S.mis.ask;
    if (a && a.p == X.p && !X.l.some((q) => q.t == "x")) {
      emit("ask", a);
      return false;
    }
    select(null);
    const f = done;
    done = null;
    X.phase = "wait";
    f(X.l);
    return true;
  }
  /** Holt die versiegelten Befehle zurück, solange der andere Platz noch plant. Ob das noch geht, entscheidet der Tisch. */
  const unseal = () => X.phase == "wait" && X.mode == "duo" && link.unseal();
  /** Nächste Einheit ohne Befehl auswählen. at: Ist keine gewählt, die nächste von diesem Feld aus. */
  function next(back, at) {
    if (!planning()) return null;
    const l = idle();
    if (!l.length) return select(null);
    const i = X.sel && X.sel.u ? l.findIndex((u) => u.id === X.sel.u.id) : -1,
      near = X.sel && X.sel.c != null ? X.sel : at;
    let u;
    if (i >= 0) u = l[(i + (back ? l.length - 1 : 1)) % l.length];
    else if (near) u = [...l].sort((a, b) => Hex.dist(a, near) - Hex.dist(b, near) || a.id - b.id)[0];
    else u = l[0];
    return pickUnit(u);
  }

  // ---------- Auskünfte für Oberfläche und Darstellung ----------
  const orderOf = (u) => (u ? Plan.find(X.l, u) : null);
  const idle = () => (planning() ? Plan.idle(X.S, X.p, X.l).filter((u) => !calm.has(u.id)) : []),
    holds = (u) => planning() && !!u && calm.has(u.id);
  /** Voraussage für einen Angriff unter allen bisherigen Befehlen. Geschossen wird in ihrer Reihenfolge, ein neuer kommt zuletzt:
      had = Lebenspunkte des Ziels, wenn a an die Reihe kommt, rest = danach. Ist es dann schon gefallen, steht a nur in Reserve
      (idle), trifft nichts und bekommt nichts ab. */
  function fore(a, d) {
    const f = Plan.fore(X.S, X.p, X.l, a, d);
    if (!f) return null;
    const q = Plan.find(X.l, a),
      k = q && q.e === d.id ? X.l.indexOf(q) : -1,
      turn = X.S.v > 3, // Ältere Partien kennen keine Reihenfolge, siehe Sim.RULES
      // Vor a schießt, wer vor ihm befohlen ist. Der Kommandeursbefehl wirkt vor allen Schüssen, auch wenn er zuletzt kam
      had = Plan.left(X.S, X.p, k < 0 ? X.l : X.l.filter((x, i) => (turn ? i < k || x.t == "p" : i != k)), d);
    if (turn && had <= 0) Object.assign(f, { n: 0, q: 0, kill: false, dead: false, idle: true });
    return { ...f, had, rest: Math.max(0, had - f.n), self: Math.max(0, f.ha - f.q) };
  }
  /**
   * Warnungen für die Planung: { k: flood aground siege, u, c, r, n: Runden, v }. Es zählt, wo die Einheiten nach den Befehlen l
   * stehen: Wer schon auf dem Weg ins Trockene ist, wird nicht mehr genannt, wer an Bord geht, auch nicht. c, r ist die Stelle auf
   * der Karte. Geht u erst noch an Land, ist das ihr Landeplatz und v der Transporter, in dem sie noch steckt.
   */
  function alerts(l = planning() ? X.l : []) {
    const o = [];
    if (!X.S || !X.p) return o;
    const { S, p } = X,
      // Ein eingeplanter Gezeitenbefehl gilt noch in dieser Runde: Pegel aus dem vorausberechneten Stand
      T = l.some((q) => q.t == "p") ? Plan.view(S, p, l) : S;
    for (const u of S.U) {
      if (u.p != p) continue;
      const ashore = l.find((q) => q.t == "u" && q.id === u.id),
        at = ashore ? [ashore.r * S.W + ashore.c] : Plan.end(S, l, u);
      if (!at.length) continue;
      const d = UN[u.k],
        // wie Rules.swamped und Rules.aground: Im Wasser steht, wessen Bug dort steht
        wet = (v) => d.land && !d.bridge && !"swim hover none".includes(d.mc) && Rules.effT(S.G[at[0]], v) == "~",
        dry = (v) => d.sea && v < 0 && at.some((i) => Rules.effT(S.G[i], v) == "s"),
        // Jetzt oder in einer der nächsten beiden Runden
        soon = (f) => [0, 1, 2].find((n) => f(n ? Rules.tideAt(T, S.rd + n) : Rules.lvl(T)));
      for (const [k, f] of [
        ["flood", wet],
        ["aground", dry],
      ]) {
        const n = soon(f);
        if (n != null) o.push({ k, u, n, ...(ashore ? { c: ashore.c, r: ashore.r, v: byId(S, ashore.u) } : { c: u.c, r: u.r }) });
      }
    }
    if (S.siege[p]) {
      const h = S.G.find((t) => t.t == "H" && t.o == p);
      if (h) o.unshift({ k: "siege", c: h.c, r: h.r, n: 2 });
    }
    return o;
  }
  /** Was der Kommandeursbefehl i den eigenen Leuten antäte: { flood, aground } = Einheiten, die bis zur nächsten Runde festsäßen. */
  function risk(i) {
    const o = { flood: 0, aground: 0 },
      co = planning() && CO[X.S.co[X.p]], // manche Mission beginnt ohne Kommandeur
      l = X.l.filter((q) => q.t != "p"),
      n = (l, k) => alerts(l).filter((a) => a.k == k && a.n < 2).length;
    if (!co || !co.pw[i].fx.some((f) => f.t == "tide")) return o;
    for (const k in o) o[k] = Math.max(0, n([...l, { t: "p", i }], k) - n(l, k));
    return o;
  }
  /** Alles über ein Feld: { t, name, tide, u, hidden, move, fore, danger, zone } */
  function look(c, r) {
    const V = X.phase == "plan" ? X.S : X.V,
      t = V && tile(V, c, r);
    if (!t) return null;
    const e = Rules.eff(V, t),
      u = unitAt(c, r),
      s = X.sel,
      i = r * V.W + c,
      o = {
        t,
        eff: e,
        name: Rules.called(V, t, e),
        def: TR[e].d,
        inc: TR[t.t].inc || 0,
        dries: !!t.fl, // fällt bei Ebbe trocken
        floods: t.t == "b" || !!t.fl,
        dark: X.viewer ? !Rules.sees(V, X.viewer, c, r) : false,
        u,
        box: V.box.find((b) => b.c == c && b.r == r) || null,
        zone: zoneAt(V, c, r),
      };
    if (planning() && s && s.u && !s.foe) {
      const b = s.on && s.on.get(i),
        w = s.go && s.go.get(i);
      // Wie in click(): Fährt der Transporter noch weg, steigt man ein und zieht nicht auf sein Feld
      if (b) o.move = { path: b.path, on: b.v };
      else if (w) o.move = { path: w };
      if (u && s.tg && s.tg.some((x) => x.id === u.id)) o.fore = fore(s.u, u);
    }
    if (planning() && s && s.foe && u && u.p == X.p && s.by.some((x) => x.id === u.id)) o.fore = fore(u, s.u);
    if (X.danger && planning()) o.danger = threat()[i];
    return o;
  }
  let thr = null;
  const threat = () => {
    if (!thr || thr.S !== X.S || thr.rd != X.S.rd || thr.p != X.p) thr = { S: X.S, rd: X.S.rd, p: X.p, N: Plan.threat(X.S, X.p) };
    return thr.N;
  };
  /**
   * Was die Darstellung über der Karte zeigt:
   *   areas: [{ kind, hex: [Index] }]  kind: go board hit range foe unload aim site zone1 zone2 danger1…3
   *   lines: [{ kind: move|board|attack|unload, id, path: [[c, r]…], sel }]
   *   ghosts: [{ k, p, c, r, c2, r2, f, id }]  voraussichtliche Plätze und Bauaufträge
   *   sel, hov: { c, r } · hovKind: 0 neutral 1 erlaubt 2 Angriff 3 gesperrt
   */
  function marks() {
    const o = { areas: [], lines: [], ghosts: [], sel: null, hov: X.hov, hovKind: 0 },
      { S, l, sel: s } = X,
      V = X.phase == "plan" ? S : X.V;
    if (!V) return o;
    const add = (kind, hex) => hex.length && o.areas.push({ kind, hex }),
      ix = (c, r) => r * V.W + c;
    if (V.mis && V.mis.zones) for (const z of V.mis.zones) add("zone" + (z.p == 2 ? 2 : 1), z.hex.map(([c, r]) => ix(c, r)));
    // Befehle als Linien, Endstellungen als Schemen
    const lay = () => {
      const spare = Plan.spare(S, X.p, l);
      for (const q of l) {
        const u = q.u != null ? byId(S, q.u) : null,
          me = s && s.u && u && s.u.id === u.id;
        if (q.t == "m") {
          o.lines.push({ kind: q.on != null ? "board" : "move", id: u.id, path: [[u.c, u.r], ...q.path], sel: me });
          if (q.on == null) {
            const e = Plan.end(S, l, u),
              p = [[u.c, u.r], ...q.path],
              f = Hex.dir(...p[p.length - 2], ...p[p.length - 1]);
            o.ghosts.push({
              id: u.id,
              k: u.k,
              p: u.p,
              c: e[0] % S.W,
              r: (e[0] / S.W) | 0,
              ...(e[1] != null ? { c2: e[1] % S.W, r2: (e[1] / S.W) | 0 } : {}),
              f,
            });
          }
        }
        if (q.t == "a") {
          const e = byId(S, q.e);
          o.lines.push({ kind: "attack", id: u.id, path: [[u.c, u.r], [e.c, e.r]], sel: me, spare: spare.has(u.id) });
        }
        if (q.t == "u") {
          const e = Plan.end(S, l, u)[0],
            x = byId(S, q.id);
          o.lines.push({ kind: "unload", id: q.id, path: [[e % S.W, (e / S.W) | 0], [q.c, q.r]], sel: me });
          o.ghosts.push({ id: q.id, k: x.k, p: x.p, c: q.c, r: q.r, f: 0 });
        }
        if (q.t == "b") o.ghosts.push({ k: q.k, p: X.p, c: q.c, r: q.r, f: X.p == 2 ? 3 : 0, build: 1 });
        if (q.t == "p" && q.c != null) add("aim", Hex.disk(S.W, S.H, q.c, q.r, CO[S.co[X.p]].pw[q.i].r || 0).map(([c, r]) => ix(c, r)));
      }
    };
    if (!planning()) {
      if (s && s.go) add("foe", [...s.go.keys()]);
      if (s && s.c != null) o.sel = { c: s.c, r: s.r };
      if (laid()) lay();
      return o;
    }
    if (X.danger) {
      const N = threat();
      for (const k of [1, 2, 3]) add("danger" + k, [...N.keys()].filter((i) => (k == 3 ? N[i] >= 3 : N[i] == k)));
    }
    if (s) {
      if (s.c != null) o.sel = { c: s.c, r: s.r };
      if (s.u) {
        const rg = Rules.rng(S, s.u),
          mr = UN[s.u.k].mr,
          ring = () =>
            Hex.disk(S.W, S.H, s.u.c, s.u.r, rg)
              .filter(([c, r]) => Hex.dist({ c, r }, s.u) >= mr)
              .map(([c, r]) => ix(c, r));
        if (s.foe) {
          add("foe", [...s.go.keys()]);
          if (s.by.length) add("go", s.by.flatMap((a) => cells(S, a)));
        } else if (role() == "M") {
          add("go", [...s.go.keys()]);
          add("board", [...s.on.keys()]);
        } else if (UN[s.u.k].armed) {
          add("range", ring());
          add("hit", s.tg.flatMap((e) => cells(S, e)));
        }
      }
      if (s.un != null) add("unload", s.at.map(([c, r]) => ix(c, r)));
      if (s.site) add("site", [ix(s.site.c, s.site.r)]);
      // Überlaufen kann nur, wer angeschlagen ist: Das sieht man sonst erst an der Absage
      if (s.pw != null && CO[S.co[X.p]].pw[s.pw].fx.some((f) => f.t == "defect")) add("hit", Rules.foes(S, X.p).filter((u) => Sim.defectable(S, X.p, u)).map((u) => ix(u.c, u.r)));
      if (s.pw != null && X.hov) add("aim", Hex.disk(S.W, S.H, X.hov.c, X.hov.r, s.r).map(([c, r]) => ix(c, r)));
    }
    lay();
    // Wegvorschau unter dem Zeiger
    if (X.hov && s) {
      const h = look(X.hov.c, X.hov.r);
      if (h.move) {
        o.hovKind = 1;
        o.lines.push({ kind: h.move.on != null ? "board" : "move", id: s.u.id, path: [[s.u.c, s.u.r], ...h.move.path], sel: 1, hint: 1 });
      } else if (h.fore) {
        o.hovKind = 2;
        const [a, d] = s.foe ? [h.u, s.u] : [s.u, h.u];
        o.lines.push({ kind: "attack", id: a.id, path: [[a.c, a.r], [d.c, d.r]], sel: 1, hint: 1 });
      } else if (s.pw != null) o.hovKind = Sim.powerOk(S, X.p, s.pw, X.hov.c, X.hov.r) ? 2 : 3;
      else if (s.un != null) o.hovKind = s.at.some(([c, r]) => c == X.hov.c && r == X.hov.r) ? 1 : 3;
      else if (s.u && !s.foe && !h.u && !yard(h.t)) o.hovKind = 3;
    }
    return o;
  }

  // ---------- Spielstand und Wiederholung ----------
  /** Alles, was zum Fortsetzen nötig ist (reines JSON), oder null. Zu zweit an einem Gerät stehen in l die Befehle von Spieler 1
      und in l2 die von Spieler 2. */
  function save() {
    if (!X.S || !"ai hot net camp".split(" ").includes(X.mode)) return null;
    // Während des Abspielens ist S schon der neue Stand; Befehle gibt es dann noch keine. Hat die Runde die Partie entschieden,
    // gilt weiter der Stand davor samt Befehlen: Wer das Fenster schließt, ehe das Ergebnis verbucht ist, spielt sie noch einmal
    const hot = X.mode == "hot",
      end = X.S.over && last && X.log.length,
      o = end ? X.log[X.log.length - 1] : hot ? [X.desk[1], X.desk[2]] : [];
    return {
      v: 3,
      mode: X.mode,
      me: hot ? 1 : X.me,
      lvl: X.lvl,
      info: X.info,
      S: Sim.clone(end ? last.V : X.S),
      l: hot ? o[0] : end ? o[X.me - 1] : X.phase == "plan" || X.phase == "wait" ? X.l : kept || [],
      l2: hot ? o[1] : null,
      log: end ? X.log.slice(0, -1) : X.log,
      init: X.init,
      net: link && link.save ? link.save(!!end) : null,
    };
  }
  /** Neue Partie als Spielstand, ohne sie zu beginnen: Die Einladung zu einer Fernpartie ist oft schon unterwegs, bevor hier
      jemand plant. o wie bei start(), dazu net. */
  function fold(o) {
    const S = Sim.create(o.M, o.opt);
    return { v: 3, mode: o.mode, me: o.me || 1, lvl: o.lvl || 2, info: about(o), S, l: [], l2: null, log: [], init: Sim.clone(S), net: o.net || null, fresh: 1 };
  }
  /** Setzt einen Spielstand fort. In alten Ständen zu zweit plante einer nach dem anderen: Lag held bei, war Spieler 1 fertig, und
      l gehörte schon Spieler 2. */
  function resume(s, lk) {
    const list = (x) => (Array.isArray(x) ? x : []); // Beschädigtes gilt als: noch nichts befohlen
    return start({
      mode: s.mode,
      me: s.me,
      lvl: s.lvl,
      S: s.S,
      l: list(s.l),
      desk: s.held ? { 1: list(s.held), 2: list(s.l) } : { 1: list(s.l), 2: list(s.l2) },
      log: s.log,
      init: s.init,
      link: lk,
      fresh: s.fresh,
      ...s.info,
      resumed: 1,
    });
  }
  /** Spielt eine Partie aus ihrem Befehlsprotokoll nach. */
  function replay(s) {
    X.feed = s.log;
    X.feed0 = s.init.rd;
    return start({ mode: "replay", S: s.init, init: s.init, log: [], ...s.info });
  }

  return Object.assign(X, {
    on,
    emit,
    recall,
    rerun,
    finish,
    toast,
    start,
    quit,
    unseal,
    end,
    click,
    hover,
    cancel,
    select,
    pickUnit,
    pickSite,
    unload,
    unitAt,
    put,
    drop,
    hold,
    remove,
    clear,
    undo,
    redo,
    canUndo: () => undoL.length > 0,
    canRedo: () => redoL.length > 0,
    build,
    power,
    answer,
    advise,
    why,
    next,
    role: () => (X.S ? role() : ""),
    planning,
    laid,
    thinking: () => !!brain,
    orderOf,
    idle,
    holds,
    funds: (p = X.p) => (laid() && p == X.p ? Plan.funds(X.S, p, X.l) : (X.V || X.S).fund[p]),
    fore,
    alerts,
    risk,
    look,
    yard: (t) => !!X.S && !!yard(t),
    marks,
    veiled: (u) => veiled(X.phase == "plan" ? X.S : X.V, u, X.viewer),
    beats,
    save,
    fold,
    resume,
    replay,
    /** Abspielen beschleunigen: 1 = bis zum nächsten Takt, 2 = bis zum Ende der Runde. */
    skip: (n = 1) => {
      if (X.phase == "play") X.rush = Math.max(X.rush, n);
      emit("skip", n);
    },
  });
})();
