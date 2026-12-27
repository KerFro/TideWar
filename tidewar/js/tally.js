// Strichliste (Bauplan §22): wie oft das Spiel gestartet und gespielt wird. Es entstehen nur Summen, nie eine Spur, wer spielt.
//
// GitHub merkt sich zu jeder Datei eines Releases, wie oft sie geladen wurde. Das Release „zaehler“ trägt je Kennzahl eine
// winzige Datei; im passenden Augenblick lädt das Spiel sie still und wirft sie weg. Die Zahlen hängen damit am Release, nicht
// an der Fassung des Spiels. Angelegt und gesichert werden sie von .github/workflows/zaehler.yml mit tools/zaehler/, gezeigt
// in stats.html. Alle lesen die Liste hier, es gibt keine zweite.
//
//   Tally.init()       einmal beim Start: zählt ihn und hängt sich an Game
//   Tally.hit(name)    ein Strich für eine Zeile der Liste
//   Tally.LIST REPO TAG       Angaben für Workflow und Auswertung
const Tally = (() => {
  const REPO = "KerFro/TideWar",
    TAG = "zaehler",
    HOSTS = ["kerfro.github.io"], // nur unter diesen Adressen: nicht in Kopien, nicht beim Entwickeln, nicht in Tests
    // Name der Datei: was sie zählt. Was vor dem Strich und vor dem Doppelpunkt gleich ist, steht in der Auswertung beieinander.
    // Eine neue Zeile genügt, die Datei legt der Workflow an. Namen nie ändern: Unter einem neuen zählt es wieder von null.
    LIST = {
      start: "Spiel gestartet",
      neu: "Zum ersten Mal auf einem Gerät",
      zeit: "Zehn Minuten gespielt",
      fehler: "Start misslungen oder Partie abgestürzt",
      "geraet-computer": "Gerät: Computer",
      "geraet-tablet": "Gerät: Tablet",
      "geraet-handy": "Gerät: Handy",
      // Partien nach Art, wie Game.mode. Eine Fernpartie zählt das Gerät, das die Einladung annimmt, also einmal für beide
      "partie-camp": "Partie begonnen: Kampagne",
      "partie-ai": "Partie begonnen: Gefecht gegen den Computer",
      "partie-hot": "Partie begonnen: Zu zweit an einem Gerät",
      "partie-net": "Partie begonnen: Fernpartie",
      "camp-sieg": "Kampagne: gewonnen",
      "camp-niederlage": "Kampagne: verloren",
      "camp-abbruch": "Kampagne: abgebrochen",
      "ai-sieg": "Gefecht: gewonnen",
      "ai-niederlage": "Gefecht: verloren",
      "ai-remis": "Gefecht: unentschieden",
      "ai-abbruch": "Gefecht: abgebrochen",
      "hot-ende": "Zu zweit: zu Ende gespielt",
      "hot-abbruch": "Zu zweit: abgebrochen",
      "net-ende": "Fernpartie: zu Ende gespielt",
      // Missionen in ihrer Reihenfolge: jeder Anlauf bis zum ersten Sieg auf dem Gerät und dieser Sieg. Wer eine geschaffte
      // noch einmal spielt, zählt nur oben mit; sonst sähe man nicht, wie viele wie weit kommen
      "anlauf-light": "Anlauf: Low Light",
      "anlauf-causeway": "Anlauf: The Causeway",
      "anlauf-landing": "Anlauf: Night Landing",
      "anlauf-saltgate": "Anlauf: Nineteen Days",
      "anlauf-kestrel": "Anlauf: Kestrel Down",
      "anlauf-below": "Anlauf: Something Below",
      "anlauf-ironclad": "Anlauf: Ironclad",
      "anlauf-slack": "Anlauf: Slack Water",
      "geschafft-light": "Geschafft: Low Light",
      "geschafft-causeway": "Geschafft: The Causeway",
      "geschafft-landing": "Geschafft: Night Landing",
      "geschafft-saltgate": "Geschafft: Nineteen Days",
      "geschafft-kestrel": "Geschafft: Kestrel Down",
      "geschafft-below": "Geschafft: Something Below",
      "geschafft-ironclad": "Geschafft: Ironclad",
      "geschafft-slack": "Geschafft: Slack Water",
      // Gegner in Kampagne und Gefecht, Landschaft überall außer in der Kampagne: Deren Karten stehen fest
      "stufe-1": "Schwierigkeit: Cadet",
      "stufe-2": "Schwierigkeit: Officer",
      "stufe-3": "Schwierigkeit: Commander",
      "stufe-4": "Schwierigkeit: Admiral",
      "land-temperate": "Landschaft: Grünes Land",
      "land-tropic": "Landschaft: Tropen",
      "land-desert": "Landschaft: Wüste",
      "land-arctic": "Landschaft: Schnee",
      "land-volcanic": "Landschaft: Vulkan",
      // Gemessen nach zwei Minuten Spiel, wenn sich die Güte eingependelt hat
      "bild-2d": "Darstellung: 2D-Karte",
      "bild-low": "Darstellung: 3D niedrig",
      "bild-mid": "Darstellung: 3D mittel",
      "bild-high": "Darstellung: 3D hoch",
      "bild-ultra": "Darstellung: 3D ultra",
      "takt-gut": "Bilder je Sekunde: flüssig, ab 50",
      "takt-mittel": "Bilder je Sekunde: mäßig, 25 bis 50",
      "takt-lahm": "Bilder je Sekunde: ruckelig, unter 25",
      "film-ganz": "Vorspann: ganz gesehen",
      "film-weg": "Vorspann: übersprungen",
    };
  const TICK = 600, // s Spielzeit je Strich
    PROBE = 120, // s Spielzeit, nach denen Darstellung und Bildrate gemessen sind
    AWAY = 180; // s ohne Eingabe, dann ist niemand mehr da

  /** Die echte Seite in ihrem eigenen Fenster, von einem Menschen geöffnet. */
  const here = () => location.protocol == "https:" && HOSTS.includes(location.hostname) && self === top && !navigator.webdriver;
  /** Es gibt Netz, und niemand hat etwas dagegen: weder der Browser (Do Not Track, Global Privacy Control) noch der Schalter in
      den Einstellungen. */
  const may = () =>
    navigator.onLine !== false && navigator.doNotTrack != 1 && window.doNotTrack != 1 && !navigator.globalPrivacyControl && Save.get("count");

  /** Ein Strich. Der Anhang aus Zeit und Zufall ist jedes Mal ein anderer, denn dieselbe Adresse zählt GitHub nur einmal. */
  function hit(name) {
    if (!LIST.hasOwnProperty(name) || !here() || !may()) return;
    const once = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    try {
      fetch(`https://github.com/${REPO}/releases/download/${TAG}/${name}?${once}`, {
        mode: "no-cors",
        cache: "no-store",
        credentials: "omit",
        keepalive: true, // auch wenn die Seite gerade zugeht
        referrerPolicy: "no-referrer",
      }).catch(() => {});
    } catch (x) {} // alte Browser, Sperren: Das Spiel merkt nie etwas davon
  }

  const device = () => {
    if (!matchMedia("(pointer: coarse)").matches) return "computer";
    return Math.min(screen.width, screen.height) < 600 ? "handy" : "tablet";
  };

  /** Ist dieses Gerät noch nicht mitgezählt? Am Profil allein sieht man das nicht: Eins hat auch, wer schon vor dem Zähler
      gespielt hat. Kann sich das Gerät nichts merken, zählt es nicht; sonst wäre es bei jedem Start ein neues. */
  function unseen() {
    if (Save.prof.counted || !may()) return false;
    Save.prof.counted = 1;
    return Save.store();
  }

  // ---------- Partien ----------
  let run = null; // die Partie auf dem Tisch: { mode, mis, first: Mission hier noch nie geschafft, host: Einladung kam von hier }
  function begun(o) {
    const { mode, mis, link } = o;
    run = null;
    if (!/^(camp|ai|hot|net)$/.test(mode)) return; // Vorführung, Wiederholung
    run = { mode, mis, first: mode == "camp" && !Save.prof.camp.done[mis], host: !!link?.net?.code };
    if (o.resumed) return; // Fortsetzen ist kein neuer Anfang; so beginnt auch der Gastgeber einer Fernpartie
    if (Save.game(mode)) hit(mode + "-abbruch"); // eine angefangene derselben Art weicht der neuen
    hit("partie-" + mode);
    if (mode != "camp") hit("land-" + Game.S.biome);
    else if (run.first) hit("anlauf-" + mis);
    if (mode == "camp" || mode == "ai") hit("stufe-" + Game.lvl);
  }
  function over(S) {
    if (!run) return;
    const { mode, mis, first, host } = run;
    run = null;
    if (mode == "hot" || mode == "net") return void (host || hit(mode + "-ende"));
    const won = S.over == Game.me;
    hit(`${mode}-${won ? "sieg" : mode == "ai" && S.over > 2 ? "remis" : "niederlage"}`);
    if (won && first) hit("geschafft-" + mis);
  }

  // ---------- Spielzeit ----------
  // Zeit läuft nur, solange jemand spielt: Partie auf dem Tisch, Fenster zu sehen, keine Pause, kein Menü. Die erste Strecke bis
  // zum Strich ist zufällig lang. Sonst fielen Sitzungen unter zehn Minuten immer unter den Tisch; so stimmt die Summe im Mittel.
  let act = 0, // letzte Regung des Spielers
    live = false, // wurde beim letzten Blick auf die Uhr gespielt?
    t = 0, // wann das war
    n = 0, // Bilder bis dahin
    sec = Math.random() * TICK,
    all = 0, // gespielt seit dem Laden der Seite
    fast = { s: 0, n: 0 }; // Sekunden und Bilder, während Runden ablaufen: Nur dann ist sicher, dass sich etwas bewegt
  const stir = () => void (act = performance.now());
  function clock() {
    const now = performance.now(),
      m = window.frames_ || 0,
      dt = Math.min(now - t, 3000) / 1000, // darüber hat der Rechner geschlafen
      f = m - n,
      was = live;
    t = now;
    n = m;
    live = !!run && !document.hidden && !Menu.page && !Game.pause && now - act < AWAY * 1000;
    if (!live || !was) return;
    if ((sec += dt) >= TICK) (sec -= TICK), hit("zeit");
    all += dt;
    if (!fast) return;
    if (Game.phase == "play" && !UI.modal) (fast.s += dt), (fast.n += f);
    if (all < PROBE || fast.s < 10) return;
    const r = fast.n / fast.s;
    fast = null;
    hit("bild-" + (View.kind == "2d" ? "2d" : GL.level));
    hit("takt-" + (r >= 50 ? "gut" : r >= 25 ? "mittel" : "lahm"));
  }

  function init() {
    if (!here()) return;
    // Erst wenn das Spiel zu sehen ist: Der Browser lädt Seiten auch auf Verdacht oder in einem Fenster dahinter
    requestAnimationFrame(() => {
      hit("start");
      if (unseen()) hit("neu");
      hit("geraet-" + device());
    });
    Game.on("start", begun);
    Game.on("over", over);
    Game.on("crash", () => hit("fehler"));
    Game.on("sel hover orders", stir); // vom Gamepad kommen keine Ereignisse
    for (const k of ["pointerdown", "pointermove", "keydown", "wheel"]) addEventListener(k, stir, { capture: true, passive: true });
    setInterval(clock, 1000);
  }

  return { init, hit, LIST, REPO, TAG };
})();
