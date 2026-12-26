// Geräusche: Bedienung, Waffen, Einschläge, Fahrzeuge, Ereignisse, Meer und Wetter. Alles wird gerechnet, es gibt
// keine Audiodateien. Die Werkbank (forge) rechnet Bausteine aus – im Worker, damit das Spiel nicht stockt –, die
// Klangtafel (T) setzt daraus beim Abspielen Klänge aus Schichten zusammen. Jeder Baustein hat mehrere Fassungen,
// nie klingt dieselbe zweimal hintereinander. Ohne freigegebenen Ton (Snd.live ist null) passiert still nichts.
//
//   Sfx.ready()                rechnet alles im Hintergrund vor (1–2 s), am besten schon im Titelbild aufrufen
//   Sfx.play(name, o)          o: gain, pan −1…1, rate, delay (s), far 0…1 (dumpfer, mehr Raum), sec (Dauer einer
//                              Fahrt), D (Mischpult, z. B. offline) → { stop(sec), end } oder null
//   Sfx.at(name, c, r, o)      dasselbe auf einem Kartenfeld; View.ear(c, r) → { pan, gain } liefert Richtung, Nähe
//   Sfx.loop(id, name, an, o)  Bewegungsklang als Schleife; erneuter Aufruf regelt gain, pan, rate, Feld (c, r) nach
//   Sfx.amb({ tide −1…1, wx, night, biome, zoom 0 = Übersicht … 1 = ganz nah })   Umgebung, darf jedes Bild
//                              kommen; Fehlendes bleibt, wie es war; null = aus
//   Sfx.gun(k) · Sfx.motor(k) · Sfx.boom(k)   Klang für Waffe, Bewegung und Zerstörung der Einheit k aus UN
//   Sfx.names · Sfx.stopAll()  Liste aller Namen · alles verstummt
//
// Bedienung (Gruppe ui)
//   hover        Fingerkuppe auf Holz, kaum hörbar. Als Schleife oder auf der Karte ist damit hovercraft gemeint.
//   select       feine Doppelrastung aus Messing
//   order        Holzmarke wird auf die Karte gesetzt, der Bleistift streift
//   undo         Marke wird zurückgezogen
//   deny         zwei dumpfe Schläge und ein flatterndes Relais: geht nicht
//   confirm      Hebel rastet satt ein
//   end          Maschinentelegraf: Ratsche, Anschlag, zwei Glockenschläge
//   open         Schublade geht auf
//   close        Schublade geht zu
//   tab          Karteikarte schnippt um
//   tick         Hemmung eines Chronometers
//   type         ein Anschlag der Schreibmaschine
//   page         Seite wird umgeblättert
//   stamp        schwerer Stempel auf Papier
//   radio        Rauschsperre öffnet, Funkrauschen vor einem Dialog
//   blip-holt    Sprechlaut: ruhig, mittlere Lage
//   blip-okoro   Sprechlaut: warm, dunkle Vokale
//   blip-reyes   Sprechlaut: schnell, durch das Funkgerät
//   blip-finch   Sprechlaut: hoch, kurz, geht fragend nach oben
//   blip-stahl   Sprechlaut: sehr tief, förmlich
//   blip-brandt  Sprechlaut: knapp, fast ohne Melodie
//   blip-nyx     Sprechlaut: beinahe geflüstert
//   blip-pell    Sprechlaut: alt, knarrend, fällt ab
// Waffen
//   rifle        Trupp schießt durcheinander, Hülsen fallen
//   mg           Feuerstoß eines schweren Maschinengewehrs
//   autocannon   drei bis vier Schuss einer Maschinenkanone
//   launcher     Schulterwaffe: Abschuss, dann zischt die Rakete davon
//   cannon-s     leichte Panzerkanone: hell, trocken, kurz
//   cannon-m     mittlere Panzerkanone, dahinter Verschluss und fallende Hülse
//   cannon-l     schwere Panzerkanone: tiefer, länger, dunkler
//   behemoth     Doppelschlag des Behemoth, die Erde rieselt nach
//   flak         vier bis fünf Schuss, dann Sprengpunkte weit oben
//   sam          Flugabwehrrakete zündet und zieht steil weg
//   howitzer     Batterie: drei hohle, dunkle Schläge, die Granaten rauschen davon
//   rockets      Salve heulender Artillerieraketen
//   pods         vier kurze Raketen aus den Behältern des Hubschraubers
//   naval        Breitseite eines Schlachtschiffs, die Küste wirft sie zurück
//   torpedo      Pressluft, Schwall, die Schrauben singen unter Wasser davon
//   charge       Wasserbombe: Werfer, Aufschlag, Schlag aus der Tiefe, Fontäne
//   bomb         Bomben klinken aus und fallen pfeifend (der Einschlag kommt extra: boom-l)
//   jetgun       Bordkanone eines Jägers, ein reißendes Brummen
//   beast        der Leviathan greift an: Gebrüll, Kiefer, Wasser
//   shells       Patronenhülsen springen über den Boden
//   reload       Verschluss auf, Hülse fällt
// Einschläge und Zerstörung
//   boom-s       Einschlag oder kleine Explosion, Erde und Splitter
//   boom-m       Fahrzeug explodiert, Blech und Trümmer
//   boom-l       große Explosion mit langem Nachrollen
//   airburst     Sprengwolke am Himmel
//   splash-s     Granate schlägt ins Wasser
//   splash-l     hohe Wassersäule, die zurückregnet
//   clang        Treffer prallt an Panzerstahl ab
//   dirt         Einschlag in Erde
//   collapse     Gebäude stürzt ein
//   crash        Flugzeug schlägt auf und schrammt
//   sink         Schiff läuft voll und sinkt
//   bigsink      Großes Schiff stirbt: Explosion, stöhnender Stahl, Wasser, Blasen (6 s)
//   debris       Trümmer regnen herunter
// Bewegung (play: kurze Fahrt · loop: Schleife)
//   steps        Trupp im Laufschritt
//   wheels       Lastwagen auf Schotter
//   tracks       Panzer: Diesel und Ketten
//   heavy        schwerer Panzer, tiefer und langsamer
//   hovercraft   Luftkissenboot: Gebläse, Schürze, Gischt
//   rotor        Hubschrauber
//   prop         Flugzeug mit Kolbenmotor
//   drone        Drohne, hoch und dünn
//   bomber       schwere Motoren
//   jet          Düsenjäger im Vorbeiflug
//   boat         Boot klatscht über die Wellen
//   ship         großes Schiff: Schrauben und Bugwelle
//   sub          U-Boot unter Wasser
//   dive         Tauchtanks öffnen (als Schleife: getauchte Fahrt)
//   swim         etwas Riesiges schwimmt
// Ereignisse
//   capture      Tür auf, Schritte, Fahne, Stempel: Gebäude eingenommen
//   flag         Fahne steigt und knattert
//   build        Werft: Schrauber, Hammer, Schweißlicht
//   coin         Münzen fallen in die Lade
//   heal         Ratsche und Verschluss: repariert
//   star         Orden wird angesteckt
//   medal        schwerer Orden fällt auf Samt (Siegesbildschirm)
//   name         Name wird ins Schild geschlagen
//   dig          Spaten in Kies und Erde
//   signal       Leuchtpatrone steigt auf: Nachschub ist unterwegs
//   crate-fall   Kiste am Fallschirm
//   crate-land   Kiste schlägt auf
//   crate-open   Kiste wird aufgehebelt
//   ruin         Schutt wird durchsucht
//   ambush       Hinterhalt: Laub reißt auf, Gewehre werden durchgeladen
//   siren        Handsirene
//   siege        Rammbock am Tor, Alarmglocke dahinter
//   relief       Riegel zurück, Tor auf: Belagerung vorbei
//   power-league Kommandokraft der Liga: Welle, Schiffsglocke, Segeltuch
//   power-pact   Kommandokraft des Pakts: Dampf, Schmiedepresse, Ketten
//   stun         Strom fällt aus, Maschinen stehen
//   reveal       Ortungsimpuls mit Echo
//   defect       Überläufer: Abzeichen ab, Stahl verzieht sich, ein Schloss fällt zu
// Gezeiten, Wetter, Meer
//   bell         Tonnenglocke kündigt den Wechsel an
//   ebb          Wasser zieht ab, Kiesel rollen hinterher
//   flood        Wasser kommt und füllt die Priele
//   wave         große Welle bricht
//   thunder-near Blitz ganz nah
//   thunder-far  Donner hinter dem Horizont
//   omen         etwas Tiefes unter dem Kiel
//   roar         Ruf des Leviathans
//   gull         Möwen
//   foghorn      Nebelhorn weit draußen
//   lap          Wasser an der Kaimauer
//   surf         eine Brandungswelle
const Sfx = (() => {
  // ==================================================================================================
  // Werkbank: rechnet alle Bausteine als Zahlenreihen aus. Läuft auch im Worker und darf deshalb nichts
  // benutzen, was außerhalb dieser Funktion steht.
  // ==================================================================================================
  const forge = () => {
    const { PI, sin, cos, tan, exp, tanh, abs, min, max, pow, sqrt, round, floor } = Math,
      TAU = 2 * PI;
    let R = 44100, // Abtastrate des Bausteins, der gerade entsteht
      s0 = 1; // Zustand seines Zufalls: gleiche Fassung klingt bei jedem Start gleich
    const z = () => {
      s0 = (Math.imul(s0, 1664525) + 1013904223) | 0;
      const t = Math.imul(s0 ^ (s0 >>> 15), 0x2c1b3c6d);
      return ((t ^ (t >>> 13)) >>> 0) / 4294967296;
    };
    // Sinus aus der Tabelle: Phase in Umläufen, gut zehnmal schneller als Math.sin
    const SIN = Float32Array.from({ length: 8192 }, (_, i) => sin((TAU * (i + 0.5)) / 8192));
    const rr = (a, b) => a + (b - a) * z(), // gleichverteilt
      rl = (a, b) => a * pow(b / a, z()), // gleichverteilt nach Oktaven
      pm = (x) => 1 + x * (2 * z() - 1), // 1 ± x
      val = (f, t) => (typeof f == "function" ? f(t) : f);
    /** Verlauf von a nach b mit Zeitkonstante s */
    const fall = (a, b, s) => (t) => b + (a - b) * exp(-t / s);
    /** Weicher Verlauf durch Punkte: path(t0, v0, t1, v1, …) */
    const path =
      (...p) =>
      (t) => {
        let i = 0;
        while (i < p.length - 4 && t > p[i + 2]) i += 2;
        const x = max(0, min(1, (t - p[i]) / (p[i + 2] - p[i])));
        return p[i + 1] + (p[i + 3] - p[i + 1]) * x * x * (3 - 2 * x);
      };
    /** Weiches, zufälliges Wandern zwischen a und b, hz Stützstellen je Sekunde; per = Periode für Schleifen */
    const drift = (hz, a, b, per = 0) => {
      const n = per ? max(2, round(hz * per)) : 97,
        v = Array.from({ length: n }, () => rr(a, b)),
        h = per ? n / per : hz;
      return (t) => {
        const x = t * h,
          i = floor(x),
          u = x - i;
        return v[i % n] + (v[(i + 1) % n] - v[i % n]) * u * u * (3 - 2 * u);
      };
    };

    /** Eine Tonspur. Alle Methoden verändern die Spur selbst und lassen sich verketten.
     *  Bei ring = true laufen Ereignisse über das Ende hinaus vorn weiter (nahtlose Schleife). */
    class Spur {
      constructor(x, ring = false) {
        this.d = typeof x == "number" ? new Float32Array(max(1, round(x * R))) : x;
        this.ring = ring;
      }
      copy() {
        return new Spur(this.d.slice(), this.ring);
      }
      /** Zustandsfilter: m 0 = tief, 1 = hoch, 2 = Band (Spitze 1). f darf ein Verlauf sein. */
      svf(m, f, q) {
        const d = this.d,
          n = d.length,
          mov = typeof f == "function",
          k = 1 / q;
        let a = 0,
          b = 0;
        for (let i = 0; i < n; ) {
          const g = tan(PI * min(0.49, max(8, val(f, i / R)) / R)),
            a1 = 1 / (1 + g * (g + k)),
            a2 = g * a1,
            a3 = g * a2;
          for (const e = mov ? min(n, i + 32) : n; i < e; i++) {
            const x = d[i] + 1e-18, // hält winzige Zahlen fern, die der Prozessor nur langsam rechnet
              v3 = x - b,
              v1 = a1 * a + a2 * v3,
              v2 = b + a2 * a + a3 * v3;
            a = 2 * v1 - a;
            b = 2 * v2 - b;
            d[i] = m ? (m == 1 ? x - k * v1 - v2 : k * v1) : v2;
          }
        }
        return this;
      }
      lp(f, q = 0.707) {
        return this.svf(0, f, q);
      }
      hp(f, q = 0.707) {
        return this.svf(1, f, q);
      }
      bp(f, q = 1) {
        return this.svf(2, f, q);
      }
      /** Anstieg a, Halten h, dann Abklingen mit Zeitkonstante s */
      env(a, s, h = 0) {
        const d = this.d,
          na = a * R,
          nh = (a + h) * R,
          k = exp(-1 / (s * R));
        let e = 1;
        for (let i = 0; i < d.length; i++)
          if (i < na) d[i] *= sin(((i + 0.5) / na) * (PI / 2));
          else if (i >= nh) d[i] *= e *= k;
        return this;
      }
      /** Mit einer Zahl oder einem Verlauf malnehmen */
      mul(f) {
        const d = this.d,
          n = d.length;
        if (typeof f == "number") for (let i = 0; i < n; i++) d[i] *= f;
        else
          for (let i = 0, a = f(0); i < n; ) {
            const b = f((i + 32) / R),
              s = (b - a) / 32;
            for (let j = 0; j < 32 && i < n; j++, i++) d[i] *= a + s * j;
            a = b;
          }
        return this;
      }
      /** Weiche Sättigung: verdichtet und erzeugt Obertöne */
      drive(k) {
        const d = this.d,
          m = 1 / tanh(k);
        for (let i = 0; i < d.length; i++) d[i] = tanh(d[i] * k) * m;
        return this;
      }
      /** In die Spur o mischen, ab Sekunde t */
      to(o, t = 0, g = 1) {
        const d = this.d,
          e = o.d,
          n = e.length,
          j = round(t * R);
        if (o.ring) for (let i = 0; i < d.length; i++) e[(((j + i) % n) + n) % n] += d[i] * g;
        else for (let i = max(0, -j), m = min(d.length, n - j); i < m; i++) e[j + i] += d[i] * g;
        return this;
      }
      norm(p = 1) {
        let m = 1e-9;
        for (const x of this.d) if (abs(x) > m) m = abs(x);
        return this.mul(p / m);
      }
      /** Weiches Ende (b Sekunden) und weicher Anfang (a Sekunden) */
      fade(b = 0.02, a = 0) {
        const d = this.d,
          n = d.length,
          nb = min(n, round(b * R)),
          na = min(n, round(a * R));
        for (let i = 0; i < nb; i++) d[n - 1 - i] *= sin((i / nb) * (PI / 2)) ** 2;
        for (let i = 0; i < na; i++) d[i] *= sin((i / na) * (PI / 2)) ** 2;
        return this;
      }
      /** Bearbeitung f einer Schleife ohne Naht: zwei Runden rechnen, die eingeschwungene zweite behalten */
      loop(f) {
        const n = this.d.length,
          x = new Float32Array(n * 2);
        x.set(this.d);
        x.set(this.d, n);
        const y = new Spur(x);
        f(y);
        this.d = y.d.slice(n);
        return this;
      }
    }

    // ---------- Quellen ----------
    /** Rauschen: c 0 weiß, 1 rosa, 2 braun */
    const noise = (sec, c = 0) => {
      const o = new Spur(sec),
        d = o.d;
      let s = (z() * 4294967296) | 0,
        a = 0,
        b = 0,
        e = 0;
      for (let i = 0; i < d.length; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) | 0;
        const w = s / 2147483648;
        if (!c) d[i] = w;
        else if (c == 1) {
          a = 0.99765 * a + w * 0.099046;
          b = 0.963 * b + w * 0.2965164;
          e = 0.57 * e + w * 1.0526913;
          d[i] = (a + b + e + w * 0.1848) * 0.22;
        } else d[i] = (a = 0.996 * a + w * 0.09) * 1.1;
      }
      return o;
    };
    /** Ton mit Verlauf f. w: 0 Sinus, 1 Säge (geglättet) */
    const tone = (sec, f, w = 0, p = 0) => {
      const o = new Spur(sec),
        d = o.d;
      for (let i = 0; i < d.length; ) {
        const s = val(f, i / R) / R;
        for (let j = 0; j < 16 && i < d.length; j++, i++) {
          p += s;
          if (p >= 1) p -= 1;
          if (w) {
            const x = p < s ? p / s : p > 1 - s ? (p - 1) / s : 0;
            d[i] = 2 * p - 1 - (p < s ? x + x - x * x - 1 : p > 1 - s ? x * x + x + x + 1 : 0);
          } else d[i] = SIN[(p * 8192) & 8191];
        }
      }
      return o;
    };

    // ---------- Körper ----------
    /** Eine Eigenschwingung: gedämpfter Sinus, Zeitkonstante s */
    const mode = (o, t, f, s, g) => {
      if (f > R * 0.46 || f < 15) return;
      const e = o.d,
        N = e.length,
        i0 = round(t * R),
        n = o.ring ? round(s * 7 * R) : min(N - i0, round(s * 7 * R)),
        r = exp(-1 / (s * R)),
        w = (TAU * f) / R,
        c = 2 * r * cos(w),
        q = r * r;
      let y1 = 0,
        y2 = (-g * sin(w)) / r;
      for (let i = 0, j = i0 % N; i < n; i++, j++) {
        if (j >= N) j -= N;
        e[j] += y1;
        const y = c * y1 - q * y2;
        y2 = y1;
        y1 = y;
      }
    };
    // Teiltöne verschiedener Gegenstände: Verhältnis, Dauer, Stärke
    const BODY = {
      wood: [1, 1, 1, 2.42, 0.6, 0.55, 3.9, 0.35, 0.3, 5.9, 0.22, 0.18],
      brass: [1, 1, 1, 2.76, 0.75, 0.7, 5.4, 0.45, 0.45, 8.9, 0.25, 0.25],
      plate: [
        1, 1, 0.8, 1.73, 0.85, 1, 2.33, 0.8, 0.7, 3.91, 0.55, 0.65, 4.11, 0.5, 0.5, 6.3, 0.35, 0.4, 8.5, 0.22, 0.25,
      ],
      tube: [1, 1, 1, 2.71, 0.7, 0.6, 5.15, 0.42, 0.35, 8.43, 0.22, 0.2],
      coin: [1, 1, 1, 1.63, 0.8, 0.8, 2.31, 0.6, 0.5, 2.92, 0.45, 0.4],
      stone: [1, 1, 1, 1.87, 0.7, 0.7, 2.93, 0.5, 0.5],
      bell: [
        0.5, 1.6, 0.4, 1, 1, 1, 1.19, 0.75, 0.8, 1.5, 0.5, 0.35, 2, 0.6, 0.9, 2.52, 0.34, 0.35, 3.01, 0.27, 0.4,
        4.17, 0.17, 0.3, 5.4, 0.1, 0.2, 6.8, 0.07, 0.15,
      ],
    };
    /** Schlag auf einen Gegenstand b mit Grundton f; s = Nachklang, jit = Streuung der Teiltöne */
    const hit = (o, t, b, f, s, g, jit = 0.03) => {
      const B = BODY[b];
      for (let i = 0; i < B.length; i += 3)
        mode(o, t, f * B[i] * pm(jit), s * B[i + 1] * pm(0.15), g * B[i + 2] * rr(0.6, 1.2));
    };
    /** Glocke: jeder Teilton doppelt und leicht verstimmt, das ergibt die Schwebung echter Güsse */
    const bell = (o, t, f, s, g) => {
      for (const x of [1 - rr(0.0004, 0.0012), 1 + rr(0.0004, 0.0012)]) hit(o, t, "bell", f * x, s, g *
        0.5, 0.0006);
    };
    /** Kurzer Rauschstoß durch ein Band um f (Güte q), Abklingen s, Anstieg a */
    const puff = (o, t, f, q, s, g, a = 0.0004) => {
      const e = o.d,
        N = e.length,
        n = round(min(1.5, s * 6 + a) * R),
        w = tan(PI * min(0.49, f / R)),
        k = 1 / q,
        a1 = 1 / (1 + w * (w + k)),
        a2 = w * a1,
        a3 = w * a2,
        up = 1 / max(1, a * R),
        dn = exp(-1 / (s * R));
      let r = (z() * 4294967296) | 0,
        x = 0,
        y = 0,
        v = k * g;
      for (let i = 0, j = round(t * R); i < n; i++, j++) {
        if (j >= N) {
          if (!o.ring) break;
          j -= N;
        }
        r = (Math.imul(r, 1664525) + 1013904223) | 0;
        const v3 = r / 2147483648 - y,
          v1 = a1 * x + a2 * v3,
          v2 = y + a2 * x + a3 * v3;
        x = 2 * v1 - x;
        y = 2 * v2 - y;
        const m = i * up;
        e[j] += v1 * v * (m < 1 ? m : 1);
        if (m >= 1) v *= dn;
      }
    };
    /** Druckwelle nach Friedlander: schlagartig Überdruck, nach T Sekunden Sog */
    const blast = (o, t, T, g) => {
      const e = o.d,
        N = e.length,
        i0 = round(t * R),
        n = o.ring ? round(T * 7 * R) : min(N - i0, round(T * 7 * R));
      for (let i = 0, j = i0; i < n; i++, j++) {
        const x = i / R / T;
        if (j >= N) j -= N;
        e[j] += g * (1 - x) * exp(-1.1 * x);
      }
    };
    /** Knall über den fertig gesättigten Körper legen: Druckwelle T, dazu Rauschen, das in s Sekunden von f abfällt.
     *  Käme er vor der Sättigung dazu, würde der Körper ihn verschlucken. */
    const crack = (o, t, T, g, f, s) => {
      blast(o, t, T, g);
      noise(s * 7 + 0.002)
        .lp(fall(f, f * 0.15, s * 1.6))
        .env(0.0002, s)
        .norm(g)
        .to(o, t);
    };
    /** Druckkörper: Stoß, dessen Ton ab f0 stetig fällt (nie ein stehender Ton). sw = Tempo des Falls,
     *  k sättigt ihn, damit ihn auch kleine Lautsprecher zeigen. */
    const thump = (o, t, f0, sw, s, g, k = 1.8) => {
      const e = o.d,
        N = e.length,
        i0 = round(t * R),
        n = o.ring ? round(s * 6 * R) : min(N - i0, round(s * 6 * R)),
        m = 1 / tanh(k);
      let p = 0;
      for (let i = 0, l = i0; i < n; ) {
        const x = i / R,
          w = max(30, f0 * pow(1 + x / sw, -0.62)) / R,
          a = exp(-x / s);
        for (let j = 0; j < 16 && i < n; j++, i++, l++) {
          if (l >= N) l -= N;
          p += w;
          e[l] += g * m * tanh(k * SIN[(p * 8192) & 8191] * a);
        }
      }
    };
    /** Grollen: tiefes Rauschen unter f, Anstieg a, Abklingen s */
    const rumble = (o, t, f, s, g, a = 0.004) =>
      noise(min(o.d.length / R - t, s * 6 + a), 2)
        .lp(f)
        .lp(f * 1.4)
        .env(a, s)
        .norm(g)
        .to(o, t);
    /** Luftblase im Wasser (Minnaert): Ton f, der beim Aufsteigen höher wird; große klingen länger */
    const bubble = (o, t, f, g, up = 0.12) => {
      const e = o.d,
        N = e.length,
        r = 3 / f,
        dl = 0.13 / r + 0.0072 * pow(r, -1.5),
        n = round(min(0.8, 4.6 / dl) * R),
        k = exp(-dl / R),
        dw = (f * up * dl) / R / R;
      let p = 0,
        w = f / R,
        a = g;
      for (let i = 0, j = round(t * R); i < n; i++, j++) {
        if (j >= N) {
          if (!o.ring) break;
          j -= N;
        }
        p += w += dw;
        e[j] += SIN[(p * 8192) & 8191] * (i < 24 ? (a * i) / 24 : a);
        a *= k;
      }
    };
    /** n Ereignisse zwischen a und b; k > 1 drängt sie an den Anfang */
    const cloud = (n, a, b, k, f) => {
      for (let i = 0; i < n; i++) f(a + (b - a) * pow(z(), k), i);
    };
    /** Aufprall mit immer kürzeren, leiseren Sprüngen */
    const bounce = (t, gap, n, f) => {
      for (let i = 0, g = 1; i < n; i++, gap *= rr(0.55, 0.78), g *= rr(0.45, 0.7)) {
        f(t, g);
        t += gap;
      }
    };
    /** Knarzen: Reibung reißt f(t)-mal je Sekunde los und regt Eigentöne an. L = [Hz, Stärke, …], q = Güte */
    const creak = (sec, f, L, q, jit = 0.25) => {
      const e = new Spur(sec),
        o = new Spur(sec);
      for (let i = 0, p = 0; i < e.d.length; i++) {
        p += val(f, i / R) / R;
        if (p >= 1) {
          p = rr(-jit, jit);
          const g = rr(0.4, 1);
          e.d[i] += g;
          if (i > 2) e.d[i - 2] -= g * 0.7;
        }
      }
      for (let i = 0; i < L.length; i += 2) e.copy().bp(L[i], q).norm(L[i + 1]).to(o);
      return o;
    };
    /** Nachhall im Freien: Echos der Spur h von Gelände in wachsender Entfernung, oben immer stärker gedämpft */
    const echoes = (o, h, n, a, b, s, g, f0 = 2600, f1 = 350) => {
      const L = [0, 1, 2, 3, 4].map((i) => {
        const f = f0 * pow(f1 / f0, i / 4);
        return h
          .copy()
          .lp(f)
          .lp(f * 1.3);
      });
      for (let i = 0; i < n; i++) {
        const x = pow((i + z()) / n, 1.25),
          t = a + (b - a) * x;
        L[max(0, min(4, round(x * 4 + rr(-0.6, 0.6))))].to(
          o,
          t,
          g * exp(-(t - a) / s) * rr(0.3, 1) * (z() < 0.5 ? -1 : 1),
        );
      }
    };

    // ---------- Bausteine ----------
    const P = {};
    /** Baustein anmelden: Name, Zahl der Fassungen, Abtastrate, Rezept(fassung) → Spur */
    const def = (k, n, r, f) => (P[k] = { n, r, f });
    /** Abschluss: Gleichanteil weg, aussteuern, weich enden */
    const done = (o, hp = 30, b = 0.03, p = 1) => o.hp(hp).norm(p).fade(b);

    // ===== Bedienung: kleine Mechanik aus Holz, Messing und Papier. Trocken, kurz, ohne Pfeifton. =====
    /** Rastung: winziger Kontakt, etwas Messing, ein Gehäuse mit Masse */
    const snap = (o, t, f, s, g) => {
      puff(o, t, f * 1.6, 0.8, 0.0016, g * 0.9);
      hit(o, t, "brass", f, s, g * 0.16, 0.05);
      hit(o, t, "wood", f * 0.17, 0.013, g * 0.55, 0.06);
    };
    /** Klopfen auf Holz oder Tisch */
    const knock = (o, t, f, s, g) => {
      puff(o, t, f * 2.5, 0.7, 0.004, g * 0.8);
      hit(o, t, "wood", f, s, g, 0.04);
    };
    /** Papier: Gleiten und n feine Knicke mit stark streuender Stärke */
    const paper = (o, t, sec, n, g, f = 3200) => {
      noise(sec)
        .bp(drift(24, f * 0.6, f * 1.5), 0.7)
        .mul((u) => sin(PI * min(1, u / sec)))
        .norm(0.35 * g)
        .to(o, t);
      cloud(
        n, t, t + sec, 1,
        (u) => puff(o, u, rl(f * 0.5, f * 2), 1.2, rr(0.0004, 0.0016), g * 1.6 * pow(z(), 2.2)),
      );
    };
    def("hover", 5, 32000, () => {
      const o = new Spur(0.05);
      puff(o, 0, 1400 * pm(0.1), 0.7, 0.0028, 0.8);
      hit(o, 0, "wood", 560 * pm(0.08), 0.007, 0.6);
      return done(o.lp(3200), 180, 0.015);
    });
    def("select", 5, 32000, () => {
      const o = new Spur(0.09),
        f = 1750 * pm(0.05);
      snap(o, 0, f, 0.01, 0.7);
      snap(o, rr(0.017, 0.022), f * 1.13, 0.013, 1);
      return done(o.lp(6500), 150);
    });
    // Holzmarke wird auf die Karte gesetzt, der Bleistift streift
    def("order", 5, 32000, () => {
      const o = new Spur(0.2);
      knock(o, 0, 300 * pm(0.06), 0.022, 1);
      hit(o, 0.001, "wood", 840 * pm(0.05), 0.012, 0.35);
      paper(o, 0.045, 0.09, 14, 0.25, 2600);
      return done(o.lp(6000), 90);
    });
    // Marke zurückziehen
    def("undo", 4, 32000, () => {
      const o = new Spur(0.17);
      noise(0.11)
        .bp(fall(2600 * pm(0.1), 1000, 0.04), 0.8)
        .env(0.022, 0.03)
        .norm(0.55)
        .to(o);
      knock(o, 0.078, 430 * pm(0.06), 0.014, 0.7);
      return done(o.lp(5000), 120);
    });
    // Zwei dumpfe Schläge, ein Relais flattert: geht nicht
    def("deny", 4, 16000, () => {
      const o = new Spur(0.28);
      for (const [t, g] of [
        [0, 1],
        [0.092 * pm(0.05), 0.85],
      ]) {
        knock(o, t, 152 * pm(0.04), 0.03, g);
        puff(o, t, 430, 0.8, 0.009, g * 0.7);
      }
      for (let i = 0; i < 3; i++) snap(o, 0.1 + i * 0.008, 950, 0.004, 0.16);
      return done(o.lp(1900), 70);
    });
    // Hebel rastet satt ein
    def("confirm", 4, 32000, () => {
      const o = new Spur(0.36);
      knock(o, 0, 185 * pm(0.05), 0.032, 1);
      snap(o, 0.03 * pm(0.1), 1350 * pm(0.05), 0.022, 0.6);
      hit(o, 0.03, "brass", 940 * pm(0.03), 0.05, 0.07, 0.02);
      return done(o.lp(6500), 80);
    });
    // Maschinentelegraf: Ratsche, Anschlag, zwei Glockenschläge
    def("end", 3, 22050, () => {
      const o = new Spur(1.15);
      [0, 0.04, 0.076, 0.108, 0.137].forEach((t) => snap(o, t * pm(0.04), 1450 * pm(0.05), 0.007, 0.4));
      knock(o, 0.172, 138, 0.045, 1);
      hit(o, 0.172, "plate", 300, 0.05, 0.25);
      bell(o, 0.2, 905 * pm(0.004), 0.42, 0.3);
      bell(o, 0.36, 905 * pm(0.004), 0.42, 0.2);
      return done(o.lp(5200), 80, 0.25);
    });
    // Schublade auf und zu
    def("open", 4, 32000, () => {
      const o = new Spur(0.24);
      snap(o, 0, 1250 * pm(0.06), 0.012, 0.7);
      noise(0.17)
        .bp(path(0, 480, 0.15, 1500), 0.9)
        .mul(path(0, 0, 0.06, 1, 0.12, 0.8, 0.165, 0))
        .norm(0.5)
        .to(o, 0.012);
      knock(o, 0.158, 265 * pm(0.05), 0.02, 0.5);
      return done(o.lp(5000), 100);
    });
    def("close", 4, 32000, () => {
      const o = new Spur(0.26);
      noise(0.13)
        .bp(path(0, 1500, 0.11, 460), 0.9)
        .mul(path(0, 0, 0.03, 0.8, 0.09, 1, 0.125, 0))
        .norm(0.5)
        .to(o);
      knock(o, 0.108, 148 * pm(0.05), 0.03, 1);
      snap(o, 0.12, 1150 * pm(0.06), 0.01, 0.4);
      return done(o.lp(4500), 70);
    });
    // Karteikarte
    def("tab", 5, 32000, () => {
      const o = new Spur(0.09);
      paper(o, 0, 0.05, 12, 0.8, 3000);
      puff(o, 0.024 * pm(0.2), 1500, 0.8, 0.003, 0.9);
      hit(o, 0.024, "wood", 520 * pm(0.08), 0.008, 0.4);
      return done(o.lp(7000), 150);
    });
    // Hemmung eines Chronometers
    def("tick", 5, 32000, () => {
      const o = new Spur(0.05);
      puff(o, 0, 3400 * pm(0.08), 0.9, 0.0011, 0.9);
      hit(o, 0, "wood", 930 * pm(0.05), 0.005, 0.7);
      hit(o, 0.0045, "brass", 1900 * pm(0.05), 0.004, 0.14);
      return done(o.lp(6500), 250, 0.015);
    });
    // Schreibmaschine: Typenhebel, Walze, Rückfall
    def("type", 7, 32000, () => {
      const o = new Spur(0.09);
      puff(o, 0, 1900 * pm(0.18), 0.7, 0.0028, 1);
      hit(o, 0, "plate", 820 * pm(0.12), 0.008, 0.22);
      hit(o, 0, "wood", 215 * pm(0.1), 0.013, 0.7);
      puff(o, rr(0.028, 0.042), 2600, 0.9, 0.0016, 0.2);
      return done(o.lp(6000), 110, 0.02);
    });
    // Seite umblättern: Finger greift das Blatt, es schwingt herüber und legt sich
    def("page", 4, 32000, () => {
      const o = new Spur(0.5),
        crisp = drift(150, -0.5, 1); // Papier knickt ruckweise, Rauschen allein klänge nach Wind
      cloud(26, 0, 0.1, 1, (t) => puff(o, t, rl(1500, 6000), 1.2, rr(0.0004, 0.0016), 1.5 * pow(z(), 2)));
      noise(0.26)
        .bp(path(0, 900, 0.13, 3000, 0.25, 1200), 0.6)
        .mul(path(0, 0, 0.11, 1, 0.17, 0.55, 0.25, 0))
        .mul((t) => pow(max(0.06, crisp(t)), 1.5))
        .norm(0.8)
        .to(o, 0.08);
      cloud(60, 0.09, 0.36, 1, (t) => puff(o, t, rl(1200, 5500), 1.1, rr(0.0004, 0.002), 1.3 * pow(z(), 2.6)));
      puff(o, 0.345 * pm(0.04), 480, 0.7, 0.012, 1);
      paper(o, 0.345, 0.07, 12, 0.35, 1800);
      return done(o.lp(7500), 120, 0.05);
    });
    // Stempel: schwerer Griff, Gummi auf Papier, löst sich wieder
    def("stamp", 4, 32000, () => {
      const o = new Spur(0.3);
      thump(o, 0, 135 * pm(0.05), 0.03, 0.03, 1, 1.6);
      knock(o, 0, 172 * pm(0.05), 0.036, 0.7);
      puff(o, 0, 720, 0.6, 0.017, 0.9);
      paper(o, 0.14 * pm(0.08), 0.05, 10, 0.2, 1900);
      return done(o.lp(4500), 45);
    });

    // ===== Waffen: Mündungsknall, Druckkörper, Mechanik. Den Nachhall legt die Klangtafel darunter. =====
    // Gewehrschuss: Überschallknall, Mündungsknall, trockener Körper, Bodenreflexionen
    def("rifle", 5, 44100, () => {
      const o = new Spur(0.32),
        k = pm(0.1);
      blast(o, 0, 0.00022, 0.8);
      blast(o, 0.0006, 0.0009 * k, 1);
      noise(0.12).lp(fall(12000, 1500, 0.02)).env(0.0003, 0.013).to(o, 0.0004, 1);
      noise(0.28)
        .bp(fall(1100 / k, 520, 0.05), 0.7)
        .env(0.0006, 0.045)
        .to(o, 0.001, 0.9);
      thump(o, 0.0004, 260 / k, 0.012, 0.026, 0.8, 1.5);
      const g = o.copy().lp(3200);
      g.to(o, rr(0.004, 0.007), 0.4);
      g.to(o, rr(0.016, 0.024), 0.18);
      g.to(o, rr(0.05, 0.07), 0.07);
      return done(o.drive(1.8), 60);
    });
    // Schweres Maschinengewehr: ein Schuss mit Verschlussklappern
    def("mg", 6, 44100, () => {
      const o = new Spur(0.26),
        k = pm(0.06),
        t = 0.0012;
      noise(0.22)
        .bp(fall(760 / k, 380, 0.04), 0.8)
        .env(0.0008, 0.036)
        .to(o, t, 1);
      thump(o, t, 205 / k, 0.014, 0.034, 1, 2);
      o.drive(1.8);
      crack(o, 0, 0.0013 * k, 0.8, 11000, 0.009);
      o.copy().lp(2400).to(o, rr(0.005, 0.008), 0.33);
      hit(o, rr(0.034, 0.042), "plate", 1250 * k, 0.01, 0.1);
      hit(o, rr(0.052, 0.06), "plate", 1650 * k, 0.008, 0.08);
      return done(o, 45);
    });
    // Patronenhülsen springen über Stein und Stahl
    def("brass", 4, 32000, () => {
      const o = new Spur(0.75);
      cloud(floor(rr(4, 7)), 0, 0.42, 1, (t) => {
        const f = rl(2300, 4300);
        bounce(t, rr(0.05, 0.1), 4, (u, g) => {
          hit(o, u, "tube", f, 0.024, g * rr(0.4, 1), 0.02);
          puff(o, u, f * 1.3, 0.8, 0.0012, g * 0.6);
        });
      });
      return done(o.lp(9000), 700);
    });
    // Offener Nachhall im Gelände, klein bis riesig: erst Einzelechos, dann dichtes Rollen
    const tail = (k, n, sec, s, f0, f1, roll, r) =>
      def(k, n, r, () => {
        const o = new Spur(sec),
          h = new Spur(0.2);
        blast(h, 0, 0.003 + s * 0.006, 1);
        noise(0.16)
          .lp(fall(f0 * 2, f1, 0.04))
          .env(0.0008, 0.024 + s * 0.02)
          .to(h, 0, 0.9);
        thump(h, 0, 120 - s * 40, 0.03, 0.03 + s * 0.03, 0.7);
        echoes(o, h, round(9 + sec * 9), 0.03, sec * 0.85, s, 1, f0 * 1.3, f1);
        noise(sec, 1)
          .lp(fall(f0, f1, s * 0.7))
          .env(0.04, s)
          .mul(drift(roll, 0.2, 1))
          .norm(0.55)
          .to(o, 0.015);
        return done(o, 28, sec * 0.25);
      });
    tail("tail-s", 4, 0.9, 0.2, 3000, 500, 14, 16000);
    tail("tail-m", 4, 1.9, 0.42, 2200, 300, 10, 16000);
    tail("tail-l", 4, 3, 0.75, 1600, 190, 7, 11025);
    tail("tail-xl", 4, 4.6, 1.2, 1100, 120, 5, 11025);

    /** Kanonenschuss. c = Kaliber (1 = mittlerer Panzer): größer heißt tiefer, länger, dunkler. */
    const cannon = (c, sec) => {
      const o = new Spur(sec),
        k = pm(0.05),
        q = sqrt(c),
        t = 0.0025 * c; // der Druck folgt dem Knall
      noise(0.5 * c)
        .lp(fall(8000 / c, 850 / c, 0.03 * c))
        .env(0.001, 0.042 * c)
        .to(o, t, 1.1);
      noise(0.8 * c, 1)
        .bp(fall((700 * k) / c, 260 / c, 0.07 * c), 0.9)
        .env(0.002, 0.085 * c)
        .norm(1.6)
        .to(o, t);
      thump(o, t, (128 * k) / pow(c, 0.8), 0.03 * c, 0.075 * c, 1.15, 2.2);
      rumble(o, t, 105 / q, 0.13 * c, 0.8);
      // Das Rohr klingt nach
      const f = (268 / pow(c, 0.7)) * k;
      [1, 1.012, 2.67, 4.9, 7.8].forEach((x, i) =>
        mode(o, 0.004, f * x * pm(0.02), (0.14 * c) / (1 + i * 0.4), 0.1 / (1 + i * 0.3)),
      );
      o.drive(1.8);
      crack(o, 0, 0.0021 * c * k, 0.95, 13000 / c, 0.011 * q);
      // Den Pulvergasen strömt Luft nach
      noise(0.5 * c)
        .bp(fall(900 / c, 240 / c, 0.15), 0.9)
        .env(0.09 * c, 0.09 * c)
        .to(o, 0.07 * c, 0.14);
      return done(o);
    };
    def("cannon-s", 3, 44100, () => cannon(0.6, 0.6));
    def("cannon-m", 3, 44100, () => cannon(1, 0.9));
    def("cannon-l", 3, 44100, () => cannon(1.7, 1.4));
    // Verschluss auf, die Hülse fällt in den Turmkorb
    def("breech", 3, 32000, () => {
      const o = new Spur(0.8);
      puff(o, 0, 900, 0.8, 0.012, 0.9);
      hit(o, 0, "plate", 310 * pm(0.08), 0.05, 0.5);
      hit(o, 0.055, "plate", 420 * pm(0.08), 0.06, 0.6);
      puff(o, 0.055, 1700, 0.8, 0.008, 0.8);
      const f = 880 * pm(0.1);
      bounce(rr(0.2, 0.26), 0.13, 4, (t, g) => {
        hit(o, t, "tube", f, 0.07, 0.5 * g, 0.01);
        puff(o, t, 2600, 1, 0.004, 0.4 * g);
      });
      return done(o, 120);
    });
    // Feldhaubitze: hohler, dunkler Schlag mit wenig Knall, das Rohr läuft zurück
    def("howitzer", 4, 32000, () => {
      const o = new Spur(1.2),
        k = pm(0.06);
      const t = 0.003,
        h = noise(0.9);
      noise(0.5).lp(fall(2600, 260, 0.05)).env(0.001, 0.06).to(o, t, 0.8);
      h.copy()
        .bp(92 * k, 3)
        .env(0.003, 0.13)
        .norm(0.9)
        .to(o, t);
      h.copy()
        .bp(248 * k, 4)
        .env(0.002, 0.1)
        .norm(1.2)
        .to(o, t);
      h.bp(415 * k, 5)
        .env(0.002, 0.06)
        .norm(0.7)
        .to(o, t);
      thump(o, t, 88 * k, 0.045, 0.12, 1.1, 2);
      rumble(o, 0.01, 75, 0.24, 0.8);
      o.drive(1.7);
      crack(o, 0, 0.004 * k, 1.25, 4600, 0.012);
      noise(0.5).hp(1800).env(0.05, 0.09).to(o, 0.2, 0.02);
      hit(o, rr(0.42, 0.5), "plate", 230 * k, 0.07, 0.05);
      return done(o);
    });
    // Eine Granate verlässt das Rohr und zieht davon
    def("shell", 3, 16000, () => {
      const o = new Spur(1.5);
      noise(1.5)
        .bp(fall(1500 * pm(0.1), 420, 0.45), 2.2)
        .env(0.12, 0.38)
        .mul(drift(18, 0.5, 1))
        .to(o);
      noise(1.5, 1).bp(fall(700, 220, 0.4), 1).env(0.08, 0.3).to(o, 0, 0.8);
      return done(o, 120, 0.3);
    });
    // Schiffsgeschütz: ein Rohr einer Salve
    def("naval", 4, 32000, () => {
      const o = new Spur(2.4),
        k = pm(0.06);
      const t = 0.004;
      noise(2.3, 1)
        .lp(fall(2800, 170, 0.28))
        .env(0.003, 0.3)
        .mul(drift(18, 0.35, 1))
        .norm(1.4)
        .to(o, t);
      // Feuerstoß vor der Mündung: die Mitten, die auch kleine Lautsprecher zeigen
      noise(1.6, 1)
        .bp(fall(820 * k, 230, 0.22), 0.7)
        .env(0.004, 0.2)
        .mul(drift(26, 0.4, 1))
        .norm(1.5)
        .to(o, t);
      thump(o, t, 72 * k, 0.07, 0.2, 1.2, 3);
      thump(o, rr(0.05, 0.07), 58 * k, 0.09, 0.2, 0.7, 2.4);
      rumble(o, 0.02, 84, 0.5, 1.1, 0.02);
      [83, 129, 187, 263].forEach((f, i) => mode(o, 0.01, f * k * pm(0.03), 0.35 / (1 + i * 0.4), 0.07));
      o.drive(1.8);
      crack(o, 0, 0.006 * k, 1.3, 7000, 0.028); // muss auch aus der Salve herausstechen
      return done(o, 28, 0.3);
    });
    // Die Druckwelle peitscht das Wasser glatt, der Rumpf schwingt nach
    def("deck", 3, 16000, () => {
      const o = new Spur(2.2);
      noise(1.6).bp(fall(2600, 900, 0.5), 0.6).env(0.16, 0.36).to(o, 0.1, 0.5);
      cloud(700, 0.1, 1.6, 1.6, (t) => bubble(o, t, rl(500, 3200), rr(0.01, 0.07)));
      [97, 151, 229, 341].forEach((f) => mode(o, rr(0, 0.05), f * pm(0.04), rr(0.3, 0.6), 0.1));
      return done(o, 60, 0.4);
    });
    // Schulterwaffe: Rückstrahl, Rohrklang, dann zündet die Rakete und zischt ab
    def("launcher", 3, 32000, () => {
      const o = new Spur(1.1),
        k = pm(0.07);
      noise(0.3).lp(fall(5000, 700, 0.03)).env(0.001, 0.035).to(o, 0.002, 0.8);
      noise(0.4)
        .bp(265 * k, 4)
        .env(0.001, 0.05)
        .norm(1.1)
        .to(o, 0.002);
      thump(o, 0.002, 165 * k, 0.02, 0.05, 0.9, 1.8);
      o.drive(1.6);
      crack(o, 0, 0.002 * k, 0.9, 10000, 0.012);
      noise(1)
        .bp(fall(3100 * k, 700, 0.24), 0.8)
        .env(0.03, 0.18)
        .mul(drift(60, 0.3, 1))
        .norm(0.75)
        .to(o, 0.03);
      noise(0.9, 1).bp(fall(620, 200, 0.2), 1).env(0.03, 0.2).norm(0.6).to(o, 0.03);
      return done(o, 40, 0.15);
    });
    // Flak: ein Schuss 40 mm
    def("flak", 5, 44100, () => {
      const o = new Spur(0.34),
        k = pm(0.05),
        t = 0.0016;
      noise(0.3)
        .bp(340 * k, 1.6)
        .env(0.0008, 0.045)
        .norm(1.1)
        .to(o, t);
      thump(o, t, 175 * k, 0.018, 0.042, 1.1, 2.2);
      mode(o, 0.002, 690 * k, 0.04, 0.14);
      o.drive(1.8);
      crack(o, 0, 0.0018 * k, 0.9, 10500, 0.011);
      hit(o, rr(0.066, 0.075), "plate", 640 * k, 0.025, 0.12);
      return done(o, 35);
    });
    // Sprengpunkt weit oben
    def("airburst", 4, 22050, () => {
      const o = new Spur(0.7);
      blast(o, 0, 0.004, 0.8);
      noise(0.5).lp(fall(2600, 260, 0.05)).env(0.001, 0.06).to(o, 0, 0.9);
      thump(o, 0, 130 * pm(0.1), 0.025, 0.05, 0.8, 1.4);
      echoes(o, o.copy(), 8, 0.06, 0.5, 0.18, 0.4, 1400, 300);
      return done(o, 40, 0.15);
    });
    /** Knattern: n steile Druckstöße zwischen a und b, stark streuend und abklingend */
    const crackle = (o, a, b, n, k, T, g) =>
      cloud(n, a, b, k, (t) => blast(o, t, T * rr(0.6, 1.5), g * pow(z(), 3) * exp((-3 * (t - a)) / (b - a))));
    // Flugabwehrrakete: Zündschlag, Fauchen, zieht steil davon
    def("sam", 3, 32000, () => {
      const o = new Spur(2.1),
        k = pm(0.06);
      blast(o, 0, 0.0026, 1);
      noise(0.2).lp(fall(9000, 1500, 0.03)).env(0.0004, 0.025).to(o, 0, 0.9);
      thump(o, 0, 120 * k, 0.03, 0.07, 0.9);
      const w = noise(2);
      w.copy()
        .lp(fall(9500, 700, 0.55))
        .hp(300)
        .env(0.07, 0.4, 0.14)
        .mul(drift(70, 0.35, 1))
        .norm(0.9)
        .to(o, 0.03);
      w.bp(fall(520 * k, 190, 0.5), 1.4)
        .env(0.05, 0.45, 0.1)
        .norm(0.8)
        .to(o, 0.02);
      crackle(o, 0.05, 1.2, 260, 1.7, 0.0007, 0.8);
      rumble(o, 0.02, 120, 0.4, 0.6, 0.05);
      return done(o.drive(1.5), 35, 0.4);
    });
    // Artillerierakete: Zündung, Zischen und das Heulen der Leitwerke
    def("rocket", 5, 32000, () => {
      const o = new Spur(0.95),
        k = pm(0.12);
      blast(o, 0, 0.0016, 0.8);
      noise(0.1).lp(7000).env(0.0004, 0.012).to(o, 0, 0.8);
      noise(0.9)
        .bp(path(0, 1100, 0.07, 2700 * k, 0.5, 900), 0.8)
        .env(0.03, 0.17, 0.05)
        .mul(drift(55, 0.3, 1))
        .norm(0.85)
        .to(o, 0.008);
      const h = tone(0.9, path(0, 330 * k, 0.12, 640 * k, 0.6, 400 * k), 1);
      h.mul(drift(90, 0.5, 1)).bp(900, 0.8).lp(3200).env(0.05, 0.16, 0.06).norm(0.5).to(o, 0.01);
      noise(0.8, 1).bp(300, 0.9).env(0.02, 0.17, 0.03).norm(0.6).to(o);
      return done(o.drive(1.5), 60, 0.2);
    });
    // Torpedo: Pressluft, Schwall, dann singen die Schrauben unter Wasser davon
    def("torpedo", 3, 16000, () => {
      const o = new Spur(2.3),
        k = pm(0.05);
      noise(0.5).bp(fall(1500, 420, 0.06), 0.8).env(0.006, 0.075).norm(1).to(o);
      noise(0.6)
        .bp(138 * k, 3)
        .env(0.004, 0.09)
        .norm(1)
        .to(o);
      thump(o, 0, 105 * k, 0.04, 0.08, 0.9);
      cloud(90, 0.06, 0.9, 1.8, (t) => bubble(o, t, rl(170, 1100), rr(0.05, 0.28)));
      noise(0.9).bp(900, 0.6).env(0.05, 0.16).to(o, 0.08, 0.25);
      const w = tone(1.9, fall(196 * k, 168 * k, 0.8), 1).to(new Spur(1.9));
      w.mul((t) => 0.6 + 0.4 * sin(TAU * 23 * t))
        .bp(fall(980, 520, 0.6), 1.6)
        .lp(1500)
        .env(0.25, 0.55)
        .norm(0.24)
        .to(o, 0.35);
      return done(o.lp(3800), 40, 0.5);
    });
    // Wasserbombenwerfer: dumpfer Abschuss
    def("mortar", 3, 22050, () => {
      const o = new Spur(0.5),
        k = pm(0.06);
      blast(o, 0, 0.004, 0.7);
      noise(0.3)
        .bp(176 * k, 3.5)
        .env(0.0015, 0.055)
        .norm(1)
        .to(o);
      noise(0.2).lp(fall(4500, 500, 0.02)).env(0.0008, 0.022).to(o, 0, 0.7);
      thump(o, 0, 125 * k, 0.03, 0.055, 1);
      return done(o.drive(1.5), 40);
    });
    // Explosion unter Wasser: harter Schlag gegen den Rumpf, dann brodelt die Gasblase hoch
    def("deep", 3, 11025, () => {
      const o = new Spur(2.1),
        k = pm(0.07);
      noise(0.05).bp(1500, 0.7).env(0.0005, 0.005).to(o, 0, 0.6);
      thump(o, 0, 92 * k, 0.06, 0.16, 1.2, 2.4);
      rumble(o, 0.01, 110, 0.32, 1);
      thump(o, 0.24 * k, 60, 0.08, 0.14, 0.5, 2);
      cloud(170, 0.1, 1.6, 1.4, (t) => bubble(o, t, rl(70, 620), rr(0.05, 0.22) * exp(-t / 0.8)));
      return done(o.drive(1.5).lp(2200), 24, 0.5);
    });
    // Bombe fällt: fallendes Pfeifen, Luft reißt an den Leitblechen
    def("whistle", 4, 22050, () => {
      const o = new Spur(1.15),
        k = pm(0.07),
        f = path(0, 1750 * k, 1.1, 760 * k),
        g = path(0, 0, 0.12, 0.25, 0.95, 1, 1.1, 0.8, 1.15, 0),
        w = drift(30, -14, 14);
      tone(1.15, (t) => f(t) + w(t)).mul(g).to(o, 0, 0.6);
      tone(1.15, (t) => 2.01 * f(t) + w(t)).mul(g).to(o, 0, 0.1);
      noise(1.15).bp(f, 7).mul(g).to(o, 0, 1);
      noise(1.15).bp((t) => f(t) * 0.55, 1).mul(g).to(o, 0, 0.35);
      return done(o, 200, 0.04);
    });
    // Bordkanone: 68 Schuss je Sekunde verschmelzen zu einem reißenden Brummen
    def("jetgun", 3, 44100, () => {
      const o = new Spur(0.85),
        hz = 68 * pm(0.03),
        n = round(0.52 * hz);
      for (let i = 0; i < n; i++) {
        const t = (i + rr(-0.05, 0.05)) / hz,
          g = min(1, 0.55 + i * 0.12) * rr(0.8, 1);
        blast(o, t, 0.0011, g);
        noise(0.03).lp(fall(9000, 1800, 0.004)).env(0.0003, 0.005).to(o, t, g * 0.9);
        thump(o, t, 230, 0.008, 0.011, g * 0.7, 1.4);
      }
      const b = o.copy();
      b.copy().bp(255, 2).to(o, 0, 0.7);
      b.bp(620, 2).to(o, 0, 0.4);
      o.copy().lp(1800).to(o, 0.011, 0.35);
      noise(0.4, 1).lp(1500).env(0.003, 0.07).to(o, n / hz, 0.4);
      return done(o.drive(2), 55, 0.12);
    });
    /** Stimme eines großen Tiers. f = Tonhöhe, F = zwei Formantverläufe, sec = Dauer, a = Lautstärkeverlauf */
    const beast = (sec, f, F1, F2, a) => {
      const w = drift(38, 0.86, 1.14),
        v = new Spur(sec);
      for (const [x, g] of [
        [1, 1],
        [1.49, 0.55],
        [0.5, 0.8],
      ])
        tone(sec, (t) => f(t) * x * w(t * (1 + x)), 1).to(v, 0, g);
      // Kehle flattert, Luft rauscht mit
      noise(sec, 1).to(v, 0, 1.5);
      v.mul(drift(31, 0.12, 1));
      const o = new Spur(sec);
      v.copy().bp(F1, 2.4).to(o, 0, 1);
      v.copy().bp(F2, 3.2).to(o, 0, 0.6);
      v.copy().bp((t) => F2(t) * 2.1, 4).to(o, 0, 0.22);
      v.lp(150).to(o, 0, 0.7);
      return o.mul(a).norm(1).drive(2.6);
    };
    // Angriff des Leviathans: Aufbrüllen, Kiefer schlagen zu, Wasser
    def("beast", 3, 22050, () => {
      const o = new Spur(1.5),
        k = pm(0.08);
      beast(
        0.95,
        path(0, 62 * k, 0.22, 118 * k, 0.9, 52),
        path(0, 300, 0.25, 760 * k, 0.9, 280),
        path(0, 800, 0.25, 1650 * k, 0.9, 700),
        path(0, 0, 0.05, 0.6, 0.25, 1, 0.55, 0.9, 0.95, 0),
      ).to(o, 0, 0.9);
      const t = 0.5 * pm(0.05);
      thump(o, t, 98, 0.05, 0.1, 1.1, 2.4);
      noise(0.3).lp(fall(6000, 500, 0.02)).env(0.0006, 0.03).to(o, t, 0.8);
      hit(o, t, "wood", 210 * k, 0.04, 0.5);
      hit(o, t + 0.035, "wood", 330 * k, 0.03, 0.4);
      noise(0.9).bp(fall(2400, 900, 0.3), 0.6).env(0.05, 0.2).to(o, t + 0.05, 0.35);
      cloud(220, t + 0.05, 1.4, 1.5, (u) => bubble(o, u, rl(350, 2600), rr(0.02, 0.1)));
      return done(o.drive(1.4), 30, 0.2);
    });

    // ===== Einschläge und Zerstörung =====
    /** Explosion der Größe c: Druckstoß, Feuerball, zweiter Schub, Grollen */
    const boom = (c, sec) => {
      const o = new Spur(sec),
        k = pm(0.07),
        q = sqrt(c),
        t0 = 0.0025 * c;
      noise(sec, 1)
        .lp(fall(5200 / q, 280 / q, 0.085 * c))
        .env(0.004 * c, 0.15 * c)
        .mul(drift(26 / q, 0.3, 1))
        .norm(1.7)
        .to(o, t0);
      thump(o, t0, (104 * k) / pow(c, 0.7), 0.04 * c, 0.1 * c, 1.2, 2.4);
      // Der Feuerball zündet nach
      const t = 0.045 * c * pm(0.2);
      noise(sec - t, 1)
        .bp(fall(820 / q, 190 / q, 0.12 * c), 0.7)
        .env(0.02 * c, 0.13 * c)
        .norm(1.3)
        .to(o, t);
      thump(o, t, (78 * k) / pow(c, 0.7), 0.05 * c, 0.09 * c, 0.6, 2);
      rumble(o, 0.01, 88 / q, 0.24 * c, 0.95, 0.012);
      o.drive(1.9);
      crack(o, 0, 0.0026 * c, 0.9, 9500 / q, 0.012 * c);
      // Splitter und Prasseln
      crackle(o, 0.03, sec * 0.6, round(50 * c), 1.6, 0.0007, 0.45);
      return done(o, 28, sec * 0.2);
    };
    def("boom-s", 4, 44100, () => boom(0.62, 0.75));
    def("boom-m", 4, 32000, () => boom(1.15, 1.4));
    def("boom-l", 3, 32000, () => boom(2, 2.6));
    // Trümmer regnen herunter: Steine, Erde, Blech, jedes Stück springt noch ein paar Mal
    def("debris", 4, 32000, () => {
      const o = new Spur(1.7);
      cloud(34, 0, 1.15, 1.5, (t) => {
        const m = z(),
          f = m < 0.6 ? rl(260, 1500) : rl(500, 2400),
          a = pow(z(), 1.6) + 0.06;
        bounce(t, rr(0.04, 0.13), floor(rr(1, 5)), (u, g) => {
          if (m < 0.6) hit(o, u, "stone", f, 0.007, g * a * 0.7, 0.1);
          else if (m < 0.82) hit(o, u, "plate", f, 0.03, g * a * 0.35, 0.06);
          puff(o, u, m < 0.6 ? f * 1.6 : 1800, 0.8, rr(0.002, 0.006), g * a);
        });
      });
      cloud(150, 0, 1.4, 1.3, (t) => puff(o, t, rl(700, 5000), 1, rr(0.0008, 0.003), 0.3 * pow(z(), 2.5)));
      return done(o, 110, 0.2);
    });
    // Erde spritzt hoch und fällt zurück
    def("dirt", 4, 32000, () => {
      const o = new Spur(0.75);
      thump(o, 0, 135 * pm(0.1), 0.018, 0.028, 0.9, 1.5);
      noise(0.2).lp(fall(3600, 420, 0.02)).env(0.0005, 0.024).to(o, 0, 1);
      cloud(110, 0.03, 0.6, 1.5, (t) => puff(o, t, rl(320, 2400), 0.9, rr(0.002, 0.008), 0.4 * pow(z(), 2)));
      return done(o, 50, 0.1);
    });
    // Treffer auf Panzerstahl, in jeder zweiten Fassung jault der Abpraller davon
    def("clang", 4, 32000, (v) => {
      const o = new Spur(0.95),
        f = [395, 520, 452, 610][v] * pm(0.03);
      puff(o, 0, 2600, 0.6, 0.0035, 1.6);
      puff(o, 0, 700, 0.7, 0.012, 0.9);
      hit(o, 0, "plate", f, 0.16, 0.42, 0.05);
      hit(o, 0.0015, "plate", f * 2.17, 0.08, 0.26, 0.06);
      thump(o, 0, 150, 0.015, 0.03, 0.5);
      if (v & 1) {
        const p = fall(3100 * pm(0.1), 1250, 0.16);
        noise(0.6).bp(p, 26).mul(drift(34, 0.3, 1)).env(0.02, 0.11).norm(0.3).to(o, 0.012);
      }
      return done(o, 90, 0.15);
    });
    /** Wassersäule: Schlag, Hohlraum, aufsteigende Gischt, dann regnet es herunter. c = Größe */
    const splash = (c, sec) => {
      const o = new Spur(sec),
        q = sqrt(c);
      puff(o, 0, 1300 / q, 0.6, 0.016 * c, 1.1);
      thump(o, 0, 118 / c, 0.03 * c, 0.05 * c, 0.9, 1.6);
      bubble(o, 0.03 * c, 230 / c, 0.5, 0.5);
      noise(sec)
        .bp(path(0, 900 / q, 0.12 * c, 3200 / q, 0.6 * c, 2100 / q, sec, 1500), 0.5)
        .mul(path(0, 0, 0.09 * c, 1, 0.3 * c, 0.6, 0.75 * c, 0.2, sec, 0))
        .mul(drift(26, 0.45, 1))
        .norm(0.75)
        .to(o, 0.012);
      noise(sec, 1).lp(420 / q).env(0.05 * c, 0.16 * c).norm(0.6).to(o, 0.02);
      // Gischt fällt zurück: Tropfen und Blasen, erst dicht, dann einzeln
      cloud(round(900 * c), 0.08 * c, sec - 0.12, 1.5, (t) => {
        const a = pow(z(), 1.8) * exp(-t / (0.5 * c));
        bubble(o, t, rl(420, 5200), 0.3 * a);
        if (z() < 0.3) puff(o, t, rl(1800, 7000), 1, 0.0012, 0.5 * a);
      });
      cloud(9, 0.1 * c, 0.9 * c, 1, (t) => bubble(o, t, rl(130, 420) / q, rr(0.1, 0.3), 0.3));
      return done(o, 40, sec * 0.2);
    };
    def("splash-s", 4, 32000, () => splash(0.7, 1.05));
    def("splash-l", 3, 32000, () => splash(1.7, 2.6));
    // Ein Haus fällt: Balken brechen, Mauern rutschen, Staub setzt sich
    def("collapse", 3, 22050, () => {
      const o = new Spur(2.9);
      thump(o, 0, 88, 0.05, 0.1, 0.9, 2);
      noise(2.8, 2)
        .lp(170)
        .mul(path(0, 0.5, 0.25, 1, 1.1, 0.8, 2, 0.15, 2.8, 0))
        .mul(drift(9, 0.3, 1))
        .norm(0.9)
        .to(o);
      for (const t of [0, rr(0.12, 0.25), rr(0.35, 0.6), rr(0.8, 1.1)]) {
        const f = rl(170, 330);
        puff(o, t, 1500, 0.6, 0.008, 1);
        hit(o, t, "wood", f, 0.045, 0.7, 0.08);
        creak(0.22, fall(150, 40, 0.08), [f * 2.3, 1, f * 4.1, 0.6], 7).env(0.004, 0.06).to(o, t, 0.4);
      }
      cloud(230, 0.05, 2.3, 1.25, (t) => {
        const f = rl(160, 1300),
          a = pow(z(), 1.7) * path(0, 0.6, 0.6, 1, 2.4, 0.25)(t);
        hit(o, t, "stone", f, rr(0.008, 0.02), a * 0.55, 0.1);
        puff(o, t, f * 1.7, 0.7, rr(0.003, 0.012), a * 0.9);
      });
      noise(2.8).bp(2300, 0.5).mul(path(0, 0.1, 0.8, 1, 1.6, 0.6, 2.8, 0)).to(o, 0, 0.13);
      return done(o.drive(1.5), 28, 0.5);
    });
    // Flugzeug schlägt auf: Blech faltet sich, schrammt, kommt zur Ruhe
    def("crash", 3, 32000, () => {
      const o = new Spur(1.9);
      blast(o, 0, 0.005, 0.8);
      thump(o, 0, 96, 0.04, 0.09, 1, 2.2);
      noise(0.5).lp(fall(7000, 600, 0.05)).env(0.0008, 0.06).to(o, 0, 0.9);
      cloud(46, 0, 0.75, 1.5, (t) => {
        const a = pow(z(), 1.2) * exp(-t / 0.5);
        hit(o, t, "plate", rl(170, 1150), rr(0.02, 0.09), a * 0.42, 0.1);
        puff(o, t, rl(700, 3600), 0.8, rr(0.004, 0.016), a);
      });
      // Schrammen: ruckt über den Boden und wird langsamer
      creak(1.6, fall(150, 14, 0.5), [410, 1, 930, 0.8, 1730, 0.6, 2800, 0.3], 9)
        .env(0.12, 0.4)
        .norm(0.42)
        .to(o, 0.14);
      noise(1.6)
        .bp((t) => (900 + 1900 * exp(-t / 0.5)) * (1 + 0.25 * sin(t * 31 + 3 * sin(t * 9))), 1.4)
        .env(0.12, 0.3)
        .mul(drift(17, 0.25, 1))
        .norm(0.32)
        .to(o, 0.12);
      cloud(14, 0.7, 1.7, 1.3, (t) => hit(o, t, "tube", rl(900, 3800), 0.025, 0.12 * z()));
      return done(o.drive(1.7), 30, 0.3);
    });
    // Schiff läuft voll: Rumpf stöhnt, Dampf zischt, Luftblasen brechen hoch
    def("sink", 3, 16000, () => {
      const o = new Spur(3.3),
        k = pm(0.08);
      creak(1.5, path(0, 26, 0.6, 52, 1.5, 19), [168 * k, 1, 316 * k, 0.8, 547 * k, 0.5, 910 * k, 0.25], 13)
        .mul(path(0, 0, 0.2, 1, 0.9, 0.7, 1.5, 0))
        .norm(0.75)
        .to(o, 0.05);
      noise(3.2)
        .bp(path(0, 700, 1.2, 1600, 3.2, 500), 0.6)
        .mul(path(0, 0, 0.4, 0.6, 1.4, 1, 2.4, 0.5, 3.2, 0))
        .mul(drift(13, 0.45, 1))
        .norm(0.42)
        .to(o);
      noise(3.2, 2).lp(130).mul(path(0, 0, 0.5, 1, 1.8, 0.8, 3.2, 0)).norm(0.55).to(o);
      cloud(300, 0.3, 3, 0.9, (t) => {
        const f = rl(75, 1500);
        bubble(o, t, f, 0.34 * pow(120 / (f + 60), 0.45) * z(), 0.3);
      });
      // Letzter Schluck
      cloud(14, 2.2, 2.8, 1, (t) => bubble(o, t, rl(65, 190), rr(0.15, 0.4), 0.6));
      return done(o, 35, 0.4);
    });
    // Großes Schiff stirbt: Explosion im Bauch, langes Stahlstöhnen, das Meer schließt sich
    def("groan", 3, 16000, () => {
      const o = new Spur(5.2),
        k = pm(0.07);
      thump(o, 0, 74, 0.07, 0.2, 1, 2.6);
      rumble(o, 0, 95, 0.6, 1, 0.01);
      noise(1).lp(fall(1500, 180, 0.12)).env(0.003, 0.14).to(o, 0, 0.7);
      [
        [0.5, 2.1, path(0, 17, 0.9, 43, 2.1, 12), 104],
        [1.9, 1.8, path(0, 31, 0.7, 22, 1.8, 48), 146],
        [3.1, 1.6, path(0, 50, 1.6, 14), 88],
      ].forEach(([t, s, f, b]) =>
        creak(s, f, [b * k, 1, b * 1.83 * k, 0.9, b * 3.1 * k, 0.6, b * 5.3 * k, 0.35, b * 8.7 * k, 0.14], 15)
          .mul(path(0, 0, 0.25, 1, s * 0.6, 0.8, s, 0))
          .norm(0.85)
          .to(o, t),
      );
      cloud(5, 0.4, 3.4, 1, (t) => hit(o, t, "plate", rl(70, 160), 0.35, 0.3, 0.06));
      return done(o.drive(1.3), 28, 0.4);
    });
    // Wasser bricht herein, Luft entweicht in immer größeren Blasen
    def("bigsink", 3, 11025, () => {
      const o = new Spur(6.2);
      noise(6, 1)
        .lp(path(0, 300, 2.5, 1800, 4.2, 900, 6, 220))
        .mul(path(0, 0, 1, 0.4, 3.2, 1, 4.6, 0.6, 6, 0))
        .mul(drift(9, 0.5, 1))
        .norm(0.7)
        .to(o);
      cloud(420, 0.8, 5.7, 0.8, (t) => {
        const f = rl(55, 1100);
        bubble(o, t, f, 0.4 * pow(110 / (f + 50), 0.4) * z(), 0.35);
      });
      cloud(20, 4.4, 5.4, 1, (t) => bubble(o, t, rl(48, 130), rr(0.2, 0.5), 0.7));
      return done(o.drive(1.3), 28, 0.8);
    });

    // ===== Bewegung: nahtlose Schleifen. Motor und Fahrwerk sind getrennt und verschieden lang. =====
    /** Kolbenmotor: turns Umläufe zu cyl Zündungen mit hz Zündungen je Sekunde. Ungleiche Zylinder ergeben das
     *  Grummeln unterhalb der Zündfrequenz. A = Auspufftöne [Hz, Güte, Stärke, …], T = Länge eines Druckstoßes */
    const motor = (turns, hz, cyl, T, A, air, clat) => {
      const n = turns * cyl,
        L = n / hz,
        e = new Spur(L, true),
        o = new Spur(L, true),
        amp = Array.from({ length: cyl }, () => rr(0.5, 1)),
        off = Array.from({ length: cyl }, () => rr(-0.07, 0.07)),
        nz = new Spur(L, true);
      for (let i = 0; i < n; i++) {
        const c = i % cyl,
          t = (i + 0.5 + off[c] + rr(-0.025, 0.025)) / hz,
          g = amp[c] * rr(0.8, 1.1);
        blast(e, t, T, g);
        noise(T * 5).env(T * 0.4, T * 1.4).to(nz, t, g);
      }
      for (let i = 0; i < A.length; i += 3) {
        e.copy()
          .loop((x) => x.bp(A[i], A[i + 1]))
          .norm(A[i + 2])
          .to(o);
      }
      nz.copy()
        .loop((x) => x.bp(air, 0.6))
        .norm(0.35)
        .to(o);
      nz.loop((x) => x.hp(1700).lp(4200)).norm(clat).to(o);
      return o;
    };
    /** Rauschfläche als Schleife der Länge L, Filter f. Der Überhang blendet in den Anfang über, sonst spränge
     *  gefärbtes Rauschen an der Naht. */
    const bed = (L, c, f) => {
      const x = noise(L + 0.2, c).d,
        n = round(L * R),
        m = x.length - n,
        o = new Spur(x.slice(0, n), true);
      for (let i = 0; i < m; i++) o.d[i] = x[i] * sin((PI / 2) * (i / m)) + x[n + i] * cos((PI / 2) * (i / m));
      return o.loop(f);
    };
    /** Pfeifen einer Turbine: schmales Rauschen um f, kein reiner Ton */
    const whine = (o, L, f, q, g) =>
      bed(L, 0, (x) => x.bp(f, q))
        .norm(g)
        .to(o);
    const seam = (o, hp = 30) => {
      o.loop((x) => x.hp(hp));
      return o.norm(1);
    };
    // Panzerdiesel, zwölf Zylinder
    def("diesel", 2, 16000, (v) =>
      seam(motor(
        24, 122 + v * 7, 12, 0.0028, [74, 1.6, 1, 148, 2, 0.6, 262, 2, 0.35, 520, 1.5, 0.14], 900, 0.05,
      ).drive(1.6)),
    );
    // Schwerer Motor: tiefer, langsamer, ungleichmäßiger
    def("diesel-l", 2, 16000, (v) =>
      seam(motor(
        17, 84 + v * 5, 12, 0.004, [52, 1.6, 1, 97, 2, 0.7, 178, 2, 0.4, 390, 1.4, 0.16], 620, 0.04,
      ).drive(1.9)),
    );
    // Lastwagen, sechs Zylinder
    def("truck", 2, 16000, (v) =>
      seam(motor(34, 92 + v * 6, 6, 0.0024, [98, 1.5, 1, 214, 2, 0.7, 430, 1.6, 0.35], 1300, 0.07).drive(1.4)),
    );
    // Bootsdiesel
    def("marine", 2, 16000, (v) =>
      seam(motor(
        23, 66 + v * 4, 6, 0.0034, [66, 1.4, 1, 131, 2, 0.8, 245, 2, 0.45, 480, 1.3, 0.15], 800, 0.03,
      ).drive(1.6)),
    );
    // Flugmotor mit Luftschraube
    def("radial", 2, 16000, (v) => {
      const o = motor(
        32, 104 + v * 3, 9, 0.0019, [104, 1.6, 1, 208, 2.2, 0.9, 415, 2, 0.6, 830, 1.4, 0.3], 1500, 0.05,
      ),
        L = o.d.length / R;
      bed(L, 1, (x) => x.bp(700, 0.5)).norm(0.35).to(o);
      return seam(o.drive(1.7));
    });
    // Gleisketten: Glieder schlagen auf Rollen, dazwischen quietscht trockener Stahl
    def("tread", 3, 22050, () => {
      const L = 3.05,
        o = new Spur(L, true),
        n = 58,
        f = 780 * pm(0.06),
        sw = drift(1.6, 0.35, 1, L);
      for (let i = 0; i < n; i++) {
        const t = ((i + rr(-0.12, 0.12)) * L) / n + 0.03,
          g = sw(t) * rr(0.45, 1);
        hit(o, t, "plate", f * pm(0.09), 0.017, g * 0.5, 0.08);
        puff(o, t, 1700 * pm(0.2), 0.7, 0.005, g * 0.9);
        thump(o, t, 105, 0.012, 0.016, g * 0.4, 1.3);
      }
      cloud(260, 0, L, 1, (t) => puff(o, t, rl(420, 2600), 0.9, rr(0.002, 0.006), 0.3 * pow(z(), 1.6)));
      cloud(3, 0, L, 1, (t) => {
        const s = rr(0.12, 0.3),
          p = rl(950, 1700);
        creak(s, drift(14, 170, 330), [p, 1, p * 1.52, 0.6, p * 2.3, 0.3], 16)
          .mul((u) => sin(PI * min(1, u / s)))
          .norm(rr(0.2, 0.45))
          .to(o, t);
      });
      return seam(o, 60);
    });
    // Reifen auf Schotter
    def("gravel", 2, 16000, (v) => {
      const L = 2.7 + v * 0.5,
        o = bed(L, 1, (x) => x.bp(drift(5, 420, 760, L), 0.7)).norm(0.7);
      cloud(420, 0, L, 1, (t) => puff(o, t, rl(700, 4200), 1, rr(0.001, 0.004), 0.55 * pow(z(), 1.9)));
      cloud(7, 0, L, 1, (t) => {
        thump(o, t, 92, 0.02, 0.03, 0.5, 1.4);
        hit(o, t + 0.02, "plate", rl(420, 900), 0.02, 0.1);
      });
      return seam(o, 45);
    });
    // Ein Trupp im Laufschritt: Absatz, Kies, Gerät am Koppel
    def("boots", 3, 22050, (v) => {
      const L = 2.35 + v * 0.27,
        o = new Spur(L, true);
      for (let m = 0; m < 4; m++) {
        const n = 6 + (m % 2),
          p = z(),
          w = rr(0.6, 1),
          f = rr(105, 150);
        for (let i = 0; i < n; i++) {
          const t = ((i + p + rr(-0.06, 0.06)) * L) / n + 0.02,
            g = w * rr(0.7, 1) * (i & 1 ? 0.86 : 1);
          thump(o, t, f, 0.012, 0.018, g * 0.75, 1.4);
          puff(o, t, 420 * pm(0.15), 0.7, 0.012, g * 0.8);
          cloud(
            12, t, t + 0.075, 1.2,
            (u) => puff(o, u, rl(1300, 5200), 0.9, rr(0.0008, 0.0025), g * 0.55 * pow(z(), 1.5)),
          );
          if (z() < 0.35) hit(o, t + rr(0.02, 0.06), "brass", rl(1500, 2900), 0.01, g * 0.05);
        }
      }
      return seam(o, 60);
    });
    // Luftkissen: Gebläse und flatternde Schürze
    def("fan", 2, 16000, (v) => {
      const L = 2.4 + v * 0.6,
        o = bed(L, 1, (x) => x.bp(520, 0.45)).norm(0.8),
        n = round(L * 27);
      for (const [h, g] of [
        [1, 0.32],
        [2, 0.24],
        [3, 0.13],
        [5, 0.06],
      ])
        whine(o, L, 171 * h, 40, g);
      whine(o, L, 1830, 35, 0.07);
      const s = bed(L, 1, (x) => x.bp(230, 0.8)).mul((t) => 0.3 + 0.7 * abs(sin((PI * n * t) / L)));
      s.norm(0.8).to(o);
      return seam(o.drive(1.3), 40);
    });
    // Gischt unter Schürze oder Bug
    def("spray", 2, 16000, (v) => {
      const L = 2.9 + v * 0.6,
        o = bed(L, 0, (x) => x.bp(drift(4, 1700, 3000, L), 0.5)).mul(drift(6, 0.35, 1, L)).norm(0.5);
      o.ring = true;
      cloud(1100, 0, L, 1, (t) => bubble(o, t, rl(600, 5200), 0.22 * pow(z(), 1.7)));
      return seam(o, 200);
    });
    // Rotor: Blätter schlagen durch die eigenen Wirbel
    def("blades", 2, 22050, (v) => {
      const hz = 11.6 + v * 0.5,
        n = 24,
        L = n / hz,
        o = bed(L, 1, (x) => x.lp(900).hp(120)).norm(0.22),
        two = [1, rr(0.72, 0.88)];
      for (let i = 0; i < n; i++) {
        const t = (i + 0.3 + rr(-0.015, 0.015)) / hz,
          g = two[i & 1] * rr(0.9, 1);
        thump(o, t, 104, 0.03, 0.026, g * 0.95, 2);
        noise(0.16)
          .bp(fall(880, 330, 0.03), 0.9)
          .mul(path(0, 0, 0.012, 1, 0.05, 0.4, 0.15, 0))
          .norm(0.62 * g)
          .to(o, t);
      }
      return seam(o.drive(1.5), 35);
    });
    // Turbine und Getriebe des Hubschraubers
    def("turbine", 2, 16000, (v) => {
      const L = 2.6 + v * 0.7,
        o = bed(L, 0, (x) => x.bp(1500, 0.6)).norm(0.3);
      for (const [f, q, g] of [
        [1240, 60, 0.4],
        [2480, 80, 0.22],
        [3390, 70, 0.2],
        [517, 40, 0.25],
      ])
        whine(o, L, f, q, g);
      return seam(o, 200);
    });
    // Düsentriebwerk: breites Brausen, darüber der Verdichter
    def("jet", 2, 22050, (v) => {
      const L = 2.7 + v * 0.7,
        o = bed(L, 1, (x) => x.lp(1500).hp(60)).mul(drift(11, 0.75, 1, L)).norm(0.9);
      o.ring = true;
      bed(L, 0, (x) => x.bp(3300, 0.5)).norm(0.22).to(o);
      whine(o, L, 2750, 70, 0.09);
      whine(o, L, 4120, 90, 0.07);
      bed(L, 2, (x) => x.lp(150)).norm(0.7).to(o);
      return seam(o, 35);
    });
    // Rumpf klatscht auf Wellen
    def("chop", 2, 16000, (v) => {
      const L = 3.3 + v * 0.7,
        o = bed(L, 1, (x) => x.bp(drift(2, 500, 1100, L), 0.5)).mul(drift(2, 0.3, 1, L)).norm(0.4);
      o.ring = true;
      for (let i = 0; i < 5; i++) {
        const t = ((i + rr(0.1, 0.7)) * L) / 5,
          g = rr(0.5, 1);
        thump(o, t, 98, 0.03, 0.045, g * 0.9, 1.5);
        noise(0.5).bp(fall(2100, 800, 0.12), 0.6).env(0.02, 0.09).norm(0.6 * g).to(o, t + 0.01);
        cloud(60, t, t + 0.5, 1.4, (u) => bubble(o, u, rl(350, 3600), 0.16 * g * z()));
      }
      return seam(o, 45);
    });
    // Großes Schiff: Wellen der Schrauben, Maschinenbrummen durch den Rumpf
    def("screw", 2, 11025, (v) => {
      const L = 3.6 + v * 0.8,
        o = bed(L, 2, (x) => x.lp(120)).norm(0.8),
        n = round(L * 3.6);
      o.mul((t) => 0.45 + 0.55 * pow(abs(sin((PI * n * t) / L)), 1.5));
      o.ring = true;
      [46, 69, 92, 138, 184].forEach((f, i) => whine(o, L, f, 30, [0.55, 0.3, 0.4, 0.22, 0.12][i]));
      bed(L, 1, (x) => x.bp(320, 0.8)).norm(0.18).to(o);
      return seam(o.drive(1.4), 26);
    });
    // Bugwelle
    def("wash", 2, 16000, (v) => {
      const L = 3.9 + v * 0.7,
        o = bed(L, 1, (x) => x.bp(drift(1.3, 420, 900, L), 0.45)).mul(drift(1.5, 0.45, 1, L)).norm(0.7);
      o.ring = true;
      bed(L, 0, (x) => x.bp(drift(1.7, 1900, 3200, L), 0.7)).mul(drift(2.2, 0.1, 1, L)).norm(0.25).to(o);
      cloud(650, 0, L, 1, (t) => bubble(o, t, rl(320, 3000), 0.2 * pow(z(), 1.6)));
      return seam(o, 60);
    });
    // U-Boot: Elektromotor summt, Schraube schiebt, alles dumpf
    def("hum", 2, 11025, (v) => {
      const L = 3.4 + v * 0.6,
        o = new Spur(L, true),
        n = round(L * 2.7);
      [58, 116, 174, 232, 348].forEach((f, i) => whine(o, L, f, 45, [0.6, 0.7, 0.35, 0.25, 0.12][i]));
      bed(L, 1, (x) => x.bp(380, 0.7))
        .mul((t) => 0.15 + 0.85 * pow(abs(sin((PI * n * t) / L)), 3))
        .norm(0.55)
        .to(o);
      bed(L, 2, (x) => x.lp(110)).norm(0.35).to(o);
      return seam(o, 28);
    });
    // Blasen am Rumpf entlang
    def("fizz", 2, 11025, (v) => {
      const L = 2.8 + v * 0.7,
        o = new Spur(L, true),
        a = drift(2, 0.2, 1, L);
      cloud(320, 0, L, 1, (t) => bubble(o, t, rl(160, 1700), 0.4 * a(t) * pow(z(), 1.4), 0.25));
      cloud(12, 0, L, 1, (t) => bubble(o, t, rl(80, 170), rr(0.2, 0.5), 0.4));
      return seam(o, 40);
    });
    // Tauchtanks öffnen: Luft faucht heraus, Wasser gurgelt nach
    def("vent", 3, 16000, () => {
      const o = new Spur(2.2);
      noise(1.6)
        .bp(path(0, 2600, 0.5, 1500, 1.6, 420), 0.6)
        .mul(path(0, 0, 0.05, 1, 0.6, 0.7, 1.5, 0))
        .norm(0.65)
        .to(o);
      cloud(
        300, 0.15, 2.05, 1,
        (t) => bubble(o, t, rl(110, 1300), 0.42 * z() * path(0, 0.3, 0.7, 1, 2, 0.4)(t), 0.3),
      );
      cloud(10, 0.7, 1.8, 1, (t) => bubble(o, t, rl(70, 150), rr(0.2, 0.45), 0.5));
      return done(o, 45, 0.3);
    });
    // Etwas Riesiges schwimmt: Wasser weicht, tief im Körper ein Ton
    def("swim", 2, 11025, (v) => {
      const L = 4.4 + v,
        o = bed(L, 2, (x) => x.lp(260)).mul((t) => 0.25 + 0.75 * pow(abs(sin((PI * 3 * t) / L)), 2)).norm(0.9);
      o.ring = true;
      bed(L, 1, (x) => x.bp(520, 0.6)).mul((t) => pow(abs(sin((PI * 3 * t) / L)), 3)).norm(0.4).to(o);
      whine(o, L, 61, 40, 0.5);
      whine(o, L, 94, 40, 0.3);
      cloud(120, 0, L, 1, (t) => bubble(o, t, rl(90, 700), 0.25 * z(), 0.3));
      return seam(o, 26);
    });

    // ===== Ereignisse =====
    /** Tuch schlägt im Wind: dumpfer Bauch, scharfe Kante */
    const flap = (o, t, g, f = 620) => {
      noise(0.12)
        .bp(fall(f * 1.8, f * 0.7, 0.02), 0.7)
        .env(0.004, 0.018)
        .norm(g)
        .to(o, t);
      puff(o, t + 0.006, 2900, 0.7, 0.0025, g * 0.9);
    };
    // Tür wird aufgestoßen, Riegel springt
    def("breach", 3, 32000, () => {
      const o = new Spur(0.6);
      thump(o, 0, 118 * pm(0.06), 0.03, 0.045, 1, 1.8);
      knock(o, 0, 176 * pm(0.06), 0.05, 0.9);
      puff(o, 0, 1300, 0.6, 0.008, 0.9);
      hit(o, 0.012, "plate", 520 * pm(0.05), 0.035, 0.22);
      knock(o, rr(0.15, 0.19), 240 * pm(0.06), 0.03, 0.4);
      hit(o, 0.17, "brass", 1300 * pm(0.05), 0.02, 0.12);
      return done(o, 50, 0.1);
    });
    // Leine läuft durch den Block, die Fahne steigt und knattert
    def("flag", 3, 32000, () => {
      const o = new Spur(1.25);
      creak(0.42, path(0, 22, 0.4, 46), [1450, 1, 2350, 0.6, 3300, 0.3], 9).norm(0.13).to(o);
      paper(o, 0, 0.45, 26, 0.22, 2300);
      let t = 0.36;
      for (let i = 0; i < 8 && t < 1.08; i++) {
        flap(o, t, [0.5, 1, 0.7, 0.85, 0.5, 0.6, 0.35, 0.3][i] * rr(0.75, 1), rr(480, 760));
        t += rr(0.055, 0.125);
      }
      return done(o, 110, 0.12);
    });
    // Werft: Druckluftschrauber, zwei Hammerschläge, Schweißlicht
    def("build", 3, 32000, () => {
      const o = new Spur(1.45),
        n = 13;
      for (let i = 0; i < n; i++) {
        const t = i * 0.021 * pm(0.05);
        puff(o, t, 1700, 0.8, 0.003, 0.5);
        hit(o, t, "plate", 690, 0.01, 0.14);
        thump(o, t, 140, 0.01, 0.008, 0.3, 1.2);
      }
      noise(0.3).hp(1500).lp(6500).env(0.02, 0.05, 0.2).to(o, 0, 0.09);
      for (const [t, g] of [
        [0.5, 0.9],
        [0.76, 1],
      ]) {
        puff(o, t, 2100, 0.7, 0.004, g);
        hit(o, t, "plate", 465 * pm(0.02), 0.11, g * 0.36, 0.02);
        knock(o, t, 190, 0.03, g * 0.7);
      }
      for (let i = 0, t = 0.86; i < 46 && t < 1.38; i++, t += rr(0.006, 0.018)) puff(
        o, t, rl(2300, 5200), 0.8, 0.0016, 0.3 * pow(z(), 1.4),
      );
      noise(0.5).bp(3400, 0.6).env(0.02, 0.12, 0.25).to(o, 0.86, 0.05);
      return done(o, 60, 0.12);
    });
    // Eine Handvoll Münzen fällt in die Holzlade
    def("coin", 5, 32000, () => {
      const o = new Spur(0.62);
      cloud(floor(rr(5, 8)), 0, 0.2, 0.8, (t) => {
        const f = rl(2500, 4100);
        bounce(t, rr(0.03, 0.07), 4, (u, g) => {
          hit(o, u, "coin", f, 0.03, g * 0.2 * rr(0.5, 1), 0.012);
          puff(o, u, 3800, 0.7, 0.0011, g * 0.6);
          hit(o, u, "wood", 420 * pm(0.1), 0.012, g * 0.45);
        });
      });
      return done(o.lp(7200), 180, 0.08);
    });
    // Instandsetzung: Ratsche, Schlüssel sitzt, Verschluss zu
    def("heal", 3, 32000, () => {
      const o = new Spur(0.95);
      for (const [a, n] of [
        [0, 6],
        [0.25, 7],
      ])
        for (let i = 0; i < n; i++) snap(o, a + i * 0.023 * pm(0.08), 1550 * pm(0.04), 0.006, 0.3 + i * 0.05);
      const t = 0.52 * pm(0.04);
      knock(o, t, 210, 0.034, 0.9);
      hit(o, t, "plate", 560 * pm(0.04), 0.05, 0.2);
      noise(0.35).bp(fall(1900, 700, 0.1), 0.8).env(0.03, 0.07).norm(0.26).to(o, t + 0.03);
      return done(o, 90, 0.1);
    });
    // Orden wird angesteckt: Tuch, Nadel, ein warmer Messington
    def("star", 3, 22050, () => {
      const o = new Spur(1.15);
      paper(o, 0, 0.12, 12, 0.3, 1700);
      snap(o, 0.13, 1700 * pm(0.04), 0.01, 0.45);
      const f = 1180 * pm(0.02);
      hit(o, 0.14, "coin", f, 0.24, 0.2, 0.004);
      hit(o, 0.14, "coin", f * 1.0035, 0.24, 0.14, 0.004);
      hit(o, 0.27, "coin", f * 1.5, 0.15, 0.09, 0.004);
      return done(o.lp(5200), 150, 0.25);
    });
    // Name wird ins Schild geschlagen
    def("name", 3, 22050, () => {
      const o = new Spur(1);
      let t = 0;
      for (let i = 0; i < 4; i++) {
        puff(o, t, 2300 * pm(0.1), 0.7, 0.003, 0.9);
        hit(o, t, "brass", 760 * pm(0.02), 0.045 + (i == 3) * 0.09, 0.2, 0.02);
        knock(o, t, 230 * pm(0.05), 0.018, 0.6);
        t += rr(0.105, 0.15) + (i == 2) * 0.08;
      }
      noise(0.25).bp(path(0, 1800, 0.22, 3400), 1.2).env(0.05, 0.05).norm(0.18).to(o, t + 0.02);
      return done(o.lp(6500), 120, 0.15);
    });
    // Spaten: Blatt schneidet in Kies und Lehm, Erde fliegt
    def("dig", 3, 32000, () => {
      const o = new Spur(1.05);
      for (const t of [0, 0.5 * pm(0.05)]) {
        noise(0.17).bp(path(0, 2400, 0.14, 1200), 1).mul(path(0, 0, 0.03, 1, 0.1, 0.6, 0.165, 0)).norm(0.5).to(o, t);
        cloud(36, t, t + 0.15, 1, (u) => puff(o, u, rl(1100, 4600), 1, rr(0.001, 0.004), 0.7 * pow(z(), 1.5)));
        hit(o, t + 0.01, "plate", 980 * pm(0.05), 0.02, 0.09);
        thump(o, t + 0.12, 128, 0.02, 0.025, 0.6, 1.4);
        cloud(
          60, t + 0.22, t + 0.46, 1.2,
          (u) => puff(o, u, rl(280, 1900), 0.8, rr(0.002, 0.008), 0.5 * pow(z(), 1.7)),
        );
      }
      return done(o, 60, 0.12);
    });
    // Leuchtpatrone: trockener Abschuss, der Schweif steigt und wird dünner, oben platzt sie und brennt aus
    def("flare", 3, 22050, () => {
      const o = new Spur(2.3),
        k = pm(0.06),
        up = path(0, 0, 0.05, 1, 0.35, 0.5, 0.95, 0.16, 1.05, 0),
        top = rr(0.98, 1.08);
      noise(0.2)
        .bp(430 * k, 2.2)
        .env(0.0008, 0.03)
        .norm(0.9)
        .to(o, 0.001);
      thump(o, 0.001, 210 * k, 0.015, 0.032, 0.8, 1.6);
      o.drive(1.4);
      crack(o, 0, 0.0012, 0.75, 8000, 0.006);
      noise(1.05)
        .bp(path(0, 1100, 0.9, 3300 * k), 1.6)
        .mul(up)
        .mul(drift(45, 0.35, 1))
        .norm(0.42)
        .to(o, 0.02);
      noise(1.05).bp(path(0, 1500 * k, 1, 2350 * k), 26).mul(up).norm(0.2).to(o, 0.02);
      blast(o, top, 0.0035, 0.3);
      noise(0.3).lp(fall(2600, 500, 0.04)).env(0.001, 0.05).norm(0.3).to(o, top);
      noise(1.2).bp(4200, 0.9).env(0.02, 0.3).mul(drift(28, 0.1, 1)).norm(0.09).to(o, top);
      cloud(70, top, top + 1.1, 1.6, (t) => blast(o, t, 0.0004, 0.14 * pow(z(), 2) * exp((top - t) / 0.45)));
      return done(o, 60, 0.2);
    });
    // Kiste am Fallschirm: Seide flattert, Leinen singen
    def("chute", 3, 16000, () => {
      const o = new Spur(1.8);
      noise(0.3).bp(fall(500, 260, 0.06), 0.8).env(0.03, 0.07).norm(0.9).to(o);
      let t = 0.12;
      while (t < 1.55) {
        flap(o, t, rr(0.25, 0.65), rr(300, 460));
        t += rr(0.06, 0.1);
      }
      noise(1.8).bp(drift(5, 700, 1250), 5).mul(path(0, 0, 0.3, 0.7, 1.4, 1, 1.8, 0)).norm(0.24).to(o);
      return done(o, 70, 0.15);
    });
    // Kiste schlägt auf: Holz, Inhalt klappert
    def("crate", 4, 22050, () => {
      const o = new Spur(0.75);
      thump(o, 0, 112 * pm(0.06), 0.03, 0.05, 1, 1.8);
      for (const [f, g] of [
        [182, 0.9],
        [296, 0.6],
        [455, 0.4],
      ])
        hit(o, rr(0, 0.006), "wood", f * pm(0.05), 0.045, g, 0.06);
      puff(o, 0, 900, 0.6, 0.012, 1);
      knock(o, 0.13 * pm(0.1), 210, 0.03, 0.4);
      cloud(9, 0.02, 0.4, 1.5, (t) => hit(o, t, "tube", rl(700, 2300), 0.02, 0.14 * z()));
      cloud(20, 0.02, 0.45, 1.4, (t) => puff(o, t, rl(500, 2600), 0.8, 0.004, 0.3 * z()));
      return done(o, 45, 0.12);
    });
    // Brecheisen: Holz ächzt, Nägel springen, Deckel fällt
    def("crowbar", 3, 22050, () => {
      const o = new Spur(1);
      creak(
        0.34, path(0, 38, 0.3, 135), [520, 1, 1130, 0.8, 1980, 0.4], 7,
      ).mul(path(0, 0.2, 0.25, 1, 0.33, 0)).norm(0.6).to(o);
      for (const t of [0.33, 0.41 * pm(0.05)]) {
        puff(o, t, 2500, 0.8, 0.003, 0.9);
        hit(o, t, "wood", rl(330, 480), 0.026, 0.7, 0.05);
        creak(0.07, 420, [2300, 1, 3500, 0.5], 14).norm(0.22).to(o, t);
      }
      bounce(0.62, 0.1, 3, (t, g) => {
        knock(o, t, 205 * pm(0.05), 0.04, 0.8 * g);
        puff(o, t, 1000, 0.6, 0.008, 0.5 * g);
      });
      return done(o, 80, 0.12);
    });
    // Schutt wird durchsucht: Steine rutschen, Sand rieselt, etwas hohles Blech
    def("rubble", 3, 22050, () => {
      const o = new Spur(1.3);
      cloud(22, 0, 1, 1, (t) => {
        const f = rl(230, 1500),
          a = 0.2 + 0.8 * pow(z(), 1.4);
        hit(o, t, "stone", f, rr(0.006, 0.014), a * 0.6, 0.1);
        puff(o, t, f * 1.8, 0.8, rr(0.002, 0.007), a * 0.8);
      });
      cloud(280, 0.1, 1.25, 1, (t) => puff(o, t, rl(1900, 6500), 0.9, rr(0.0006, 0.002), 0.16 * z()));
      hit(o, rr(0.3, 0.6), "plate", 340 * pm(0.1), 0.09, 0.2);
      return done(o, 100, 0.2);
    });
    // Hinterhalt: Laub reißt auf, Gewehre werden durchgeladen
    def("ambush", 3, 32000, () => {
      const o = new Spur(0.95);
      thump(o, 0, 86, 0.05, 0.12, 0.9, 2);
      rumble(o, 0, 85, 0.13, 0.4);
      cloud(110, 0, 0.32, 1.3, (t) => puff(o, t, rl(1900, 7500), 0.8, rr(0.0007, 0.003), 0.75 * pow(z(), 1.6)));
      noise(0.35).bp(3200, 0.5).env(0.02, 0.08).to(o, 0, 0.3);
      for (const t of [0.24, 0.36 * pm(0.06), 0.52 * pm(0.05)]) {
        snap(o, t, 1500 * pm(0.08), 0.012, 0.85);
        noise(0.05).bp(3000, 1).env(0.01, 0.012).to(o, t + 0.02, 0.3);
        snap(o, t + 0.065, 1180 * pm(0.08), 0.014, 1);
      }
      return done(o, 40, 0.15);
    });
    // Handsirene: zwei Lochkränze im Abstand einer kleinen Terz laufen hoch und wieder aus
    def("siren", 3, 16000, () => {
      const L = 4.4,
        o = new Spur(L),
        k = pm(0.02),
        f = path(0, 90 * k, 0.5, 260 * k, 1.5, 452 * k, 2.5, 462 * k, 4.4, 205 * k),
        w = drift(7, 0.995, 1.005);
      tone(L, (t) => f(t) * w(t), 1).to(o, 0, 0.8);
      tone(L, (t) => f(t) * 1.2 * w(t), 1).to(o, 0, 0.6);
      noise(L, 1).bp((t) => f(t) * 2, 1.2).to(o, 0, 0.5);
      o.lp((t) => f(t) * 4.2).hp(180);
      o.mul(path(0, 0, 0.35, 0.3, 1.3, 1, 2.6, 0.95, 4.4, 0));
      const h = o.copy().lp(1500);
      h.to(o, 0.13, 0.35);
      h.to(o, 0.31, 0.22);
      return done(o.drive(1.3), 120, 0.4);
    });
    // Tor unter dem Rammbock
    def("ram", 3, 16000, () => {
      const o = new Spur(1.1);
      thump(o, 0, 92 * pm(0.05), 0.045, 0.085, 1.1, 2.4);
      puff(o, 0, 900, 0.6, 0.014, 1);
      hit(o, 0, "plate", 128 * pm(0.03), 0.22, 0.5, 0.05);
      hit(o, 0.01, "plate", 305 * pm(0.05), 0.12, 0.3, 0.05);
      cloud(12, 0.02, 0.35, 1.4, (t) => hit(o, t, "plate", rl(600, 1500), 0.02, 0.12 * z()));
      return done(o.drive(1.6), 35, 0.25);
    });
    // Alarmglocke hinter dicken Wänden
    def("alarm", 3, 11025, () => {
      const o = new Spur(1.7);
      for (let i = 0; i < 17; i++) hit(o, i * 0.088 * pm(0.03), "bell", 690, 0.12, 0.3 * rr(0.8, 1), 0.001);
      return done(o.lp(1700).lp(2200).mul(path(0, 0.4, 0.2, 1, 1.3, 0.9, 1.7, 0)), 200, 0.2);
    });
    // Riegel zurück, das Tor geht auf, Luft
    def("unbar", 3, 16000, () => {
      const o = new Spur(1.6);
      noise(0.42)
        .bp(path(0, 700, 0.4, 1200), 3)
        .mul(drift(40, 0.3, 1))
        .mul(path(0, 0, 0.08, 1, 0.36, 0.9, 0.42, 0))
        .norm(0.4)
        .to(o);
      const t = 0.42;
      thump(o, t, 96, 0.04, 0.06, 1, 1.8);
      hit(o, t, "plate", 205 * pm(0.04), 0.13, 0.42);
      puff(o, t, 1300, 0.7, 0.008, 0.8);
      creak(
        0.7, path(0, 60, 0.3, 28, 0.7, 14), [240, 1, 430, 0.8, 790, 0.5], 12,
      ).mul(path(0, 0, 0.15, 1, 0.7, 0)).norm(0.36).to(o, t + 0.12);
      noise(0.9, 1).bp(path(0, 900, 0.8, 380), 0.7).mul(path(0, 0, 0.25, 1, 0.9, 0)).norm(0.34).to(o, t + 0.1);
      return done(o, 45, 0.35);
    });
    // Funkgerät: Rauschsperre öffnet, der Sender wandert vorbei
    def("radio", 6, 22050, () => {
      const o = new Spur(0.5 * pm(0.15)),
        L = o.d.length / R,
        c = drift(26, 0.25, 1);
      noise(L).bp(1750, 0.6).mul(c).env(0.004, 0.12, 0.18).to(o, 0, 0.9);
      cloud(28, 0, L * 0.8, 1, (t) => puff(o, t, rl(900, 3200), 1, 0.0012, 1.1 * pow(z(), 2)));
      const f = rl(700, 1500);
      tone(0.2, fall(f * rr(1.4, 2), f, 0.05)).mul(path(0, 0, 0.03, 1, 0.19, 0)).to(o, rr(0.02, 0.12), 0.07);
      snap(o, 0, 1300, 0.006, 0.8);
      snap(o, L - 0.06, 1100, 0.006, 0.55);
      return done(o.hp(380).lp(3100).drive(1.8), 300, 0.02);
    });
    const VOWEL = {
      a: [730, 1090, 2440],
      e: [480, 1820, 2500],
      i: [300, 2250, 3000],
      o: [460, 800, 2400],
      u: [320, 780, 2300],
      y: [500, 1450, 2450],
    };
    // Sprechlaute: Stimmlippen durch drei Formanten. Hz, Vokale, Dauer, Hauch, Rauheit, Größe der Formanten (klein =
    // großer Rachen), Biegung, Melodie (Anteil der Tonschritte), Funkband
    const CAST = {
      holt: [168, "oaeoye", 0.085, 0.14, 0.01, 0.99, -0.06, 0.8, 0], // ruhig, trocken
      okoro: [204, "oauoau", 0.115, 0.1, 0.008, 0.86, -0.05, 1, 0], // warm, dunkel
      reyes: [262, "eiaeei", 0.05, 0.06, 0.015, 1.1, 0.08, 1.4, 1], // schnell, über Funk
      finch: [335, "ieyiei", 0.044, 0.18, 0.035, 1.24, 0.22, 1.9, 0], // jung, nervös, geht fragend hoch
      stahl: [88, "aoaoea", 0.088, 0.05, 0.01, 0.84, -0.1, 0.5, 0], // tief, förmlich
      brandt: [146, "eieiee", 0.052, 0.03, 0.002, 1.04, 0, 0.12, 0], // knapp, fast ohne Melodie
      nyx: [214, "uyuoyu", 0.1, 1.1, 0.006, 1.04, -0.03, 0.5, 0], // beinahe geflüstert
      pell: [116, "aoyoae", 0.108, 0.3, 0.05, 0.93, -0.2, 1.2, 0], // alt, knarrt
    };
    for (const [k, [hz, vow, sec, air, rough, size, bend, tune, band]] of Object.entries(CAST))
      def("blip-" + k, 6, 22050, (v) => {
        const L = sec * pm(0.08) + 0.02,
          f = hz * pow(2, ([0, 2, -1, 3, -3, 1][v] * tune) / 12),
          j = drift(120, 1 - rough, 1 + rough),
          s = tone(L, (t) => f * (1 + bend * (t / L - 0.5)) * j(t), 1).lp(1500),
          o = new Spur(L);
        // Knarrstimme: jeder zweite Stimmlippenschlag ist schwächer
        if (k == "pell") s.mul((t) => 0.62 + 0.38 * sin(PI * f * t));
        noise(L).hp(900).to(s, 0, air);
        VOWEL[vow[v]].forEach((x, i) =>
          s
            .copy()
            .bp(x * size, [4, 7, 9][i])
            .to(o, 0, [1, 0.6, 0.3][i]),
        );
        s.lp(f * 1.6).to(o, 0, 0.3);
        o.mul(path(0, 0, 0.013, 1, L - 0.034, 0.8, L, 0));
        if (band) o.hp(480).lp(2900).norm(1).drive(2);
        return done(o, 70, 0.005);
      });
    // Liga: Welle bricht am Kai, Schiffsglocke, Segeltuch
    def("power-league", 3, 22050, () => {
      const o = new Spur(2.3),
        t = 0.5;
      noise(2.2, 1)
        .lp(path(0, 300, t, 2600, t + 0.5, 3600, 2.2, 700))
        .mul(path(0, 0, t - 0.1, 0.4, t + 0.04, 1, t + 0.5, 0.4, 2.2, 0))
        .norm(0.9)
        .to(o);
      cloud(900, t - 0.05, 2.1, 1.6, (u) => bubble(o, u, rl(500, 5000), 0.13 * z() * exp(-(u - t) / 0.7)));
      thump(o, t, 82, 0.06, 0.13, 0.9, 2.2);
      rumble(o, t, 90, 0.25, 0.5);
      bell(o, t + 0.02, 587 * pm(0.003), 0.7, 0.34);
      bell(o, t + 0.27, 587 * pm(0.003), 0.7, 0.24);
      flap(o, t + 0.1, 0.45, 480);
      flap(o, t + 0.2, 0.3, 520);
      return done(o.drive(1.2), 32, 0.4);
    });
    // Pakt: Dampf baut Druck auf, die Schmiedepresse schlägt zu, Ketten laufen
    def("power-pact", 3, 32000, () => {
      const o = new Spur(2.3),
        t = 0.5;
      noise(t + 0.04).bp(path(0, 1200, t, 3600), 0.8).mul(path(0, 0.05, t * 0.8, 0.8, t, 1, t +
        0.04, 0)).norm(0.42).to(o);
      thump(o, t, 72, 0.06, 0.16, 1.2, 2.8);
      puff(o, t, 1100, 0.6, 0.016, 1);
      hit(o, t, "plate", 83 * pm(0.02), 0.42, 0.5, 0.03);
      hit(o, t + 0.004, "plate", 247 * pm(0.02), 0.3, 0.42, 0.03);
      hit(o, t + 0.006, "tube", 612 * pm(0.02), 0.24, 0.16, 0.02);
      rumble(o, t, 95, 0.3, 0.7);
      o.drive(1.7);
      noise(1.5).bp(fall(3800, 1500, 0.4), 0.6).env(0.06, 0.24).mul(drift(30, 0.5, 1)).norm(0.3).to(o, t + 0.2);
      for (let i = 0; i < 11; i++) hit(
        o, t + 0.5 + i * 0.072 * pm(0.12), "tube", 540 * pm(0.1), 0.03, 0.12 * (1 - i / 14),
      );
      return done(o, 28, 0.4);
    });
    // Strom fällt aus: Trafobrummen sackt ab, Schütze fallen, Funken
    def("stun", 3, 32000, () => {
      const o = new Spur(1.3),
        f = path(0, 104, 0.18, 98, 1.1, 21);
      tone(1.25, f, 1)
        .lp((t) => 260 + 2300 * exp(-t / 0.3))
        .mul(path(0, 0.9, 0.25, 1, 1.2, 0))
        .to(o, 0, 0.5);
      tone(1.25, (t) => 3 * f(t))
        .mul(path(0, 0.6, 0.9, 0))
        .to(o, 0, 0.25);
      for (const t of [0, 0.14 * pm(0.1), 0.33 * pm(0.1)]) {
        knock(o, t, 205 * pm(0.08), 0.025, 0.9);
        snap(o, t, 1000 * pm(0.1), 0.01, 0.8);
      }
      cloud(70, 0, 0.6, 1.8, (t) => puff(o, t, rl(1800, 7000), 0.8, rr(0.0005, 0.0018), 0.8 * pow(z(), 2)));
      return done(o.drive(1.4), 35, 0.2);
    });
    // Ortung: weicher Schallimpuls, Echo vom Grund
    def("reveal", 3, 16000, () => {
      const o = new Spur(2),
        f = 742 * pm(0.006);
      const p = tone(0.7, f).env(0.012, 0.15);
      tone(0.7, f * 2.004).env(0.01, 0.07).to(p, 0, 0.16);
      p.to(o, 0, 0.8);
      p.copy().lp(900).to(o, 0.56, 0.24);
      p.copy().lp(800).to(o, 0.97, 0.09);
      for (let i = 0; i < 26; i++) p.copy().mul(1).to(
        o,
        0.03 + i * 0.045 * pm(0.4),
        0.09 * exp(-i / 9) * (z() < 0.5 ? -1 : 1),
      );
      noise(1.6, 1).bp(320, 1).env(0.05, 0.3).to(o, 0, 0.35);
      return done(o, 120, 0.4);
    });
    // Überläufer: Abzeichen wird abgerissen, Stahl verzieht sich, ein Schloss fällt zu
    def("defect", 3, 32000, () => {
      const o = new Spur(1.25);
      for (let i = 0, t = 0; t < 0.3; i++, t += 0.0092 * pm(0.35) * (1 - i * 0.008)) puff(
        o, t, rl(1500, 4600), 0.8, rr(0.0015, 0.004), 0.7 * rr(0.4, 1),
      );
      creak(
        0.55, path(0, 88, 0.5, 26), [215, 1, 402, 0.8, 730, 0.5, 1240, 0.2], 14,
      ).mul(path(0, 0, 0.1, 1, 0.55, 0)).norm(0.7).to(o, 0.3);
      thump(o, 0.86, 105, 0.03, 0.05, 0.9, 1.8);
      snap(o, 0.86, 1050, 0.018, 0.9);
      hit(o, 0.862, "plate", 330, 0.06, 0.25);
      return done(o, 45, 0.15);
    });

    // ===== Gezeiten und Wetter =====
    // Tonnenglocke: ein Schlag des Klöppels, bewegt vom Seegang
    def("bell", 3, 16000, () => {
      const o = new Spur(4),
        f = 494 * pm(0.002);
      bell(o, 0, f, 1.15, 0.5);
      hit(o, 0, "bell", f * 3.4, 0.05, 0.25, 0.02);
      puff(o, 0, 2300, 0.8, 0.004, 0.7);
      return done(o, 90, 0.8);
    });
    // Wasser schwappt um die Tonne
    def("slosh", 3, 16000, () => {
      const o = new Spur(1.6);
      noise(1.5)
        .bp(path(0, 420, 0.4, 1300, 1.5, 480), 0.6)
        .mul(path(0, 0, 0.35, 1, 0.8, 0.35, 1.5, 0))
        .mul(drift(12, 0.4, 1))
        .norm(0.6)
        .to(o);
      cloud(160, 0.1, 1.4, 1.1, (t) => bubble(o, t, rl(220, 2400), 0.28 * pow(z(), 1.5), 0.2));
      return done(o, 80, 0.3);
    });
    // Ebbe: das Wasser zieht ab, wird leiser und dunkler, Kiesel rollen hinterher
    def("ebb", 3, 22050, () => {
      const L = 4.2,
        o = new Spur(L);
      noise(L, 1)
        .bp(path(0, 1900, 1.4, 1100, L, 330), 0.4)
        .mul(path(0, 0, 0.45, 1, 1.6, 0.6, 3, 0.2, L, 0))
        .mul(drift(8, 0.6, 1))
        .norm(0.85)
        .to(o);
      cloud(1000, 0.25, L - 0.2, 1.15, (t) => {
        const a = path(0, 0.2, 1.2, 1, 2.6, 0.55, L, 0.12)(t) * pow(z(), 2.2);
        hit(o, t, "stone", rl(1300, 4300), rr(0.0012, 0.004), a * 0.75, 0.1);
      });
      cloud(420, 0.8, L - 0.1, 0.9, (t) => bubble(o, t, rl(420, 2800), 0.17 * pow(z(), 1.6), 0.25));
      return done(o, 70, 0.8);
    });
    // Flut: erst ein Rauschen von weit, dann füllt sich alles, Priele gurgeln
    def("flood", 3, 16000, () => {
      const L = 4.6,
        o = new Spur(L);
      noise(L, 1)
        .lp(path(0, 220, 1.6, 900, 2.6, 2900, 3.4, 2200, L, 600))
        .mul(path(0, 0, 1.4, 0.4, 2.5, 1, 3.3, 0.6, L, 0))
        .mul(drift(9, 0.6, 1))
        .norm(0.9)
        .to(o);
      noise(L, 2).lp(120).mul(path(0, 0, 2.3, 1, L, 0)).norm(0.5).to(o);
      cloud(1700, 0.8, L - 0.15, 0.75, (t) => {
        const f = rl(170, 4200);
        bubble(
          o, t, f, 0.3 * pow(z(), 1.7) * path(0.8, 0.1, 2.5, 1, 3.4, 0.8, L, 0.1)(t) * pow(500 / (f + 300), 0.3),
          0.25,
        );
      });
      return done(o, 35, 0.8);
    });
    // Eine große Welle: Dröhnen, der Kamm überschlägt sich, Schaum läuft aus
    def("wave", 3, 22050, () => {
      const L = 5.4,
        t = 1.55 * pm(0.06),
        o = new Spur(L);
      noise(L, 2).lp(path(0, 60, t, 170, L, 80)).lp(300).mul(path(0, 0, t, 1, t + 0.7, 0.8, t +
        2.2, 0.2, L, 0)).norm(1).to(o);
      noise(L, 1)
        .lp(path(0, 240, t - 0.2, 900, t + 0.1, 5200, t + 0.8, 2600, L, 700))
        .mul(path(0, 0, t - 0.3, 0.25, t + 0.06, 1, t + 0.9, 0.5, t + 2.4, 0.14, L, 0))
        .mul(drift(14, 0.55, 1))
        .norm(1.1)
        .to(o);
      thump(o, t, 70, 0.08, 0.24, 1, 2.6);
      thump(o, t + 0.19, 58, 0.08, 0.2, 0.7, 2.4);
      cloud(
        3200, t - 0.05, L - 0.2, 1.7,
        (u) => bubble(o, u, rl(450, 5200), 0.22 * pow(z(), 1.4) * exp(-(u - t) / 1.3)),
      );
      return done(o.drive(1.5), 24, 0.9);
    });
    /** Donner: der Blitzkanal ist krumm und kilometerlang, also kommen viele Druckstöße nacheinander an.
     *  near 1 = über uns, 0 = hinter dem Horizont */
    const thunder = (L, n, T, clump) => {
      const o = new Spur(L);
      cloud(n, 0, 1, 1, (x, i) => {
        const c = clump[i % clump.length],
          t = c[0] + c[1] * pow(x, 1.6);
        blast(o, t, T * rr(0.6, 1.7), c[2] * pow(z(), 1.6) * (1 - 0.6 * x) * (z() < 0.25 ? -1 : 1));
      });
      return o;
    };
    def("thunder-near", 3, 22050, () => {
      const L = 4.8,
        o = new Spur(L);
      // Reißen, dann der Schlag
      const rip = thunder(0.9, 170, 0.0005, [[0, 0.3, 0.7], [rr(0.12, 0.2), 0.4, 1]]);
      rip.hp(500).norm(0.95).to(o);
      const c = 0.13 * pm(0.2);
      noise(1.2).lp(fall(8500, 700, 0.12)).env(0.0015, 0.13).mul(drift(55, 0.25, 1)).norm(1).to(o, c);
      thump(o, c, 88, 0.07, 0.2, 1.1, 2.6);
      const roll = thunder(L, 240, 0.013, [[c, 0.6, 1], [0.5, 0.9, 0.8], [1.2, 1.4, 0.55], [2.2, 1.9, 0.3]]);
      roll.lp(420).norm(1.25).to(o);
      rumble(o, c, 80, 0.9, 1, 0.03);
      return done(o.drive(1.7), 24, 1);
    });
    def("thunder-far", 4, 8000, (v) => {
      const L = 6,
        o = new Spur(L),
        s = [0.25, 0.6, 0.1, 0.9][v];
      thunder(L, 260, 0.021, [
        [s, 1.1, 0.7],
        [s + rr(0.5, 0.9), 1.2, 1],
        [s + rr(1.6, 2.2), 1.7, 0.6],
        [s + 2.8, 1.8, 0.32],
      ])
        .lp(fall(330, 120, 1.6))
        .lp(300)
        .norm(1)
        .to(o);
      noise(L, 2).lp(95).mul(path(0, 0, s + 0.5, 0.8, s + 1.3, 1, s +
        3, 0.35, L, 0)).mul(drift(3.5, 0.25, 1)).norm(0.85).to(o);
      return done(o.drive(1.3), 26, 1.4).fade(0.1, 0.12);
    });
    // Vorzeichen: tief unter dem Kiel ein Ton, der sich biegt
    def("omen", 3, 8000, () => {
      const L = 5,
        o = new Spur(L),
        k = pm(0.04),
        f = path(0, 43 * k, 1.5, 37 * k, 2.8, 53 * k, L, 32 * k),
        g = path(0, 0, 0.9, 0.8, 2.6, 1, L, 0),
        s = tone(L, f, 1);
      tone(L, (t) => f(t) * 1.007, 1).to(s);
      s.copy().lp(150).mul(g).norm(0.8).to(o);
      s.bp(path(0, 118, 1.5, 104, 2.8, 236, L, 96), 4).mul(g).norm(0.75).to(o);
      const w = drift(5, 0.985, 1.015);
      tone(L, (t) => path(0, 152, 1.3, 134, 2.5, 218, 3.6, 176, L, 92)(t) * k * w(t))
        .mul(path(0, 0, 1.2, 0, 2.3, 1, 3.4, 0.6, L - 0.3, 0))
        .norm(0.34)
        .to(o);
      noise(L, 2).lp(75).mul(g).mul(drift(2, 0.4, 1)).norm(0.6).to(o);
      return done(o.drive(1.5), 24, 1);
    });
    // Leviathan
    def("roar", 3, 16000, () => {
      const L = 3.3,
        o = new Spur(L + 0.3),
        k = pm(0.06);
      noise(0.5).bp(path(0, 500, 0.4, 1300), 1).mul(path(0, 0, 0.3, 1, 0.45, 0)).to(o, 0, 0.16);
      beast(
        L,
        path(0, 44 * k, 0.55, 58, 0.95, 104 * k, 1.9, 82 * k, L, 33),
        path(0, 220, 0.6, 330, 1.05, 720 * k, 2, 520, L, 210),
        path(0, 620, 0.6, 800, 1.05, 1580 * k, 2, 1120, L, 520),
        path(0, 0, 0.3, 0.16, 0.75, 0.5, 1.05, 1, 2, 0.85, L, 0),
      ).to(o, 0.05, 1);
      creak(
        1.6, path(0, 30, 1.6, 13), [190, 1, 420, 0.7, 830, 0.4], 5,
      ).mul(path(0, 0, 0.4, 1, 1.6, 0)).norm(0.4).to(o, 1.7);
      noise(L, 2).lp(85).mul(path(0, 0, 0.9, 1, 2, 0.8, L, 0)).norm(0.75).to(o);
      return done(o.drive(1.6), 26, 0.6);
    });

    // ===== Umgebung: Einzelereignisse und kurze Flächen. Wind und Seegang mischt der Browser live dazu. =====
    // Brandung: Welle rollt an, bricht, läuft aus
    def("surf", 4, 22050, () => {
      const L = 5.4,
        t = rr(1.1, 1.6),
        o = new Spur(L);
      noise(L, 1)
        .lp(path(0, 260, t, 1100, t + 1.2, 620, L, 260))
        .mul(path(0, 0, t - 0.1, 0.7, t + 0.12, 1, t + 1.5, 0.35, L, 0))
        .norm(0.85)
        .to(o);
      noise(L)
        .bp(path(0, 800, t, 1700, t + 0.5, 2900, L, 1900), 0.45)
        .mul(path(0, 0, t - 0.3, 0.05, t + 0.14, 1, t + 1, 0.42, t + 2.5, 0.1, L, 0))
        .mul(drift(15, 0.55, 1))
        .norm(0.6)
        .to(o);
      cloud(
        2400, t - 0.1, L - 0.25, 1.6,
        (u) => bubble(o, u, rl(600, 5400), 0.13 * pow(z(), 1.4) * exp(-(u - t) / 1.4)),
      );
      return done(o, 55, 1.2).fade(0.1, 0.3);
    });
    // Rücksog zieht Kiesel über den Grund
    def("shingle", 3, 22050, () => {
      const L = 2.6,
        o = new Spur(L),
        g = path(0, 0, 0.7, 1, 1.5, 0.55, L, 0);
      cloud(
        900, 0.05, L - 0.1, 1,
        (t) => hit(o, t, "stone", rl(1200, 4600), rr(0.001, 0.0035), g(t) * pow(z(), 2.4) * 0.9, 0.1),
      );
      noise(L).bp(path(0, 2600, L, 1500), 0.5).mul(g).norm(0.16).to(o);
      return done(o, 200, 0.4);
    });
    // Watt: im Schlick platzen Luftbläschen, der Boden knistert
    def("mud", 2, 16000, (v) => {
      const L = 4.1 + v * 1.2,
        o = new Spur(L, true);
      cloud(round(L * 42), 0, L, 1, (t) => {
        const a = pow(z(), 2.6);
        bubble(o, t, rl(1100, 5200), a, 0.3);
        if (z() < 0.4) puff(o, t, rl(2500, 6500), 1, 0.0006, a * 0.8);
      });
      cloud(5, 0, L, 1, (t) => bubble(o, t, rl(260, 620), 0.6 * z(), 0.6));
      return seam(o, 150);
    });
    // Kleines Wasser an Kaimauer und Rumpf
    def("lap", 5, 16000, () => {
      const o = new Spur(1.1),
        n = floor(rr(2, 5));
      for (let i = 0; i < n; i++) {
        const t = 0.03 + (i / n) * 0.7 * pm(0.2);
        bubble(o, t, rl(210, 520), rr(0.4, 0.9), 0.6);
        bubble(o, t + rr(0.02, 0.06), rl(420, 1100), rr(0.2, 0.6), 0.5);
      }
      noise(0.9).bp(path(0, 500, 0.3, 1500, 0.9, 700), 0.7).mul(path(0, 0, 0.12, 1, 0.9, 0)).norm(0.4).to(o);
      cloud(50, 0.05, 0.9, 1.2, (t) => bubble(o, t, rl(700, 3600), 0.2 * z()));
      return done(o, 120, 0.25);
    });
    // Regen: viele kleine Aufschläge, dazwischen dicke Tropfen in Pfützen
    def("rain", 2, 32000, (v) => {
      const L = 2.9 + v * 0.9,
        o = bed(L, 0, (x) => x.hp(1000).lp(7500)).norm(0.24);
      cloud(
        round(L * 700), 0, L, 1,
        (t) => puff(o, t, rl(1900, 8500), 0.9, rr(0.0004, 0.0014), 0.75 * pow(z(), 2)),
      );
      cloud(round(L * 26), 0, L, 1, (t) => bubble(o, t, rl(900, 3400), 0.32 * z(), 0.4));
      return seam(o, 300);
    });
    // Möwen: gleitender Schrei mit vielen Obertönen
    const gull = (o, t, sec, f, g) => {
      const p = path(0, f * 0.72, sec * 0.22, f * 1.22, sec * 0.6, f * 1.06, sec, f * 0.66),
        w = drift(60, 0.985, 1.015),
        s = tone(sec, (u) => p(u) * w(u), 1);
      noise(sec).to(s, 0, 0.18);
      s.mul(drift(75, 0.55, 1));
      const y = new Spur(sec);
      s.copy().bp(1500, 2.2).to(y, 0, 1);
      s.copy().bp(2900, 3).to(y, 0, 0.7);
      s.bp(4300, 4).to(y, 0, 0.3);
      y.mul(path(0, 0, sec * 0.12, 1, sec * 0.7, 0.8, sec, 0)).norm(g).to(o, t);
    };
    def("gull", 6, 22050, (v) => {
      const o = new Spur([1, 1.7, 1.5, 1.2, 0.8, 1.9][v]),
        f = 930 * pm(0.08);
      if (v == 0) gull(o, 0, 0.62, f, 1);
      if (v == 1) for (let i = 0; i < 4; i++) gull(o, i * 0.36, 0.3, f * (1.1 - i * 0.03), 1 - i * 0.16);
      if (v == 2) for (let i = 0; i < 7; i++) gull(o, i * 0.18 * pm(0.05), 0.13, f * 1.16, 0.9 - i * 0.09);
      if (v == 3) (gull(o, 0, 0.42, f * 0.95, 1), gull(o, 0.5, 0.46, f * 0.86, 0.7));
      if (v == 4) gull(o, 0, 0.36, f * 1.2, 1);
      if (v == 5) {
        gull(o, 0, 0.7, f * 0.9, 0.8);
        gull(o, 0.62, 0.3, f * 1.12, 1);
        gull(o, 1, 0.3, f * 1.08, 0.7);
        gull(o, 1.34, 0.28, f, 0.5);
      }
      return done(o.lp(5200), 400, 0.05);
    });
    // Grillen: jede zirpt in eigenem Takt, drei Pulse je Zirp
    def("cricket", 2, 22050, (v) => {
      const L = 3.7 + v * 1.15,
        o = new Spur(L, true);
      for (const [n, g] of [
        [round(L * 2.1), 1],
        [round(L * 1.55), 0.5],
        [round(L * 2.7), 0.3],
      ]) {
        const f = rl(3500, 4300),
          p = z();
        for (let i = 0; i < n; i++) {
          if (z() < 0.12) continue;
          for (let k = 0; k < 3; k++)
            tone(0.017, (t) => f * (1 - 0.6 * t))
              .mul((t) => sin((PI * t) / 0.017))
              .to(o, ((i + p) * L) / n + k * 0.027, g * (0.6 + k * 0.2) * rr(0.8, 1));
        }
      }
      return seam(o, 1200);
    });
    // Zikaden: rasselndes Band, das langsam an- und abschwillt
    def("cicada", 2, 22050, (v) => {
      const L = 3.9 + v * 0.8,
        o = bed(L, 0, (x) => x.bp(4700 - v * 500, 7)),
        n = round(L * (92 + v * 17));
      o.mul((t) => 0.25 + 0.75 * pow(abs(sin((PI * n * t) / L)), 2)).mul(drift(0.8, 0.35, 1, L));
      return seam(o, 900);
    });
    // Urwaldrufe
    def("jungle", 7, 22050, (v) => {
      const o = new Spur([1.2, 0.9, 1.1, 1.3, 1.6, 1, 1.2][v]),
        k = pm(0.08),
        call = (t, s, f, g) =>
          tone(s, f)
            .mul((u) => pow(sin(PI * min(1, u / s)), 0.6))
            .to(o, t, g);
      if (v == 0)
        for (let i = 0; i < 5; i++) {
          const f = k * (1 - i * 0.06);
          call(i * 0.2, 0.15, fall(2500 * f, 1800 * f, 0.05), 1 - i * 0.12);
        }
      if (v == 1)
        for (let i = 0; i < 14; i++)
          call(i * 0.052, 0.04, 2150 * k * (1 + 0.1 * sin(i * 0.5)), 0.6 + 0.4 * sin(i / 4));
      if (v == 2) {
        call(0, 0.24, path(0, 900 * k, 0.24, 1180 * k), 0.8);
        call(0.4, 0.5, path(0, 1180 * k, 0.12, 1040 * k, 0.5, 930 * k), 1);
      }
      if (v == 3) {
        call(0, 0.8, path(0, 1430 * k, 0.8, 1560 * k), 0.4);
        noise(0.06).bp(path(0, 1500, 0.05, 6500), 3).env(0.012, 0.012).norm(1).to(o, 0.82);
        call(0.95, 0.1, 2300 * k, 0.4);
      }
      if (v == 4) for (let i = 0; i < 6; i++) call(
        i * 0.23, 0.14 + i * 0.008, path(0, (330 + i * 34) * k, 0.07, (480 + i * 60) * k, 0.18, (360 + i * 30) * k),
        0.5 + i * 0.09,
      );
      if (v == 5) for (let i = 0; i < 8; i++) call(
        i * 0.085 + (i > 3) * 0.2, 0.05, path(0, 3100 * k, 0.025, 2200 * k, 0.05, 2900 * k), 0.8,
      );
      if (v == 6) {
        call(0, 0.35, path(0, 1700 * k, 0.35, 700 * k), 1);
        call(0.5, 0.45, path(0, 1750 * k, 0.45, 640 * k), 0.7);
      }
      return done(o, 250, 0.05);
    });
    // Frösche in der Tropennacht
    def("frog", 4, 22050, (v) => {
      const o = new Spur(0.75),
        f = [620, 840, 480, 1050][v] * pm(0.05),
        n = [1, 2, 1, 3][v];
      for (let i = 0; i < n; i++)
        creak(0.2, path(0, 62, 0.2, 48), [f, 1, f * 2.1, 0.6], 8, 0.05)
          .mul((u) => pow(sin(PI * min(1, u / 0.2)), 0.7))
          .norm(1 - i * 0.2)
          .to(o, i * 0.24);
      return done(o, 200, 0.05);
    });
    // Eis: Risse laufen durch die Decke, hohe Töne kommen zuerst an
    def("ice", 3, 22050, (v) => {
      const o = new Spur(2);
      for (const [t, g] of v & 1 ? [[0, 1]] : [[0, 1], [rr(0.25, 0.5), 0.5]]) {
        tone(0.9, (u) => 230 + rr(5200, 5400) * exp(-u / 0.028)).env(0.001, 0.13).to(o, t, g * 0.7);
        puff(o, t, 3200, 0.7, 0.003, g * 0.5);
        thump(o, t + 0.02, 105, 0.05, 0.11, g * 0.6, 1.5);
      }
      const h = o.copy().lp(1500);
      for (let i = 0; i < 9; i++) h.to(o, 0.09 + i * 0.11 * pm(0.4), 0.2 * exp(-i / 4));
      return done(o, 60, 0.6);
    });
    // Lava: zähe Blasen platzen, Gas faucht
    def("lava", 4, 11025, () => {
      const o = new Spur(1.4);
      cloud(floor(rr(2, 5)), 0, 0.6, 1, (t) => {
        const f = rl(62, 150);
        bubble(o, t, f, rr(0.5, 1), 1.4);
        noise(0.3).lp(fall(1100, 260, 0.03)).env(0.002, 0.035).norm(0.5).to(o, t + 0.05);
      });
      noise(1.2).bp(1900, 0.7).mul(path(0, 0, 0.3, 1, 1.2, 0)).norm(0.13).to(o, 0.05);
      return done(o, 35, 0.35);
    });
    // Nebelhorn weit draußen
    def("foghorn", 3, 8000, (v) => {
      const L = 3.6,
        o = new Spur(L + 1),
        f = v ? 98 : 110,
        p = path(0, f * 0.96, 0.25, f, 2.3, f, 2.6, f * 0.74, L, f * 0.72);
      const s = tone(L, p, 1);
      tone(L, (t) => p(t) * 1.498, 1).to(s, 0, 0.5);
      s.lp(700).lp(900).mul(path(0, 0, 0.3, 1, 2.4, 0.9, 2.6, 0.7, L, 0));
      s.to(o);
      for (let i = 0; i < 7; i++) s.copy().lp(420).to(o, 0.17 + i * 0.13, 0.2 * exp(-i / 4));
      return done(o, 60, 0.9);
    });
    // Käuzchen
    def("owl", 3, 8000, (v) => {
      const o = new Spur(2.4),
        f = (v ? 410 : 372) * pm(0.02);
      for (const [t, s, g] of [
        [0, 0.42, 0.9],
        [0.95, 0.14, 0.5],
        [1.2, 0.8, 1],
      ])
        tone(s, (u) => f * (1 + 0.035 * sin(PI * (u / s))) * (1 + 0.012 * sin(TAU * 7 * u)))
          .mul((u) => pow(sin(PI * min(1, u / s)), 0.7))
          .to(o, t, g);
      return done(o, 150, 0.1);
    });
    // Rauschvorräte für die live gemischten Flächen
    def("air-pink", 1, 22050, () => seam(bed(5.3, 1, (x) => x.hp(60))));
    def("air-brown", 1, 11025, () => seam(bed(5.9, 2, (x) => x.lp(900)), 25));
    def("air-white", 1, 32000, () => seam(bed(3.1, 0, (x) => x.hp(500)), 300));

    // ---------- Schnittstelle der Werkbank ----------
    const hash = (s) => {
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
      return h;
    };
    /** Rechnet Fassung v des Bausteins k aus: { r: Abtastrate, d: 16-Bit-Werte }. Stille am Ende fällt weg. */
    const make = (k, v) => {
      R = P[k].r;
      s0 = (hash(k) + Math.imul(v + 1, 0x9e3779b1)) | 0;
      z();
      const o = P[k].f(v),
        x = o.d;
      let n = x.length;
      if (!o.ring) {
        while (n > 1 && abs(x[n - 1]) < 0.0012) n--;
        for (let i = 0, m = min(n, round(R * 0.002)); i < m; i++) x[n - 1 - i] *= i / m;
      }
      const d = new Int16Array(n);
      for (let i = 0; i < n; i++) d[i] = round(x[i] * 32767);
      return { r: R, d };
    };
    return { P, make };
  };

  // ==================================================================================================
  // Vorrechnen im Hintergrund. Der Vorrat liegt als 16-Bit-Werte bereit (halber Platz); was gespielt wird,
  // wandelt buffer() um und hält es in einem Umlaufspeicher.
  // ==================================================================================================
  const F = forge(), // hier nur für Namen und Rückfall, gerechnet wird im Worker
    bank = new Map(), // "baustein#fassung" → { r, d }
    warm = new Map(), // zuletzt gespielte AudioBuffer, ältester zuerst
    WARM = 8e6, // Bytes
    due = new Map(), // bestellt, aber noch nicht fertig: "baustein#fassung" → { p: Versprechen, ok }
    queue = [], // noch nicht angefangen: [baustein, fassung]
    cost = { ms: 0, block: 0, bytes: 0, warm: 0 };
  let crew = null, // laufende Worker
    lone = false; // Worker sind nicht erlaubt: im Hauptthread rechnen
  const id = (k, v) => k + "#" + v;
  function store(k, v, x) {
    bank.set(id(k, v), x);
    cost.bytes += x.d.byteLength;
    due.get(id(k, v))?.ok();
    due.delete(id(k, v));
  }
  /** AudioBuffer eines fertigen Bausteins */
  function buffer(k, v) {
    const n = id(k, v);
    let b = warm.get(n);
    if (b) warm.delete(n);
    else {
      const x = bank.get(n);
      if (!x) return null;
      b = new AudioBuffer({ length: x.d.length, numberOfChannels: 1, sampleRate: x.r });
      const c = b.getChannelData(0);
      for (let i = 0; i < c.length; i++) c[i] = x.d[i] / 32768;
      cost.warm += c.byteLength;
      for (const [o, y] of warm) {
        if (cost.warm < WARM) break;
        cost.warm -= y.length * 4;
        warm.delete(o);
      }
    }
    warm.set(n, b);
    return b;
  }
  /** Baustein sofort im Hauptthread rechnen (Rückfall und Tests) */
  function bakeHere(k, v) {
    if (!bank.has(id(k, v))) {
      const t = performance.now();
      store(k, v, F.make(k, v));
      const ms = performance.now() - t;
      cost.ms += ms;
      cost.block = Math.max(cost.block, ms);
    }
    return buffer(k, v);
  }
  /** Ohne Worker: ein Baustein nach dem anderen, dazwischen kommt der Browser zum Zug */
  function slowly() {
    if (!queue.length) return (crew = null);
    bakeHere(...queue.shift());
    setTimeout(slowly, 6);
  }
  function work() {
    if (crew) return;
    crew = [];
    if (lone) return slowly();
    const next = (w) => {
      const j = queue.shift();
      if (j) return w.postMessage(j);
      w.terminate();
      crew.splice(crew.indexOf(w), 1);
      if (!crew.length) crew = null;
    };
    const fail = () => {
      // Kein Worker erlaubt (oder abgestürzt): Offenes zurück auf die Liste und hier weitermachen
      if (lone) return;
      lone = true;
      for (const w of crew || []) w.terminate();
      crew = [];
      queue.length = 0;
      for (const x of due.keys()) queue.push([x.split("#")[0], +x.split("#")[1]]);
      slowly();
    };
    try {
      const url = URL.createObjectURL(
        new Blob(
          [
            `const F = (${forge})(), t = () => performance.now();
            onmessage = ({ data: [k, v] }) =>
              { const a = t(), r = F.make(k, v); postMessage([k, v, r, t() - a], [r.d.buffer]); };`,
          ],
          { type: "text/javascript" },
        ),
      );
      for (let i = clamp((navigator.hardwareConcurrency || 2) >> 1, 1, 3); i--; ) {
        const w = new Worker(url);
        crew.push(w);
        w.onmessage = ({ data: [k, v, r, ms] }) => {
          cost.ms += ms;
          if (!bank.has(id(k, v))) store(k, v, r);
          next(w);
        };
        w.onerror = (e) => (e.preventDefault(), fail());
        next(w);
      }
    } catch (x) {
      fail();
    }
  }
  /** Rechnet alle Klänge (oder nur die genannten) im Hintergrund vor. Hält, sobald alles da ist. */
  function ready(only) {
    const L = [],
      keys = only ? [].concat(only).flatMap(parts) : ORDER;
    const fresh = [];
    for (const k of new Set(keys))
      for (let v = 0; v < F.P[k].n; v++) {
        const x = id(k, v);
        if (bank.has(x)) continue;
        if (!due.has(x)) {
          const j = {};
          j.p = new Promise((ok) => (j.ok = ok));
          due.set(x, j);
          fresh.push([k, v]);
        }
        L.push(due.get(x).p);
      }
    // Einzeln Bestelltes drängelt sich vor
    only ? queue.unshift(...fresh) : queue.push(...fresh);
    if (queue.length) work();
    return Promise.all(L).then(() => true);
  }

  // ==================================================================================================
  // Klangtafel: Name → { v Lautstärke, p Wichtigkeit 1–9, h Hallanteil, l Schichten, … }
  //   Schicht [Baustein, { at Beginn, g Stärke, r Tempo, n Anzahl, gap Abstand, w Breite (zwei Fassungen links
  //   und rechts), x Streuung im Raum, j Tonstreuung, f Höhengrenze in Hz, cut Dauer (s), rev Drehzahl [Stand, Fahrt],
  //   go nur in Fahrt, gear schaltet unterwegs einmal }]; Paare [a, b] werden gewürfelt.
  //   duck [Rest, Sekunden]: Musik weicht aus · loop: Schichten der Schleife · fly: zieht vorbei · sec: Fahrtdauer
  // ==================================================================================================
  const ui = (v, l, o) => ({ v, p: 5, h: 0, l: [[l]], bus: "ui", ...o }),
    one = (v, p, h, l, o) => ({ v, p, h, l: typeof l == "string" ? [[l]] : l, ...o }),
    move = (v, h, loop, o) => ({ v, p: 2, h, loop, sec: 1.5, ...o });
  const T = {
    // Bedienung
    hover: ui(0.1, "hover", { p: 2 }),
    select: ui(0.15, "select"),
    order: ui(0.19, "order"),
    undo: ui(0.17, "undo"),
    deny: ui(0.2, "deny"),
    confirm: ui(0.22, "confirm"),
    end: ui(0.24, "end", { h: 0.1, p: 7 }),
    open: ui(0.16, "open"),
    close: ui(0.17, "close"),
    tab: ui(0.14, "tab"),
    tick: ui(0.12, "tick", { p: 2 }),
    type: ui(0.1, "type", { p: 2 }),
    page: ui(0.19, "page"),
    stamp: ui(0.3, "stamp", { h: 0.06, p: 7 }),
    // Waffen
    rifle: one(0.62, 4, 0.12, [
      ["rifle", { n: [3, 5], gap: [0.06, 0.2], x: 0.3, g: [0.7, 1] }],
      ["tail-s", { g: 0.3, w: 0.8, at: 0.12 }],
      ["brass", { g: 0.035, at: 0.3 }],
    ]),
    mg: one(0.68, 4, 0.12, [
      ["mg", { n: [7, 8], gap: [0.091, 0.099] }],
      ["tail-s", { g: 0.32, w: 0.8, at: 0.3 }],
      ["tail-s", { g: 0.34, w: 0.8, at: 0.68 }],
      ["brass", { g: 0.05, at: [0.3, 0.4] }],
    ]),
    autocannon: one(0.8, 5, 0.14, [
      ["flak", { n: [3, 4], gap: [0.15, 0.165], r: 1.08 }],
      ["tail-m", { g: 0.3, w: 0.8, at: 0.3, r: 1.1 }],
      ["brass", { g: 0.04, at: 0.45, r: 0.7 }],
    ]),
    launcher: one(0.8, 5, 0.14, [["launcher"], ["tail-s", { g: 0.34, w: 0.8 }]]),
    "cannon-s": one(0.85, 6, 0.16, [
      ["cannon-s"],
      ["tail-m", { g: 0.34, w: 0.8, r: 1.15 }],
      ["breech", { g: 0.05, at: [0.4, 0.5], r: 1.2 }],
    ]),
    "cannon-m": one(0.95, 6, 0.2, [
      ["cannon-m"],
      ["cannon-m", { g: 0.13, at: [0.24, 0.33], f: 1100, x: 0.8 }],
      ["tail-m", { g: 0.42, w: 0.8 }],
      ["breech", { g: 0.07, at: [0.55, 0.65] }],
    ], { duck: [0.7, 0.4] }),
    "cannon-l": one(1, 7, 0.24, [
      ["cannon-l"],
      ["cannon-l", { g: 0.15, at: [0.36, 0.46], f: 800, x: 0.8 }],
      ["tail-l", { g: 0.46, w: 0.85, r: 1.1 }],
      ["breech", { g: 0.08, at: [0.8, 0.95], r: 0.8 }],
    ], { duck: [0.6, 0.6] }),
    behemoth: one(1.12, 8, 0.3, [
      ["cannon-l", { n: 2, gap: [0.15, 0.2], r: 0.84, x: 0.4 }],
      ["howitzer", { g: 0.6 }],
      ["tail-l", { g: 0.55, w: 0.9 }],
      ["debris", { g: 0.07, at: 0.3 }],
      ["breech", { g: 0.08, at: [1.1, 1.3], r: 0.62 }],
    ], { duck: [0.5, 1] }),
    flak: one(0.85, 5, 0.14, [
      ["flak", { n: [4, 5], gap: [0.128, 0.142] }],
      ["tail-m", { g: 0.3, w: 0.8, at: 0.4 }],
      ["airburst", { g: [0.09, 0.15], n: [3, 4], gap: [0.1, 0.17], at: 0.75, x: 0.7 }],
    ]),
    sam: one(0.64, 6, 0.2, [["sam"], ["tail-m", { g: 0.35, w: 0.8 }]]),
    howitzer: one(0.95, 7, 0.28, [
      ["howitzer", { n: 3, gap: [0.15, 0.24], x: 0.5, g: [0.8, 1] }],
      ["tail-l", { g: 0.42, w: 0.9, at: 0.05 }],
      ["tail-l", { g: 0.3, w: 0.9, at: 0.4 }],
      ["shell", { g: 0.12, n: 3, gap: [0.15, 0.24], at: 0.12, x: 0.6 }],
    ], { duck: [0.55, 0.9] }),
    rockets: one(0.6, 6, 0.24, [
      ["rocket", { n: [7, 8], gap: [0.11, 0.17], x: 0.6, g: [0.7, 1], j: 0.06 }],
      ["tail-m", { g: 0.3, w: 0.9, at: 0.3 }],
      ["tail-m", { g: 0.3, w: 0.9, at: 1 }],
    ], { duck: [0.65, 1.2] }),
    pods: one(0.56, 5, 0.18, [
      ["rocket", { n: 4, gap: [0.09, 0.13], x: 0.5, r: 1.2, g: [0.7, 1] }],
      ["tail-s", { g: 0.3, w: 0.8, at: 0.2 }],
    ]),
    naval: one(1, 9, 0.4, [
      ["naval", { n: 3, gap: [0.03, 0.07], x: 0.5 }],
      ["tail-xl", { g: 0.6, w: 1, at: 0.03 }],
      ["deck", { g: 0.14, w: 0.8, at: 0.2 }],
      // Die Küste wirft die Salve zurück
      ["naval", { g: 0.5, w: 0.9, at: [1.05, 1.35], f: 480, r: 0.9 }],
    ], { duck: [0.35, 1.6] }),
    torpedo: one(0.7, 5, 0.12, [["torpedo"], ["splash-s", { g: 0.3, at: 0.1, r: 0.85 }]]),
    charge: one(0.9, 6, 0.2, [
      ["mortar", { g: 0.8 }],
      ["splash-s", { g: 0.35, at: 0.5 }],
      ["deep", { at: 1.05 }],
      ["splash-l", { g: 0.3, at: 1.16 }],
    ], { duck: [0.6, 1.8] }),
    bomb: one(0.4, 5, 0.14, [
      ["breech", { g: 0.3, r: 0.8 }],
      ["whistle", { n: 3, gap: [0.07, 0.13], g: [0.5, 0.9], x: 0.5, at: 0.05 }],
    ]),
    jetgun: one(0.6, 6, 0.16, [["jetgun"], ["tail-m", { g: 0.36, w: 0.9, at: 0.45, r: 1.1 }]]),
    beast: one(0.95, 8, 0.3, [["beast"], ["splash-l", { g: 0.32, at: 0.55 }]], { duck: [0.5, 1] }),
    // Einschläge
    "boom-s": one(0.8, 5, 0.16, [
      ["boom-s"],
      ["dirt", { g: 0.4, at: 0.015, w: 0.7 }],
      ["tail-m", { g: 0.32, w: 0.8 }],
      ["debris", { g: 0.17, at: 0.14, r: 1.15, w: 0.8 }],
    ], { duck: [0.75, 0.3] }),
    "boom-m": one(0.95, 7, 0.22, [
      ["boom-m"],
      ["crash", { g: 0.16, at: 0.03, r: 0.8 }],
      ["tail-l", { g: 0.42, w: 0.85 }],
      ["debris", { g: 0.2, at: 0.2, w: 0.8 }],
    ], { duck: [0.55, 0.7] }),
    "boom-l": one(1, 9, 0.32, [
      ["boom-l"],
      ["crash", { g: 0.2, at: 0.05, r: 0.7 }],
      ["tail-xl", { g: 0.55, w: 1 }],
      ["debris", { g: 0.22, at: 0.3, w: 0.8, r: 0.9 }],
      ["debris", { g: 0.12, at: 1, w: 1, r: 0.8 }],
    ], { duck: [0.35, 1.5] }),
    airburst: one(0.6, 4, 0.25, [["airburst"], ["tail-s", { g: 0.3, w: 0.9 }]]),
    "splash-s": one(0.6, 4, 0.12, "splash-s"),
    "splash-l": one(0.85, 6, 0.2, "splash-l"),
    clang: one(0.55, 4, 0.12, "clang"),
    dirt: one(0.5, 3, 0.06, "dirt"),
    collapse: one(0.85, 7, 0.22, [["collapse"], ["debris", { g: 0.12, at: 0.5, w: 0.8 }]], { duck: [0.6, 1.2] }),
    crash: one(
      0.9, 7, 0.22, [["boom-m", { g: 0.75 }], ["crash", { at: 0.02, g: 0.9 }], ["tail-l", { g: 0.36, w: 0.9 }]],
      { duck: [0.55, 0.9] },
    ),
    sink: one(
      0.8, 7, 0.24,
      [["boom-m", { g: 0.7, r: 0.95 }], ["tail-l", { g: 0.35, w: 0.9 }], ["sink", { at: 0.25, g: 0.7 }]],
      { duck: [0.6, 1.2] },
    ),
    bigsink: one(0.95, 9, 0.35, [
      ["boom-l", { g: 0.85 }],
      ["tail-xl", { g: 0.5, w: 1 }],
      ["groan", { at: 0.35, g: 0.62 }],
      ["bigsink", { at: 0.35, g: 0.55 }],
    ], { duck: [0.4, 3.5] }),
    debris: one(0.35, 2, 0.1, [["debris", { w: 0.7 }]]),
    shells: one(0.1, 2, 0.06, "brass"),
    reload: one(0.16, 3, 0.08, "breech"),
    // Bewegung
    steps: move(0.3, 0.03, [["boots", { rev: [1, 1] }]], { sec: 1.3 }),
    wheels: move(0.36, 0.04, [
      ["truck", { g: 0.62, r: 1.3, gear: 1 }],
      ["gravel", { g: 0.8, r: 1.15, rev: [0.6, 1.05], go: 1 }],
    ]),
    tracks: move(0.42, 0.06, [["diesel", { g: 0.6 }], ["tread", { g: 0.95, rev: [0.6, 1.05], go: 1 }]]),
    heavy: move(0.5, 0.08, [
      ["diesel-l", { g: 0.7, r: 0.94 }],
      ["tread", { g: 1.25, r: 0.62, rev: [0.6, 1.05], go: 1 }],
    ], { p: 3 }),
    hovercraft: move(0.38, 0.06, [["fan"], ["spray", { g: 0.4, go: 1 }]]),
    rotor: move(0.45, 0.1, [["blades"], ["turbine", { g: 0.22 }]], { fly: 0.05, sec: 2 }),
    prop: move(0.36, 0.1, [["radial"]], { fly: 0.07, sec: 2 }),
    drone: move(
      0.16, 0.06, [["radial", { r: 2.4, g: 0.7 }], ["turbine", { g: 0.2, r: 0.8 }]], { fly: 0.05, sec: 1.7 },
    ),
    bomber: move(
      0.45, 0.14, [["radial", { r: 0.64 }], ["jet", { g: 0.4, r: 0.55 }]], { fly: 0.05, sec: 2.6, p: 3 },
    ),
    jet: move(0.5, 0.18, [["jet"]], { fly: 0.13, sec: 2.3, p: 3 }),
    boat: move(0.38, 0.05, [["marine", { g: 0.3, r: 1.2 }], ["chop", { g: 1.2, rev: [0.85, 1.1], go: 1 }]]),
    ship: move(0.42, 0.08, [["screw"], ["wash", { g: 0.6, rev: [0.8, 1], go: 1 }]], { sec: 2 }),
    sub: move(0.34, 0.12, [["hum"], ["fizz", { g: 0.3, go: 1 }]], { sec: 1.8 }),
    dive: {
      ...move(0.4, 0.16, [["hum", { g: 0.7, r: 0.8 }], ["fizz", { g: 0.6 }]]),
      l: [["vent"], ["lap", { g: 0.4, at: 1.2 }]],
      p: 3,
    },
    swim: move(0.6, 0.2, [["swim"], ["wash", { g: 0.4, r: 0.6 }]], { sec: 2.2, p: 3 }),
    // Ereignisse
    capture: one(0.5, 6, 0.12, [
      ["breach"],
      ["boots", { g: 0.35, at: 0.12, cut: 0.5 }],
      ["flag", { g: 0.6, at: 0.42 }],
      ["stamp", { g: 0.5, at: 1.5 }],
    ]),
    flag: one(0.34, 4, 0.08, "flag"),
    build: one(0.34, 4, 0.1, "build"),
    coin: one(0.2, 4, 0.05, "coin"),
    heal: one(0.28, 4, 0.06, "heal"),
    star: one(0.24, 5, 0.16, "star"),
    medal: one(0.26, 6, 0.2, [["star", { r: 0.8 }], ["stamp", { g: 0.35, at: 0.01 }]], { bus: "ui" }),
    name: one(0.26, 5, 0.1, "name"),
    dig: one(0.3, 3, 0.05, "dig"),
    signal: one(0.36, 5, 0.24, "flare"),
    "crate-fall": one(0.3, 3, 0.1, "chute"),
    "crate-land": one(0.5, 4, 0.1, [["crate"], ["dirt", { g: 0.35 }]]),
    "crate-open": one(0.4, 4, 0.08, "crowbar"),
    ruin: one(0.36, 4, 0.14, "rubble"),
    ambush: one(0.55, 6, 0.14, "ambush"),
    siren: one(0.4, 6, 0.3, "siren"),
    siege: one(
      0.6, 7, 0.26, [["ram", { n: 3, gap: [0.5, 0.58] }], ["alarm", { g: 0.3, at: 0.1 }]], { duck: [0.65, 1.4] },
    ),
    relief: one(0.45, 6, 0.22, [["unbar"], ["bell", { g: 0.16, at: 0.75, r: 0.84 }]]),
    radio: one(0.2, 4, 0, "radio", { bus: "ui" }),
    "power-league": one(0.75, 8, 0.3, "power-league", { duck: [0.5, 1.4] }),
    "power-pact": one(0.75, 8, 0.3, "power-pact", { duck: [0.5, 1.4] }),
    stun: one(0.5, 6, 0.14, "stun"),
    reveal: one(0.2, 6, 0.24, "reveal"),
    defect: one(0.45, 6, 0.16, "defect"),
    // Gezeiten und Wetter
    bell: one(0.34, 7, 0.24, [
      ["bell", { n: 3, gap: [0.85, 1.35], g: [0.45, 1], j: 0.004 }],
      ["slosh", { g: 0.22, at: 0.2 }],
    ]),
    ebb: one(0.45, 6, 0.14, [["ebb", { w: 0.8 }]]),
    flood: one(0.6, 6, 0.18, [["flood", { w: 0.8 }]]),
    wave: one(0.95, 8, 0.3, [["wave", { w: 0.8 }], ["splash-l", { g: 0.3, at: 1.6 }]], { duck: [0.45, 2.6] }),
    "thunder-near": one(
      0.95, 7, 0.34, [["thunder-near"], ["thunder-far", { g: 0.5, at: 0.9, w: 0.9 }]], { duck: [0.5, 1.6] },
    ),
    "thunder-far": one(0.5, 3, 0.3, [["thunder-far", { w: 0.9 }]]),
    omen: one(0.7, 8, 0.4, "omen", { duck: [0.4, 3.4] }),
    roar: one(1, 9, 0.45, [["roar"], ["splash-l", { g: 0.2, at: 1.1 }]], { duck: [0.35, 2.6] }),
    // Einzelne Stimmen der Umgebung, auch für Titel- und Zwischenszenen
    gull: one(0.16, 2, 0.3, "gull"),
    foghorn: one(0.22, 3, 0.5, "foghorn"),
    lap: one(0.16, 1, 0.08, "lap"),
    surf: one(0.34, 1, 0.12, [["surf", { w: 0.7 }]]),
  };
  for (const [w, v] of Object.entries({
    holt: 0.11, okoro: 0.1, reyes: 0.095, finch: 0.15, stahl: 0.14, brandt: 0.13, nyx: 0.12, pell: 0.14,
  }))
    T["blip-" + w] = one(v, 3, 0, "blip-" + w, { bus: "ui" });
  // „hover“ ist die Bedienung; als Schleife oder Ort auf der Karte ist das Luftkissenboot gemeint
  const ALIAS = { hover: "hovercraft" };

  /** Alle Bausteine eines Klangs */
  const parts = (n) => (T[n] ? [...(T[n].l || []), ...(T[n].loop || [])].map((x) => x[0]) : F.P[n] ? [n] : []);
  // Reihenfolge des Vorrechnens: erst Bedienung, dann wie in der Tafel, zuletzt die Umgebung
  const ORDER = [...new Set([
    ...Object.keys(T).sort((a, b) => (T[b].bus == "ui") - (T[a].bus == "ui")).flatMap(parts),
    ...Object.keys(F.P),
  ])];

  // ==================================================================================================
  // Abspielen
  // ==================================================================================================
  const MAX = 24, // Stimmen gleichzeitig
    dice = Snd.dice(20260),
    last = new Map(); // zuletzt benutzte Fassung je Schicht
  const roll = (x) => (Array.isArray(x) ? x[0] + (x[1] - x[0]) * dice() : x),
    clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  /** Eine Fassung wählen. Wer fragt (Schicht oder Name), bekommt nie zweimal dieselbe hintereinander. */
  function pick(k, who = k) {
    const n = F.P[k].n,
      o = last.get(who),
      v = o == null ? Math.floor(dice() * n) : (o + 1 + Math.floor(dice() * (n - 1))) % n,
      b = buffer(k, v);
    if (b) last.set(who, v);
    return b;
  }
  /** Liegen alle Fassungen eines Bausteins bereit? */
  const whole = (k) => {
    let v = F.P[k].n;
    while (v-- && bank.has(id(k, v)));
    return v < 0;
  };
  /** Sind alle Bausteine eines Klangs fertig gerechnet? */
  const there = (n) => T[n].ok || (T[n].ok = parts(n).every(whole));
  /** Zustand je Mischpult: laufende Stimmen, Schleifen, Umgebung */
  const seats = new WeakMap();
  function seat(D) {
    let S = seats.get(D);
    if (!S) seats.set(D, (S = { D, vs: [], loops: new Map(), air: null }));
    return S;
  }
  const gain = (X, v, to) => {
    const n = X.createGain();
    n.gain.value = v;
    if (to) n.connect(to);
    return n;
  };
  const panner = (X, p, to) => {
    const n = X.createStereoPanner();
    n.pan.value = clamp(p, -1, 1);
    n.connect(to);
    return n;
  };
  /** Weg in den Hall; jede Gruppe hat einen eigenen, der ihrem Lautstärkeregler folgt */
  const send = (S, bus) => S.D.wet[bus];
  /** Weg eines Klangs ins Mischpult: head (Lautstärke) → Entfernung (Höhen weg) → gate (Ausblenden) → Richtung →
   *  Gruppe, dazu Hall. far 0 = nah … 1 = fern: weniger Höhen, mehr Raum */
  function strip(S, K, { pan = 0, far = 0 }, v) {
    const X = S.D.ctx,
      bus = K.bus || "sfx",
      out = panner(X, pan, S.D[bus]),
      gate = gain(X, 1, out),
      head = gain(X, v);
    let tip = head;
    if (far > 0.12) {
      const f = X.createBiquadFilter();
      f.type = "lowpass";
      f.Q.value = 0.4;
      f.frequency.value = 16000 * Math.pow(0.045, far);
      tip = tip.connect(f);
    }
    tip.connect(gate);
    if (K.h) gate.connect(gain(X, K.h * (1 + far), send(S, bus)));
    return { head, gate, out };
  }
  /** Eine Schicht einplanen, liefert das Ende. srcs sammelt die Quellen. */
  function layer(S, l, head, t, rate, srcs) {
    const [k, q = {}] = l,
      X = S.D.ctx,
      n = Math.round(roll(q.n || 1));
    let end = t;
    t += roll(q.at || 0);
    for (let i = 0; i < n; i++, t += roll(q.gap || 0))
      for (const side of q.w ? [-1, 1] : [0]) {
        const b = pick(k, l);
        if (!b) continue;
        const s = X.createBufferSource(),
          r = rate * roll(q.r || 1) * (1 + (dice() * 2 - 1) * (q.j ?? 0.03)),
          p = side * (q.w || 0) + (q.x ? (dice() * 2 - 1) * q.x : 0);
        let to = p ? panner(X, p, head) : head;
        if (q.f) {
          const f = X.createBiquadFilter();
          f.type = "lowpass";
          f.frequency.value = q.f;
          f.connect(to);
          to = f;
        }
        s.buffer = b;
        s.playbackRate.value = r;
        const g = gain(X, roll(q.g ?? 1) * (side ? 0.72 : 1), to);
        s.connect(g);
        s.start(t);
        if (q.cut) {
          g.gain.setTargetAtTime(0, t + q.cut - 0.09, 0.03);
          s.stop(t + q.cut);
        }
        srcs.push(s);
        end = Math.max(end, t + (q.cut || b.duration / r));
      }
    return end;
  }
  /** Stimme ab t in sec Sekunden ausblenden und freigeben */
  function hush(S, V, t, sec = 0.03) {
    V.end = Math.min(V.end, t);
    V.gate.gain.cancelScheduledValues(t);
    V.gate.gain.setTargetAtTime(0, t, sec / 3);
    for (const s of V.srcs)
      try {
        s.stop(t + sec * 2);
      } catch (x) {}
  }
  /** Längste mögliche Dauer eines Klangs in Sekunden (sobald er vorgerechnet ist) */
  function span(n) {
    const K = T[n],
      hi = (x) => (Array.isArray(x) ? x[1] : x),
      lo = (x) => (Array.isArray(x) ? x[0] : x);
    if (!K.l || K.len) return K.len || K.sec;
    let sec = 0;
    for (const [k, q = {}] of K.l) {
      const L = Array.from({ length: F.P[k].n }, (_, v) => bank.get(id(k, v))).map((x) => (x ? x.d.length / x.r : 0)),
        len = q.cut || Math.max(...L) / lo(q.r || 1) / 0.95;
      sec = Math.max(sec, hi(q.at || 0) + (hi(q.n || 1) - 1) * hi(q.gap || 0) + len);
    }
    if (there(n)) K.len = sec;
    return sec;
  }
  /** Platz für eine Stimme der Wichtigkeit p von t bis e? Geplante Stimmen zählen mit. Notfalls weichen die
   *  unwichtigsten, bei Gleichstand die ältesten. */
  function room(S, p, t, e) {
    const out = new Set();
    S.vs = S.vs.filter((v) => v.end > S.D.ctx.currentTime && v.end > v.t);
    for (;;) {
      const on = S.vs.filter((v) => v.end > t && v.t < e && !out.has(v)),
        // Am vollsten ist es immer dann, wenn gerade eine Stimme einsetzt
        full = [t, ...on.map((v) => v.t)]
          .filter((m) => m >= t)
          .map((m) => on.filter((v) => v.t <= m && v.end > m))
          .find((L) => L.length >= MAX);
      if (!full) break;
      const x = full.reduce((a, b) => (b.p < a.p || (b.p == a.p && b.t < a.t) ? b : a));
      if (x.p > p) return false;
      out.add(x);
    }
    for (const x of out) hush(S, x, Math.max(x.t, t));
    return true;
  }
  /** Größte Zahl gleichzeitig klingender Stimmen, laufend oder geplant */
  const crowd = (S) => Math.max(0, ...S.vs.map((a) => S.vs.filter((b) => b.t <= a.t && b.end > a.t).length));
  /** Klang spielen. o: gain, pan -1…1, rate, delay (s), far 0…1, sec (Dauer einer Fahrt), D (Mischpult, sonst live).
   *  Liefert { stop(sec), end } oder null, wenn nichts klingt. */
  function play(name, o = {}) {
    const D = o.D || Snd.live,
      K = T[name];
    if (!K || !D || (D == Snd.live && Snd.quiet)) return null;
    const S = seat(D),
      X = D.ctx,
      v = K.v * (o.gain ?? 1);
    if (!(v > 0.0005)) return null;
    // Angehaltener Ton (Tab im Hintergrund): nicht ansammeln, sonst knallt beim Aufwachen alles auf einmal
    if (D == Snd.live && X.state != "running" && S.vs.length > 1) return null;
    if (!there(name)) {
      // Noch nicht vorgerechnet: vorziehen und nachreichen, wenn es schnell genug geht. Der Rest folgt gleich mit,
      // falls niemand ready() aufgerufen hat.
      const t = performance.now();
      if (!o.late) ready(name).then(() => performance.now() - t < 160 && play(name, { ...o, late: 1 }));
      ready();
      return null;
    }
    const t = X.currentTime + (o.delay || 0) + 0.004,
      twin = S.vs.find((w) => w.name == name && Math.abs(w.t - t) < 0.028);
    if (twin) {
      // Derselbe Klang im selben Augenblick: eine Stimme, etwas lauter
      twin.up = Math.min(twin.up * 1.16, 1.7);
      twin.gate.gain.setTargetAtTime(twin.up, Math.max(t, twin.t), 0.004);
      return twin.api;
    }
    if (!room(S, K.p, t, t + (o.sec || span(name)) / (o.rate || 1))) return null;
    const V = { name, p: K.p, t, v, up: 1, srcs: [], end: t, ...strip(S, K, o, v) };
    if (K.l) for (const l of K.l) V.end = Math.max(V.end, layer(S, l, V.head, t, o.rate || 1, V.srcs));
    else V.end = trip(S, K, V, o, t);
    if (!V.srcs.length) return null;
    V.api = { stop: (sec = 0.08) => hush(S, V, X.currentTime, sec), end: V.end };
    // Aufräumen, wenn die letzte Quelle verstummt ist
    let n = V.srcs.length;
    for (const s of V.srcs) s.onended = () => --n || (V.gate.disconnect(), V.out.disconnect());
    S.vs.push(V);
    if (K.duck && D == Snd.live) {
      const g = clamp((o.gain ?? 1) * (1 - (o.far || 0) * 0.7), 0, 1);
      if (g > 0.25) setTimeout(() => Snd.duck(1 - (1 - K.duck[0]) * g, K.duck[1]), (o.delay || 0) * 1000);
    }
    return V.api;
  }
  /** Quelle einer Schleife an zufälliger Stelle starten */
  function spin(X, l, to, rate, srcs) {
    const [k, q = {}] = l,
      b = pick(k, l);
    if (!b) return null;
    const s = X.createBufferSource();
    s.buffer = b;
    s.loop = true;
    s.r = (q.r || 1) * (1 + (dice() * 2 - 1) * 0.025);
    s.playbackRate.value = s.r * rate;
    const g = gain(X, q.g ?? 1, to);
    s.connect(g);
    srcs.push(s);
    return { s, g, at: dice() * b.duration };
  }
  /** Kurze Fahrt aus den Schleifen: anfahren, fahren, ausrollen. Flieger ziehen vorbei und fallen dabei im Ton. */
  function trip(S, K, V, o, t) {
    const X = S.D.ctx,
      sec = o.sec || K.sec,
      dir = dice() < 0.5 ? -1 : 1,
      N = 24,
      curve = (f) => Float32Array.from({ length: N }, (_, i) => f(i / (N - 1))),
      bell = (x) => Math.pow(Math.sin(Math.PI * Math.pow(x, 0.85)), 1.6), // Vorbeiflug
      drive = (x) => Math.min(1, (x * sec) / 0.22, ((1 - x) * sec) / 0.4); // Anfahren und Ausrollen
    V.head.gain.setValueCurveAtTime(
      curve((x) => V.v * (K.fly ? bell(x) : Math.sqrt(Math.max(0, drive(x))))),
      t,
      sec,
    );
    if (K.fly) V.out.pan.setValueCurveAtTime(
      curve((x) => clamp((o.pan || 0) + (x - 0.5) * 0.9 * dir, -1, 1)),
      t,
      sec,
    );
    for (const l of K.loop) {
      const q = l[1] || {},
        [a, b] = q.rev || [0.8, 1.06],
        L = spin(X, l, V.head, o.rate || 1, V.srcs);
      if (!L) continue;
      const r = L.s.r * (o.rate || 1),
        pull = (x) => Math.sqrt(Math.max(0, drive(x))),
        rev = K.fly
          ? (x) => 1 - K.fly * Math.tanh((x - 0.5) * 7)
          : q.gear
            ? (x) => (x < 0.42 ? 0.62 + 1.2 * x : 0.78 + 0.5 * Math.min(0.5, x - 0.42)) * (0.75 + 0.25 * pull(x))
            : (x) => a + (b - a) * pull(x);
      L.s.playbackRate.setValueCurveAtTime(curve((x) => r * rev(x)), t, sec);
      // Beim Schalten nimmt der Fahrer kurz Gas weg
      if (q.gear) L.g.gain.setValueCurveAtTime(curve((x) => q.g * (Math.abs(x - 0.42) < 0.045 ? 0.35 : 1)), t, sec);
      if (q.go && !K.fly) L.g.gain.setValueCurveAtTime(curve((x) => (q.g ?? 1) * Math.max(0, drive(x))), t, sec);
      L.s.start(t, L.at);
      L.s.stop(t + sec + 0.02);
    }
    return t + sec;
  }
  /** Klang an einem Kartenfeld: Richtung und Entfernung nach der Kamera */
  function at(name, c, r, o = {}) {
    const E = ear(c, r),
      g = (o.gain ?? 1) * E.gain;
    return g < 0.02 ? null : play(
      ALIAS[name] || name,
      { ...o, pan: clamp((o.pan || 0) + E.pan, -1, 1), gain: g, far: 1 - clamp(E.gain, 0, 1) },
    );
  }
  function ear(c, r) {
    const V = typeof View == "undefined" ? null : View,
      e = V?.ear?.(c, r);
    return { pan: e?.pan || 0, gain: e?.gain ?? 1 };
  }
  /** Schleife id an- oder abstellen, z. B. für ein fahrendes Fahrzeug. Erneutes Anstellen regelt nur nach:
   *  o: gain, pan, rate, far, c/r (Kartenfeld, folgt der Kamera), fade (s) */
  function loop(key, name, on = true, o = {}) {
    const D = o.D || Snd.live;
    if (!D) return null;
    const S = seat(D),
      X = D.ctx,
      t = X.currentTime,
      old = S.loops.get(key);
    name = ALIAS[name] || name;
    const K = T[name];
    if (!on || (old && old.name != name) || !K?.loop) {
      if (old) {
        hush(S, old, t, o.fade ?? 0.35);
        S.loops.delete(key);
      }
      if (!on || !K?.loop) return null;
    }
    const E = o.c == null ? { pan: 0, gain: 1 } : ear(o.c, o.r),
      pan = clamp((o.pan || 0) + E.pan, -1, 1),
      v = K.v * (o.gain ?? 1) * E.gain,
      rate = o.rate || 1;
    let L = S.loops.get(key);
    if (L) {
      L.head.gain.setTargetAtTime(v, t, 0.08);
      L.out.pan.setTargetAtTime(pan, t, 0.08);
      for (const s of L.srcs) s.playbackRate.setTargetAtTime(s.r * rate, t, 0.15);
      return L.api;
    }
    if (S.loops.size > 11 || (D == Snd.live && Snd.quiet)) return null;
    if (!there(name)) {
      ready(name);
      return null;
    }
    L = {
      name, srcs: [], end: Infinity,
      ...strip(S, K, { pan, far: o.far ?? (o.c == null ? 0 : 1 - clamp(E.gain, 0, 1)) }, 0),
    };
    for (const l of K.loop) {
      const x = spin(X, l, L.head, rate, L.srcs);
      if (x) x.s.start(t, x.at);
    }
    L.head.gain.setTargetAtTime(v, t, (o.fade ?? 0.25) / 2);
    let n = L.srcs.length;
    for (const s of L.srcs) s.onended = () => --n || (L.gate.disconnect(), L.out.disconnect());
    L.api = { stop: (sec) => loop(key, name, false, { D, fade: sec }) };
    S.loops.set(key, L);
    return L.api;
  }

  // ==================================================================================================
  // Umgebung: Flächen aus gefiltertem Rauschen und kurzen Schleifen, die links und rechts verschieden lang sind
  // und unabhängig wandern, dazu gewürfelte Einzelereignisse. Dadurch wiederholt sich nie etwas hörbar.
  // ==================================================================================================
  const WIND = { clear: 0.2, rain: 0.36, storm: 1, fog: 0.08, snow: 0.42, dust: 0.8 },
    WET = { rain: 0.7, storm: 1 };
  /** Aus dem Spielzustand abgeleitete Größen, alle 0 … 1 */
  function mood({ tide = 0, wx = "clear", night = false, biome = "temperate", zoom = 0.5 }) {
    const near = clamp(zoom, 0, 1),
      base = biome == "arctic" ? 0.2 : biome == "desert" ? 0.1 : 0,
      gale = clamp((WIND[wx] ?? 0.2) + base + (1 - near) * 0.12, 0, 1);
    return {
      flood: clamp((tide + 1) / 2, 0, 1),
      ebb: clamp(-tide, 0, 1),
      near,
      gale,
      wet: WET[wx] || 0,
      storm: +(wx == "storm"),
      snow: +(wx == "snow"),
      dust: +(wx == "dust"),
      fog: +(wx == "fog"),
      fair: wx == "clear" ? 1 : wx == "fog" ? 0.4 : wx == "rain" ? 0.25 : 0,
      day: night ? 0 : 1,
      night: night ? 1 : 0,
      [biome]: 1,
    };
  }
  const is = (s, b) => s[b] || 0;
  // Flächen: [Quelle, Filter, Tonlage(s) [von, bis] in Hz, Güte, leisester Anteil, Wechsel (s), Böigkeit 0–1,
  //   Pegel(s)]; s = mood(…)
  const BEDS = {
    deep: [
      "air-brown", "lowpass", () => [70, 130], 0.5, 0.4, 5, 0.2,
      (s) => 0.08 + 0.09 * s.flood + 0.33 * s.storm,
    ],
    sea: [
      "air-pink", "bandpass", (s) => [220 + 240 * s.flood, 380 + 900 * s.flood], 0.4, 0.35, 4, 0.1,
      (s) => 0.065 + 0.12 * s.flood * (0.5 + 0.5 * s.near) + 0.15 * s.storm,
    ],
    wind: [
      "air-pink", "bandpass", (s) => [150 + 130 * s.gale, 420 + 700 * s.gale], 0.8, 0.12, 2.4, 0.85,
      (s) => 1.15 * Math.pow(s.gale, 1.4) * (1 - 0.18 * s.storm),
    ],
    howl: [
      "air-pink", "bandpass", (s) => (is(s, "arctic") ? [560, 1500] : [320, 860]), 14, 0.05, 1.9, 0.8,
      (s) => (is(s, "arctic") ? 1.1 + 0.9 * s.gale : 3.4 * Math.max(0, s.gale - 0.4)),
    ],
    rain: [
      "rain", "lowpass", (s) => [4200 + 5000 * s.near, 7000 + 7000 * s.near], 0.4, 0.62, 3, 0.4,
      (s) => 0.36 * s.wet,
    ],
    sand: ["air-white", "bandpass", () => [2100, 5600], 1, 0.06, 1.5, 0.9, (s) => 0.52 * s.dust],
    hush: ["air-white", "bandpass", () => [900, 1700], 0.4, 0.4, 5, 0.3, (s) => 0.05 * s.snow],
    mud: ["mud", "highpass", () => [250, 400], 0.5, 0.4, 6, 0, (s) => 0.17 * s.ebb * s.near * (1 - s.wet)],
    crickets: [
      "cricket", "lowpass", () => [5000, 7000], 0.5, 0.4, 7, 0,
      (s) => s.night * (0.35 + 0.65 * s.near) * Math.min(1, s.fair + 0.1) *
        (0.09 * is(s, "temperate") + 0.13 * is(s, "tropic") + 0.06 * is(s, "desert")),
    ],
    cicadas: [
      "cicada", "lowpass", () => [5000, 7500], 0.5, 0.15, 6, 0,
      (s) => 0.1 * s.day * s.fair * is(s, "tropic") * (0.3 + 0.7 * s.near),
    ],
    magma: ["air-brown", "lowpass", () => [48, 105], 0.7, 0.1, 3, 0, (s) => 0.62 * is(s, "volcanic")],
  };
  // Ereignisse: [Baustein, Abstand(s) [von, bis] in Sekunden, Tempo [von, bis], Obergrenze(s) in Hz, Hall,
  //   Streuung im Raum, Pegel(s)]
  const CALLS = {
    surf: [
      "surf", (s) => [6.5 - 3.4 * s.flood - 1.3 * s.storm, 11 - 5 * s.flood - 3 * s.storm], [0.78, 1.12],
      (s) => 520 + 700 * s.flood + 7600 * s.flood * s.flood * (0.3 + 0.7 * s.near), 0.1, 0.8,
      (s) => (0.17 + 0.18 * s.flood) * (0.6 + 0.4 * s.near),
    ],
    shingle: [
      "shingle", () => [3.5, 8], [0.8, 1.15], (s) => 2500 + 6000 * s.near, 0.06, 0.8,
      (s) => 0.4 * Math.pow(1 - s.flood, 1.5) * (0.35 + 0.65 * s.near),
    ],
    lap: ["lap", () => [1.4, 4.2], [0.75, 1.25], () => 9000, 0.06, 0.9, (s) => 0.2 * s.flood * s.near],
    gull: [
      "gull", () => [6, 20], [0.86, 1.12], (s) => 2200 + 2600 * s.near, 0.5, 0.95,
      (s) => 0.12 * s.day * s.fair *
        (is(s, "temperate") + 0.5 * is(s, "arctic") + 0.35 * is(s, "tropic") + 0.15 * is(s, "volcanic")),
    ],
    birds: [
      "jungle", (s) => (s.day ? [1.6, 6] : [9, 22]), [0.85, 1.15], () => 5200, 0.4, 0.95,
      (s) => 0.07 * is(s, "tropic") * (0.4 + 0.6 * s.near) * Math.min(1, s.fair + 0.2),
    ],
    frogs: [
      "frog", () => [0.9, 3.6], [0.8, 1.2], () => 3000, 0.2, 0.9,
      (s) => 0.07 * s.night * is(s, "tropic") * (0.3 + 0.7 * s.near),
    ],
    owl: [
      "owl", () => [16, 38], [0.94, 1.05], () => 1800, 0.6, 0.8,
      (s) => 0.06 * s.night * is(s, "temperate") * s.fair,
    ],
    ice: ["ice", () => [6, 20], [0.75, 1.2], () => 4200, 0.6, 0.9, (s) => 0.4 * is(s, "arctic")],
    lava: [
      "lava", () => [1.2, 4.6], [0.7, 1.2], () => 2400, 0.12, 0.8,
      (s) => 0.28 * is(s, "volcanic") * (0.3 + 0.7 * s.near),
    ],
    vent: ["thunder-far", () => [14, 32], [0.6, 0.8], () => 500, 0.3, 0.7, (s) => 0.45 * is(s, "volcanic")],
    // Donner zu sichtbaren Blitzen löst das Spiel aus; hier grollt es nur hinter dem Horizont
    thunder: ["thunder-far", () => [14, 34], [0.65, 0.85], () => 300, 0.4, 0.9, (s) => 0.4 * s.storm],
    foghorn: ["foghorn", () => [15, 32], [0.98, 1.02], () => 700, 0.7, 0.7, (s) => 0.16 * s.fog],
    buoy: ["bell", () => [5, 14], [0.8, 0.82], () => 1500, 0.6, 0.5, (s) => 0.08 * s.fog],
  };
  /** Baut die Umgebung an einem Mischpult auf. set(z) stellt um, run(bis) plant Bewegung und Ereignisse voraus. */
  function air(S) {
    const X = S.D.ctx,
      mask = X.createBiquadFilter(), // Schnee und Nebel dämpfen alles
      out = gain(X, 1.25, mask), // so laut, dass ein Klick auch bei Flut und Regen durchkommt
      echo = gain(X, 1, send(S, "amb")), // Hall der Ereignisse, verstummt zusammen mit out
      beds = new Map(),
      wait = {},
      t0 = X.currentTime,
      N = Array.from({ length: 64 }, dice);
    let s = null,
      upto = t0;
    mask.type = "lowpass";
    mask.Q.value = 0.3;
    mask.connect(S.D.amb);
    /** Gemeinsame Böen aller Windgeräusche */
    const gust = (t) => {
      const f = (h) => {
        const x = t * h,
          i = Math.floor(x),
          u = x - i;
        return N[i % 64] + (N[(i + 1) % 64] - N[i % 64]) * u * u * (3 - 2 * u);
      };
      return clamp(1.1 * f(0.16) + 0.7 * f(0.41) - 0.4, 0, 1);
    };
    const drop = (k) => {
      const B = beds.get(k);
      beds.delete(k);
      for (const c of B.sides) c.s.stop();
      B.g.disconnect();
    };
    const sides = (k, g) => {
      const [src, type, , q] = BEDS[k];
      return [-0.85, 0.85].map((p) => {
        const s = X.createBufferSource(),
          f = X.createBiquadFilter(),
          a = gain(X, 0, panner(X, p, g)),
          b = pick(src);
        s.buffer = b;
        s.loop = true;
        s.playbackRate.value = 0.92 + 0.16 * dice();
        f.type = type;
        f.Q.value = q;
        s.connect(f).connect(a);
        s.start(X.currentTime, dice() * b.duration);
        return { s, f, a, next: 0 };
      });
    };
    return {
      set(m, sec = 1.6) {
        const t = X.currentTime,
          first = !s;
        s = mood(m);
        mask.frequency.setTargetAtTime(s.snow ? 3800 : s.fog ? 3000 : 18000, t, first ? 0.01 : sec);
        for (const k in BEDS) {
          let v = BEDS[k][7](s);
          let B = beds.get(k);
          if (v > 0.002 && !B) {
            const g = gain(X, 0, out);
            beds.set(k, (B = { g, sides: sides(k, g) }));
          }
          if (!B) continue;
          B.off = v > 0.002 ? 0 : t + sec * 5;
          B.g.gain.setTargetAtTime(v, t, first ? 0.4 : sec);
        }
      },
      run(to) {
        for (const [k, B] of beds) {
          if (B.off && B.off < X.currentTime) {
            drop(k);
            continue;
          }
          const [, , band, , low, len, windy] = BEDS[k];
          for (const c of B.sides) {
            c.next = Math.max(c.next || upto, X.currentTime);
            for (; c.next < to; c.next += len * (0.35 + 0.65 * dice())) {
              const x = gust(c.next + 0.4) * windy + dice() * (1 - windy),
                [a, b] = band(s),
                tau = len * 0.32,
                first = c.next == upto && !c.on;
              c.f.frequency.setTargetAtTime(a + (b - a) * (0.75 * x + 0.25 * dice()), c.next, first ? 0.01 : tau);
              c.a.gain.setTargetAtTime(Math.pow(low, 1 - x), c.next, first ? 0.05 : tau);
              c.on = true;
            }
          }
        }
        for (const k in CALLS) {
          const [src, gap, rate, cut, hall, wide, lvl] = CALLS[k],
            [a, b] = gap(s);
          // Erster Einsatz; nach einer Pause des Spiels nichts nachholen
          if (!(wait[k] > X.currentTime - 0.5)) wait[k] = Math.max(upto, X.currentTime) + dice() * a * 0.7;
          for (; wait[k] < to; wait[k] += roll([a, b])) {
            const v = lvl(s) * (0.55 + 0.45 * dice()),
              t = Math.max(wait[k], X.currentTime);
            if (v < 0.002) continue;
            const f = X.createBiquadFilter(),
              pan = (dice() * 2 - 1) * wide,
              P = panner(X, pan, out);
            f.type = "lowpass";
            f.Q.value = 0.3;
            f.frequency.value = cut(s);
            f.connect(P);
            if (hall) f.connect(gain(X, hall, echo));
            // Zwei Fassungen leicht versetzt: die Welle läuft den Strand entlang
            for (let i = 0; i < (k == "surf" ? 2 : 1); i++) {
              const b = pick(src),
                q = X.createBufferSource();
              q.buffer = b;
              q.playbackRate.value = roll(rate);
              q.connect(gain(X, v * (i ? 0.7 : 1), i ? panner(X, -pan, f) : f));
              q.start(t + i * roll([0.15, 0.7]));
              q.onended = () => i || setTimeout(() => P.disconnect(), 2500);
            }
          }
        }
        upto = to;
      },
      end(sec = 1) {
        for (const g of [out, echo]) g.gain.setTargetAtTime(0, X.currentTime, sec / 3);
        for (const k of [...beds.keys()]) for (const c of beds.get(k).sides) c.s.stop(X.currentTime + sec * 2);
        setTimeout(() => (mask.disconnect(), echo.disconnect()), sec * 2000 + 500);
      },
    };
  }
  const AIR = [...new Set([...Object.values(BEDS), ...Object.values(CALLS)].map((x) => x[0]))];
  let scene = null, // letzter gewünschter Zustand, auch bevor der Ton freigegeben ist
    clock = 0;
  /** Umgebung einstellen: { tide −1…1, wx, night, biome, zoom 0 = Übersicht … 1 = ganz nah }. null = Stille.
   *  Darf jedes Bild aufgerufen werden. o.D und o.sec: offline planen (Messung). */
  function amb(m, o = {}) {
    if (o.D) {
      const A = air(seat(o.D));
      A.set(m);
      A.run(o.sec || 10);
      return;
    }
    if (!m) {
      scene = null;
      const S = Snd.live && seats.get(Snd.live);
      if (S?.air) (S.air.end(o.fade ?? 1.5), (S.air = null));
      clearInterval(clock);
      clock = 0;
      return;
    }
    const n = { ...(scene || {}), ...m },
      same = scene && ["wx", "biome"].every((k) => scene[k] === n[k]) && !scene.night == !n.night &&
        Math.abs((scene.tide || 0) - (n.tide || 0)) < 0.03 &&
          Math.abs((scene.zoom ?? 0.5) - (n.zoom ?? 0.5)) < 0.04;
    if (same && clock) return;
    scene = n;
    if (!clock) clock = setInterval(breathe, 350);
    const S = Snd.live && seats.get(Snd.live);
    if (S?.air) S.air.set(scene);
    breathe();
  }
  /** Taktgeber der Umgebung: plant gut eine Sekunde voraus */
  function breathe() {
    const D = Snd.live;
    if (!scene || !D || Snd.quiet || D.ctx.state != "running") return;
    const S = seat(D);
    if (!S.air) {
      if (!AIR.every(whole)) return void ready(AIR);
      S.air = air(S);
      S.air.set(scene);
    }
    send(S, "amb");
    S.air.run(D.ctx.currentTime + 1.3);
  }
  /** Alles verstummt */
  function stopAll(sec = 0.25) {
    amb(null, { fade: sec });
    const S = Snd.live && seats.get(Snd.live);
    if (!S) return;
    const t = S.D.ctx.currentTime;
    for (const V of S.vs) if (V.end > t) hush(S, V, t, sec);
    for (const L of S.loops.values()) hush(S, L, t, sec);
    S.vs = [];
    S.loops.clear();
  }

  // ==================================================================================================
  // Einheit → Klang
  // ==================================================================================================
  const pairs = (s) => Object.fromEntries(s.split(" ").flatMap((x) =>
    [...x.split("=")[0]].map((k) => [k, x.split("=")[1]])));
  const GUN = pairs(
      "TErm=rifle Z=launcher RGBUNCO=mg Ls=cannon-s K=cannon-m MJ=cannon-l F=flak S=sam A=howitzer W=rockets " +
        "b=behemoth H=pods I=jetgun X=bomb PuV=autocannon D=charge Q=torpedo Y=naval k=beast",
    ),
    MOVE = pairs(
      "TZErmu=steps RGSW=wheels LKJFAB=tracks Mb=heavy s=hovercraft HU=rotor O=drone I=jet X=bomber " +
        "PNC=boat DYV=ship Q=sub k=swim",
    ),
    DIE = pairs("TZErm=boom-s RGLKJsFSAWB=boom-m Mb=boom-l HUOIX=crash PNCDQ=sink YV=bigsink u=collapse k=roar"),
    // Rückfall für neue Einheiten nach Klasse
    CLASS = {
      i: ["rifle", "steps", "boom-s"],
      v: ["autocannon", "wheels", "boom-m"],
      p: ["cannon-m", "tracks", "boom-m"],
      h: ["pods", "rotor", "crash"],
      j: ["jetgun", "jet", "crash"],
      s: ["autocannon", "ship", "sink"],
      u: ["torpedo", "sub", "sink"],
    };
  const by = (M, i) => (k) => M[k] || CLASS[typeof UN == "undefined" ? "v" : UN[k]?.cl]?.[i] || CLASS.v[i];

  return {
    ready,
    play,
    at,
    loop,
    amb,
    stopAll,
    gun: by(GUN, 0),
    motor: by(MOVE, 1),
    boom: by(DIE, 2),
    names: Object.keys(T),
    /** Auskunft über einen Klang: Gruppe des Mischpults, Schleife möglich?, längste Dauer (nach dem Vorrechnen) */
    info: (n) => T[n] && { bus: T[n].bus || "sfx", loop: !!T[n].loop, sec: span(n) },
    /** Für Tests und Klangtafel: einzelner Baustein, Zahl der Fassungen je Baustein, nahtlose Bausteine, Zahl der
     *  Stimmen, Aufwand des Vorrechnens */
    part: bakeHere,
    list: Object.fromEntries(Object.entries(F.P).map(([k, p]) => [k, p.n])),
    rings: [...new Set([...Object.values(T).flatMap((K) => K.loop || []), ...Object.values(BEDS)].map((x) => x[0]))],
    voices: (D = Snd.live) => (D ? crowd(seat(D)) : 0),
    stats: () => ({ ...cost, mb: (cost.bytes + cost.warm) / 1e6, count: bank.size, open: due.size }),
  };
})();
