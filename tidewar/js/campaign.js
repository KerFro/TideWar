// Die Kampagne: Missionen mit Karte, Zielen, Drehbuch und Dialogen. Format siehe docs/ARCHITEKTUR.md §4.
//
// Eine Mission bringt zusätzlich mit:
//   talk  { Kürzel: [[wer, Text, Stimmung], …] } – jeder Eintrag ist ein Gespräch von höchstens drei Zeilen und kommt
//         höchstens einmal je Partie, immer am Stück. Mehr als fünf Zeilen fallen in keiner Runde: Ein Gespräch, das
//         nicht mehr hineinpasst, wartet als Ganzes auf die nächste. ["@", [c, r]] ist eine Kamerafahrt an dieser Stelle.
//         Kürzel aus CUES (loss, flank, name …) sind Reaktionen und kommen von selbst, wenn es passt.
//   on    { create, begin, moved, end, round, verdict }(S, X, st) – das Drehbuch. verdict liefert [Sieger, Grund].
//   sum   (S, won) → { best: dritte Medaille, quick: ersetzt „höchstens par Runden“ bei der zweiten,
//         flags: was spätere Missionen wissen müssen }
//   open  Zeilen vor der ersten Planung (wie brief); at: [c, r] richtet dabei die Kamera auf ein Feld
//   lvl   empfohlene Stufe der KI
// Ziele (S.mis.obj) tragen in d einen Satz dazu, wie man sie schafft. as an einer Einheit ist ihr Name in dieser Mission,
// wo Texte sie anders nennen als ihre Gattung ("Supply truck" für einen APC); für die Regeln zählt nur k.
// Zustand liegt nur in S.mis: st = Merker des Drehbuchs, st.said = bestellte Gespräche, st.line = noch offene Gespräche.

/** Nebenfiguren ohne eigene Befehle, Felder wie in CO. */
const CAST = {
  finch: {
    n: "Pip Finch",
    rank: "Ensign",
    t: "Sparks",
    f: 1,
    bio: "Joined the navy to see the world. So far: one cellar, one radio, one stool.",
  },
  pell: {
    n: "Orrin Pell",
    rank: "Lightkeeper",
    t: "Forty Winters",
    f: 1,
    bio: "Has written down every tide for forty years. Nobody has ever asked to see the book.",
  },
};

const Campaign = (() => {
  const { tile, byId, cells, swamped } = Rules;

  // ---------- Werkzeug ----------
  const units = (S, p, f = () => true) => S.U.filter((u) => u.p == p && u.in == null && u.hp > 0 && f(u));
  const goal = (S, id) => S.mis.obj.find((o) => o.id == id);
  const zone = (S, id) => S.mis.zones.find((z) => z.id == id);
  const within = (S, u, id) => {
    const z = zone(S, id);
    return !!z && cells(S, u).some((i) => z.hex.some(([c, r]) => r * S.W + c == i));
  };
  /**
   * Bestellt ein Gespräch, sofern es in dieser Partie noch nicht dran war; gesprochen wird es in speak.
   * at: vorher Kamerafahrt dorthin, now: drängelt sich vor, alles andere füllt {Platzhalter}.
   */
  function talk(S, X, id, { at, now, ...v } = {}) {
    const st = S.mis.st;
    if (st.said[id]) return false;
    st.said[id] = S.rd;
    const l = get(S.mis.id).talk[id].map(([who, t, mood = "neutral"]) => [
      who,
      typeof t == "string" ? t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "") : t,
      mood,
    ]);
    if (at) l.unshift(["@", at]);
    st.line[now ? "unshift" : "push"](l);
    return true;
  }
  /** Stellt dem Spieler eine Frage, sobald alles gesagt ist, was vorher bestellt wurde. */
  const pose = (S, ask) => S.mis.st.line.push([["?", ask]]);
  const BREATH = 5;
  /**
   * Spricht, was ansteht, der Reihe nach und immer ganze Gespräche: Ein abgeschnittener Rest käme erst nach dem nächsten
   * Commit, wenn die Befehle schon stehen. Was nicht mehr in BREATH Zeilen je Runde passt, wartet als Ganzes.
   */
  function speak(S, X) {
    const st = S.mis.st,
      fits = (l) => st.air + l.filter(([who]) => who != "@" && who != "?").length <= BREATH;
    while (st.line.length && fits(st.line[0]))
      for (const [who, t, mood] of st.line.shift())
        if (who == "@") X.look(...t);
        else if (who == "?") S.mis.ask = t;
        else {
          X.say(who, t, mood);
          st.air++;
        }
  }
  /** Weg über Land oder Wasser beim heutigen Pegel, ohne Rücksicht auf Einheiten. Watende dürfen durchs Watt. */
  function route(S, u, to) {
    const wade = swamped(S, u);
    return Hex.path(S.W, S.H, u.r * S.W + u.c, to[1] * S.W + to[0], (i, j, d) => {
      const w = Rules.step(S, u.k, i, j, d);
      return w >= 90 && wade && S.G[j].fl ? 1 : w;
    });
  }
  /** Ersetzt den Zugbefehl einer Einheit: so weit es geht auf das Feld to zu, gleichgültig wie gefährlich. */
  function march(S, X, u, to) {
    const l = X.ord[u.p],
      p = route(S, u, to),
      R = Rules.reach(S, u);
    for (let i = l.length; i--; ) if (l[i].t == "m" && l[i].u === u.id) l.splice(i, 1);
    if (!p) return;
    const taken = new Set(l.filter((q) => q.t == "m").map((q) => q.path[q.path.length - 1]).map(([c, r]) => r * S.W + c));
    for (let n = p.length - 1; n > 0; n--) {
      const i = p[n];
      if (R.D[i] == Infinity || taken.has(i) || Rules.grid(S)[i] || !Rules.stand(S, u, i)) continue;
      l.push({ t: "m", u: u.id, path: Rules.way(S, R, i) });
      return;
    }
  }

  /** Landungsschiff: fährt auf to zu und setzt ab, was dort auf ein freies trockenes Nachbarfeld passt. */
  function beach(S, X, v, to) {
    march(S, X, v, to);
    const l = X.ord[v.p],
      m = l.find((q) => q.t == "m" && q.u === v.id),
      [c, r] = m ? m.path[m.path.length - 1] : [v.c, v.r],
      free = Hex.nb(S.W, S.H, c, r).filter(([x, y]) => !Rules.at(S, x, y));
    for (const u of Rules.cargo(S, v)) {
      const n = free.findIndex(([x, y]) => Rules.step(S, u.k, r * S.W + c, y * S.W + x, 0) < 90);
      if (n < 0) return;
      const [x, y] = free.splice(n, 1)[0];
      l.push({ t: "u", u: v.id, id: u.id, c: x, r: y });
    }
  }

  /** Fußtruppen mit Auftrag: Wer keinen Gegner in der Nähe hat, geht auf to zu, statt Häuser zu sammeln. */
  function press(S, X, to, f = () => true) {
    const E = units(S, 3 - S.mp);
    for (const u of units(S, S.mp, (u) => u.ai == "rush" && UN[u.k].foot && f(u)))
      if (!E.some((e) => Hex.dist(e, u) <= 2)) march(S, X, u, to);
  }
  /** Setzt eine neue Einheit direkt in den Transporter v. */
  function embark(S, X, v, u) {
    const x = Sim.unit(S, { p: v.p, ...u, c: -1, r: -1, in: v.id });
    S.U.push(x);
    Rules.touch(S);
    X.add({ e: "spawn", u: { ...x }, why: "load" });
  }
  const RESCUE = "Move any unit next to them. It has to stand on dry ground itself.";
  /** Wer im Wasser steht und einen trockenen Gegner neben sich hat, wird herausgezogen und zählt für das Ziel o. */
  function haul(S, X, o) {
    for (const u of units(S, 2, (u) => swamped(S, u)))
      if (units(S, 1, (e) => !swamped(S, e)).some((e) => Hex.dist(e, u) == 1)) {
        X.gone(u, "rescue");
        o.n++;
        if (o.of && o.n >= o.of) Object.assign(o, { st: "done", of: o.n });
        talk(S, X, "first");
      }
  }
  /** Solange die Rettung läuft, sind die Felder derer im Wasser als Zone markiert. */
  function buoys(S) {
    const o = goal(S, "water"),
      hex = !o || o.st == "hidden" ? [] : units(S, 2, (u) => swamped(S, u)).map((u) => [u.c, u.r]);
    S.mis.zones = S.mis.zones.filter((z) => z.id != "rescue");
    if (hex.length) S.mis.zones.push({ id: "rescue", n: "Rescue", hex, p: 1 });
  }

  /** Felder im Umkreis n um c,r für eine Zone, die Mitte zuerst (dort sitzt auf der Karte im Menü der Kringel). */
  const ring = (W, H, c, r, n) =>
    Hex.disk(W, H, c, r, n)
      .map(([x, y]) => [x, y])
      .sort((a, b) => Hex.d0(a[0], a[1], c, r) - Hex.d0(b[0], b[1], c, r));
  /** Abstand des Feldes t zur nächsten Einheit, die nicht zu p gehört. */
  const room = (S, p, t) => Math.min(99, ...units(S, 3 - p).map((u) => Hex.dist(u, t)));
  /** Steht jemand vom Pakt im Wasser, beginnt die Rettung: Ziel und Erklärung, mit Blick auf den, der am nächsten ist. */
  function mayday(S, X, how) {
    const [u] = units(S, 2, (u) => swamped(S, u)).sort((a, b) => room(S, 2, a) - room(S, 2, b));
    if (!u) return;
    goal(S, "water").st = "open";
    talk(S, X, "water", { at: [u.c, u.r], ...how });
  }
  /**
   * Verstärkung: beim ersten Eingang der Liste, in dessen Nähe kein Spieler steht. Sind alle bewacht, kommt sie ein
   * Stück weiter am Kartenrand, so weit weg wie möglich und nie direkt neben einer Einheit des Spielers.
   */
  function arrive(S, X, p, spots, list, more = {}) {
    const far = (t) => room(S, p, t),
      near = (t) => Math.min(...spots.map(([c, r]) => Hex.dist(t, { c, r }))),
      rim = (t) => !t.c || !t.r || t.c == S.W - 1 || t.r == S.H - 1,
      place = (k) => {
        const ok = (t) => {
            const i = t.r * S.W + t.c,
              u = { k, p, hp: 1, c: t.c, r: t.r };
            return !Rules.at(S, t.c, t.r) && Rules.step(S, k, i, i, 0) < 90 && Rules.stand(S, u, i);
          },
          door = spots.map(([c, r]) => tile(S, c, r)).find((t) => far(t) >= 5 && ok(t)),
          l = door ? [] : S.G.filter((t) => (rim(t) || near(t) < 3) && near(t) < 9 && far(t) > 1 && ok(t));
        return door || l.sort((a, b) => Math.min(5, far(b)) - Math.min(5, far(a)) || near(a) - near(b))[0];
      };
    return list
      .map((k) => {
        const t = place(k);
        return t && X.spawn({ k, p, c: t.c, r: t.r, ...more }, "reinforce");
      })
      .filter(Boolean);
  }
  /** Erzwungener Pegel mit Beginn in der Zukunft (steht damit auch schon auf dem Pegelmesser), null = aufheben. */
  function force(S, X, f) {
    S.tide.f = f;
    Rules.touch(S);
    X.add({ e: "tide", v: Rules.lvl(S), f: f && { ...f }, by: 0 });
  }

  // ---------- Reaktionen: Anlass → Ereignis dieser Runde, das ihn auslöst ----------
  const CUES = {
    flood: (S, ev, me) => ev.find((e) => e.e == "hit" && e.why == "flood" && byId(S, e.id)?.p == me),
    loss: (S, ev, me) => ev.find((e) => e.e == "die" && e.p == me),
    name: (S, ev, me) => ev.find((e) => e.e == "name" && byId(S, e.id)?.p == me),
    flank: (S, ev, me) => ev.find((e) => e.e == "fight" && e.A.p == me && e.fl >= 2),
    ambush: (S, ev, me) => ev.find((e) => e.e == "contact" && byId(S, e.id)?.p == me),
    siege: (S, ev, me) => ev.find((e) => e.e == "siege" && e.p != me),
    power: (S, ev, me) => ev.find((e) => e.e == "power" && e.p == me),
    idle: (S, ev, me) => S.mis.st.idle >= 2,
  };
  /** Höchstens eine Reaktion je Runde, und nur, wenn sonst niemand etwas zu sagen hatte. */
  function react(S, X) {
    const m = get(S.mis.id);
    if (S.mis.st.air || S.mis.st.line.length) return;
    for (const k in CUES) {
      if (!m.talk[k] || S.mis.st.said[k]) continue;
      const e = CUES[k](S, X.ev, m.me);
      if (!e) continue;
      const u = byId(S, e.id ?? e.a) || {};
      return talk(S, X, k, { nm: u.nm || "", u: u.k ? UN[u.k].n.toLowerCase() : "" });
    }
  }

  // ---------- Missionen ----------
  const UNPAID = [0, 0]; // Missionen ohne Fabrik: Städte bringen kein Geld
  // cap: so viele Kommandopunkte darf der Gegner höchstens sammeln (unter 4 gibt er nie einen Befehl)
  const mis = (id, flags, o) => ({
    id,
    cap: 12,
    own: 1,
    flags: { ...flags },
    st: { said: {}, line: [], air: 0, idle: 0 },
    zones: [],
    clock: null,
    ask: null,
    toll: null, // Nummer des Kommandeursbefehls, der den Spieler hier alle Punkte kostet
    goal: {},
    ...o,
  });
  /** Antwort auf die laufende Frage der Mission (Nummer) oder null; die Frage ist danach vom Tisch. */
  function answer(S, X, id) {
    const a = S.mis.ask;
    if (!a || a.id != id) return null;
    const q = X.ord[a.p].find((q) => q.t == "x");
    if (!q) return null;
    S.mis.ask = null;
    return q.i;
  }

  /** Laufende oder nächste Ebbe, die nach den üblichen Zeiten lang genug für einen Weg ist: erste und letzte Runde. */
  function ebb(S) {
    let a = S.rd;
    while (a < S.rd + 40 && (Rules.tideAt(S, a) >= 0 || Rules.tideAt(S, a + 1) >= 0)) a++;
    let b = a;
    while (Rules.tideAt(S, b + 1) < 0) b++;
    return { a, b };
  }
  /** Kestrel Down: Reyes liest die Namen vor (read) oder schweigt. Beides leert den Wald, aber auf andere Art. */
  function decide(S, X, st, read) {
    const stay = st.stay;
    st.names = read;
    st.answer = S.rd;
    st.lift = read ? S.rd + 2 : Math.max(17, S.rd + 4);
    S.mis.clock = { n: "Skylifters", at: st.lift };
    const box = (c0, c1, r0, r1) =>
      S.G.filter((t) => t.c >= c0 && t.c <= c1 && t.r >= r0 && t.r <= r1).map((t) => [t.c, t.r]);
    S.mis.zones.push(
      { id: "lz", n: "Pickup", hex: read ? box(1, 3, 7, 8) : box(15, 17, 12, 13), p: 1 },
      { id: "exit", n: "Open sea", hex: read ? box(0, 0, 8, 13) : box(19, 19, 10, 13), p: 1 },
    );
    // Vorgelesen: Stahls Leute legen die Waffen weg. Verschwiegen: Nyx schickt sie fort, damit keiner die Kiste sieht
    for (const u of units(S, 2)) {
      u.st = read ? 99 : S.rd + 1;
      if (!read && !stay.includes(u.id)) u.ai = "hold";
      X.add({ e: "stun", id: u.id, till: u.st });
    }
    if (!read) {
      st.leave = units(S, 2, (u) => !stay.includes(u.id)).map((u) => u.id);
      return talk(S, X, "keep", ebb(S));
    }
    talk(S, X, "read");
    talk(S, X, "door");
    S.rev[2] = S.rd + 3;
    Rules.touch(S);
    X.add({ e: "reveal", p: 2, till: S.rev[2] });
  }
  /** Städte, die dem Spieler noch gehören. */
  const streets = (S) => S.G.filter((t) => t.t == "c" && t.o == 1).length;
  /** Ironclad: Kompanien des Vierten, die Stahl gefolgt sind und noch leben. So zählen Ziel, Dialog und Medaille. */
  const fourth = (S, st) => st.back.filter((id) => byId(S, id)).length;
  function muster(S, st) {
    const o = goal(S, "four");
    o.n = Math.min(o.of, fourth(S, st));
    o.st = o.n < o.of ? "open" : "done";
    return o.n;
  }
  /** Ironclad: Brandts Geschütze sehen nicht länger weg. */
  function wake(S, X, st) {
    for (const u of units(S, 1, (u) => st.guns.includes(u.id))) {
      u.st = 0;
      X.add({ e: "stun", id: u.id, till: 0 });
    }
  }
  /** Slack Water: die drei Torhäuser und wie viele Trupps (gleich welcher Seite) noch auf der alten Batterie stehen. */
  const GATES = [
    [18, 1],
    [18, 7],
    [18, 12],
  ];
  const below = (S, st) =>
    S.U.filter((u) => u.in == null && UN[u.k].land && st.low.some(([c, r]) => u.c == c && u.r == r)).length;
  const TALLY = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const squads = (n) => `${TALLY[n] || n} squad${n == 1 ? "" : "s"}`;
  /** Schluss der Kampagne: erzählt, was aus den Entscheidungen des Spielers geworden ist. f = Merker, stars = alle Medaillen. */
  function tale(f, stars = 0) {
    const l = [
      ["finch", "Third valve's open. It's coming through. It's... it's up to my knees. That's all it is.", "shock"],
      ["finch", "Doesn't somebody have to stay behind and hold it? In films there's always somebody who stays and..."],
      ["pell", "It's a valve. It stays where you put it."],
      ["nyx", "Nine thousand a year, Admiral. They're yours now."],
      ["holt", "You could have asked for help."],
      ["nyx", "I did. For eleven years. I have a drawer full of very polite replies."],
      f.left
        ? ["brandt", `There were ${squads(f.left)} on the battery when it opened. I have the names. I always have the names.`, "grim"]
        : ["brandt", "Four hundred and six, all off the battery. I counted them twice. The second time was for pleasure."],
      ["holt", "That was the winter. Lieutenant Finch reads the tides on the radio now. Six o'clock, both coasts."],
      ["finch", "Both languages. I still get sick on boats.", "smile"],
      f.names
        ? ["stahl", "The plaque is on the lighthouse. All forty-one. The six names have their accents."]
        : ["stahl", "The plaque is on the lighthouse. I read the names out myself. It takes four minutes."],
    ];
    if (f.spared) l.push(["okoro", "Two of the lads from Keeper's Point have stayed on. They wanted to see the potatoes through."]);
    if (f.cooks) l.push(["okoro", "The Cooks have gone back to cooking. Some of it is still a hostile act.", "smile"]);
    if (f.moth) l.push(["reyes", "Moth flies the post now. The right way up, if anybody's looking."]);
    if (f.levi === 1) l.push(["pell", "Something big goes past the Point of an evening. Doesn't stop. I wave."]);
    if (f.levi === 0) l.push(["pell", "It's quiet out past the bank these days. Quieter than I like."]);
    if (stars > 23) l.push(["holt", "Twenty-four medals. I've told them to stop. I've nowhere to put them."]);
    l.push(
      ["finch", "There's a card from the Doctor. No letter. It just says 'Nineteen this spring'."],
      ["holt", "And last spring?"],
      ["stahl", "Two thousand one hundred. I looked it up. Then I looked it up again."],
      ["holt", "Most of them only needed telling."],
      ["pell", "Ebb's at four. Mind the brooms."],
    );
    return l.map(([who, t, mood]) => (mood ? { who, t, mood } : { who, t }));
  }

  const list = [
    // ================================================================ 1
    {
      id: "light",
      n: "Low Light",
      place: "Keeper's Point",
      at: [0.22, 0.62],
      d: "The lighthouse has gone dark. There is a way across, twice a day.",
      me: 1,
      co: ["holt", "brandt"],
      biome: "temperate",
      lvl: 1,
      par: 16,
      medals: ["Retake the lighthouse", "Finish by round 16", "Pull two Pact squads out of the water"],
      brief: [
        { who: "holt", t: "That light burned for forty years. Last night it went out.", mood: "grim" },
        { who: "finch", t: "The Pact landed at three this morning. Small garrison. No word from the keeper." },
        { who: "finch", t: "Ensign Finch, Admiral. Signals. It's my first day." },
        { who: "holt", t: "It's everyone's first day, Finch. The war is six hours old.", mood: "smile" },
        { who: "holt", t: "There's a sandbar out to the light. It shows at low water. Until then, clear the beach." },
        { who: "finch", t: "Pick a unit, then a hex. Nobody moves until you give the word." },
      ],
      win: [
        { who: "finch", t: "They all had tide tables on them. Brand new. Low water's printed two hours too long." },
        { who: "holt", t: "Then the Pact needs a better printer." },
        { who: "pell", t: "My lamp was out before they landed, you know. I was on the stairs with the oil." },
        { who: "finch", t: "Before? Then who put it out?", mood: "shock" },
        { who: "pell", t: "First sensible question in forty years.", mood: "smile" },
      ],
      lose: [
        { who: "finch", t: "The water's back and the light's still dark.", mood: "grim" },
        { who: "holt", t: "Then we go again tonight. There's always another ebb." },
      ],
      talk: {
        swap: [
          ["finch", "It swaps every round. Last round we moved and they shot. Now we shoot while they move."],
          ["finch", "Pick a target and read the numbers. What they say is what happens. There's no luck in it."],
        ],
        close: [["finch", "Our turn to move again. Get right up next to them, then we can shoot next round."]],
        clear: [
          ["finch", "That's the beach. Our turn to move again."],
          ["holt", "Down to the water's edge, then. The bar comes up in two rounds."],
        ],
        ebb: [
          ["holt", "There she goes. Sand's as good as a road until round eleven."],
          ["finch", "That was sea a minute ago."],
          ["holt", "It will be again. Cross, and don't stop to look at the shells."],
        ],
        late: [["finch", "Water's back in two rounds. Anyone still on the sand wants to be somewhere else."]],
        island: [["finch", "A unit that stays put digs in, a bit deeper every round. They've been here a while."]],
        stairs: [["finch", "The light's empty. It has to be infantry, though. Tanks don't do stairs."]],
        pell: [
          ["pell", "You took your time. Mind the steps, they've had boots on them all day."],
          ["holt", "Orrin Pell. We had you down as dead.", "smile"],
          ["pell", "I was in the oil cellar. Nobody looked."],
        ],
        column: [["@", [20, 4]], ["finch", "Movement on the far shore. A whole company, on foot. Come to relieve their friends."]],
        sand: [["finch", "They're walking out onto the bar. Now? Everybody has the tide tables. They hang in kitchens.", "shock"]],
        water: [
          ["finch", "They're not turning back. Why aren't they turning back?", "shock"],
          ["holt", "Anyone in the water is a sailor, Finch. Get next to them and pull them out.", "grim"],
        ],
        first: [["finch", "They're out. One of them won't stop apologising for the trouble."]],
        shot: [["holt", "They can't shoot back out there. That's not a fight. Leave it.", "angry"]],
        flood: [["finch", "Those are ours in the water! They can't fight in it, and it's killing them.", "shock"]],
        loss: [
          ["finch", "We've lost a unit. Is there... is there a form?", "shock"],
          ["holt", "There's a form. Later.", "grim"],
        ],
        flank: [
          ["finch", "Every extra unit next to the target makes the shot hit harder. That's hardly fair."],
          ["holt", "No."],
        ],
        name: [
          ["finch", "The {u} crew painted a name on the side. {nm}. Is that allowed?"],
          ["holt", "It's practically required.", "smile"],
        ],
        idle: [["holt", "The sea won't wait for us, Finch. Tell them to move."]],
      },
      make: (flags) => ({
        M: Maps.parse({
          n: "Low Light",
          flats: false,
          rows: [
            "ffmf.~~dddddddddddd~~ff",
            "ff..b~dddd~~~~dddddd~.f",
            "f.c..b~dd~mm.~~dddd~b.f",
            "f...b~~d~bfm..~~d~~b..f",
            "....b=====b..L.====b...",
            "....b=====b....====b..f",
            "fc..b~~~~~bb.b~~d~~~..f",
            "f...b~~ddd~~b~~dddd~~.f",
            "ff..~~dddddddddddddd~ff",
          ],
          own: { 1: ["2,2", "1,6"], 2: ["13,4"] },
          look: { "13,4": "lighthouse" },
          roads: [["1,6", "2,2"]],
          units: [
            { k: "L", p: 1, c: 1, r: 4 },
            { k: "T", p: 1, c: 1, r: 3 },
            { k: "T", p: 1, c: 1, r: 5 },
            { k: "T", p: 1, c: 0, r: 4 },
            { k: "R", p: 1, c: 0, r: 5 },
            { k: "T", p: 2, c: 4, r: 4, hp: 8, ai: "hold" },
            { k: "m", p: 2, c: 4, r: 5, hp: 8, ai: "hold" },
            { k: "m", p: 2, c: 12, r: 5, hp: 8, ai: "hold" },
            { k: "T", p: 2, c: 13, r: 4, hp: 8, ai: "hold" },
          ],
        }),
        opt: {
          fund: [0, 0],
          inc: UNPAID,
          wx: 0,
          drops: 0,
          tides: {
            intro: [
              [0, 4],
              [-1, 6],
              [0, 2],
              [1, 4],
              [0, 2],
            ],
          },
          mis: mis("light", flags, {
            cap: 3,
            obj: [
              {
                id: "beach",
                t: "Clear our beach",
                d: "Two squads, and they won't budge. Move up next to them in one round, shoot in the next.",
                main: 1,
                st: "open",
                n: 0,
                of: 2,
              },
              {
                id: "light",
                t: "Retake the lighthouse",
                d: "Get infantry onto it. The only way across is the sandbar, and only at low water.",
                main: 1,
                st: "open",
              },
              {
                id: "hold",
                t: "Hold it against the relief column",
                d: "Keep the lighthouse until no Pact unit is left, beaten or pulled out of the water.",
                main: 1,
                st: "hidden",
              },
              { id: "water", t: "Pull Pact squads out of the water", d: RESCUE, st: "hidden", n: 0, of: 2 },
            ],
            zones: [{ id: "light", n: "Lighthouse", hex: [[13, 4]], p: 1 }],
            clock: { n: "Low water", at: 5 },
          }),
        },
      }),
      on: {
        create(S, X, st) {
          st.beach = units(S, 2, (u) => u.c < 6).map((u) => u.id);
          st.col = [];
        },
        begin(S, X, st) {
          // Die Kolonne folgt ihrer (falschen) Gezeitentafel, nicht der Vernunft
          if (S.mp == 2)
            for (const id of st.col) {
              const u = byId(S, id);
              if (u) march(S, X, u, S.rd < 10 ? [19, Math.max(3, u.r)] : [13, 4]);
            }
        },
        moved(S, X, st) {
          if (goal(S, "water").st != "hidden") haul(S, X, goal(S, "water"));
        },
        end(S, X, st) {
          const b = goal(S, "beach"),
            l = goal(S, "light");
          b.n = st.beach.filter((id) => !byId(S, id)).length;
          if (b.n == b.of) b.st = "done";
          if (l.st == "open" && tile(S, 13, 4).o == 1) {
            l.st = "done";
            goal(S, "hold").st = "open";
            talk(S, X, "pell");
          }
          if (S.rd > 11 && X.ev.some((e) => e.e == "fight" && e.A.p == 1 && tile(S, e.D.c, e.D.r).fl)) talk(S, X, "shot");
          if (S.rd == 10 && st.col.length) talk(S, X, "sand");
        },
        round(S, X, st) {
          const mine = units(S, 1);
          if (S.rd == 2) talk(S, X, "swap");
          if (S.rd == 3) talk(S, X, goal(S, "beach").st == "done" ? "clear" : "close");
          if (S.rd == 5) {
            S.mis.clock = { n: "Water returns", at: 11 };
            S.mis.zones.push({
              id: "bar",
              n: "Sandbar",
              hex: S.G.filter((t) => t.fl && t.c < 10).map((t) => [t.c, t.r]),
              p: 1,
            });
            talk(S, X, "ebb");
          }
          if (S.rd == 7) talk(S, X, "island");
          if (S.rd == 8) {
            for (const r of [3, 4, 5]) {
              const u = X.spawn({ k: "T", p: 2, c: 22, r, hp: 7 }, "reinforce");
              if (u) st.col.push(u.id);
            }
            talk(S, X, "column");
          }
          if (S.rd == 9 && mine.some((u) => tile(S, u.c, u.r).fl)) talk(S, X, "late");
          if (S.rd == 11) {
            S.mis.zones = S.mis.zones.filter((z) => z.id != "bar");
            S.mis.clock = null;
            mayday(S, X);
          }
          const guard = Rules.at(S, 13, 4);
          if (S.rd > 9 && goal(S, "light").st == "open" && guard?.p != 2) talk(S, X, "stairs");
          if (S.rd == 13 && goal(S, "light").st == "open") S.mis.clock = { n: "Next low water", at: 19 };
          if (S.rd == 20) S.mis.clock = null;
        },
        verdict(S, X, st) {
          const lit = tile(S, 13, 4).o == 1;
          if (S.rd >= 11 && lit && !units(S, 2).length) {
            goal(S, "hold").st = "done";
            return [1, "The light is back on"];
          }
          if (!units(S, 1, (u) => UN[u.k].cap).length) return [2, "Nobody left who can take the light"];
          if (S.rd >= 19 && !lit) return [2, "The next ebb brought the rest of them"];
        },
      },
      sum: (S) => ({ best: goal(S, "water").n >= 2, flags: { spared: goal(S, "water").n } }),
    },
    // ================================================================ 2
    {
      id: "causeway",
      n: "The Causeway",
      place: "Broom Sands",
      at: [0.38, 0.76],
      d: "Five trucks, nine miles of sand, one low tide.",
      me: 1,
      co: ["holt", "brandt"],
      biome: "temperate",
      lvl: 1,
      par: 13,
      medals: ["Get three trucks to Saltgate", "Finish by round 13", "All five trucks, including the mail"],
      brief: [
        { who: "okoro", t: "Colonel Okoro, Saltgate. I have nine hundred people, one working gun and no flour." },
        { who: "holt", t: "Whoever holds Saltgate holds the strait, Colonel. You'll have five trucks by lunch." },
        { who: "pell", t: "Over the Broomway, then. It's dry at low water. Keep between the brooms." },
        { who: "finch", t: "The table gives us low water until the end of round twelve." },
        { who: "okoro", t: "Flour, diesel, shells, medicine, mail. If it comes to choosing, don't ask me which.", mood: "grim" },
        { who: "brandt", t: "Marshal Brandt, on your frequency. I count five trucks. I will go on counting." },
      ],
      win: [
        { who: "okoro", t: "I'd kiss the drivers, but there's a queue.", mood: "smile" },
        { who: "finch", t: "The tide came in four rounds early. That's not in any table. I went back forty years." },
        { who: "pell", t: "It's in my book. Twice, last winter. I wrote to the Admiralty. They sent me a calendar." },
        { who: "holt", t: "Bring me the book, Orrin.", mood: "grim" },
      ],
      lose: [
        { who: "okoro", t: "We'll manage. We still have seaweed." },
        { who: "holt", t: "No. We go again at the next low water, and this time nobody stops.", mood: "grim" },
      ],
      open: [
        { who: "pell", at: [6, 3], t: "Those are the brooms. Don't step off because it looks shorter. It isn't." },
        { who: "finch", at: [11, 4], t: "Trucks do three hexes a move on sand. It's further than it looks. Please keep them rolling." },
      ],
      talk: {
        boats: [
          ["finch", "Two of their gunboats are just sitting on the sand."],
          ["pell", "Caught by the ebb. They can't move till it's back. They can still bite, mind."],
          ["finch", "Our skimmers can hurt them. So can Saltgate's gun. We've got until the water's back."],
        ],
        gun: [
          ["@", [11, 1]],
          ["finch", "They're bolting a gun together up on Gull Rock. Reaches four hexes. Ready in round seven."],
          ["pell", "Then I'd be past it in round seven."],
        ],
        raid: [["finch", "Two skimmers coming down from the north. Theirs. They don't care if it's wet or dry."]],
        early: [
          ["pell", "Water's turning. Look at the brooms. That's four rounds early."],
          ["finch", "The table says twelve.", "shock"],
          ["pell", "Table's fine. It's the sea that's wrong.", "grim"],
        ],
        call: [
          ["holt", "I can call the ebb back. This round and the next. It takes everything I have left."],
          ["holt", "So don't ask while the sand's still dry."],
        ],
        spent: [["holt", "That's everything I had. It'll be a while before the sea listens to me again."]],
        afloat: [["pell", "And with the water comes a boat. Any truck still out there wants high ground, or luck."]],
        now: [["finch", "Admiral, they're in the water. If you're going to ask the sea for a favour, it's now.", "shock"]],
        power: [
          ["finch", "How does she do that?"],
          ["pell", "Do what?"],
        ],
        lost1: [["brandt", "Four."]],
        lost2: [["brandt", "Three."]],
        lost3: [["brandt", "Two. That will be all."]],
        first: [["okoro", "First one's through the gate! My cooks are crying. It might be the onions.", "smile"]],
        mail: [["okoro", "Is that the mail? ... Give us a minute.", "smile"]],
        shut: [["okoro", "Shut it, then. Tell the others to turn round. And tell them thank you."]],
        open: [["okoro", "I was hoping you'd say that. The kettle's on.", "smile"]],
        wrecks: [["pell", "That's both of them for the crabs. Forty years I've wanted to see somebody do that."]],
        all: [
          ["brandt", "Five."],
          ["brandt", "I shall have to count more carefully.", "grim"],
        ],
        most: [["okoro", "That's the last of them. We'll make it do. We always make it do."]],
        flood: [["pell", "Told you. Between the brooms, and before the water. In that order."]],
        loss: [["finch", "One of the escorts is gone. The trucks are still rolling.", "grim"]],
        name: [["finch", "They're calling that {u} {nm} now. Apparently it's a compliment."]],
        idle: [["pell", "Sand won't get any shorter by looking at it."]],
      },
      make: (flags) => ({
        M: Maps.parse({
          n: "The Causeway",
          flats: false,
          rows: [
            "ff..~~ddd~=b=~ddd~~.f",
            "f...~~ddd~=.m=~dd~~.f",
            ".c..~==~~d~===~d~=~..",
            "f...====~~~==~~===~..",
            "..c.==============...",
            "....====~==~R===~=...",
            "...b=====~~=.b=~==~..",
            ".c..~====~~~===~==~..",
            "f..b~==~~ddd~~~~=~~.c",
            "f...~~~ddddddd~~~~~.f",
            "ff..~~ddddddddddd~~ff",
          ],
          own: { 1: ["1,2", "2,4", "1,7", "20,8"] },
          roads: [
            ["1,2", "2,4", "3,4"],
            ["1,7", "2,4"],
            ["18,4", "20,5", "20,8"],
          ],
          units: [
            { k: "G", p: 1, c: 5, r: 4, nm: "Flour", as: "Supply truck" },
            { k: "G", p: 1, c: 4, r: 5, nm: "Diesel", as: "Supply truck" },
            { k: "G", p: 1, c: 4, r: 4, nm: "Shells", as: "Supply truck" },
            { k: "G", p: 1, c: 3, r: 5, nm: "Medicine", as: "Supply truck" },
            { k: "G", p: 1, c: 3, r: 4, nm: "Mail", as: "Supply truck" },
            { k: "s", p: 1, c: 5, r: 2 },
            { k: "s", p: 1, c: 6, r: 6 },
            { k: "L", p: 1, c: 4, r: 3 },
            { k: "A", p: 1, c: 18, r: 5, nm: "Grandmother" },
            { k: "T", p: 1, c: 19, r: 4 },
            { k: "A", p: 2, c: 11, r: 0, ai: "hold", st: 6 },
            { k: "T", p: 2, c: 11, r: 1, ai: "hold" },
            { k: "P", p: 2, c: 7, r: 3, f: 3, as: "Gunboat" },
            { k: "P", p: 2, c: 14, r: 5, f: 2, as: "Gunboat" },
          ],
        }),
        opt: {
          co: ["holt", "brandt"],
          cp: [1, 0],
          fund: [0, 0],
          inc: UNPAID,
          wx: 0,
          drops: 0,
          // Der Fahrplan selbst sagt die Wahrheit; die gedruckte Tafel (Ebbe bis Runde 12) liegt als Zwang darüber
          tides: {
            intro: [
              [-1, 8],
              [0, 2],
              [1, 4],
              [0, 2],
            ],
          },
          mis: mis("causeway", flags, {
            cap: 3,
            obj: [
              {
                id: "trucks",
                t: "Get trucks to Saltgate",
                d: "Drive them onto the marked road at the far end. Three are enough, five are better.",
                main: 1,
                st: "open",
                n: 0,
                of: 3,
              },
              {
                id: "boats",
                t: "Wreck the stranded gunboats",
                d: "They can't move until the water is back. Skimmers and artillery can hurt them.",
                st: "open",
                n: 0,
                of: 2,
              },
            ],
            zones: [
              { id: "gate", n: "Saltgate road", hex: [[18, 4], [17, 3], [17, 4], [17, 5], [18, 5]], p: 1 },
            ],
            clock: { n: "Water returns", at: 13 },
          }),
        },
      }),
      on: {
        create(S, X, st) {
          S.tide.f = { v: -1, from: 9, till: 12 };
          tile(S, 12, 5).q = 1; // Ruine ohne Fund: Gold hätte hier niemand auszugeben
          st.trucks = units(S, 1, (u) => u.k == "G").map((u) => u.id);
          st.boats = units(S, 2, (u) => u.k == "P").map((u) => u.id);
          st.in = [];
        },
        begin(S, X, st) {
          const a = answer(S, X, "gate");
          if (a == null) return;
          st.shut = !a;
          talk(S, X, a ? "open" : "shut");
        },
        moved(S, X, st) {
          const o = goal(S, "trucks");
          for (const u of units(S, 1, (u) => u.k == "G" && within(S, u, "gate"))) {
            st.in.push(u.nm);
            o.n++;
            talk(S, X, u.nm == "Mail" ? "mail" : "first");
            X.gone(u, "arrived");
          }
          // Drei genügen; danach zählt die Anzeige bis fünf weiter
          if (o.n >= 3) Object.assign(o, { st: "done", of: 5 });
        },
        end(S, X, st) {
          const b = goal(S, "boats"),
            left = units(S, 1, (u) => u.k == "G").length,
            lost = st.trucks.length - st.in.length - left;
          for (let i = 1; i <= Math.min(3, lost); i++) talk(S, X, "lost" + i);
          b.n = st.boats.filter((id) => !byId(S, id)).length;
          if (b.st == "open" && b.n == b.of) {
            b.st = "done";
            talk(S, X, "wrecks");
          }
          S.mis.goal[2] = units(S, 1, (u) => u.k == "G").map((u) => [u.c, u.r]);
          // Die Ebbe lässt sich nur einmal rufen: Danach ist Maren leer. Sie hat es angekündigt, und jetzt sagt sie es
          if (S.mis.toll != null && X.ev.some((e) => e.e == "power" && e.p == 1 && e.i == S.mis.toll)) {
            S.mis.toll = null;
            S.cp[1] = 0;
            X.add({ e: "cp", v: [...S.cp] });
            talk(S, X, "spent");
            talk(S, X, "power");
          }
        },
        round(S, X, st) {
          if (S.rd == 2) talk(S, X, "boats");
          if (S.rd == 3) talk(S, X, "gun");
          if (S.rd == 4) {
            arrive(S, X, 2, [[17, 0], [13, 1]], ["s", "s"], { ai: "rush", hp: 6 });
            talk(S, X, "raid");
          }
          // Hier lügt die Tafel zum ersten Mal: Das Wasser kommt vier Runden zu früh
          const f = S.tide.f;
          if (!st.early && (S.rd == 7 || !f || f.till != 12)) {
            st.early = 1;
            if (S.rd <= 8) S.mis.clock = { n: "Water returns", at: 9 };
            if (f && f.till == 12) force(S, X, null);
            talk(S, X, "early");
          }
          if (S.rd == 8) {
            S.mis.toll = 0;
            talk(S, X, "call");
          }
          // Mit dem Wasser kommen ihre Boote
          if (S.rd == 10) {
            arrive(S, X, 2, [[16, 0], [7, 0], [12, 10]], ["P"], { ai: "rush", as: "Gunboat" });
            talk(S, X, "afloat");
          }
          if (S.rd == 17) S.mis.clock = { n: "Water returns", at: 21 };
          if (S.rd == 21) S.mis.clock = null;
          if (S.rd == 9) {
            S.mis.clock = { n: "Next low water", at: 17 };
            if (S.cp[1] >= CO.holt.pw[0].c && units(S, 1, (u) => u.k == "G" && swamped(S, u)).length) talk(S, X, "now");
          }
          // Wer genug hat, darf aufhören; wer alle fünf will, muss die nächste Ebbe abwarten
          if (S.rd > 10 && st.in.length >= 3 && st.in.length < 5 && !st.asked && Rules.lvl(S) >= 0) {
            st.asked = 1;
            pose(S, {
              p: 1,
              id: "gate",
              who: "okoro",
              q: "That's enough to live on. The rest are out there with the water coming up. Do I shut the gate?",
              opts: ["Shut the gate. Call the others back.", "Leave it open. They're still coming."],
            });
          }
        },
        verdict(S, X, st) {
          const left = units(S, 1, (u) => u.k == "G").length,
            n = st.in.length;
          if (n + left < 3) return [2, "Too few trucks left"];
          if (st.shut) return [1, "The convoy is through"];
          if (!left || S.rd > 22) {
            if (n < 3) return [2, "Saltgate is still waiting"];
            talk(S, X, n == 5 ? "all" : "most");
            return [1, n == 5 ? "All five trucks are in" : "The convoy is through"];
          }
        },
      },
      sum: (S) => ({ best: S.mis.st.in.length == 5, flags: { cargo: S.mis.st.in } }),
    },
    // ================================================================ 3
    {
      id: "landing",
      n: "Night Landing",
      place: "Gannet Head",
      at: [0.5, 0.3],
      d: "A radar that never looks our way. Find out what it does look at.",
      me: 1,
      co: ["holt", "stahl"],
      biome: "temperate",
      lvl: 2,
      par: 19,
      medals: ["Bring Finch home with the log", "Finish by round 19", "Sink all three transports in the harbour"],
      brief: [
        { who: "holt", t: "The Pact has a radar on Gannet Head. It isn't on any plan, and it never looks our way." },
        { who: "holt", t: "I'd like to know what it does look at." },
        { who: "finch", t: "You'd need somebody ashore who can read the dials, Admiral." },
        { who: "holt", t: "I would, yes." },
        { who: "finch", t: "Oh.", mood: "shock" },
        { who: "holt", t: "High water until round four. The boats can run right up the beach and put you down dry." },
        { who: "holt", t: "From round seven the sea is out, and it stays out. A boat on the beach stays on the beach." },
      ],
      open: [
        { who: "finch", at: [10, 2], t: "There's a bunker right under the station. We could land anywhere that isn't there." },
        { who: "holt", at: [8, 11], t: "Limpet gets into the harbour on the high water, lies on the bottom and waits." },
        { who: "holt", at: [15, 10], t: "One torpedo wakes the whole town. Not before Finch is in, if you can help it." },
      ],
      win: [
        { who: "finch", t: "It's a log. Every night, the same line. Distance to the moon. It goes back eleven years." },
        { who: "holt", t: "Who signed it?" },
        { who: "finch", t: "Somebody's cut the name out. Very neatly. I think they used a ruler." },
        { who: "okoro", t: "And all those tanks in the harbour?" },
        { who: "holt", t: "They're coming to you, Amara.", mood: "grim" },
        { who: "okoro", t: "Then I'd better tell the cooks." },
      ],
      lose: [
        { who: "holt", t: "Turn the boats around.", mood: "grim" },
        { who: "holt", t: "Nobody tells me that was worth a radar. Again. Tomorrow, on the high water." },
      ],
      talk: {
        dawn: [["finch", "It's getting light. I liked it better when they couldn't see me being sick."]],
        ashore: [["finch", "I'm ashore. It isn't moving. I'd forgotten what that's like.", "smile"]],
        leave: [["finch", "The sea goes at round seven. Whatever's on the beach then belongs to the beach."]],
        dry: [
          ["finch", "The boat's on dry land."],
          ["holt", "It'll come back."],
          ["finch", "The boat or the water?"],
        ],
        clever: [["holt", "Boats are lying off, and there's sand to walk on. Somebody read the table.", "smile"]],
        moon: [
          ["finch", "I'm in. The dish isn't pointed at the sea. It isn't pointed at us, either."],
          ["holt", "Then what is it pointed at?"],
          ["finch", "The moon."],
        ],
        army: [
          ["@", [16, 9]],
          ["finch", "Admiral, look at the harbour. That's not a garrison. That's everybody.", "shock"],
          ["holt", "Walk, Finch. Don't run. All right, run."],
        ],
        six: [["stahl", "This is General Stahl. It is ten past six. My people were to sleep until seven."]],
        early: [
          ["holt", "That's done it. Every lamp in Varrow just came on.", "grim"],
          ["stahl", "This is General Stahl. It is ten to five. I find that inconsiderate."],
        ],
        tanks: [["stahl", "I am sending light tanks to your beach. They will be there in four rounds. They always are."]],
        hunter: [["finch", "Corvette coming home round the point. Limpet wants to be somewhere else."]],
        sunk: [["finch", "One transport less. It was empty. I counted people, and there weren't any."]],
        three: [["okoro", "Three boats fewer for my beach. Remind me to buy that submarine a drink.", "smile"]],
        limpet: [["holt", "We've lost Limpet. Thirty-one people. I know their names, so don't read them to me.", "grim"]],
        aboard: [["finch", "I'm on the boat. I'm holding the log. I'm also holding a bucket."]],
        ambush: [["finch", "There was somebody there. In the dark. There was just somebody there!", "shock"]],
        loss: [["finch", "We've lost some of the landing party. They were ahead of me. They were supposed to be."]],
        name: [["finch", "The {u} lot are {nm} now. They wanted it on record. I'm the record."]],
        idle: [["holt", "Nobody ever took a headland by looking at it."]],
      },
      make: (flags) => ({
        M: Maps.parse({
          n: "Night Landing",
          flats: false,
          rows: [
            "dddddd~~~bmfm..ff...f.",
            "ddddd~==b.mLf.f...c..f",
            "dddd~~==bfmf.m.f......",
            "ddddd~==bf.f...f..f...",
            "dddd~==b.f..f.........",
            "dddd~==bb.f...f..c...f",
            "ddd~===b.ff.f.....f...",
            "dddd~==bbff...f......c",
            "ddddd~~b.ff..f...F....",
            "dddddd~~bb.f....c...f.",
            "ddddddd~~bbb...PP..f..",
            "ddddddddd~~~~~~~~~~~.f",
            "dddddddddddd~~~~~~~~~f",
            "dddddddddddddddddddd~~",
          ],
          own: { 2: ["11,1", "18,1", "17,5", "21,7", "17,8", "16,9", "15,10", "16,10"] },
          roads: [
            ["18,1", "17,5", "17,8", "16,9", "16,10"],
            ["17,8", "21,7"],
          ],
          units: [
            { k: "C", p: 1, c: 2, r: 5, load: ["E", "T"] },
            { k: "C", p: 1, c: 2, r: 7, load: ["L", "T"] },
            { k: "r", p: 1, c: 5, r: 6 },
            { k: "P", p: 1, c: 1, r: 4 },
            { k: "Q", p: 1, c: 7, r: 12, nm: "Limpet" },
            { k: "u", p: 2, c: 9, r: 0, ai: "hold" },
            { k: "m", p: 2, c: 11, r: 1, mhp: 5, ai: "hold" },
            { k: "T", p: 2, c: 12, r: 3, hp: 8, ai: "guard" },
            { k: "m", p: 2, c: 10, r: 5, hp: 8, ai: "hold" },
            { k: "P", p: 2, c: 13, r: 11, ai: "hold" },
            { k: "C", p: 2, c: 15, r: 11, ai: "hold", as: "Transport" },
            { k: "C", p: 2, c: 16, r: 11, ai: "hold", as: "Transport" },
            { k: "C", p: 2, c: 17, r: 12, ai: "hold", as: "Transport" },
            { k: "L", p: 2, c: 16, r: 7, hp: 7, ai: "hold" },
            { k: "L", p: 2, c: 18, r: 7, hp: 7, ai: "hold" },
            { k: "R", p: 2, c: 19, r: 8, ai: "hold" },
            { k: "K", p: 2, c: 16, r: 8, ai: "hold" },
            { k: "K", p: 2, c: 15, r: 9, ai: "hold" },
            { k: "M", p: 2, c: 14, r: 9, ai: "hold" },
            { k: "A", p: 2, c: 18, r: 9, ai: "hold" },
            { k: "W", p: 2, c: 19, r: 10, ai: "hold" },
            { k: "T", p: 2, c: 14, r: 8, ai: "hold" },
            { k: "T", p: 2, c: 15, r: 7, ai: "hold" },
            { k: "T", p: 2, c: 13, r: 10, ai: "hold" },
          ],
        }),
        opt: {
          co: ["holt", "stahl"],
          cp: [2, 0],
          fund: [0, 0],
          inc: UNPAID,
          fog: 1,
          dawn: 10,
          wx: 0,
          wx0: "fog",
          drops: 0,
          tides: {
            intro: [
              [1, 4],
              [0, 2],
              [-1, 8],
              [0, 2],
            ],
          },
          mis: mis("landing", flags, {
            cap: 3,
            obj: [
              {
                id: "radar",
                t: "Get Finch into the radar station",
                d: "Finch is with the engineers. Clear the station, then walk them onto it.",
                main: 1,
                st: "open",
              },
              {
                id: "home",
                t: "Bring Finch back out to sea",
                d: "Get Finch aboard a landing ship and sail it to the open sea on the west edge.",
                main: 1,
                st: "hidden",
              },
              {
                id: "ships",
                t: "Sink the transports in Port Varrow",
                d: "Limpet's torpedoes will do it. The first one wakes the whole town.",
                st: "open",
                n: 0,
                of: 3,
              },
            ],
            zones: [
              { id: "radar", n: "Radar station", hex: [[11, 1]], p: 1 },
              { id: "bunker", n: "Bunker", hex: ring(22, 14, 9, 0, 2), p: 2 },
            ],
            clock: { n: "Sea goes out", at: 7 },
          }),
        },
      }),
      on: {
        create(S, X, st) {
          Object.assign(S.U.find((u) => u.k == "E"), { hero: 1, nm: "Finch" });
          st.finch = S.U.find((u) => u.hero).id;
          st.ships = units(S, 2, (u) => u.k == "C").map((u) => u.id);
          st.alarm = 0;
        },
        end(S, X, st) {
          const f = byId(S, st.finch),
            o = goal(S, "ships"),
            r = goal(S, "radar"),
            sub = S.U.some((u) => u.p == 1 && u.k == "Q");
          if (!f) return;
          if (f.in == null && S.rd < 6) talk(S, X, "ashore");
          const n = st.ships.filter((id) => !byId(S, id)).length;
          if (n > o.n) {
            o.n = n;
            if (n == 3) o.st = "done";
            talk(S, X, n == 3 ? "three" : "sunk");
          }
          if (!sub && o.st == "open") {
            o.st = "fail";
            talk(S, X, "limpet");
          }
          if (r.st == "open" && f.in == null && f.c == 11 && f.r == 1) {
            r.st = "done";
            goal(S, "home").st = "open";
            S.mis.zones = [{ id: "sea", n: "Open sea", hex: S.G.filter((t) => t.c < 2).map((t) => [t.c, t.r]), p: 1 }];
            S.rev[1] = S.rd + 3;
            Rules.touch(S);
            X.add({ e: "reveal", p: 1, till: S.rev[1] });
            talk(S, X, "moon");
            talk(S, X, "army");
          }
          if (!st.alarm && (r.st == "done" || n)) {
            st.alarm = S.rd;
            if (r.st != "done") talk(S, X, "early");
            for (const u of units(S, 2)) if (u.k == "P" || (u.k == "T" && u.c == 14)) u.ai = "rush";
          }
          if (r.st == "done" && f.in != null) talk(S, X, "aboard");
          const boat = f.in != null ? byId(S, f.in) : f;
          // Gesucht wird, wo der Alarm losging, und dann dort, wo Finch zuletzt jemand gesehen hat
          if (r.st == "done" && !S.mis.goal[2]) S.mis.goal[2] = [[11, 1]];
          if (!Rules.hid(S, boat, 2)) S.mis.goal[2] = [[boat.c, boat.r]];
        },
        round(S, X, st) {
          if (S.rd == 4) talk(S, X, "leave");
          if (S.rd == 5) {
            X.weather("clear", 99);
            talk(S, X, "dawn");
          }
          if (S.rd == 7) {
            S.mis.clock = { n: "Sea comes back", at: 15 };
            const dry = units(S, 1, (u) => u.k == "C" && "sb".includes(Rules.eff(S, tile(S, u.c, u.r))));
            talk(S, X, dry.length ? "dry" : "clever");
          }
          if (st.alarm && S.rd == st.alarm + 2) {
            for (const u of units(S, 2, (u) => u.k == "L")) u.ai = "rush";
            if (!st.said.early) talk(S, X, "six");
            talk(S, X, "tanks");
          }
          if (st.alarm && S.rd == st.alarm + 5) {
            arrive(S, X, 2, [[20, 13]], ["D"], { ai: "rush" });
            if (S.U.some((u) => u.p == 1 && u.k == "Q")) talk(S, X, "hunter");
          }
          if (S.rd == 15) S.mis.clock = null;
        },
        verdict(S, X, st) {
          const f = byId(S, st.finch);
          if (!f) return [2, "Finch didn't come back"];
          const at = f.in != null ? byId(S, f.in) : f;
          if (goal(S, "radar").st == "done" && at && within(S, at, "sea")) {
            goal(S, "home").st = "done";
            return [1, "Finch is on the way home"];
          }
          if (!S.U.some((u) => u.p == 1 && u.k == "C")) return [2, "No boat left to go home in"];
          if (S.rd > 26) return [2, "The whole coast is awake"];
        },
      },
      sum: (S) => ({ best: goal(S, "ships").n == 3, flags: { boats: goal(S, "ships").n } }),
    },
    // ================================================================ 4
    {
      id: "saltgate",
      n: "Nineteen Days",
      place: "Saltgate",
      at: [0.52, 0.66],
      d: "Nine hundred people, one gun, and an enemy who rings first.",
      me: 1,
      co: ["okoro", "stahl"],
      biome: "temperate",
      lvl: 2,
      par: 19,
      medals: ["Hold Saltgate for nineteen days", "Nobody sets foot in the headquarters", "The Cooks are still standing"],
      brief: [
        { who: "okoro", t: "Morning. This is Saltgate. One factory, four streets, nine hundred people." },
        { who: "okoro", t: "The factory makes whatever we can pay for. Pay before they come, not after." },
        { who: "stahl", t: "Colonel Okoro. General Stahl. I shall attack on day three, at low water, from the north." },
        { who: "okoro", t: "That's very decent of you. Why tell me?" },
        { who: "stahl", t: "Because you will lose. I should like it to be correct." },
        { who: "holt", t: "Twelve days, Amara. I'm coming with everything that floats." },
        { who: "okoro", t: "Take your time. The kettle's only just on.", mood: "smile" },
      ],
      open: [
        { who: "okoro", at: [9, 4], t: "At low water they walk over the sand. At high water they come by boat. In between, by the road." },
        { who: "okoro", at: [9, 9], t: "One round, one day. Do watch my headquarters. My lunch is in there." },
      ],
      win: [
        { who: "stahl", t: "It is six o'clock, Colonel. I see ships behind you." },
        { who: "okoro", t: "So do I. Same time tomorrow?" },
        { who: "stahl", t: "I regret that I am expected elsewhere. My compliments to your cooks." },
        { who: "holt", t: "Nineteen days, Amara. What with?" },
        { who: "okoro", t: "Engineers, cooks and one gun." },
        { who: "holt", t: "That must be some gun." },
        { who: "okoro", t: "It's loud.", mood: "smile" },
      ],
      lose: [
        { who: "stahl", t: "It is done, Colonel. Your people will be treated correctly." },
        { who: "okoro", t: "Mind the step on your way in. Everybody trips on it.", mood: "grim" },
      ],
      talk: {
        dig: [
          ["okoro", "Put people where you want them and leave them there. Nobody digs in like my lot."],
          ["okoro", "Keep the engineers near the trouble. They mend whatever's standing next to them."],
        ],
        wall: [["okoro", "No diesel, so the tank stays in the square. It makes a very good wall."]],
        shells: [["okoro", "No shells yet. Grandmother's sitting it out until day six."]],
        mail: [["okoro", "Two of my companies have read their post four times. Look at them stand.", "smile"]],
        one: [
          ["@", [9, 2]],
          ["stahl", "Day three, Colonel. Low water. Three companies on foot and a light tank. Good morning."],
          ["okoro", "We've been up since five. Good morning to you."],
        ],
        held: [
          ["stahl", "That was well done. I shall need more people."],
          ["okoro", "So shall I. I don't suppose you have any to spare."],
        ],
        two: [["stahl", "Day nine, high water, from the sea. Three landing ships, two companies in each."]],
        fewer: [
          ["stahl", "Day nine, high water, from the sea. There were to be three landing ships. There {n}."],
          ["stahl", "My compliments to your submarine."],
        ],
        heavy: [
          ["stahl", "Until then, one heavy tank, by the road. I mention it because of the noise."],
          ["okoro", "Anti-tank teams, then. They're cheap, and they've been bored since Tuesday."],
        ],
        high: [["okoro", "That's the beaches gone. Boats, now. Somebody mind the east side, somebody mind the west."]],
        more: [
          ["holt", "There's a storm between us, Amara. I need seven more days."],
          ["okoro", "That makes nineteen. Don't be sorry. Be early."],
        ],
        raid: [
          ["okoro", "General, there are people in my harbour. You didn't ring."],
          ["stahl", "Those are not mine, Colonel."],
          ["nyx", "General. Please stop telling her."],
        ],
        who: [
          ["okoro", "Who was that?"],
          ["stahl", "A doctor. I have never established of what."],
        ],
        three: [
          ["@", [9, 2]],
          ["stahl", "I have been asked not to ring. Low water, from the north, everything I have. Good luck, Colonel."],
          ["okoro", "Thank you for ringing.", "grim"],
        ],
        storm: [
          ["pell", "Glass has dropped through the floor. There's a surge behind that storm. Day seventeen, I'd say."],
          ["okoro", "They'll be on the sand on day seventeen."],
          ["pell", "Their tables say it's dry till nineteen."],
        ],
        rang: [
          ["okoro", "General, there's water coming. Day seventeen. Never mind the table, get them off the sand."],
          ["stahl", "My tables are quite clear, Colonel."],
          ["okoro", "So were the ones at Keeper's Point.", "grim"],
        ],
        thanks: [["stahl", "The tanks will turn round. The infantry I can no longer reach. Thank you for ringing."]],
        quiet: [["okoro", "Then nobody rings anybody.", "grim"]],
        surge: [["pell", "There she comes. That's not in anybody's table."]],
        early: [["stahl", "The water is early, Colonel. As you said.", "grim"]],
        knew: [
          ["stahl", "Colonel. The water is early."],
          ["okoro", "I know."],
          ["stahl", "You knew.", "grim"],
        ],
        water: [["okoro", "Right. Those are people out there. Get next to them and pull them in."]],
        sight: [
          ["holt", "I can see your chimney, Amara. Give me today."],
          ["okoro", "Have it. I had no other plans.", "smile"],
        ],
        first: [["okoro", "Nine hundred and twenty for supper, then. The cooks aren't speaking to me.", "smile"]],
        shot: [["okoro", "Stop. Stop that. They can't shoot back.", "angry"]],
        cooks: [["okoro", "That was the cooks. Somebody has to go and tell the kitchen.", "grim"]],
        ladle: [["okoro", "The cooks did that? With what?", "smile"]],
        siege: [["okoro", "They're in my office. Would somebody please get them out of my office.", "angry"]],
        street: [["okoro", "That's three streets gone. Lose the last one and we're defending a kitchen.", "grim"]],
        loss: [["okoro", "Get me their names. All of them. I'll write tonight.", "grim"]],
        name: [["okoro", "That {u} crew. Everyone calls them {nm} now. The children started it."]],
        flank: [["okoro", "Three against one isn't sporting. Do it again."]],
        power: [["okoro", "Whoever can stand, stand. Whoever can't, hold something up."]],
        idle: [["okoro", "Sitting still is half the job. The other half's behind you, in the factory."]],
      },
      make: (flags) => {
        const has = (x) => (flags.cargo || ["Flour", "Shells", "Diesel"]).includes(x);
        return {
          M: Maps.parse({
            n: "Nineteen Days",
            flats: false,
            rows: [
              "ff.f..f..ff.f..f.ff",
              "f.c...f.....f..c..f",
              "~==..=~=...=~=..==~",
              "~====~===.===~====~",
              "~=~=====~R~=====~=~",
              "~~==~====.====~==~~",
              "d~=====b=b=b=====~d",
              "dd~bb.m.bbb.m.bb~dd",
              "ddbbc....f....cbb~d",
              "ddb...F..H......b~d",
              "ddb..f.c...c.f..b~d",
              "ddd~b....PP...b~~dd",
              "dddd~~~~~~~~~~~~ddd",
              "ddddddddddddddddddd",
            ],
            own: { 1: ["9,9", "6,9", "4,8", "14,8", "7,10", "11,10", "9,11", "10,11"], 2: ["2,1", "15,1"] },
            roads: [
              ["2,1", "9,2", "9,7", "9,9", "9,11"],
              ["15,1", "9,2"],
              ["4,8", "6,9", "9,9", "14,8"],
            ],
            units: [
              { k: "T", p: 1, c: 8, r: 8, x: has("Mail") ? 5 : 0 },
              { k: "T", p: 1, c: 10, r: 8, x: has("Mail") ? 5 : 0 },
              { k: "E", p: 1, c: 8, r: 9 },
              { k: "m", p: 1, c: 10, r: 9, nm: "The Cooks" },
              { k: "A", p: 1, c: 9, r: 10, nm: "Grandmother", st: has("Shells") ? 0 : 5 },
              { k: "K", p: 1, c: 11, r: 9, st: has("Diesel") ? 0 : 99 },
            ],
          }),
          opt: {
            co: ["okoro", "stahl"],
            cp: [has("Medicine") ? 5 : 1, 0],
            fund: [has("Flour") ? 400 : 200, 0],
            inc: [0.3, 0],
            wx: 0,
            drops: 0,
            ban: "rRGKMJsFSABWbNCDQYV",
            tides: {
              intro: [
                [0, 2],
                [-1, 4],
                [0, 2],
                [1, 2],
                [0, 2],
                [-1, 6],
                [0, 2],
              ],
            },
            mis: mis("saltgate", flags, {
              cap: 5,
              obj: [
                {
                  id: "hold",
                  t: "Hold the headquarters and at least one street",
                  d: "Streets are the city hexes. A squad left alone in the headquarters takes it.",
                  main: 1,
                  st: "open",
                },
                { id: "cooks", t: "Keep the Cooks alive", d: "The Cooks are your militia. Brave, and not very good at it.", st: "open" },
                { id: "water", t: "Pull Pact squads out of the surge", d: RESCUE, st: "hidden", n: 0 },
              ],
              zones: [],
              clock: { n: "Relief", at: 13 }, // am Abend des zwölften Tages
              goal: { 2: [[9, 9]] },
            }),
          },
        };
      },
      on: {
        create(S, X, st) {
          tile(S, 9, 4).q = 1;
          st.cooks = S.U.find((u) => u.k == "m").id;
          st.wave = [];
          st.big = [];
        },
        begin(S, X, st) {
          const a = answer(S, X, "ring");
          if (a != null) {
            st.rang = !a;
            talk(S, X, a ? "quiet" : "rang");
            if (!a) talk(S, X, "thanks");
          }
          if (S.mp == 1) return;
          for (const v of units(S, 2, (u) => u.k == "C" && Rules.cargo(S, u).length)) beach(S, X, v, v.to);
          press(S, X, [9, 9]);
          // Gewarnt: Stahls Panzer kehren um, seine Infanterie erreicht der Befehl nicht mehr
          if (st.rang) for (const u of units(S, 2, (u) => st.big.includes(u.id) && !UN[u.k].foot)) march(S, X, u, [u.c, 1]);
        },
        moved(S, X, st) {
          if (goal(S, "water").st == "open") haul(S, X, goal(S, "water"));
        },
        end(S, X, st) {
          const c = goal(S, "cooks"),
            alive = (l) => l.some((id) => byId(S, id));
          if (c.st == "open" && !byId(S, st.cooks)) {
            c.st = "fail";
            talk(S, X, "cooks");
          }
          if (X.ev.some((e) => e.e == "fight" && (e.a == st.cooks ? !e.hd : e.d == st.cooks && !e.ha))) talk(S, X, "ladle");
          if (S.rd > 4 && S.rd < 9 && !alive(st.wave)) talk(S, X, "held");
          if (streets(S) == 1) talk(S, X, "street");
          if (X.ev.some((e) => e.e == "siege" && e.p == 2)) st.siege = 1;
          if (S.rd > 16 && X.ev.some((e) => e.e == "fight" && e.A.p == 1 && tile(S, e.D.c, e.D.r).fl)) talk(S, X, "shot");
        },
        round(S, X, st) {
          const come = (spots, k, more) => arrive(S, X, 2, spots, [k], { ai: "rush", ...more })[0]?.id;
          if (S.rd == 2) {
            const c = S.mis.flags.cargo;
            talk(S, X, "dig");
            if (c) talk(S, X, !c.includes("Diesel") ? "wall" : !c.includes("Shells") ? "shells" : "mail");
          }
          if (S.rd == 3) {
            st.wave = [come([[4, 1]], "T"), come([[9, 1]], "L"), come([[10, 1]], "T"), come([[14, 1]], "T")];
            talk(S, X, "one");
          }
          const n = Math.max(1, 3 - (S.mis.flags.boats || 0));
          if (S.rd == 7) {
            talk(S, X, n == 3 ? "two" : "fewer", { n: n == 2 ? "are two" : "is one" });
            come([[9, 1]], "M");
            talk(S, X, "heavy");
          }
          if (S.rd == 9) {
            // Landungsschiffe: Startfeld, Landestelle, Ladung
            const l = [
              [18, 9, [16, 9], ["K", "T"]],
              [0, 9, [2, 9], ["L", "T"]],
              [17, 11, [14, 11], ["L", "Z"]],
            ];
            for (const [c, r, to, load] of l.slice(0, n)) {
              const [v] = arrive(S, X, 2, [[c, r]], ["C"], { to });
              if (v) for (const k of load) embark(S, X, v, { k, ai: "rush" });
            }
            talk(S, X, "high");
          }
          if (S.rd == 11) {
            S.mis.clock = { n: "Relief", at: 20 };
            talk(S, X, "more");
            for (const c of [4, 13, 15]) arrive(S, X, 2, [[c, 12]], ["r"], { ai: "rush" });
          }
          if (S.rd == 12) for (const k of ["raid", "who"]) talk(S, X, k);
          if (S.rd == 13) {
            X.weather("rain", 4);
            st.big = [
              come([[3, 1]], "T"),
              come([[5, 1]], "T"),
              come([[13, 1]], "T"),
              come([[15, 2]], "Z"),
              come([[9, 1]], "L"),
              come([[10, 1]], "K"),
              come([[9, 0]], "M"),
              come([[7, 1]], "A"),
            ];
            talk(S, X, "three");
          }
          if (S.rd == 15) {
            talk(S, X, "storm");
            pose(S, {
              p: 1,
              id: "ring",
              who: "okoro",
              q: "The General has rung me before every single attack. Do I ring back?",
              opts: ["Ring. Nobody should drown for a timetable.", "Say nothing. Let the sea have them."],
            });
          }
          if (S.rd == 17) {
            S.mis.ask = null;
            st.line = st.line.filter((l) => l[0][0] != "?");
            X.weather("storm", 99);
            force(S, X, { v: 1, from: 17, till: 20 });
            // Erst das Wasser, dann gleich, was zu tun ist; alles andere kann warten
            mayday(S, X, { now: 1 });
            talk(S, X, "surge", { now: 1 });
            talk(S, X, st.rang ? "early" : "knew");
          }
          if (S.rd == 19) talk(S, X, "sight");
        },
        verdict(S, X, st) {
          if (!units(S, 1).length) return [2, "Saltgate has nobody left"];
          if (!streets(S)) return [2, "The Pact holds every street"];
          // Neunzehn volle Tage, auch der letzte wird noch gespielt
          if (S.rd > 19) {
            for (const id of ["hold", "cooks"]) if (goal(S, id).st == "open") goal(S, id).st = "done";
            return [1, "The ships are in"];
          }
        },
      },
      sum(S) {
        const st = S.mis.st,
          home = (u) => st.big.includes(u.id) && !UN[u.k].foot && !swamped(S, u);
        return {
          best: goal(S, "cooks").st == "done",
          quick: !st.siege,
          flags: {
            cooks: goal(S, "cooks").st == "done" ? 1 : 0,
            rang: st.rang ? 1 : 0,
            tanks: units(S, 2, home).length,
            spared: (S.mis.flags.spared || 0) + (goal(S, "water").n || 0),
          },
        };
      },
    },
    // ================================================================ 5
    {
      id: "kestrel",
      n: "Kestrel Down",
      place: "Harrow Wood",
      at: [0.68, 0.22],
      d: "Three people, one wood, and a crate that was delivered too early.",
      me: 1,
      co: ["reyes", "nyx"],
      biome: "temperate",
      lvl: 2,
      par: 25,
      medals: ["Get Reyes out with what was in the crate", "Finish by round 25", "Leave nobody behind, not even Moth"],
      brief: [
        { who: "reyes", t: "Kestrel's down. I'm fine. Kestrel isn't." },
        { who: "finch", t: "Captain! Where are you?" },
        { who: "reyes", t: "Up a tree. Give me a minute." },
        { who: "finch", t: "There's a depot on your way out. It's in the moon log. One crate, marked Keeper's Point." },
        { who: "finch", t: "It was delivered nine days before the war." },
        { who: "reyes", t: "Who sends a crate to a lighthouse?" },
        { who: "holt", t: "Go and read the label, Juno. Then we'll come and get you." },
      ],
      open: [
        { who: "reyes", at: [4, 4], t: "Kestrel's camera still works. Until somebody finds her, we see the whole wood." },
        { who: "reyes", t: "They don't see us in the trees, unless they're close enough to say hello. So: trees." },
        { who: "reyes", at: [12, 3], t: "Moth went out the other door. That way. There was shouting." },
      ],
      win: [
        { who: "holt", t: "Forty-one names. Cast before the landing.", mood: "grim" },
        { who: "finch", t: "They got the wrong tables on purpose. Nobody was supposed to come back off that sand." },
        { who: "okoro", t: "Who does that?", mood: "angry" },
        { who: "reyes", t: "There was a voice on the radio. Very polite. Knew my name." },
        { who: "holt", t: "Somebody wanted this war, and picked a date for it. Find out what for." },
      ],
      lose: [
        { who: "nyx", t: "Thank you, Captain. We'll take the crate from here." },
        { who: "holt", t: "Get me another Skylifter, and somebody who can still sleep.", mood: "grim" },
      ],
      talk: {
        drone: [["reyes", "There's a drone in my bag. Eyes in the Sky, two rounds of battery. Let's not waste it on scenery."]],
        lights: [["reyes", "Torches on the track, coming our way. Everybody be a bush."]],
        wreck: [
          ["reyes", "They've found Kestrel. Somebody's taking photographs. Chin up, old girl."],
          ["reyes", "...And that's the camera. From here on we see what's in front of us. Like savages."],
        ],
        seen: [["reyes", "That one looked straight at me. So much for being a bush.", "grim"]],
        noise: [["reyes", "Well. Everybody heard that."]],
        car: [["reyes", "Engine. Fast one, coming down the track. Somebody's rung somebody."]],
        tank: [["reyes", "There's a light tank asleep behind the depot. Let's all agree not to wake it."]],
        wake: [["reyes", "Lamp's gone on in the tank. Somebody's looking for their boots. We've got a minute."]],
        moth: [
          ["reyes", "Moth! You look terrible.", "smile"],
          ["reyes", "Moth says the guards were decent. Moth says the soup wasn't."],
          ["reyes", "They left a medicine chest. Everybody sit down. Two minutes."],
        ],
        plaque: [
          ["reyes", "It's a plaque. Bronze. 'To the fallen of Keeper's Point.' Forty-one names."],
          ["finch", "That's quick. Nobody on our side has even made a list yet."],
          ["reyes", "It's not quick, Finch. Look at the invoice. Nine days before anybody fell.", "shock"],
        ],
        tables: [
          ["finch", "Is there a box of tide tables with it?"],
          ["reyes", "Forty-one of them. Brand new. How did you know that?"],
          ["finch", "I've read one.", "grim"],
        ],
        nyx: [
          ["nyx", "Captain Reyes. That crate was misfiled. I'd be grateful if you left it where it is."],
          ["reyes", "And you are?"],
          ["nyx", "Nobody you'd remember."],
        ],
        read: [
          ["reyes", "This is Captain Reyes, League. I'm going to read you forty-one names."],
          ["reyes", "Adler. Amsel. Bruch. Dorn. Eckhart. Eckhart again, there are two of them. Falk."],
          ["stahl", "This is Stahl. The Eckharts were brothers. Please go on.", "grim"],
        ],
        door: [["holt", "Whole coast knows where you are now. We'll use the front door. West beach, two rounds."]],
        sat: [["reyes", "The depot lot have sat down. In the road. They're just sitting there.", "shock"]],
        estimate: [["brandt", "I signed the estimate for that landing. Forty-one. I admired the precision."]],
        unkind: [["nyx", "That was unkind, Captain. They were a great deal happier not knowing."]],
        guard: [["reyes", "New people on the road, from the east. Black coats. These ones aren't sitting down."]],
        keep: [
          ["nyx", "All patrols out of the wood, please. My own people will see to the depot."],
          ["reyes", "She's sending them away. She doesn't want them to see it either."],
          ["finch", "Skylifters to the headland, then. It's sand all the way, and it's dry from round {a} to {b}."],
        ],
        sam: [["reyes", "Missile battery on the shore. It reaches three hexes. The birds stay east of the old light."]],
        sand: [
          ["reyes", "I've had a look at the sands. Not a tree on them. Not one."],
          ["finch", "Pell says walk on the ripples, not between them."],
        ],
        glance: [["reyes", "One of them looked straight at me. And kept walking. I don't think they like her either."]],
        coats: [["reyes", "Black coats on the road, from the east. Not Stahl's. They're going straight for the depot."]],
        box: [["nyx", "The box is open. You might have said something, Captain. Bring them back, please."]],
        birds: [["reyes", "I can hear rotors. Best noise in the world. Two at a time, and I go last."]],
        flood: [["reyes", "Out of the water! They can't swim. I'm the only idiot here who can swim."]],
        loss: [["reyes", "No. No, no. Get up. ...We keep moving.", "grim"]],
        flank: [["reyes", "Everybody on the same one. Quick. Quiet. Thank you."]],
        ambush: [["reyes", "There's someone in the... yes. There was someone in there.", "shock"]],
        name: [["reyes", "I'm calling you {nm} from now on. Don't argue, I outrank you."]],
        idle: [["reyes", "I love a picnic as much as anyone, but they have dogs."]],
      },
      make: (flags) => ({
        M: Maps.parse({
          n: "Kestrel Down",
          flats: false,
          rows: [
            "mmfmmmffmmmfmmmmfmmm",
            "mf..f.m.f..mf..f.fmm",
            "f.f...f..f.f.Rf...fm",
            "..f.f...f....f..f..f",
            "f...f.f...f.f...f.f.",
            ".......c............",
            "f.f..f...f...f..f..f",
            "bb.f..f.f.F..f..f...",
            "~bb.f...f..f...f..f.",
            "~~b..f..b.f..b.f.bb.",
            "~~bb==b===b==b===b~~",
            "d~~==~~=====~===~~~d",
            "ddd~~bb.f~~=bf.R.b~d",
            "dddd~~~bb~~~bb.bb~~d",
          ],
          own: { 2: ["7,5", "10,7"] },
          units: [
            { k: "r", p: 1, c: 4, r: 3, hero: 1, nm: "Reyes", mhp: 12, x: 10 },
            { k: "T", p: 1, c: 4, r: 1, nm: "Tuck", x: 10 },
            { k: "E", p: 1, c: 4, r: 4, nm: "Wren", x: 5 },
            { k: "T", p: 2, c: 11, r: 5, hp: 8 },
            { k: "m", p: 2, c: 12, r: 5, hp: 8 },
            { k: "m", p: 2, c: 5, r: 9, hp: 8 },
            { k: "m", p: 2, c: 10, r: 7, mhp: 5, ai: "hold" },
            { k: "m", p: 2, c: 10, r: 6, hp: 6, ai: "hold" },
            { k: "L", p: 2, c: 12, r: 7, ai: "hold" },
            { k: "S", p: 2, c: 14, r: 8, ai: "hold" },
            { k: "m", p: 2, c: 12, r: 2, hp: 7, ai: "hold" },
          ],
        }),
        opt: {
          co: ["reyes", "nyx"],
          cp: [3, 0],
          fund: [0, 0],
          inc: UNPAID,
          fog: 1,
          dawn: 10,
          wx: 0,
          wx0: "rain",
          drops: 0,
          tides: {
            intro: [
              [0, 4],
              [1, 4],
              [0, 4],
              [-1, 8],
              [0, 2],
            ],
          },
          mis: mis("kestrel", flags, {
            cap: 3,
            obj: [
              {
                id: "crate",
                t: "Open the crate in the depot",
                d: "The depot is the marked factory. Get past the guards and walk somebody onto it.",
                main: 1,
                st: "open",
              },
              {
                id: "out",
                t: "Fly Reyes out",
                d: "When the Skylifters come, get Reyes aboard one and fly it to the marked sea.",
                main: 1,
                st: "hidden",
              },
              { id: "moth", t: "Find Moth", d: "Somebody on foot has to reach the marked ruin. It is guarded.", st: "open" },
            ],
            zones: [
              { id: "depot", n: "Depot", hex: [[10, 7]], p: 1 },
              { id: "moth", n: "Moth?", hex: [[13, 2]], p: 1 },
            ],
            clock: { n: "Skylifters give up", at: 30 },
          }),
        },
      }),
      on: {
        create(S, X, st) {
          tile(S, 13, 2).q = tile(S, 15, 12).q = 1;
          S.rev[1] = 99; // Kestrels Kamera läuft noch
          st.reyes = S.U.find((u) => u.hero).id;
          st.tank = S.U.find((u) => u.k == "L").id;
          // Wer den Wald nicht verlässt: Moths Wache und die Raketenstellung am Ufer
          st.stay = units(S, 2, (u) => u.k == "S" || Hex.dist(u, { c: 13, r: 2 }) < 2).map((u) => u.id);
          st.coats = [];
          const f = units(S, 2).map((u) => u.id);
          // Streifen: Einheiten, Wegpunkte (mit Aufenthalt), nächster Punkt
          st.walk = [
            { u: f.slice(0, 2), to: [[3, 5], [3, 2, 6], [8, 5], [16, 5]], n: 0 },
            { u: f.slice(2, 3), to: [[13, 8], [5, 9]], n: 0 },
          ];
          st.home = [];
        },
        begin(S, X, st) {
          const a = answer(S, X, "names"),
            o = X.ord[2];
          if (a != null) decide(S, X, st, !a);
          // Wer fortgeschickt wurde, geht – und sieht im Zweifel nicht so genau hin
          for (let i = o.length; i--; ) if (o[i].t == "a" && st.leave?.includes(o[i].u)) o.splice(i, 1);
          if (S.mp != 2) return;
          const seen = Rules.foes(S, 2);
          for (const id of st.leave || []) {
            const u = byId(S, id);
            if (u) march(S, X, u, [u.c < 10 ? 0 : 19, 5]);
          }
          // Nyx' Leute gehen erst zum Depot und folgen dann den Spuren
          if (st.names === false && !st.box) for (const id of st.coats) if (byId(S, id)) march(S, X, byId(S, id), [10, 7]);
          if (st.names) for (const id of st.coats) {
            // Solange der Funk läuft, wissen sie, wo Reyes steckt. Danach suchen sie dort, wo Hubschrauber landen können
            const u = byId(S, id),
              r = byId(S, st.reyes);
            if (!u || seen.some((e) => Hex.dist(e, u) <= 4)) continue;
            march(S, X, u, Rules.revealed(S, 2) && r && r.in == null ? [r.c, r.r] : [2, 7]);
          }
          if (!st.leave) for (const w of st.walk) {
            const l = w.u.map((id) => byId(S, id)).filter((u) => u && !Rules.stunned(S, u));
            // Lärm oder ein Umriss im Dunkeln: Wer es mitbekommt, sieht ein paar Runden lang dort nach
            const [c, r, rd] = st.noise || [],
              hot = rd && S.rd <= rd + 4 && l.some((u) => Hex.dist(u, { c, r }) <= 7);
            for (const u of l) if (!seen.some((e) => Hex.dist(e, u) <= 4)) march(S, X, u, hot ? [c, r] : w.to[w.n]);
            const [x, y, wait = 0] = w.to[w.n];
            if (hot || !l.some((u) => Hex.dist(u, { c: x, r: y }) <= 2)) continue;
            w.t = w.t || S.rd;
            if (S.rd < w.t + wait) continue;
            w.n = (w.n + 1) % w.to.length;
            w.t = 0;
          }
        },
        moved(S, X, st) {
          const r = byId(S, st.reyes);
          if (!r) return;
          const spot = (c, n) => units(S, 1, (u) => UN[u.k].foot && u.c == c && u.r == n)[0];
          if (goal(S, "moth").st == "open" && spot(13, 2)) {
            goal(S, "moth").st = "done";
            S.mis.zones = S.mis.zones.filter((z) => z.id != "moth");
            X.spawn({ k: "T", p: 1, c: 13, r: 2, hp: 7, nm: "Moth" }, "join");
            talk(S, X, "moth");
            // Der Umweg kostet Kraft: In der Wachstube liegt Verbandszeug
            for (const u of units(S, 1, (u) => Hex.dist(u, { c: 13, r: 2 }) < 4)) {
              const n = Math.min(4, Rules.mhp(u) - u.hp);
              if (n > 0) X.add({ e: "heal", id: u.id, n, hp: (u.hp += n) });
            }
          }
          if (!st.crate && spot(10, 7)) {
            st.crate = S.rd;
            goal(S, "crate").st = "done";
            goal(S, "out").st = "open";
            S.mis.zones = S.mis.zones.filter((z) => z.id != "depot");
            talk(S, X, "plaque");
          }
          for (const id of st.leave || []) {
            const u = byId(S, id);
            if (u && u.r == 5 && (u.c < 1 || u.c > 18)) X.gone(u, "away");
          }
          for (const v of units(S, 1, (u) => u.k == "U" && within(S, u, "exit"))) {
            const l = Rules.cargo(S, v);
            if (!l.length) continue;
            st.home.push(...l.map((u) => u.nm));
            X.gone(v, "away");
          }
        },
        end(S, X, st) {
          // Wer auf Abziehende schießt, hat sie wieder am Hals
          for (const e of X.ev) if (e.e == "fight" && st.leave?.includes(e.d)) {
            st.leave = st.leave.filter((id) => id !== e.d);
            if (byId(S, e.d)) byId(S, e.d).ai = "rush";
          }
          if (st.leave?.some((id) => byId(S, id) && units(S, 1).some((u) => Hex.dist(u, byId(S, id)) < 2))) talk(S, X, "glance");
          if (X.ev.some((e) => e.e == "power" && e.p == 1)) st.flown = 1;
          const shot = X.ev.find((e) => e.e == "fight" && e.A.p == 1),
            mine = units(S, 1, (u) => UN[u.k].foot),
            open = mine.find((u) => !Rules.hid(S, u, 2));
          if (shot) {
            st.noise = [shot.D.c, shot.D.r, S.rd];
            talk(S, X, "noise");
            // Der Panzer hinter dem Depot schläft, bis es in seiner Nähe knallt, und braucht dann noch einen Moment
            const t = byId(S, st.tank);
            if (t && !st.wake && Hex.dist(t, shot.D) <= 4) {
              st.wake = S.rd + 3;
              talk(S, X, "wake");
            }
          } else if (open) {
            st.noise = [open.c, open.r, S.rd];
            if (S.mp == 1) talk(S, X, "seen");
          }
          if (st.noise && !st.hunt) st.hunt = S.rd;
          const at = st.crate ? byId(S, st.reyes) : null;
          const known = st.names || st.box || !st.crate;
          S.mis.goal[2] = !known ? [] : at && at.in == null && !Rules.hid(S, at, 2) ? [[at.c, at.r]] : st.noise ? [st.noise.slice(0, 2)] : [];
        },
        round(S, X, st) {
          const near = (c, r, n) => units(S, 1).some((u) => Hex.dist(u, { c, r }) <= n),
            loud = st.names && S.rd - st.answer;
          // Wer auffällt, bekommt Besuch: schnell, aber mit Vorwarnung
          if (st.hunt && S.rd == st.hunt + 4 && !st.names) {
            arrive(S, X, 2, [[19, 5], [11, 0], [0, 5]], ["R"], { ai: "rush", hp: 6 });
            talk(S, X, "car");
          }
          if (S.rd == 2) talk(S, X, "lights");
          if (S.rev[1] == 99 && units(S, 2).some((u) => Hex.dist(u, { c: 2, r: 2 }) <= 1)) {
            S.rev[1] = S.rd - 1;
            Rules.touch(S);
            X.add({ e: "reveal", p: 1, till: S.rev[1] });
            talk(S, X, "wreck");
          }
          if (st.said.wreck && S.rd > st.said.wreck + 1 && !st.flown) talk(S, X, "drone");
          const t = byId(S, st.tank);
          if (t && !st.wake && !Rules.hid(S, t, 1) && near(12, 7, 6)) talk(S, X, "tank");
          if (t && S.rd == st.wake) t.ai = "guard";
          if (st.crate && S.rd == st.crate + 2) {
            talk(S, X, "nyx");
            pose(S, {
              p: 1,
              id: "names",
              who: "reyes",
              q: "Forty-one names, and this radio reaches both armies. Do I read them out?",
              opts: ["Read them. Everybody should hear this.", "Not here. Take it home in one piece."],
            });
          }
          if (S.mis.ask && S.rd > st.crate + 4) {
            S.mis.ask = null;
            decide(S, X, st, false);
          }
          if (loud == 1) {
            for (const k of ["sat", "estimate", "unkind"]) talk(S, X, k);
            for (const [k, r] of [["L", 5], ["R", 4], ["T", 6], ["F", 7]])
              st.coats.push(...arrive(S, X, 2, [[19, r], [11, 0]], [k], { ai: "rush" }).map((u) => u.id));
          }
          if (st.answer && S.rd == st.answer + 2) talk(S, X, st.names ? "guard" : "tables");
          if (loud == 3) talk(S, X, "tables");
          if (st.names === false) {
            if (S.rd == st.answer + 1) for (const k of ["sam", "sand"]) talk(S, X, k);
            if (S.rd == st.answer + 3) {
              for (const k of ["L", "R", "T"]) st.coats.push(...arrive(S, X, 2, [[19, 5], [19, 4]], [k]).map((u) => u.id));
              talk(S, X, "coats");
            }
            const l = st.coats.map((id) => byId(S, id)).filter(Boolean);
            if (!st.box && (l.some((u) => Hex.dist(u, { c: 10, r: 7 }) < 2) || (l.length && S.rd > st.answer + 7))) {
              st.box = S.rd;
              for (const u of l) u.ai = "rush";
              talk(S, X, "box");
            }
          }
          if (S.rd == st.lift) {
            const r = st.names ? 9 : 12;
            for (const n of [0, 1]) X.spawn({ k: "U", p: 1, c: st.names ? 0 : 19, r: r + n }, "reinforce");
            S.mis.clock = { n: "Skylifters give up", at: S.rd + 12 };
            talk(S, X, "birds");
          }
        },
        verdict(S, X, st) {
          if (st.home.includes("Reyes")) {
            goal(S, "out").st = "done";
            return [1, "Reyes is out, and so are the names"];
          }
          const r = byId(S, st.reyes);
          if (!r) return [2, "Reyes didn't make it out"];
          if (st.lift && S.rd > st.lift && !S.U.some((u) => u.p == 1 && u.k == "U"))
            return [2, "No Skylifter left to go home in"];
          if (S.rd > S.mis.clock.at) return [2, "The Skylifters had to turn back"];
        },
      },
      sum(S) {
        const st = S.mis.st;
        return {
          best: ["Reyes", "Tuck", "Wren", "Moth"].every((n) => st.home.includes(n)),
          flags: { names: st.names ? 1 : 0, moth: st.home.includes("Moth") ? 1 : 0 },
        };
      },
    },
    // ================================================================ 6
    {
      id: "below",
      n: "Something Below",
      place: "Tern Bank",
      at: [0.72, 0.52],
      d: "Two fleets, one sandbank, and nobody has asked the sea.",
      me: 1,
      co: ["holt", "stahl"],
      biome: "temperate",
      lvl: 2,
      par: 16,
      medals: ["Bring the Patience through the morning", "Finish by round 16", "Give back at least five of Stahl's ships"],
      brief: [
        { who: "finch", t: "The invoice for that crate has a sender on it. Survey Post, Tern Bank." },
        { who: "pell", t: "There's a hut out there. Survey people. I wave when I go past. They never wave back." },
        { who: "holt", t: "Then we'll go and wave. What's all that behind it?" },
        { who: "stahl", t: "Admiral Holt. General Stahl. I am to hold this bank until relieved. I asked what for. Twice." },
        { who: "holt", t: "And?" },
        { who: "stahl", t: "Tides, they said. Nine o'clock?" },
        { who: "holt", t: "Nine o'clock, General." },
      ],
      open: [
        { who: "holt", at: [2, 7], t: "The Patience shoots four hexes. Submarines kill nearly anything, once. I live on the Patience." },
        { who: "pell", at: [11, 6], t: "There's water over the bank till round ten. After that it's a beach, and so is whatever's on it." },
      ],
      win: [
        { who: "stahl", t: "That was twenty minutes, Admiral. I believe we are at war again." },
        { who: "holt", t: "Take your ships home first." },
        { who: "stahl", t: "There is a pipe under that sand one could drive a tank through. It was not on my map." },
        { who: "pell", t: "That's no pipe. That's a drain. Somebody pulled the plug this morning, and that came up to complain." },
        { who: "holt", t: "Who gives you your orders, General?" },
        { who: "stahl", t: "A doctor. I shall go and ask her of what.", mood: "grim" },
      ],
      lose: [
        { who: "finch", t: "I've found the Admiral. She's in a lifeboat. She won't let anybody else row.", mood: "grim" },
        { who: "holt", t: "Tell Stahl nine o'clock. Tomorrow." },
      ],
      talk: {
        late: [["stahl", "My second division, Admiral. They are four minutes late. I shall speak to them."]],
        hut: [
          ["finch", "Party's at the hut. It's empty. There's a dial, a kettle, and a wheel the size of a bus."],
          ["finch", "The dial goes from 'Low' to 'Lower'. Somebody's had it on 'Lower' since breakfast."],
        ],
        gulls: [
          ["pell", "Gulls have gone. All of them, all at once. I've seen that twice."],
          ["finch", "What did you do?"],
          ["pell", "Went inside."],
        ],
        rise: [
          ["finch", "Contact on the sonar, right under Stahl's line. Length two hundred metres. I'll read it again."],
          ["finch", "I don't need to read it again.", "shock"],
        ],
        truce: [
          ["stahl", "This is General Stahl. I know nothing about ships. You do."],
          ["stahl", "For the next twenty minutes, mine are yours.", "grim"],
          ["holt", "All ships, new target. Yes, Finch. All of them."],
        ],
        plan: [
          ["holt", "Battleships, stay three hexes off it. Everybody else, go in together or don't go in."],
          ["pell", "It'll follow you over the bank while there's water. There won't be, from round eleven."],
        ],
        dive: [
          ["finch", "It's gone under."],
          ["pell", "It's not gone. It's choosing. Watch for the bubbles."],
        ],
        up: [["finch", "It comes up where the bubbles are! It comes up where the Patience is!", "shock"]],
        dark: [
          ["finch", "It's getting dark. It's half past nine in the morning.", "shock"],
          ["pell", "Eclipse. It's in the almanac. Sun, moon and us, all in a row, and all pulling the same way."],
          ["holt", "Somebody picked a date for this war. I think I know who reads almanacs.", "grim"],
        ],
        sand: [["pell", "It's aground. Well, well. Forty winters, and I've never seen one of them embarrassed."]],
        theirs: [
          ["stahl", "That was the {nm}. Eighty people. I shall want to write to them.", "grim"],
          ["holt", "You'll have the names by noon."],
        ],
        ours: [["holt", "Get the boats out. No, for them. There are eighty people in that water.", "grim"]],
        six: [
          ["stahl", "Your pilot read forty-one names, Admiral. They mispronounced six."],
          ["holt", "Which six?"],
          ["stahl", "I have written it down. With accents."],
        ],
        crate: [
          ["holt", "General, there's a crate on my deck. Forty-one of your people are in it. In bronze."],
          ["stahl", "I have not reported forty-one dead."],
          ["holt", "No. It was cast nine days before they landed."],
        ],
        soup: [["okoro", "Tell the General we've got the swimmers from Keeper's Point. They have opinions about my soup."]],
        sick: [
          ["finch", "It isn't hunting. It keeps going back to the same place and looking down."],
          ["pell", "For the deep. Somebody took sixty feet off it this morning. You'd come up and shout, too."],
        ],
        after: [["pell", "Then be quick about it. That's all I'll say."]],
        away: [
          ["pell", "There it goes. Mind how you go, old thing."],
          ["finch", "Did it just... nod?"],
          ["pell", "Everybody asks that."],
        ],
        dead: [
          ["finch", "It's stopped."],
          ["holt", "I thought I'd like that better.", "grim"],
        ],
        loss: [["holt", "We've lost a ship. Boats away, all of them. The shooting can wait two minutes.", "grim"]],
        flank: [["finch", "Every ship alongside makes the others' shots count. Do ships know that?"]],
        name: [["finch", "The {u} has started calling itself {nm}. There's paint and everything."]],
        power: [["finch", "The sea's doing the thing again. Nobody on the bridge even looks up any more."]],
        idle: [["holt", "Stahl is punctual. We could at least be present."]],
      },
      make: (flags) => ({
        M: Maps.parse({
          n: "Something Below",
          flats: false,
          rows: [
            "dddddddddddddddddddddddd",
            "ddddddddddddd~~ddddddddd",
            "dddddddddd~~~~~~dddddddd",
            "ddddddddd~~=====~ddddddd",
            "ddddddd~~=======~~dddddd",
            "dddddd~~====b====~dddddd",
            "ddddddd~====Lb====~ddddd",
            "dddddd~=====..b===~~dddd",
            "ddddddd~=====bb===~ddddd",
            "dddddddd~=========~ddddd",
            "ddddddddd~~=====~~dddddd",
            "ddddddddddd~~~~~dddddddd",
            "dddddddddddd~~dddddddddd",
            "dddddddddddddddddddddddd",
          ],
          units: [
            { k: "Y", p: 1, c: 2, r: 7, c2: 1, r2: 7, f: 0, nm: "Patience", hero: 1 },
            { k: "P", p: 1, c: 4, r: 4 },
            { k: "P", p: 1, c: 4, r: 9 },
            { k: "D", p: 1, c: 3, r: 6 },
            { k: "Q", p: 1, c: 5, r: 11, nm: "Limpet" },
            { k: "C", p: 1, c: 2, r: 9, load: ["T"] },
            { k: "Y", p: 2, c: 21, r: 6, c2: 22, r2: 6, f: 3, nm: "Punctual" },
            { k: "P", p: 2, c: 19, r: 4, nm: "Reliable" },
            { k: "P", p: 2, c: 19, r: 9, nm: "Correct" },
            { k: "D", p: 2, c: 20, r: 7, nm: "Prudent" },
            { k: "P", p: 2, c: 18, r: 2, nm: "Exact" },
          ],
        }),
        opt: {
          co: ["holt", "stahl"],
          cp: [2, 0],
          fund: [0, 0],
          inc: UNPAID,
          wx: 0,
          drops: 0,
          tides: {
            intro: [
              [0, 4],
              [1, 4],
              [0, 2],
              [-1, 6],
              [0, 2],
              [1, 4],
              [0, 2],
            ],
          },
          mis: mis("below", flags, {
            cap: 5,
            obj: [
              {
                id: "break",
                t: "Break Stahl's squadron",
                d: "Sink his ships. Shots do more when several of yours are next to the target.",
                main: 1,
                st: "open",
                n: 0,
                of: 5,
              },
              {
                id: "beast",
                t: "Drive it off",
                d: "Hurt it until it turns for deep water. Battleships can do it from three hexes away.",
                main: 1,
                st: "hidden",
              },
              {
                id: "flag",
                t: "Keep the Patience afloat",
                d: "She is your battleship, and Holt is aboard. Lose her and it's over.",
                main: 1,
                st: "open",
              },
              {
                id: "hut",
                t: "Put a party ashore at the survey post",
                d: "Land the troopers from the landing ship and walk them onto the marked hex.",
                st: "open",
              },
              {
                id: "back",
                t: "Keep Stahl's ships afloat",
                d: "They sail under your flag for now. Bring at least five of them through.",
                st: "hidden",
                n: 0,
                of: 5,
              },
            ],
            zones: [{ id: "hut", n: "Survey post", hex: [[12, 6]], p: 1 }],
            goal: { 2: [[12, 6]] },
          }),
        },
      }),
      on: {
        create(S, X, st) {
          st.flag = S.U.find((u) => u.hero).id;
          st.pact = units(S, 2).map((u) => u.id);
        },
        begin(S, X, st) {
          const a = answer(S, X, "levi"),
            k = byId(S, st.levi);
          if (a == null || !k) return;
          st.finish = a;
          talk(S, X, a ? "after" : "away");
          if (!a) X.gone(k, "away");
        },
        end(S, X, st) {
          const o = goal(S, "break"),
            h = goal(S, "hut"),
            b = goal(S, "back"),
            left = st.pact.filter((id) => byId(S, id)).length,
            k = byId(S, st.levi);
          if (h.st == "open" && tile(S, 12, 6).o == 1) {
            h.st = "done";
            S.mis.zones = [];
            talk(S, X, "hut");
          }
          if (!st.truce) {
            o.n = st.pact.length - left;
            if (o.n) talk(S, X, "ours");
            return;
          }
          b.n = Math.min(b.of, left);
          if (left < b.of) b.st = "fail";
          const lost = X.ev.find((e) => e.e == "die" && st.pact.includes(e.id));
          if (lost) talk(S, X, "theirs", { nm: st.nm[lost.id] });
          if (!k || st.finish != null) return;
          const dry = Rules.aground(S, k);
          if (dry) talk(S, X, "sand");
          // Zu viel abbekommen: Es taucht ab und kommt zwei Runden später beim größten Schiff wieder hoch
          if (S.rd % 2 == 0 && !dry && st.hp - k.hp >= 22 && k.hp * 3 > Rules.mhp(k)) {
            const f = byId(S, st.flag),
              wet = (t) => [1, 2].every((n) => "~d".includes(Rules.effT(t, Rules.tideAt(S, S.rd + n)))),
              l = S.G.filter((t) => wet(t) && !Rules.at(S, t.c, t.r) && f && Hex.dist(t, f) == 2);
            if (l.length) {
              l.sort((a, b) => Hex.dist(a, k) - Hex.dist(b, k) || a.r - b.r || a.c - b.c);
              st.deep = { c: l[0].c, r: l[0].r, hp: k.hp, at: S.rd + 2 };
              S.mis.zones.push({ id: "foam", n: "Bubbles", hex: ring(S.W, S.H, l[0].c, l[0].r, 1), p: 2 });
              X.gone(k, "dive");
              X.look(l[0].c, l[0].r);
              talk(S, X, "dive");
              return;
            }
          }
          if (k.hp * 2 <= Rules.mhp(k)) talk(S, X, "sick");
          if (k.hp * 3 <= Rules.mhp(k) && !st.asked) {
            st.asked = 1;
            pose(S, {
              p: 1,
              id: "levi",
              who: "finch",
              q: "It's turning for deep water, Admiral. It's hurt, and it's slow. Do we go after it?",
              opts: ["Let it go home.", "Finish it. It won't be hurt next time."],
            });
          }
        },
        round(S, X, st) {
          if (S.rd == 4) {
            // Ohne Rücksicht auf Verluste bleiben so immer ein paar Schiffe zum Verleihen
            for (const [k, nm] of [["P", "Orderly"], ["D", "Thorough"]])
              st.pact.push(...arrive(S, X, 2, [[23, 3], [23, 11], [23, 7]], [k], { nm }).map((u) => u.id));
            goal(S, "break").of = st.pact.length;
            talk(S, X, "late");
          }
          if (S.rd == 5) talk(S, X, "gulls");
          if (S.rd == 6) {
            const near = (p, t) => Math.min(9, ...units(S, p).map((u) => Hex.dist(u, t))),
              // Es taucht mitten unter Stahls Schiffen auf, möglichst weit weg vom Spieler
              ill = (t) => 3 * Math.abs(near(2, t) - 2) - near(1, t),
              free = S.G.filter((t) => t.t == "d" && !Rules.at(S, t.c, t.r)),
              [t] = free.sort((a, b) => ill(a) - ill(b) || a.r - b.r || a.c - b.c);
            st.levi = X.spawn({ k: "k", p: 0, c: t.c, r: t.r, mhp: 100 }, "levi").id;
            st.hp = 100;
            talk(S, X, "rise", { at: [t.c, t.r] });
          }
          if (st.deep && S.rd == st.deep.at) {
            const { c, r, hp } = st.deep,
              k = X.spawn({ k: "k", p: 0, c, r, mhp: 100, hp }, "levi");
            st.deep = null;
            st.levi = k.id;
            st.hp = hp;
            S.mis.zones = S.mis.zones.filter((z) => z.id != "foam");
            X.look(k.c, k.r);
            for (const u of units(S, 1, (u) => UN[u.k].sea && Hex.dist(u, k) == 1)) X.hurt(u, 2, "wave");
            talk(S, X, "up");
          }
          if (S.rd == 11) talk(S, X, "dark");
          if (S.rd == 7) {
            st.truce = S.rd;
            st.nm = Object.fromEntries(st.pact.map((id) => [id, byId(S, id)?.nm]));
            for (const u of units(S, 2)) X.turn(u, 1);
            st.pact = st.pact.filter((id) => byId(S, id));
            goal(S, "break").st = "hidden";
            goal(S, "beast").st = "open";
            // Wer bis jetzt nicht an Land war, hat dafür keine Zeit mehr
            if (goal(S, "hut").st == "open") goal(S, "hut").st = "fail";
            S.mis.zones = [];
            const b = goal(S, "back"),
              big = units(S, 1, (u) => u.nm == "Punctual")[0];
            b.n = Math.min(b.of, st.pact.length);
            b.st = b.n < b.of ? "fail" : "open";
            if (big) X.look(big.c, big.r);
            S.mis.clock = { n: "It reaches the coast", at: 24 };
            talk(S, X, "truce");
          }
          if (S.rd == 8) talk(S, X, "plan");
          if (S.rd == 9) talk(S, X, S.mis.flags.names ? "six" : "crate");
          if (S.rd == 13 && S.mis.flags.spared) talk(S, X, "soup");
        },
        verdict(S, X, st) {
          if (!byId(S, st.flag)) return [2, "The Patience is gone"];
          if (!st.truce) return;
          if (!byId(S, st.levi) && !st.deep) {
            if (st.finish != 0) talk(S, X, "dead");
            goal(S, "beast").st = goal(S, "flag").st = "done";
            if (goal(S, "back").st == "open") goal(S, "back").st = "done";
            return [1, st.finish == 0 ? "It went back down" : "It won't come up again"];
          }
          if (S.rd > 24) return [2, "It reached the coast"];
        },
      },
      sum(S) {
        const st = S.mis.st,
          back = st.pact.filter((id) => byId(S, id)).length,
          hut = goal(S, "hut").st == "done" ? 1 : 0;
        return {
          best: st.truce && back >= goal(S, "back").of,
          flags: { back: st.truce ? back : 0, levi: st.finish == 0 ? 1 : 0, hut },
        };
      },
    },
    // ================================================================ 7
    {
      id: "ironclad",
      n: "Ironclad",
      place: "The Ashfall Road",
      at: [0.84, 0.2],
      d: "General Stahl has lost a regiment. It is standing in the road.",
      me: 2,
      co: ["nyx", "stahl"],
      biome: "volcanic",
      lvl: 2,
      par: 20,
      medals: ["Bring General Stahl to Ashfall", "Arrive by round 20", "Bring six companies of the Fourth along"],
      brief: [
        { who: "stahl", t: "I asked the Doctor what she is a doctor of. She relieved me of my command." },
        { who: "nyx", t: "You've been working too hard, General. There's a car outside. Do take the car." },
        { who: "stahl", t: "I took the window. My tank was where I had left it." },
        { who: "brandt", t: "The Fourth Regiment is missing, Viktor. All of it. The Doctor signed for it." },
        { who: "stahl", t: "The Fourth does not go missing. If anything, the Fourth is early." },
        { who: "holt", t: "General, there are League units all over the Ashfall road. They aren't mine." },
        { who: "stahl", t: "Then I shall go and ask them, too." },
      ],
      open: [
        { who: "stahl", at: [9, 5], t: "Blue coats. Dug in. I know that trench. I invented that trench." },
        { who: "stahl", at: [7, 6], t: "That is the Fourth. Hold your fire, and put my tank next to them. They will know me." },
      ],
      win: [
        { who: "stahl", t: "This is General Stahl, in Ashfall. I have found my regiment. I have also found the Doctor's sum." },
        { who: "holt", t: "What sum?" },
        { who: "stahl", t: "Nine thousand people drown on this coast every year. She can stop the tide. All of it. For good." },
        { who: "finch", t: "But that's... good?" },
        { who: "stahl", t: "She has to let it in once first. Eleven thousand, on one morning. I have checked it. It is correct." },
        { who: "holt", t: "When?", mood: "grim" },
        { who: "stahl", t: "Tomorrow. At slack water." },
      ],
      lose: [
        { who: "nyx", t: "General Stahl has retired. We're all very sorry. There'll be a clock." },
        { who: "holt", t: "Generals don't retire on that road.", mood: "grim" },
      ],
      talk: {
        short: [["stahl", "You will notice we are short of tanks. They are in the strait in front of Saltgate."]],
        coat: [
          ["stahl", "Lieutenant Eckhart. That is a blue coat."],
          ["stahl", "They were told I was dead, and that the League did it. Then they were issued coats."],
          ["stahl", "Take it off, Lieutenant. It does not suit you."],
        ],
        heard: [
          ["stahl", "They are coming out to meet me. They have heard the names.", "shock"],
          ["nyx", "One does wish pilots would stick to flying."],
        ],
        list: [["stahl", "Eckhart asked about the two Eckharts on the list. I had the letter with me. We stopped for a minute."]],
        show: [["stahl", "I have shown Eckhart the plaque. There are two Eckharts on it. We stopped for a minute."]],
        kin: [["stahl", "The Fourth does not fire on the Fourth. I must have trained them badly.", "smile"]],
        three: [["brandt", "Three companies, Viktor. I am counting upwards today. It is unusual."]],
        six: [["stahl", "Six companies. That is most of a regiment. The rest will be sulking.", "smile"]],
        deaf: [["stahl", "Those were my people. They will not listen to me now. I would not, either.", "grim"]],
        ford: [["stahl", "The river follows the sea. From round nine the ford is dry. A colonel taught me that."]],
        guns: [
          ["brandt", "I have three guns on the bridge road, Viktor, and orders to open fire at ten o'clock."],
          ["brandt", "I mention it because you always did."],
        ],
        guard: [["nyx", "General, those are my own people at the bridge. They don't know you. They're not going to."]],
        hot: [["brandt", "Those are my guns, Viktor. I was going to be late for you."]],
        slow: [
          ["brandt", "It is ten o'clock. My watch appears to be slow, General."],
          ["stahl", "Your watch has never been slow."],
          ["brandt", "No."],
        ],
        ontime: [["brandt", "It is ten o'clock. You fired on the Fourth, Viktor. I am on time.", "grim"]],
        across: [["stahl", "We are across. In thirty years I have never been glad to leave that bridge behind me."]],
        train: [["nyx", "I have a train to catch, General. Do lock up when you're finished."]],
        loss: [["stahl", "Eleven years that crew was with me. They were never once late.", "grim"]],
        name: [["stahl", "The crew has painted {nm} on the {u}. It is forbidden. I have not seen it."]],
        flank: [["stahl", "From three sides, as in the manual. I wrote the manual."]],
        power: [["stahl", "The mechanics will send me a letter about this. They always do."]],
        idle: [["stahl", "We are late. I have never been late. I do not care for it."]],
      },
      make: (flags) => {
        const n = flags.tanks ?? 2;
        return {
          M: Maps.parse({
            n: "Ironclad",
            biome: "volcanic",
            flats: false,
            rows: [
              "mmmfm..mm..m.~~..mmfmm",
              "mm..f....m...~~.f..mmm",
              "m..f...c..f..~~...f..m",
              "m......f.....~~....f.f",
              "f..m..f..m..~~.f......",
              "..f......f..~~...c...f",
              "......c...............",
              "..f......f..~~.f......",
              "f..m.f.....~~....m..f.",
              "m......c.f.~~..f....mm",
              "mm.f.......==.....f..m",
              "mmm..f..m..==..c....mm",
              "mmmm...mm.~~~.f...mmmm",
            ],
            own: { 1: ["7,2", "6,6", "7,9", "17,5", "15,11"] },
            roads: [["0,6", "6,6", "13,6", "21,6"]],
            units: [
              { k: "M", p: 2, c: 1, r: 6, hero: 1, nm: "The General", x: 5 },
              { k: "L", p: 2, c: 2, r: 7 },
              { k: "T", p: 2, c: 2, r: 5 },
              { k: n > 0 ? "K" : "T", p: 2, c: 1, r: 5 },
              { k: n > 1 ? "K" : "Z", p: 2, c: 1, r: 7 },
              { k: "E", p: 2, c: 0, r: 6, nm: "The Mechanics" },
              { k: "T", p: 1, c: 6, r: 6, nm: "Eckhart", ai: "hold" },
              { k: "T", p: 1, c: 7, r: 2, nm: "4th, 2nd Coy", ai: "guard" },
              { k: "L", p: 1, c: 9, r: 6, nm: "4th, 3rd Coy", ai: "hold" },
              { k: "Z", p: 1, c: 9, r: 5, nm: "4th, 4th Coy", ai: "hold" },
              { k: "T", p: 1, c: 7, r: 9, nm: "4th, 5th Coy", ai: "guard" },
              { k: "K", p: 1, c: 10, r: 9, nm: "4th, 6th Coy", ai: "guard" },
              { k: "A", p: 1, c: 11, r: 5, nm: "4th, 7th Coy", ai: "hold" },
              { k: "T", p: 1, c: 17, r: 5, nm: "4th, 8th Coy", ai: "hold" },
              { k: "L", p: 1, c: 15, r: 11, nm: "4th, 9th Coy", ai: "guard" },
              { k: "J", p: 1, c: 16, r: 6, nm: "Guard", x: 5, ai: "hold" },
              { k: "T", p: 1, c: 15, r: 5, nm: "Guard", x: 5, ai: "hold" },
              { k: "T", p: 1, c: 15, r: 7, nm: "Guard", x: 5, ai: "hold" },
              { k: "A", p: 1, c: 19, r: 4, nm: "Brandt's First", ai: "hold", st: 99 },
              { k: "A", p: 1, c: 19, r: 8, nm: "Brandt's Second", ai: "hold", st: 99 },
              { k: "W", p: 1, c: 20, r: 5, nm: "Brandt's Third", ai: "hold", st: 99 },
            ],
          }),
          opt: {
            co: ["nyx", "stahl"],
            cp: [0, 3],
            fund: [0, 0],
            inc: UNPAID,
            wx: 0,
            drops: 0,
            tides: {
              intro: [
                [1, 4],
                [0, 4],
                [-1, 6],
                [0, 2],
                [1, 4],
                [0, 2],
              ],
            },
            mis: mis("ironclad", flags, {
              cap: 3,
              obj: [
                {
                  id: "out",
                  t: "Bring General Stahl to Ashfall",
                  d: "The General is his tank. Drive it to the marked end of the road in the east.",
                  main: 1,
                  st: "open",
                },
                {
                  id: "four",
                  t: "Talk to the Fourth: park Stahl next to them",
                  d: `End his move ${flags.names ? "within two hexes" : "next to them"}. They come over, unless you have shot at them.`,
                  st: "open",
                  n: 0,
                  of: 6,
                },
              ],
              zones: [{ id: "out", n: "Ashfall", hex: [[21, 6], [20, 6], [21, 5], [21, 7]], p: 2 }],
              clock: { n: "Ten o'clock", at: 12 },
            }),
          },
        };
      },
      on: {
        create(S, X, st) {
          S.mp = 2;
          st.stahl = S.U.find((u) => u.hero).id;
          st.four = units(S, 1, (u) => /^(4th|Eckhart)/.test(u.nm)).map((u) => u.id);
          st.guns = units(S, 1, (u) => /^Brandt/.test(u.nm)).map((u) => u.id);
          st.deaf = [];
          st.back = [];
        },
        begin(S, X, st) {
          // Das Vierte schießt nicht auf das Vierte, egal in welchem Mantel
          const o = X.ord[1],
            n = o.length;
          for (let i = n; i--; ) if (o[i].t == "a" && st.four.includes(o[i].u) && st.back.includes(o[i].e)) o.splice(i, 1);
          if (o.length < n) talk(S, X, "kin");
        },
        moved(S, X, st) {
          const h = byId(S, st.stahl);
          if (!h || S.mp != 2) return;
          // Wer die Namen im Radio gehört hat, erkennt Stahl schon von Weitem
          const n = S.mis.flags.names ? 2 : 1;
          for (const u of units(S, 1, (u) => st.four.includes(u.id) && !st.deaf.includes(u.id) && Hex.dist(u, h) <= n)) {
            if (u.nm == "Eckhart") talk(S, X, "coat");
            else if (Hex.dist(u, h) > 1) talk(S, X, "heard");
            X.turn(u, 2);
            u.ai = "";
            st.back.push(u.id);
          }
          muster(S, st);
        },
        end(S, X, st) {
          for (const e of X.ev)
            if (e.e == "fight" && e.A.p == 2 && st.four.includes(e.d) && !st.back.includes(e.d) && !st.deaf.includes(e.d)) {
              st.deaf.push(e.d);
              talk(S, X, "deaf");
            } else if (e.e == "fight" && e.A.p == 2 && st.guns.includes(e.d) && !st.hot) {
              // Brandt wollte wegsehen; wer trotzdem auf die Geschütze schießt, hat sie gegen sich
              st.hot = 1;
              talk(S, X, "hot");
              if (S.rd >= 12) wake(S, X, st);
            }
          const n = muster(S, st),
            h = byId(S, st.stahl);
          if (n >= 3) talk(S, X, "three");
          if (n >= 6) talk(S, X, "six");
          if (h && h.c > 14) talk(S, X, "across");
        },
        round(S, X, st) {
          if (S.rd == 2 && S.mis.flags.tanks < 2) talk(S, X, "short");
          if (st.said.coat && S.rd == st.said.coat + 2) talk(S, X, S.mis.flags.names ? "list" : "show");
          if (S.rd == 6) talk(S, X, "guns");
          if (S.rd == 8) talk(S, X, "ford");
          if (S.rd == 10) talk(S, X, "guard");
          if (S.rd == 12) {
            st.slow = st.deaf.length < 2 && !st.hot ? 1 : 0;
            S.mis.clock = { n: "The Doctor's train", at: 28 };
            if (!st.slow) wake(S, X, st);
            talk(S, X, st.slow ? "slow" : "ontime");
          }
          if (S.rd == 23) talk(S, X, "train");
        },
        verdict(S, X, st) {
          const h = byId(S, st.stahl);
          if (!h) return [1, "General Stahl is dead"];
          if (within(S, h, "out")) {
            for (const o of S.mis.obj) if (o.main) o.st = "done";
            return [2, "Stahl is in Ashfall"];
          }
          if (S.rd > 28) return [1, "The Doctor has left Ashfall"];
        },
      },
      sum(S) {
        const st = S.mis.st,
          n = fourth(S, st);
        return { best: n >= 6, flags: { coats: n, brandt: st.deaf.length < 2 && !st.hot ? 1 : 0 } };
      },
    },
    // ================================================================ 8
    {
      id: "slack",
      n: "Slack Water",
      place: "The Tidebreaker",
      at: [0.88, 0.42],
      d: "Three gates, one morning, and a sea on a timer.",
      me: 1,
      co: ["holt", "nyx"],
      pick: ["holt", "okoro", "reyes", "stahl"],
      biome: "temperate",
      lvl: 2,
      par: 24,
      medals: ["Open all three gates", "Finish by round 24", "Open the last gate with nobody left on the battery"],
      brief: [
        { who: "nyx", t: "At slack water I drop the gates. The sea comes in once. After that, it never comes in again." },
        { who: "holt", t: "There are eleven thousand people under that, Doctor." },
        { who: "nyx", t: "And nine thousand every year if I don't. I can send you the graph." },
        { who: "stahl", t: "I have seen the graph. It is a good graph. I still do not care for it." },
        { who: "finch", t: "Three gatehouses, a valve in each. Open all three and it comes through slowly. Knee-deep." },
        { who: "reyes", t: "General takes the road up north. Admiral takes the channel. I'll be upstairs." },
        { who: "okoro", t: "And we walk. Across the sand. With that woman's hand on the tap." },
        { who: "pell", t: "Forget the tables. She's winding it up, and every tide's shorter than the last. Count." },
      ],
      open: [{ who: "pell", at: [8, 6], t: "Four rounds of sand to start with. There's a dry hump halfway. I'd aim for the hump." }],
      win: tale({}),
      lose: [
        { who: "finch", t: "The gates are down. It's not... it isn't stopping.", mood: "shock" },
        { who: "holt", t: "Get on the radio. Every roof, every boat. Tell them how long they've got.", mood: "grim" },
      ],
      talk: {
        rang: [
          ["stahl", "You rang, Colonel. Before the water came. I have not forgotten."],
          ["okoro", "You'd have done the same."],
          ["stahl", "Yes. But punctually."],
        ],
        mute: [
          ["stahl", "You did not ring, Colonel. At Saltgate."],
          ["okoro", "No. I think about that most nights."],
          ["stahl", "So do I. After you."],
        ],
        blue: [
          ["okoro", "Blue suits you, General."],
          ["stahl", "It does not."],
        ],
        quiet: [["reyes", "Brandt's guns can see us. They're just looking. Nobody tell them."]],
        loud: [["brandt", "The Doctor has asked why my guns are quiet. I have run out of reasons. I am sorry."]],
        tap: [["pell", "There's the tap. Off the sand, all of you. Four rounds, and next time you'll get less."]],
        beat: [["finch", "That was three rounds. It used to be four. She really is winding it up."]],
        strobe: [
          ["finch", "It's in, it's out, it's in. It's low water every single time we move."],
          ["holt", "Then the sea has picked a side."],
          ["pell", "It's never picked a side in its life. Use it anyway."],
        ],
        one: [
          ["finch", "First valve! There's a sign on it. 'Do not open.' In red. We've opened it."],
          ["pell", "That'll pull the bay down for a bit. Good walking, the next few rounds."],
        ],
        two: [
          ["finch", "Second one. That one had a padlock."],
          ["holt", "Had?"],
          ["finch", "It's in the sea now. With the door."],
        ],
        shut: [
          ["finch", "They've taken a gatehouse back. They're closing the valve. Can they do that?"],
          ["holt", "They can. So can we."],
        ],
        early: [
          ["nyx", "I'm dropping the gates early. Marshal Brandt, I'm sorry about your people on the battery."],
          ["brandt", "There are four hundred of them, Doctor."],
          ["nyx", "Four hundred and six. I did count."],
        ],
        count: [
          ["brandt", "So did I. All guns, turn round.", "angry"],
          ["holt", "Marshal, get your people off that battery. Once the gates open, it's a riverbed."],
        ],
        alone: [["nyx", "I'm dropping the gates early, Admiral. There's nobody left on the battery to wait for."]],
        door: [["finch", "There's a door in the wall. There are people coming out of the door in the wall.", "shock"]],
        back: [
          ["@", [19, 12]],
          ["finch", "It's back. It's looking at the south gate as if the gate owes it money.", "shock"],
          ["pell", "Morning, old thing."],
        ],
        calm: [["stahl", "I have brought the Punctual. The sea is very quiet. I do not know that I like it."]],
        wait: [
          ["nyx", "Eleven thousand people, Admiral. You are waiting for {n}."],
          ["holt", "I am. Walk faster, everybody."],
        ],
        clear: [["brandt", "The battery is empty. I have counted. It is a very good number, nought."]],
        late: [["pell", "Hear that? That's the gates. Four rounds, and then it isn't a tide any more."]],
        flood: [["okoro", "Off the sand! It isn't the sea's fault this time, but it's still the sea.", "angry"]],
        loss: [["okoro", "Write it down, Finch. Who, where, what time. Nobody gets lost twice.", "grim"]],
        name: [["stahl", "The {u} calls itself {nm} now. In my army that was forbidden. Everybody did it."]],
        flank: [["reyes", "Three colours of paint, all shooting at the same thing. Somebody take a picture."]],
        power: [["finch", "I've stopped writing down how that works. I just write down that it did."]],
        idle: [["holt", "There's a clock on this one, Finch. It's made of water."]],
      },
      make: (flags) => {
        const f = flags,
          guard = (k, c, r, o) => ({ k, p: 2, c, r, nm: "Guard", x: 5, ai: "hold", ...o }),
          gun = (k, c, r, nm) => ({ k, p: 2, c, r, nm, ai: "hold", st: f.brandt ? 10 : 0 });
        return {
          M: Maps.parse({
            n: "Slack Water",
            flats: false,
            rows: [
              "mmmm.f.mm..mmf..mm.~dddd",
              "..c.....f..c......F~~ddd",
              ".f..fm...f.m..mm.f.~dddd",
              "c...====.b=====.==.~~ddd",
              "..f~=====~=====b==.~dddd",
              ".c.~====.~========.~dddd",
              "...~===.f~==.f====.~~ddd",
              "c..=====.===.R.===F~dddd",
              ".f.~=====~=..f====.~~ddd",
              "...P~===~========..~dddd",
              "f..~~~==~~=======b.~~ddd",
              "~~~ddd~~~~~~====~~.~dddd",
              "dddddddddd~~~~~~~~F~~ddd",
              "dddddddddddddd~~~f.~dddd",
              "ddddddddddddddd~mmm~~ddd",
            ],
            own: { 1: ["2,1", "0,3", "1,5", "0,7", "3,9"], 2: ["11,1", "18,1", "18,7", "18,12"] },
            look: { "18,1": "gatehouse", "18,7": "gatehouse", "18,12": "gatehouse" },
            roads: [
              ["0,1", "18,1"],
              ["0,7", "18,7"],
              ["18,1", "18,2", "18,3", "18,4", "18,5", "18,6", "18,7", "18,8", "18,9", "18,10", "18,11", "18,12", "18,13"],
            ],
            units: [
              // Stahl auf der Straße im Norden
              { k: "M", p: 1, c: 1, r: 1, nm: "The General", x: 5 },
              { k: "K", p: 1, c: 2, r: 2 },
              { k: "L", p: 1, c: 3, r: 1 },
              ...(f.coats > 2 ? [{ k: "T", p: 1, c: 4, r: 1, nm: "Eckhart" }] : [{ k: "T", p: 1, c: 4, r: 1 }]),
              ...(f.coats > 5 ? [{ k: "K", p: 1, c: 3, r: 2, nm: "4th, 6th Coy" }] : []),
              // Okoro zu Fuß, schon ein Stück draußen auf dem Watt
              { k: "T", p: 1, c: 5, r: 6 },
              { k: "T", p: 1, c: 5, r: 8 },
              { k: "E", p: 1, c: 4, r: 7 },
              { k: "A", p: 1, c: 5, r: 7, nm: "Grandmother" },
              ...(f.cooks === 0 ? [] : [{ k: "Z", p: 1, c: 4, r: 6, nm: "The Cooks" }]),
              // Reyes in der Luft
              { k: "U", p: 1, c: 2, r: 6, load: ["T"] },
              { k: "H", p: 1, c: 2, r: 4 },
              ...(f.moth ? [{ k: "H", p: 1, c: 1, r: 9, nm: "Moth" }] : []),
              // Holt im Fahrwasser
              { k: "Y", p: 1, c: 2, r: 12, c2: 1, r2: 12, f: 0, nm: "Patience" },
              { k: "P", p: 1, c: 5, r: 12 },
              { k: "D", p: 1, c: 4, r: 13 },
              { k: "C", p: 1, c: 3, r: 11, load: ["T", "T"] },
              ...(f.levi === 0 ? [{ k: "Y", p: 1, c: 2, r: 13, c2: 1, r2: 13, f: 0, nm: "Punctual" }] : []),
              ...(f.back > 4 ? [{ k: "P", p: 1, c: 6, r: 13, nm: "Reliable" }] : []),
              // Nyx: ihre Garde an Straße und Toren, dazwischen Brandts Leute auf der alten Batterie
              guard("T", 11, 1),
              guard("J", 13, 1),
              guard("u", 15, 1),
              guard("T", 18, 1),
              gun("A", 13, 7, "Brandt's First"),
              gun("A", 12, 6, "Brandt's Second"),
              gun("W", 14, 7, "Brandt's Third"),
              { k: "T", p: 2, c: 11, r: 8, nm: "Brandt's Own", ai: "guard" },
              { k: "T", p: 2, c: 12, r: 8, nm: "Brandt's Own", ai: "guard" },
              guard("T", 18, 7),
              guard("u", 18, 6),
              guard("K", 18, 8),
              guard("F", 18, 5),
              guard("T", 18, 12),
              guard("A", 18, 13),
              { k: "P", p: 2, c: 13, r: 12 },
              { k: "P", p: 2, c: 14, r: 13 },
              { k: "D", p: 2, c: 12, r: 13 },
            ],
          }),
          opt: {
            co: ["holt", "nyx"],
            cp: [2, 0],
            fund: [0, 0],
            inc: UNPAID,
            dawn: 12,
            wx: 0,
            drops: 0,
            tides: {
              intro: [
                [-1, 4],
                [1, 4],
                [-1, 3],
                [1, 3],
                [-1, 2],
                [1, 2],
              ],
              loop: [
                [-1, 1],
                [1, 1],
              ],
            },
            mis: mis("slack", flags, {
              cap: 4,
              obj: [
                {
                  id: "gates",
                  t: "Hold all three gatehouses",
                  d: "Only infantry can work the valves. All three have to be yours at the same time.",
                  main: 1,
                  st: "open",
                  n: 0,
                  of: 3,
                },
                {
                  id: "clear",
                  t: "Clear the battery before the last gate opens",
                  d: "Get everybody off the marked hexes first, whoever they fight for.",
                  st: "hidden",
                },
              ],
              zones: [
                { id: "g1", n: "North gate", hex: [[18, 1]], p: 1 },
                { id: "g2", n: "Middle gate", hex: [[18, 7]], p: 1 },
                { id: "g3", n: "South gate", hex: [[18, 12]], p: 1 },
              ],
              clock: { n: "Slack water", at: 34 },
              goal: { 2: GATES },
            }),
          },
        };
      },
      on: {
        create(S, X, st) {
          tile(S, 13, 7).q = 1; // in der Ruine liegt nichts mehr
          st.brandt = units(S, 2, (u) => /^Brandt/.test(u.nm)).map((u) => u.id);
          st.open = [];
          st.low = Hex.disk(S.W, S.H, 12, 7, 2).map(([c, r]) => [c, r]);
        },
        begin(S, X, st) {
          const a = answer(S, X, "last");
          if (a == null) return;
          if (a) talk(S, X, "wait", { n: squads(below(S, st)) });
          else st.done = 1;
        },
        end(S, X, st) {
          const g = GATES.filter(([c, r]) => tile(S, c, r).o == 1),
            o = goal(S, "gates"),
            c = goal(S, "clear"),
            n = below(S, st);
          // Ein Blackout zur Wende, danach gehen Nyx die Schalter aus
          if (X.ev.some((e) => e.e == "power" && e.p == 2)) S.mis.cap = 4;
          if (g.length < o.n) talk(S, X, "shut");
          for (const [x, y] of g)
            if (!st.open.includes(x + "," + y)) {
              st.open.push(x + "," + y);
              // Jedes neue Ventil zieht die Bucht für zwei eigene Züge leer
              if (st.open.length < 3) {
                X.tide(-1, 4);
                talk(S, X, st.open.length < 2 ? "one" : "two");
              }
            }
          o.n = g.length;
          if (st.turn) c.t = n ? `Clear the battery (${squads(n)} still there)` : "Clear the battery";
          if (st.turn && !n && st.had) talk(S, X, "clear");
          st.had = n;
          if (g.length < 3 || st.done) return;
          if (!n || !st.turn) st.done = 1;
          else if (!st.asked) {
            st.asked = 1;
            pose(S, {
              p: 1,
              id: "last",
              who: "nyx",
              q: `All three, Admiral. And ${squads(n)} still on the battery. You see? It's only arithmetic.`,
              opts: ["Open it.", "We'll wait for them."],
            });
          }
        },
        round(S, X, st) {
          const f = S.mis.flags;
          if (S.rd == 2 && f.rang != null) talk(S, X, f.rang ? "rang" : "mute");
          if (S.rd == 3 && f.brandt) talk(S, X, "quiet");
          if (S.rd == 4 && f.levi === 0) talk(S, X, "calm");
          if (S.rd == 5) talk(S, X, "tap");
          if (S.rd == 7) talk(S, X, "blue");
          if (S.rd == 11 && f.brandt && units(S, 2, (u) => st.brandt.includes(u.id) && UN[u.k].ind).length) talk(S, X, "loud");
          if (S.rd == 12) talk(S, X, "beat");
          if (S.rd == 20) talk(S, X, "strobe");
          if (S.rd == 9 && f.levi === 1) {
            const k = X.spawn({ k: "k", p: 0, c: 19, r: 12, mhp: 100, st: 99 }, "levi");
            if (k) {
              st.levi = k.id;
              talk(S, X, "back");
              for (const u of units(S, 2, (u) => Hex.dist(u, k) < 2)) X.hurt(u, 99, "wave");
            }
          }
          if (S.rd == 11 && byId(S, st.levi)) X.gone(byId(S, st.levi), "dive");
          const l = units(S, 2, (u) => st.brandt.includes(u.id));
          // Die Wende kommt mit dem zweiten Tor, spätestens in Runde 18 – oder wenn Brandts Leute zu viele verlieren
          if (!st.turn && (st.open.length > 1 || S.rd >= 18 || (S.rd > 8 && l.length < 4))) {
            st.turn = S.rd;
            S.mis.cap = 6;
            S.mis.clock = { n: "The gates drop", at: Math.max(30, S.rd + 12) };
            talk(S, X, l.length ? "early" : "alone");
            for (const u of l) {
              X.turn(u, 1);
              u.ai = "";
              if (u.st >= S.rd) {
                u.st = 0;
                X.add({ e: "stun", id: u.id, till: 0 });
              }
            }
            if (l.length) talk(S, X, "count");
            goal(S, "clear").st = "open";
            S.mis.zones.push({ id: "low", n: "The battery", hex: st.low, p: 1 });
          }
          if (st.turn && S.rd == st.turn + 2) {
            // Türen in der Mauer: je eine zwischen zwei Toren, möglichst weit weg vom Spieler und nie direkt neben ihm
            for (const l of [[4, 5, 3, 6], [10, 9, 11, 8]]) {
              const t = l
                .map((r) => tile(S, 18, r))
                .filter((t) => !Rules.at(S, t.c, t.r) && room(S, 2, t) > 1)
                .sort((a, b) => room(S, 2, b) - room(S, 2, a))[0];
              if (t) X.spawn({ k: "T", p: 2, c: t.c, r: t.r, nm: "Guard", x: 5 }, "reinforce");
            }
            talk(S, X, "door");
          }
          if (S.rd == S.mis.clock.at - 4) talk(S, X, "late");
        },
        verdict(S, X, st) {
          const all = GATES.every(([c, r]) => tile(S, c, r).o == 1),
            out = S.rd > S.mis.clock.at;
          if (st.done || (all && out)) {
            st.left = below(S, st);
            for (const o of S.mis.obj) if (o.st == "open") o.st = o.id == "clear" && st.left ? "fail" : "done";
            // Die Ventile stehen offen: Zum Schluss läuft das Watt langsam voll
            if (Rules.lvl(S) < 0) X.tide(0, 4);
            return [1, "The sea came in slowly"];
          }
          if (out) return [2, "The gates dropped"];
          if (!S.U.some((u) => u.p == 1 && UN[u.k].cap)) return [2, "Nobody left to turn the valves"];
        },
      },
      sum(S, won) {
        const st = S.mis.st;
        return { best: won && !st.left, flags: { left: won ? st.left : 0, waited: st.said.wait ? 1 : 0 } };
      },
    },
  ];
  const get = (id) => list.find((m) => m.id == id);

  // ---------- Haken ----------
  function hook(S, when, X) {
    const m = get(S.mis.id);
    if (!m) return;
    const was = JSON.stringify(S.mis),
      st = S.mis.st;
    if (when == "begin") st.air = 0;
    if (when == "end" && S.mp == m.me) st.idle = X.ord[m.me].some((q) => q.t == "m") ? 0 : st.idle + 1;
    const end = m.on[when] && m.on[when](S, X, st);
    buoys(S);
    if (when == "round") react(S, X);
    const q = 3 - m.me;
    if (when == "end" && S.cp[q] > S.mis.cap) {
      S.cp[q] = S.mis.cap;
      X.add({ e: "cp", v: [...S.cp] });
    }
    // Ein belagertes Hauptquartier duldet keinen Aufschub
    if (when == "end" && m.talk.siege && CUES.siege(S, X.ev, m.me)) talk(S, X, "siege", { now: 1 });
    if (when != "create") speak(S, X);
    if (JSON.stringify(S.mis) != was) X.mis();
    if (when == "verdict" && end) X.win(...end);
  }
  /** Auswertung nach dem Ende: Medaillen und was spätere Missionen wissen müssen. */
  function result(S) {
    const m = get(S.mis.id),
      won = S.over == m.me,
      r = m.sum(S, won),
      // S.last: letzte gespielte Runde; S.rd steht nach einer Entscheidung am Rundenende schon eine weiter
      medals = [won, won && (r.quick ?? (S.last || S.rd) <= m.par), won && !!r.best],
      flags = { ...S.mis.flags, ...r.flags };
    // Medaillen für den Epilog mitführen, ein Bit je Medaille: Sie sammeln sich über alle Anläufe an. In einer einzigen
    // Partie sind nicht immer alle drei zu haben – wer in Mission 2 auf alle Wagen wartet, kommt nicht bis Runde 13 an
    if (won) flags.stars = { ...flags.stars, [m.id]: (flags.stars?.[m.id] || 0) | medals.reduce((a, x, i) => a | (x << i), 0) };
    if (won && m.id == "slack") m.win = tale(flags, Object.values(flags.stars).reduce((a, b) => a + (b & 1) + ((b >> 1) & 1) + ((b >> 2) & 1), 0));
    return { won, medals, flags };
  }
  Sim.hook = hook;
  return { list, hook, result, get };
})();
