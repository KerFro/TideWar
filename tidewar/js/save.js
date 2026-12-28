// Dauerhaftes: Einstellungen, Kampagnenfortschritt, Rekorde und die laufenden Partien.
// Alles liegt im localStorage; ist er gesperrt (privates Fenster), läuft das Spiel ohne Speichern weiter.
//
// Das Spiel kann in mehreren Fenstern offen sein (jeder Brief einer Fernpartie öffnet eines). Deshalb überschreibt nie ein
// älterer Stand einen jüngeren (at = letzte Änderung), beendete Partien hinterlassen einen Grabstein { gid, at }, und vom
// Profil schreibt jedes Fenster nur, was es selbst geändert hat.
//
// Von den Partien auf diesem Gerät hat jede Art ihren eigenen Platz: Ein Gefecht verdrängt keine Mission. Fernpartien liegen
// zusammen unter K.net, jede unter ihrer Kennung.
//
// Ein Platz am geteilten Bildschirm (Duo.seat) merkt sich nichts über das Schließen hinaus. Was der Spieler eingestellt hat,
// steht im Namen seines Rahmens; aus einer Datei geöffnet teilen die Fenster keinen Speicher.
const Save = (() => {
  const K = { game: "tidewar-save3", prof: "tidewar-prof", net: "tidewar-net" },
    // Kampagne, Gefecht gegen die KI, zwei an einem Gerät. Ohne Prototyp: Ein beschädigter Stand mit mode: "toString" hat keinen Platz
    SLOT = { __proto__: null, camp: "tidewar-save3-camp", ai: "tidewar-save3-ai", hot: "tidewar-save3-hot" },
    // Vorgaben aller Einstellungen
    SET = {
      gfx: "auto", // auto low mid high ultra
      view: "auto", // auto 3d 2d; auto: 3D, solange das Gerät mitkommt
      music: 0.8,
      sfx: 0.8,
      amb: 0.7,
      quiet: false, // Ton ganz aus (Schalter im Spiel)
      speed: 1, // Abspieltempo 1 1.5 2 3
      scenes: "key", // Kampfszenen: all key off
      confirm: true, // Rückfrage, wenn Einheiten ohne Befehl sind
      flow: true, // Runden, in denen es nichts zu befehlen gibt, laufen von selbst weiter
      rounds: "whole", // zwei an einer Tastatur sehen die Runde: whole gemeinsam auf dem ganzen Schirm, halves jeder in seiner Hälfte
      lens: true, // Filmeffekte: Schärfentiefe, Bewegungsunschärfe, Korn
      grid: true, // Gitterlinien
      fps: false, // Bildrate anzeigen
      shake: true, // Kamerastöße
      calm: false, // weniger Bewegung
      cb: false, // Farben für Rot-Grün-Schwäche
      scale: 1, // Größe der Oberfläche 0.9 1 1.15 1.3
      hints: true, // Hinweise für Einsteiger
      count: true, // Starts und Partien zählen, ohne Namen, siehe tally.js
      edge: false, // Karte am Bildrand schieben
    },
    // Was gilt: Auswahl oder kleinste und größte Zahl. Alles andere, etwa aus der Adresse (?gfx=) oder aus einer anderen
    // Fassung, zählt als nicht gesetzt; mit Tempo 0 endete keine Runde, mit unbekannter Güte bliebe das Bild leer
    FIT = {
      gfx: ["auto", "low", "mid", "high", "ultra"],
      view: ["auto", "3d", "2d"],
      scenes: ["all", "key", "off"],
      rounds: ["whole", "halves"],
      speed: [0.5, 8],
      scale: [0.5, 2],
      music: [0, 1],
      sfx: [0, 1],
      amb: [0, 1],
    },
    HK = [];
  const bad = new Set(), // was sich nicht schreiben ließ
    lent = {}; // Einstellungen aus der Adresse, siehe lend
  const seat = typeof Duo != "undefined" && Duo.seat && new Map([[K.prof, window.name]]),
    shelf = () => (seat ? { getItem: (k) => seat.get(k) || null, setItem: (k, v) => seat.set(k, v), removeItem: (k) => seat.delete(k) } : localStorage);
  const read = (k) => {
      try {
        return JSON.parse(shelf().getItem(k));
      } catch (x) {
        return null;
      }
    },
    write = (k, v) => {
      try {
        if (v == null) shelf().removeItem(k);
        else shelf().setItem(k, JSON.stringify(v));
        bad.delete(k);
        return true;
      } catch (x) {
        bad.add(k);
        return false;
      }
    };
  write(K.game + "-probe", 1) && write(K.game + "-probe", null); // gleich beim Start wissen, ob Speichern geht
  const fresh = () => ({
    v: 1,
    set: { ...SET },
    camp: { done: {}, flags: {}, last: "" }, // done: { Mission: { medals: [..], rounds, n } }
    best: {}, // Rekorde je Gefechtskarte: { id: { rounds, lvl } }
    stat: { games: 0, wins: 0, kills: 0, lost: 0, caps: 0, deal: 0, rounds: 0 },
    hints: {}, // schon gezeigte Hinweise
    seen: {}, // z. B. gelesene Handbuchseiten
    last: null, // letzte Gefechtseinstellungen
    tune: {}, // je Grafikkarte, was flüssig lief: { Name: { l: Stufe, d, f: Bildgröße, c: Sparstufe, lock, px, at } }, siehe pace.js
    weak: 0, // 1: Die 3D-Karte ist für dieses Gerät zu viel (gilt nur bei view: auto)
    weak2: 0, // 1: Zwei zugleich sind es, am geteilten Bildschirm
    counted: 0, // 1: Dieses Gerät ist in der Zahl der Geräte schon dabei, siehe tally.js
  });
  const plain = (x) => !!x && typeof x == "object" && !Array.isArray(x),
    copy = (x) => JSON.parse(JSON.stringify(x));
  /** Ergänzt Fehlendes aus der Vorgabe, damit alte Stände weiter funktionieren; Unpassendes gilt als fehlend. */
  const fill = (d, s) => {
    if (!plain(s)) return d;
    for (const k in d) {
      const v = s[k];
      if (v == null) continue;
      if (plain(d[k]) && Object.keys(d[k]).length) d[k] = fill(d[k], v);
      else if (d[k] === null || plain(d[k]) ? plain(v) : typeof d[k] == typeof v) d[k] = v;
    }
    return d;
  };
  const load = () => {
    const p = fill(fresh(), read(K.prof));
    for (const l of [p.camp.done, p.best, p.tune]) for (const k in l) if (!plain(l[k])) delete l[k];
    for (const k in p.camp.done) if (!Array.isArray(p.camp.done[k].medals)) p.camp.done[k].medals = [];
    return p;
  };
  let prof = load(),
    base = copy(prof); // zuletzt gelesener oder geschriebener Stand
  /** Führt zusammen, was hier (mine) und anderswo (their) aus demselben Stand (from) wurde: Eigene Änderungen gelten,
      sonst das Gespeicherte. add: Zähler, beide Zuwächse zusammen. */
  function blend(from, mine, their, add) {
    if (plain(mine) && plain(their)) {
      const o = {};
      for (const k of new Set([...Object.keys(mine), ...Object.keys(their)])) {
        const v = k == "last" ? (JSON.stringify(from?.last) == JSON.stringify(mine.last) ? their.last : mine.last) : blend(from?.[k], mine[k], their[k], add || k == "stat");
        if (v !== undefined) o[k] = v;
      }
      return o;
    }
    if (add && [from, mine, their].every(Number.isFinite)) return their + mine - from;
    return JSON.stringify(from) == JSON.stringify(mine) ? their : mine;
  }
  /** Übernimmt, was ein anderes Fenster inzwischen gespeichert hat. Hier Geändertes bleibt vorgemerkt, bis store() es schreibt. */
  function sync() {
    if (!read(K.prof)) return;
    const their = load(),
      from = base;
    base = copy(their);
    prof = blend(from, prof, their);
  }
  function store() {
    sync();
    base = copy(prof);
    return write(K.prof, prof);
  }
  /** Alle Fernpartien nach Kennung. */
  const post = () => {
    const o = read(K.net);
    return plain(o) ? o : {};
  };
  /** Taugt der Wert v für die Einstellung k? */
  const fits = (k, v) => !FIT[k] || (typeof v == "number" ? v >= FIT[k][0] && v <= FIT[k][1] : FIT[k].includes(v));
  /** Taugt der Spielstand zum Fortsetzen? Beschädigtes und Beendetes gilt als nicht vorhanden. */
  const sound = (s) =>
    plain(s) &&
    s.v == 3 &&
    plain(s.S) &&
    !s.S.over &&
    (s.me === 1 || s.me === 2) &&
    Array.isArray(s.S.G) &&
    s.S.G.length > 0 &&
    s.S.G.length == s.S.W * s.S.H &&
    Array.isArray(s.S.U) &&
    s.S.U.every((u) => u && UN[u.k]) &&
    Array.isArray(s.S.co) &&
    s.S.co.slice(1).every((k) => k == null || CO[k]) &&
    Array.isArray(s.S.stat) &&
    Array.isArray(s.log) &&
    plain(s.init) &&
    plain(s.info);
  /** Wann ging es dort zuletzt weiter? Ein Zeitpunkt aus der Zukunft (Uhr verstellt) zählt nicht. */
  const when = (s) => (s.at < Date.now() + 6e4 ? s.at : 0);
  /** Liegt dort schon ein jüngerer Stand derselben Partie (oder ihr Grabstein) oder eine jüngere andere Partie? */
  const late = (o, s) => !!o && when(o) > s.at && (o.S || o.gid == s.gid);
  /** Früher lag die eine laufende Partie, gleich welcher Art, unter K.game. Dort findet sie sich nach dem ersten Start dieser
      Fassung, und dorthin schreibt ein Fenster, das noch mit der alten offen ist. Sie zieht in ihren Platz um, ihr Grabstein auch;
      liegt dort schon ein jüngerer Stand, bleibt der. */
  function adopt() {
    const o = read(K.game);
    if (!plain(o)) return;
    const ok = sound(o),
      k = ok ? SLOT[o.mode] : !("S" in o) && o.gid ? Object.values(SLOT).find((k) => read(k)?.gid == o.gid) : "";
    if (ok && !k) return;
    write(K.game, null); // zuerst: Beide zugleich passen womöglich nicht hinein
    if (k && !late(read(k), o) && !write(k, o)) write(K.game, o);
  }
  /** Was im Platz kind liegt, auch ein Grabstein. */
  const lies = (kind) => (adopt(), SLOT[kind] ? read(SLOT[kind]) : null);
  /** Die Partie im Platz kind. */
  const slot = (kind) => {
    const s = lies(kind);
    return sound(s) && s.mode == kind ? s : null;
  };
  const nets = () => Object.values(post()).filter((s) => sound(s) && plain(s.net) && s.net.id);
  /** Die zuletzt gespielte von mehreren Partien. */
  const latest = (l) => l.filter(Boolean).reduce((a, b) => (a && when(a) >= when(b) ? a : b), null);
  return {
    SET,
    get prof() {
      return prof;
    },
    /** false, wenn der Browser das Speichern verweigert. */
    get ok() {
      return !bad.size;
    },
    store,
    sync,
    /** Einstellung lesen; steht dort Unsinn, gilt die Vorgabe. */
    get: (k) => (k in lent ? lent[k] : fits(k, prof.set[k]) ? prof.set[k] : SET[k]),
    /** Gilt nur in diesem Fenster und nur, bis der Spieler die Einstellung selbst ändert; gespeichert wird nichts. */
    lend: (k, v) => void (fits(k, v) && (lent[k] = v)),
    /** Einstellung setzen; alle Zuhörer erfahren davon. */
    set(k, v) {
      if (this.get(k) === v && prof.set[k] === v) return;
      delete lent[k];
      prof.set[k] = v;
      store();
      HK.forEach((f) => f(k, v));
    },
    /** f(name, wert) bei jeder Änderung einer Einstellung. */
    on: (f) => HK.push(f),
    /** Laufende Partie auf diesem Gerät. kind: camp, ai oder hot; ohne Angabe die zuletzt gespielte. */
    game: (kind) => (kind ? slot(kind) : latest(Object.keys(SLOT).map(slot))),
    /** Die zuletzt gespielte von allen, auch eine Fernpartie. */
    last: () => latest([...Object.keys(SLOT).map(slot), ...nets()]),
    /** Legt die Partie in den Platz ihrer Art (s.mode). Liefert false, wenn dort schon ein jüngerer Stand liegt; der bleibt dann stehen. */
    keep: (s) => (SLOT[s.mode] && !late(lies(s.mode), s) ? write(SLOT[s.mode], s) : false),
    /** Alle laufenden Fernpartien. */
    nets,
    /** Legt eine Fernpartie unter ihre Kennung; ohne s verschwindet sie. Auch hier bleibt ein jüngerer Stand stehen (false). */
    keepNet(id, s) {
      const o = post();
      if (s && late(o[id], s)) return false;
      if (s) o[id] = s;
      else delete o[id];
      return write(K.net, Object.keys(o).length ? o : null);
    },
    /** Partie gid ist vorbei: Nur ein Grabstein bleibt, damit kein altes Fenster sie wieder einträgt. mode: camp, ai, hot oder net. */
    end(gid, mode) {
      const t = { gid, at: Date.now() };
      if (SLOT[mode]) {
        // Liegt dort inzwischen eine andere Partie aus einem anderen Fenster, bleibt sie liegen
        const o = lies(mode);
        return o && o.S && o.gid && o.gid != gid ? true : write(SLOT[mode], t);
      }
      const o = post();
      o[gid] = t;
      for (const k in o) if (!o[k] || (!o[k].S && !(o[k].at > t.at - 5184e6))) delete o[k]; // nach 60 Tagen vergessen
      return write(K.net, o);
    },
    /** Was gerade gespeichert ist, auch ein Grabstein. id: camp, ai, hot oder die Kennung einer Fernpartie. */
    peek: (id) => (SLOT[id] ? lies(id) : post()[id]) || null,
    /** Kampagnenergebnis eintragen; behält je Mission das beste. */
    win(id, r, rounds) {
      sync();
      const o = prof.camp.done[id] || { medals: [], rounds: 0, n: 0 };
      o.medals = [0, 1, 2].map((i) => !!(o.medals[i] || (r.medals && r.medals[i])));
      o.rounds = o.rounds ? Math.min(o.rounds, rounds) : rounds;
      o.n++;
      prof.camp.done[id] = o;
      prof.camp.last = id;
      Object.assign(prof.camp.flags, r.flags || {});
      store();
    },
    /** Alles auf Anfang, auch die laufenden Partien; die Einstellungen bleiben, und ein gezähltes Gerät wird nicht wieder neu. */
    reset() {
      const { set, counted } = prof;
      prof = { ...fresh(), set, counted };
      base = copy(prof);
      for (const k of [K.game, K.net, ...Object.values(SLOT)]) write(k, null);
      write(K.prof, prof);
    },
  };
})();
