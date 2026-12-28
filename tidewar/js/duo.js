// Zwei Spieler an einer Tastatur, jeder mit seiner Hälfte des Bildschirms (Bauplan §23).
//
// Die Seite selbst ist der Tisch: Sie führt die Partie (Game, mode "hot"), speichert sie und zeigt alles Gemeinsame, also die
// ausgeführte Runde, die Menüs und das Ergebnis. Darüber liegen zwei Rahmen mit derselben Seite noch einmal, die Plätze
// (?seat=1 und ?seat=2). Jeder Platz ist ein vollständiges Spiel (mode "duo") aus der Sicht seiner Seite, mit eigener Kamera,
// eigener Oberfläche und eigener Planung. Er speichert nichts und zählt nichts; das übernimmt der Tisch.
//
// Beide reden über postMessage, denn aus einer Datei geöffnet (file://) darf kein Fenster dem anderen hineingreifen:
//   Platz → Tisch   up Partie angenommen · plan rd l halbfertige Befehle · seal rd l versiegelt · open doch noch nicht ·
//                   seen rd Runde gesehen · lost Der Stand passt nicht
//   Tisch → Platz   deal Spielstand · turn rd sum Die Planung beginnt · play l apart Beide sind fertig · back Befehle zurück ·
//                   mate st So weit ist der andere
// Was Bildschirm, Tastatur und Ton noch dazugeben, steht dort.
const Duo = (() => {
  const seat = typeof location == "undefined" || self === top ? 0 : +(/[?&]seat=([12])\b/.exec(location.search) || [])[1] || 0,
    BOTH = [1, 2],
    LOUD = /^(move|fight|hit|contact|cap|siege|relief|ruin|spawn|gone|stun|defect|power|unload|terrain|omen|say)$/;

  // ---------- Regeln des Tischs (ohne DOM, siehe tests/duo.test.mjs) ----------
  /** Sammelt die Befehle beider Plätze ein; auch halbfertige stehen in Game.desk, damit sie im Spielstand landen.
      send(p, m) stellt dem Platz p eine Nachricht zu. on(was) meldet dem Bildschirm turn (Beide planen), show (Der Tisch führt
      vor; ein Versprechen hält ihn auf), watch (Jeder sieht sie auf seinem Platz) und plan (Befehle geändert). apart(S): Sieht
      jeder die Runde auf seinem Platz? */
  function table(send, on = () => null, apart = (S) => !!S.fog) {
    const up = [0, false, false], // Der Platz hat die Partie angenommen
      had = [0, false, false], // … schon einmal: Dann beginnt sie dort nicht noch einmal mit dem Auftakt
      st = [0, "", ""]; // "" wartet auf den Beginn · plan · ready versiegelt · watch sieht die Runde
    let S = null,
      ok = null, // beendet both()
      seen = null, // beendet show()
      live = false, // Beide Spieler sitzen bereit
      shut = false;
    const all = (f) => BOTH.every(f),
      mates = () => BOTH.forEach((p) => send(p, { k: "mate", st: st[3 - p] }));
    /** Die Planung beginnt, sobald beide Plätze da sind; wer mitten in der Runde neu lädt, steigt gleich wieder ein. */
    function turn() {
      if (!ok || !live || !all((p) => up[p])) return;
      const l = BOTH.filter((p) => !st[p]);
      if (!l.length) return;
      for (const p of l) st[p] = "plan";
      for (const p of l) send(p, { k: "turn", rd: S.rd, sum: Net.print(S) });
      mates();
      on("turn");
    }
    /** Der Platz p hat genug gesehen. */
    function saw(p) {
      if (st[p] != "watch") return;
      st[p] = "";
      mates();
      const f = seen;
      if (f && all((q) => st[q] != "watch")) (seen = null), f(true);
    }
    return {
      st,
      up,
      /** Beide sitzen bereit: Ab jetzt beginnt jede Planung von selbst. */
      release() {
        live = true;
        turn();
      },
      /** Gibt dem Platz p die Partie, wie sie gerade steht. Bis er sie angenommen hat, gilt er als abwesend. */
      deal(p) {
        const { S, init, log, info, lvl, desk, fresh } = Game;
        up[p] = false;
        saw(p);
        st[p] = "";
        send(p, { k: "deal", S, init, log, info, lvl, fresh: fresh && !log.length && !had[p], l: desk[p] });
      },
      /** Lässt beide planen. Fertig, sobald beide versiegelt haben. */
      both(s) {
        S = s;
        st[1] = st[2] = "";
        return new Promise((r) => {
          ok = r;
          turn();
        });
      },
      /** Die Runde ist mit den Befehlen l beider Seiten ausgeführt, dabei geschah ev. Liefert true, wenn beide sie auf ihrem Platz
          gesehen haben, und false, sobald der Tisch sie vorführen kann. Rückt niemand vor und fällt kein Schuss, lohnt der große
          Aufzug nicht. Mit der Partie endet auch der Nebel: Die letzte Runde läuft immer hier. */
      async show(s, l, ev) {
        const own = !s.over && (apart(s) || !ev.some((e) => LOUD.test(e.e))),
          tell = () => {
            for (const p of BOTH) {
              st[p] = own ? "watch" : "";
              send(p, { k: "play", l, apart: own });
            }
            mates();
          };
        if (own) {
          on("watch");
          return new Promise((r) => ((seen = r), tell()));
        }
        // Erst sind die Hälften beiseite, dann bekommen sie die Befehle: Damit springt ihr Bild schon auf das Ergebnis
        await on("show");
        if (!shut) tell();
        return false;
      },
      hear(p, m) {
        if (m.k == "up") (up[p] = had[p] = true), turn();
        else if (m.k == "seen") saw(p);
        else if (m.k == "lost") this.deal(p);
        else if (!ok || m.rd != S.rd) return;
        else if (m.k == "plan" && st[p] == "plan") (Game.desk[p] = m.l), on("plan");
        else if (m.k == "seal" && st[p] == "plan") {
          Game.desk[p] = m.l;
          st[p] = "ready";
          mates();
          on("plan");
          if (!all((q) => st[q] == "ready")) return;
          const f = ok;
          ok = null;
          f();
        } else if (m.k == "open" && st[p] == "ready") {
          st[p] = "plan";
          send(p, { k: "back" });
          mates();
        }
      },
      close() {
        ok = seen = null;
        shut = true;
      },
    };
  }

  // ---------- Ein Platz (ohne DOM) ----------
  /** Verbindung eines Platzes zum Tisch, wie Game sie im Spiel „duo“ braucht. send(m) schickt dem Tisch eine Nachricht. */
  function place(send) {
    let due = null, // letzte Nachricht turn
      wake = null, // prüft, ob sie zur Runde passt, auf die das Spiel wartet
      got = null, // beendet swap()
      rd = 0;
    // Auch halbfertige Befehle gehören in den Spielstand, und den führt der Tisch
    Game.on("orders", () => Game.mode == "duo" && Game.phase == "plan" && send({ k: "plan", rd: Game.S.rd, l: Game.l }));
    return {
      link: {
        /** Wartet, bis der Tisch die Planung der Runde S.rd eröffnet. */
        turn: (S) =>
          new Promise((r) => {
            wake = () => {
              if (!due || due.rd != S.rd) return;
              wake = null;
              // Beide rechnen dieselben Regeln mit denselben Zahlen. Weicht doch etwas ab, gilt der Stand des Tischs
              if (due.sum != Net.print(S)) return send({ k: "lost" });
              r();
            };
            wake();
          }),
        /** Versiegelt die Befehle l. Liefert { l: Befehle beider Seiten, apart } oder null: Der Spieler hat sie zurückgeholt. */
        swap: (S, l) => {
          rd = S.rd;
          send({ k: "seal", rd, l });
          return new Promise((r) => (got = r));
        },
        unseal: () => !!got && (send({ k: "open", rd }), true),
        seen: () => send({ k: "seen" }),
        close: () => (wake = got = null),
      },
      hear(m) {
        const f = got;
        if (m.k == "turn") {
          due = m;
          wake && wake();
        } else if (f && (m.k == "play" || m.k == "back")) {
          got = null;
          f(m.k == "play" ? m : null);
        }
      },
      /** Nimmt die Partie an, die der Tisch austeilt. */
      sit(m, me) {
        due = null;
        const w = Game.start({ mode: "duo", me, S: m.S, init: m.init, log: m.log, l: m.l, lvl: m.lvl, fresh: m.fresh, link: this.link, ...m.info, resumed: m.log.length > 0 });
        send({ k: "up" });
        return w;
      },
    };
  }

  return { seat, table, place };
})();
