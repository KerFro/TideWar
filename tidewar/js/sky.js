// Licht und Himmel: der Tageslauf als Drehplan, je Runde eine Einstellung wie von einem Kameramann gesetzt, dazu Wetter und
// Landschaften; der Himmel mit Sonne, Mond, Sternen und Polarlicht; die Wolken.
//
//   Sky.day(h, wx, biome)   Lichtstimmung als Umgebung für GL.frame() (von außen: GL.day) · Sky.mix(a, b, t) Übergang (GL.mixEnv)
//   Sky.setup(G)            legt die Programme an, ruft gl.js beim Laden · Sky.reset() nach einem Kontextverlust
//   Sky.tick(env, now, icon) je Bild: hält das Wolkenbild auf Stand und merkt sich das Licht · Sky.sig: was davon das Umgebungsbild braucht
//   Sky.bind(p)             Uniforms und Texturen für ein Programm mit Sky.FULL
//
// Shader-Text: FULL ist der ganze Himmel, heaven(d) ohne Scheiben (daraus backt gl.js das Umgebungsbild für alle Spiegelungen),
// heights(d) der sichtbare. GLSL enthält nur dome(d), die Farbe am Horizont, in die sich die See verliert.
//
// Wolken kosten je Bild fast nichts: Sie werden mit Tiefe und Schatten in ein Rundbild gebacken, streifenweise nebenher. Das Bild
// speichert keine Farben, nur wie viel Sonne und Himmel ankommt; die Farben der Stunde kommen beim Zeichnen dazu, und der Wind
// verschiebt es. Neu gebacken wird, wenn sich Lichtrichtung oder Wetter ändern.
const Sky = (() => {
  const { PI, cos, sin, hypot, min, max, abs, sign } = Math,
    clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x),
    soft = (t) => t * t * (3 - 2 * t),
    norm = (a) => {
      const l = hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    /** Richtung aus Winkel von Osten über Süden und Höhe, beide in Grad. */
    aim = ([w, e]) => [cos((w * PI) / 180) * cos((e * PI) / 180), sin((e * PI) / 180), sin((w * PI) / 180) * cos((e * PI) / 180)];

  // ---------- Tageslauf ----------
  // Runde h im Tag, 0 bis 16; Runden werden bei x,55 gezeigt, dort stehen die Einstellungen. Farben linear, HDR.
  //   key   Hauptlicht [Winkel, Höhe]: morgens rechts, abends hinten links, nachts der Mond. Es steht höher als die Sonne am
  //         Himmel, sonst lägen lange Schatten über allem
  //   orb   Sonne am Himmel · moon der Mond; er kam vor vierzig Jahren näher und ist riesig
  //   sunC  Licht · sky, gnd Umgebungslicht von oben und unten · fog Dunst · air was er zur Sonne hin dazugewinnt, [3] Nebelbänke
  //   mid, zen   Himmel in halber Höhe und im Scheitel · halo Hof um die Sonne · lit, dim Licht und Schatten der Wolken
  //   puff  [Bedeckung, Höhe der Türme in km, Cirren]
  //   look  [Belichtung, Sättigung, Vignette, Überstrahlen, Linse, Lichtstrahlen] · shade, light Farbstich von Schatten und Licht
  const HOURS = [
    // Goldener Morgen: Die Sonne steht frei, der letzte Dunst leuchtet
    {
      h: 0.55, key: [-6, 29], orb: [-8, 14], moon: [186, -9], night: 0, sh: 1,
      sunC: [4.6, 3.15, 1.75], sky: [0.4, 0.54, 0.88], gnd: [0.33, 0.27, 0.19], fog: [0.6, 0.72, 0.92], air: [2.1, 1.05, 0.34, 0.22],
      mid: [0.34, 0.6, 1.16], zen: [0.1, 0.27, 0.68], halo: [1.9, 1, 0.38], lit: [4.6, 3.3, 2.05], dim: [0.46, 0.6, 0.88], puff: [0.32, 2.3, 0.5],
      look: [1.09, 1.08, 0.26, 1.15, 0.2, 1.2], shade: [0.93, 0.99, 1.1], light: [1.06, 1, 0.93],
    },
    // Vormittag: klar und frisch
    {
      h: 2.55, key: [28, 47], orb: [24, 38], moon: [170, -20], night: 0, sh: 1,
      sunC: [4.1, 3.6, 2.95], sky: [0.4, 0.56, 0.88], gnd: [0.32, 0.29, 0.23], fog: [0.62, 0.9, 1.22], air: [0.6, 0.42, 0.22, 0.05],
      mid: [0.23, 0.56, 1.3], zen: [0.07, 0.25, 0.75], halo: [1.1, 1, 0.8], lit: [4.2, 3.95, 3.5], dim: [0.5, 0.68, 0.98], puff: [0.34, 2.6, 0.4],
      look: [0.92, 1.1, 0.24, 1, 0.25, 0.7], shade: [0.95, 1, 1.06], light: [1.03, 1, 0.97],
    },
    // Mittag: hartes, weißes Licht, kurze tiefe Schatten
    {
      h: 4.55, key: [56, 62], orb: [52, 57], moon: [90, -40], night: 0, sh: 1,
      sunC: [4.2, 3.95, 3.5], sky: [0.35, 0.52, 0.86], gnd: [0.31, 0.29, 0.24], fog: [0.62, 0.92, 1.28], air: [0.3, 0.28, 0.22, 0],
      mid: [0.19, 0.52, 1.32], zen: [0.058, 0.23, 0.76], halo: [0.9, 0.9, 0.85], lit: [4.1, 4, 3.75], dim: [0.5, 0.7, 1.02], puff: [0.36, 2.8, 0.35],
      look: [0.83, 1.12, 0.22, 0.95, 0.3, 0.5], shade: [0.95, 1, 1.05], light: [1.02, 1, 0.98],
    },
    {
      h: 5.55, key: [128, 62], orb: [130, 57], moon: [20, -40], night: 0, sh: 1,
      sunC: [4.2, 3.9, 3.4], sky: [0.35, 0.52, 0.85], gnd: [0.31, 0.29, 0.24], fog: [0.64, 0.92, 1.24], air: [0.34, 0.3, 0.22, 0],
      mid: [0.2, 0.52, 1.28], zen: [0.06, 0.23, 0.74], halo: [0.95, 0.92, 0.82], lit: [4.2, 4, 3.7], dim: [0.5, 0.68, 0.98], puff: [0.38, 2.8, 0.3],
      look: [0.83, 1.12, 0.22, 0.95, 0.3, 0.5], shade: [0.95, 1, 1.05], light: [1.02, 1, 0.98],
    },
    // Warmer Nachmittag: Das Licht wird schwer, die Wolken türmen sich
    {
      h: 7.55, key: [172, 36], orb: [174, 24], moon: [340, -14], night: 0, sh: 1,
      sunC: [4.6, 3.3, 2], sky: [0.39, 0.5, 0.78], gnd: [0.35, 0.28, 0.19], fog: [0.7, 0.8, 0.92], air: [1.6, 0.92, 0.32, 0],
      mid: [0.34, 0.58, 1.04], zen: [0.09, 0.25, 0.62], halo: [1.7, 1.05, 0.5], lit: [4.7, 3.6, 2.45], dim: [0.5, 0.6, 0.84], puff: [0.36, 3.2, 0.45],
      look: [0.95, 1.1, 0.26, 1.05, 0.2, 0.9], shade: [0.94, 0.99, 1.08], light: [1.05, 1, 0.94],
    },
    // Goldene Stunde: lange Schatten, alles leuchtet von der Seite
    {
      h: 8.55, key: [190, 25], orb: [192, 8.5], moon: [284, -4], night: 0.06, sh: 1,
      sunC: [5.2, 2.85, 1.15], sky: [0.41, 0.46, 0.8], gnd: [0.38, 0.25, 0.16], fog: [0.56, 0.5, 0.64], air: [2.7, 0.92, 0.06, 0.05],
      mid: [0.44, 0.44, 0.72], zen: [0.11, 0.2, 0.5], halo: [2.4, 0.86, 0.14], lit: [5.4, 2.6, 0.95], dim: [0.5, 0.42, 0.62], puff: [0.36, 3, 0.75],
      look: [1.04, 1.1, 0.28, 1.2, 0.14, 1.1], shade: [0.9, 0.96, 1.15], light: [1.08, 0.99, 0.88],
    },
    // Glühender Abend: Der Himmel brennt, unten liegt es schon violett
    {
      h: 9.55, key: [205, 20], orb: [207, 1.8], moon: [276, 3], night: 0.3, sh: 0.95,
      sunC: [5, 1.95, 0.72], sky: [0.42, 0.4, 0.8], gnd: [0.28, 0.17, 0.18], fog: [0.38, 0.26, 0.42], air: [3, 0.62, 0.02, 0.12],
      mid: [0.46, 0.24, 0.4], zen: [0.065, 0.085, 0.25], halo: [2.6, 0.6, 0.08], lit: [5.2, 1.35, 0.34], dim: [0.3, 0.2, 0.36], puff: [0.38, 2.8, 0.95],
      look: [1.16, 1.07, 0.3, 1.3, 0.1, 1.1], shade: [0.87, 0.94, 1.2], light: [1.09, 0.98, 0.88],
    },
    // Blaue Stunde: kein hartes Licht mehr, im Westen glimmt ein Rest, die Lampen gehen an
    {
      h: 10.55, key: [212, 34], orb: [212, -7], moon: [264, 8], night: 0.8, sh: 0.6,
      sunC: [0.86, 0.68, 0.8], sky: [0.24, 0.37, 0.76], gnd: [0.12, 0.13, 0.24], fog: [0.075, 0.15, 0.35], air: [1.05, 0.33, 0.03, 0.18],
      mid: [0.046, 0.108, 0.31], zen: [0.013, 0.031, 0.12], halo: [0.35, 0.14, 0.08], lit: [0.8, 0.3, 0.3], dim: [0.065, 0.09, 0.22], puff: [0.34, 2.6, 0.7],
      look: [1.26, 1.04, 0.32, 1.35, 0.2, 1], shade: [0.88, 0.97, 1.16], light: [1.03, 0.99, 0.98],
    },
    // Mondnacht: kaltes Licht mit klaren Schatten, warme Fenster. Der Mond steht hinter der Karte, sein Licht kommt aber von links:
    // Von hinten würden See und nasser Boden blenden
    {
      h: 11.55, key: [212, 48], orb: [230, -30], moon: [251, 15], night: 1, sh: 0.92,
      sunC: [0.86, 1.18, 1.84], sky: [0.145, 0.225, 0.49], gnd: [0.08, 0.1, 0.2], fog: [0.055, 0.105, 0.26], air: [0.07, 0.1, 0.16, 0.2],
      mid: [0.024, 0.052, 0.15], zen: [0.009, 0.019, 0.064], halo: [0.2, 0.28, 0.42], lit: [0.55, 0.76, 1.15], dim: [0.03, 0.052, 0.13], puff: [0.32, 2.4, 0.45],
      look: [1.32, 1.01, 0.32, 1.35, 0.25, 1], shade: [0.88, 0.97, 1.15], light: [0.98, 1, 1.04],
    },
    {
      h: 12.55, key: [209, 46], orb: [270, -40], moon: [238, 17], night: 1, sh: 0.92,
      sunC: [0.86, 1.2, 1.9], sky: [0.14, 0.225, 0.5], gnd: [0.08, 0.1, 0.2], fog: [0.052, 0.105, 0.27], air: [0.07, 0.1, 0.17, 0.25],
      mid: [0.022, 0.05, 0.15], zen: [0.008, 0.018, 0.062], halo: [0.2, 0.29, 0.44], lit: [0.55, 0.78, 1.2], dim: [0.028, 0.052, 0.13], puff: [0.3, 2.4, 0.4],
      look: [1.32, 1.01, 0.32, 1.35, 0.25, 1], shade: [0.88, 0.97, 1.15], light: [0.98, 1, 1.04],
    },
    // Kälteste Stunde: Der Mond sinkt, Nebel steigt aus den Senken
    {
      h: 13.55, key: [210, 38], orb: [318, -13], moon: [222, 11], night: 0.95, sh: 0.85,
      sunC: [0.74, 1.04, 1.64], sky: [0.165, 0.27, 0.54], gnd: [0.09, 0.12, 0.21], fog: [0.085, 0.15, 0.31], air: [0.12, 0.17, 0.2, 0.5],
      mid: [0.033, 0.072, 0.175], zen: [0.01, 0.024, 0.075], halo: [0.18, 0.26, 0.36], lit: [0.5, 0.7, 1.02], dim: [0.042, 0.07, 0.15], puff: [0.26, 2.2, 0.5],
      look: [1.3, 0.99, 0.32, 1.3, 0.25, 1.1], shade: [0.88, 0.98, 1.14], light: [0.99, 1, 1.03],
    },
    // Erstes Licht: kalt und blass, Nebelbänke, über dem Osten ein Streifen Pfirsich
    {
      h: 14.55, key: [327, 34], orb: [334, -4], moon: [202, 6], night: 0.55, sh: 0.62,
      sunC: [1.05, 0.98, 1.12], sky: [0.35, 0.49, 0.82], gnd: [0.19, 0.21, 0.29], fog: [0.32, 0.42, 0.64], air: [1.35, 0.5, 0.18, 0.75],
      mid: [0.17, 0.26, 0.52], zen: [0.036, 0.075, 0.23], halo: [0.7, 0.3, 0.16], lit: [1.7, 0.8, 0.66], dim: [0.19, 0.24, 0.42], puff: [0.32, 2.2, 0.75],
      look: [1.15, 0.98, 0.3, 1.2, 0.14, 1.2], shade: [0.9, 0.99, 1.11], light: [1.02, 0.99, 0.99],
    },
    // Sonnenaufgang: Das erste Gold trifft auf kalten Dunst
    {
      h: 15.55, key: [342, 22], orb: [344, 3.6], moon: [194, 0], night: 0.16, sh: 1,
      sunC: [4.7, 2.7, 1.55], sky: [0.4, 0.51, 0.9], gnd: [0.29, 0.23, 0.21], fog: [0.52, 0.55, 0.78], air: [2.8, 1, 0.3, 0.45],
      mid: [0.36, 0.44, 0.76], zen: [0.07, 0.155, 0.43], halo: [2.4, 0.9, 0.3], lit: [4.9, 2.25, 1.15], dim: [0.42, 0.42, 0.66], puff: [0.34, 2.4, 0.8],
      look: [1.08, 1.06, 0.29, 1.25, 0.12, 1.3], shade: [0.9, 0.97, 1.13], light: [1.07, 0.99, 0.92],
    },
  ];
  // Wetter: Anteil der Sonne, des Himmelslichts, Dichte des Dunsts · Farbe, die alles verschluckt, und wie weit (Dunst, Himmel) ·
  // nass, Schnee, Staub · Wolkenschatten, Wind · Wolken [Bedeckung, Türme, Cirren, Regenfahnen, geschlossene Decke], wie viel davon, wie gut man sie sieht ·
  // Faktor auf look, Farbstich
  const WEATHER = {
    clear: { sun: 1, sky: 1, dens: 1, veil: [0.6, 0.6, 0.6], fog: 0, dome: 0, wet: 0, snow: 0, dust: 0, cloud: 0.36, wind: 0.5, puff: [0, 0, 0, 0, 0], full: 0, see: 1, look: [1, 1, 1, 1, 1, 1], shade: [1, 1, 1], light: [1, 1, 1] },
    rain: { sun: 0.42, sky: 1.3, dens: 2.2, veil: [0.42, 0.5, 0.58], fog: 0.74, dome: 0.82, wet: 1, snow: 0, dust: 0, cloud: 0.12, wind: 0.9, puff: [0.86, 3, 0, 0.8, 1], full: 1, see: 1, look: [1.14, 1, 1.05, 1.1, 0.4, 0.7], shade: [0.96, 1, 1.03], light: [0.98, 1, 1.02] },
    storm: { sun: 0.26, sky: 1.14, dens: 3, veil: [0.25, 0.31, 0.37], fog: 0.82, dome: 0.88, wet: 1, snow: 0, dust: 0, cloud: 0, wind: 1.8, puff: [0.9, 8.5, 0, 1, 1], full: 1, see: 1, look: [1.18, 0.96, 1.2, 1.2, 0.3, 0.6], shade: [0.94, 1.01, 1.05], light: [0.97, 1.01, 1.01] },
    fog: { sun: 0.42, sky: 1.2, dens: 9, veil: [0.72, 0.76, 0.79], fog: 0.8, dome: 0.94, wet: 0.35, snow: 0, dust: 0, cloud: 0, wind: 0.25, puff: [0.7, 1.8, 0.2, 0, 1], full: 0.8, see: 0.14, look: [1, 0.96, 0.8, 1.15, 0.3, 0.8], shade: [0.98, 1, 1.02], light: [1, 1, 1] },
    snow: { sun: 0.42, sky: 1.12, dens: 4, veil: [0.76, 0.84, 0.94], fog: 0.75, dome: 0.8, wet: 0.1, snow: 1, dust: 0, cloud: 0.1, wind: 0.6, puff: [0.88, 2.2, 0.2, 0.45, 1], full: 0.9, see: 0.85, look: [0.84, 1, 0.9, 1.1, 0.3, 0.8], shade: [0.99, 1, 1.01], light: [1, 1, 1] },
    dust: { sun: 0.55, sky: 0.95, dens: 7, veil: [0.72, 0.47, 0.24], fog: 0.82, dome: 0.8, wet: 0, snow: 0, dust: 1, cloud: 0, wind: 1.6, puff: [0.34, 2, 0.2, 0, 0], full: 0.8, see: 0.22, look: [1, 0.98, 1.1, 1.2, 0.3, 1.1], shade: [1.02, 0.98, 0.94], light: [1.03, 1, 0.93] },
  };
  // Landschaften: Faktoren auf die Farben (+ zählt dazu), auf look; Wolken [Bedeckung dazu, Türme mal, Cirren mal];
  // aurora Polarlicht, ember Glut unter Wolken und Dunst
  const LANDS = {
    temperate: {},
    // Satt und feucht: weiches Licht, milchiger Horizont, Wolkentürme
    tropic: { sunC: [1.03, 1, 0.94], sky: [0.95, 1.04, 1.02], gnd: [0.95, 1.05, 0.95], fog: [1.02, 1.06, 1], mid: [0.92, 1.06, 1.02], zen: [0.85, 1.02, 0.98], dens: 1.35, puff: [0.03, 1.25, 0.8], look: [1, 1.03, 1, 1.08, 1, 1.15] },
    // Flirrend und hart: Der Sand wirft Licht zurück, der Himmel ist tief und fast leer
    desert: { sunC: [1.07, 1.02, 0.9], sky: [0.96, 0.92, 0.84], gnd: [1.6, 1.22, 0.78], fog: [1.18, 1, 0.76], air: [1.1, 1, 0.8, 0.3], mid: [1.12, 0.98, 0.84], zen: [0.95, 0.94, 0.94], dim: [1.1, 1, 0.85], dens: 1.2, puff: [-0.14, 0.75, 1.3], look: [0.96, 1.02, 0.95, 1.1, 1.2, 1], light: [1.02, 1, 0.97] },
    // Kristallklar, nachts Polarlicht. Schnee nimmt jede Farbe des Lichts an: Darum ist sie hier zurückgenommen, sonst wird die Karte
    // abends violett und die blauen Einheiten gehen darin unter
    arctic: { sunC: [1, 0.99, 0.95], sky: [1.1, 1.04, 0.88], gnd: [1.25, 1.25, 1.2], fog: [0.95, 1.04, 1.12], mid: [0.85, 1, 1.08], zen: [0.8, 0.96, 1.08], dens: 0.75, aurora: 1, puff: [-0.08, 0.8, 1.3], look: [0.9, 0.82, 0.85, 1.1, 1, 0.9], shade: [1.01, 1, 0.97] },
    // Düster: Asche verhängt den Himmel, von unten glimmt es rot. Der Boden ist fast schwarz: Darum fällt kühles Licht von oben, und
    // lift hebt auf der Karte die dunklen Töne. Sonst gehen Einheiten darauf unter
    volcanic: { sunC: [0.95, 0.97, 0.98], sky: [1.6, 1.78, 1.66], gnd: [1.6, 1.05, 0.9], gndAdd: [0.13, 0.03, 0.005], fog: [1.12, 0.78, 0.6], air: [1.05, 0.8, 0.62, 1], mid: [1.5, 0.76, 0.46], zen: [1.9, 0.84, 0.46], lit: [0.46, 0.37, 0.33], dim: [0.46, 0.36, 0.36], dens: 1.7, ember: [1.1, 0.2, 0.025], puff: [0.2, 1.35, 0.4], look: [1.1, 1, 0.9, 1.25, 1, 1.2], shade: [1.02, 0.99, 0.99], light: [1.02, 1, 0.97], lift: 0.5 },
  };
  const LOOK = ["exp", "sat", "vig", "bloom", "lens", "rays"],
    TIMES = [{ ...HOURS[HOURS.length - 1], h: HOURS[HOURS.length - 1].h - 16 }, ...HOURS, { ...HOURS[0], h: HOURS[0].h + 16 }];

  /** Licht zur Tagesrunde h (0..16) bei Wetter wx in der Landschaft biome. Liefert ein Umgebungsobjekt für GL.frame(). */
  function day(h, wx = "clear", biome) {
    h = ((h % 16) + 16) % 16;
    let i = 0;
    while (TIMES[i + 1].h <= h) i++;
    const a = TIMES[i],
      b = TIMES[i + 1],
      t = soft((h - a.h) / (b.h - a.h)),
      w = WEATHER[wx] || WEATHER.clear,
      L = LANDS[biome] || LANDS.temperate,
      num = (k) => a[k] + (b[k] - a[k]) * t,
      l = (k) => a[k].map((x, j) => x + (b[k][j] - x) * t),
      /** Winkel gehen den kürzeren Weg um den Himmel. */
      way = (k) => {
        let d = b[k][0] - a[k][0];
        if (abs(d) > 180) d -= 360 * sign(d);
        return aim([a[k][0] + d * t, a[k][1] + (b[k][1] - a[k][1]) * t]);
      },
      land = (c, k) => (L[k] ? c.map((x, j) => x * L[k][j]) : c),
      night = num("night"),
      // Nachts nimmt das Wetter dem Mond weniger Licht als bei Tag der Sonne, sonst sieht man die eigenen Leute nicht
      sf = w.sun + (1 - w.sun) * 0.6 * night,
      lift = w.sky * (1 + (1 - w.sun) * 0.42 * night),
      // So hell ist, was Wetter in die Luft bringt: am Tag voll, nachts nur Mondschein
      dusk = 1 - 0.86 * soft(clamp(night * 1.15)),
      into = (c, k) => c.map((x, j) => x + (w.veil[j] * dusk * (night > 0.5 ? [0.8, 0.95, 1.35][j] : 1) - x) * k),
      p = l("puff"),
      q = L.puff || [0, 1, 1],
      look = l("look").map((x, j) => x * w.look[j] * (L.look ? L.look[j] : 1)),
      open = 1 - w.dome * 0.92, // so viel sieht man noch vom klaren Himmel
      air = land(l("air"), "air"),
      ember = (L.ember || [0, 0, 0]).map((x) => x * (0.35 + 0.65 * night)),
      e = {
        goal: null, // im Übergang: wohin es geht, siehe mix()
        sun: way("key"),
        orb: way("orb"),
        moon: way("moon"),
        sunC: land(l("sunC"), "sunC").map((x) => x * sf),
        sky: land(l("sky"), "sky").map((x) => x * lift),
        gnd: land(l("gnd"), "gnd").map((x, j) => x * lift + (L.gndAdd ? L.gndAdd[j] : 0)),
        fog: into(land(l("fog"), "fog"), w.fog),
        air: air.map((x, j) => x * (j < 3 ? 1 - w.fog * 0.9 : 1 - w.fog * 0.5)),
        mid: into(land(l("mid"), "mid"), w.dome).map((x) => x * (1 - 0.18 * w.dome)),
        zen: into(land(l("zen"), "zen"), w.dome * 0.92).map((x) => x * (1 - 0.3 * w.dome)),
        halo: l("halo").map((x) => x * open),
        lit: land(l("lit"), "lit").map((x) => x * sf * (1 - 0.4 * w.dome)),
        dim: into(land(l("dim"), "dim"), w.dome * 0.85).map((x) => x * (1 + night * w.dome)),
        ember,
        puff: [
          clamp((p[0] + q[0]) * (1 - w.full) + w.puff[0] * w.full, 0, 0.98),
          max(1.6, p[1] * q[1] * (1 - w.full) + w.puff[1] * w.full),
          (p[2] * q[2] * (1 - w.full) + w.puff[2] * w.full) * (1 - 0.6 * w.dome),
          w.puff[3],
          w.puff[4],
        ],
        there: w.see,
        open,
        aurora: (L.aurora || 0) * soft(clamp((night - 0.6) / 0.35)) * open,
        stars: soft(clamp((night - 0.35) / 0.6)) * open,
        dens: 0.0035 * w.dens * (L.dens || 1),
        night,
        wet: w.wet,
        snow: w.snow,
        dust: w.dust,
        cloud: w.cloud * (1 - night * 0.6),
        wind: [0.8 * w.wind, 0.45 * w.wind],
        sh: num("sh") * (0.55 + 0.45 * min(1, w.sun * 1.6)),
        shade: land(l("shade"), "shade").map((x, j) => x * w.shade[j]),
        light: land(l("light"), "light").map((x, j) => x * w.light[j]),
        lift: (L.lift || 0) * soft(clamp((l("look")[0] - 0.9) / 0.3)), // nur wenn die Stunde dunkel ist, mittags nicht
      };
    LOOK.forEach((k, j) => (e[k] = look[j]));
    e.rays /= 1 + night * (w.dens - 1) * 0.14; // Lampen in dichter Luft: Hof ja, blenden nein
    return e;
  }

  /** Blendet vom Licht a ins Licht b, t 0..1. Steht das Hauptlicht dann ganz woanders (die Sonne geht, der Mond kommt), erlischt
      erst das eine, dann geht das andere auf: Schatten sollen nicht quer über die Karte wischen. */
  function mix(a, b, t) {
    const o = {};
    for (const k in b) {
      const x = a[k] ?? b[k],
        y = b[k];
      if (y == null) continue;
      o[k] = y.length ? y.map((v, i) => x[i] + (v - x[i]) * t) : x + (y - x) * t;
    }
    o.goal = b; // darauf backt tick() die Wolken schon jetzt
    for (const k of ["sun", "orb", "moon"]) if (o[k]) o[k] = norm(o[k]);
    if (a.sun && b.sun && dot(a.sun, b.sun) < 0.6) {
      const k = soft(abs(2 * t - 1));
      o.sun = [...(t < 0.5 ? a : b).sun];
      o.sunC = o.sunC.map((v) => v * (0.2 + 0.8 * k));
      if (o.sh != null) o.sh *= k;
    }
    return o;
  }

  // ---------- Shader ----------
  /** Für andere Programme: Himmel in Richtung d aus dem Umgebungsbild, ohne eigene Texturen. */
  const GLSL = `
    vec3 dome(vec3 d) { return mist(d) * 1.12; } // die See nimmt davon 84 %: So bleibt am Horizont nur ein Hauch von Kante
  `;
  const FULL = `
    uniform vec4 uK[14]; // siehe pack()
    uniform sampler2D tPanA, tPanB; // Wolken: r Sonne, g gestreutes Licht, b Himmelslicht, a Deckung
    #define ORB uK[0].xyz
    #define DISC uK[0].w
    #define MOON uK[1].xyz
    #define FULLM uK[1].w
    #define ZEN uK[2].rgb
    #define STARS uK[2].w
    #define MID uK[3].rgb
    #define AURORA uK[3].w
    #define HALO uK[4].rgb
    #define LIT uK[5].rgb
    #define DIM uK[6].rgb
    #define EMBER uK[7].rgb
    #define FADE uK[8].x
    #define THERE uK[8].y

    /** Luft ohne Wolken: unten der Dunst, darüber die Farben der Stunde, um die Sonne ein Hof. */
    vec3 air_(vec3 d) {
      float h = max(d.y, 0.), s = max(dot(d, ORB), 0.);
      vec3 c = mix(MID, ZEN, 1. - exp(-h * 2.3));
      c = mix(c, mist(d), exp(-h * 8.5));
      float up = smoothstep(-.02, .10, ORB.y + .06);
      // Steht die Sonne tief, zieht sich ihr Hof am Horizont in die Breite
      vec3 e = vec3(d.x, d.y * mix(1., 2.2, exp(-abs(ORB.y) * 9.)), d.z) - vec3(ORB.x, ORB.y * mix(1., 2.2, exp(-abs(ORB.y) * 9.)), ORB.z);
      float q = dot(e, e);
      return c + HALO * (.15 * exp(-q * 6.) + .45 * exp(-q * 42.) + 1.6 * exp(-dot(d - ORB, d - ORB) * 900.) * up);
    }
    /** Lage der Richtung d im Rundbild der Wolken, vom Wind um off verschoben. */
    vec2 pan(vec3 d, vec2 off) {
      vec2 p = d.xz / (max(d.y, 0.) + .08) + off;
      float r = dot(p, p), y = asin(clamp((sqrt(r * .9936 + 1.) - .08 * r) / (r + 1.), 0., 1.)) * .63661977;
      return vec2(atan(p.y, p.x + 1e-6) * .15915494, y * 3.4641 / sqrt(1. + 11. * y * y));
    }
    /** Rundbild an der Stelle u. Es ist gröber als der Bildschirm: Ohne Stufe wird kubisch vergrößert, und feines Rauschen körnt
        die dichten Wolken und franst ihre Ränder aus. */
    vec4 round_(sampler2D s, vec2 u, float lod) {
      if (lod > 0.) return textureLod(s, u, lod);
      vec2 n = vec2(textureSize(s, 0)), x = u * n - .5, i = floor(x), f = x - i, g = 1. - f,
        w = 2. / 3. - .5 * f * f * (2. - f), v = 2. / 3. - .5 * g * g * (2. - g), a = g * g * g / 6. + w, b = f * f * f / 6. + v,
        p = (i - .5 + w / a) / n, q = (i + 2.5 - v / b) / n;
      vec4 c = (textureLod(s, p, 0.) * a.x + textureLod(s, vec2(q.x, p.y), 0.) * b.x) * a.y + (textureLod(s, vec2(p.x, q.y), 0.) * a.x + textureLod(s, q, 0.) * b.x) * b.y;
#if TIER > 0
      vec2 y = vec2(u.x * 4., u.y / sqrt(12. - 11. * u.y * u.y)); // rund am Himmel, nicht im Rundbild
      float e = textureLod(tNoise, y * 16., 0.).g * .6 + textureLod(tNoise, y * 40., 0.).g * .4 - .5, k = smoothstep(.35, .7, textureLod(s, u, 3.).a);
      c *= clamp(c.a + e * 3.6 * c.a * (1. - c.a) * k, 0., 1.) / max(c.a, 1e-3);
      c.r *= 1. + e * .55 * k;
#endif
      return c;
    }
    vec4 puffs(vec3 d, float lod) {
      if (THERE <= 0.) return vec4(0.);
      vec4 c = round_(tPanA, pan(d, uK[9].xy), lod);
      if (FADE > 0.) c = mix(c, round_(tPanB, pan(d, uK[9].zw), lod), FADE);
      return vec4(c.rgb * c.rgb, c.a) * THERE;
    }
    /** Himmel samt Wolken, ohne Scheiben und Sterne; a: Deckung der Wolken. */
    vec4 skies(vec3 d, vec3 back, float lod) {
      vec4 k = puffs(d, lod);
      float h = max(d.y, 0.), s = dot(d, normalize(mix(ORB, MOON, uK[5].w)));
      // Vorwärts gestreutes Licht: Vor der Sonne leuchten die Ränder
      float f = .62 + .30 * s + (1.5 * exp((s - 1.) * 14.) + 3. * exp((s - 1.) * 90.)) * THERE * THERE;
      vec3 c = LIT * (k.r * f * .66 + k.g * .13) + DIM * k.b;
      // Über den Schloten glimmt die Asche von unten
      if (EMBER.r > 0.) c += EMBER * max(k.a - k.b * 1.6 - k.r, 0.) * exp(-h * 6.) * (.10 + smoothstep(.46, .72, textureLod(tNoise, vec2(atan(d.z, d.x) * .15915494 * 2., .37), 2.).r));
      // Ferne Wolken versinken im Dunst
      float a = k.a, z = exp(-h * 15.);
      c = mix(c, back * a, z * .86);
      float g = smoothstep(-.002, .035, d.y);
      c = back * (1. - a * g) + c * g;
      // Wetterleuchten: Mal hier, mal dort glüht eine Wolke von innen
      float w = floor(eye.w * .7), az = h11(w) * 6.2832;
      return vec4(c + wind.w * vec3(.62, .72, 1.) * (.10 + k.a * (.25 + 1.5 * pow(max(dot(normalize(d.xz + 1e-5), vec2(cos(az), sin(az))), 0.), 6.) * (.4 + k.b))), a * g);
    }
    vec3 heaven(vec3 d) { return skies(d, air_(d), 2.).rgb; }

    // ---- Nacht ----
    /** Sterne: je Zelle auf den sechs Seiten eines Würfels höchstens einer. */
    vec3 stars(vec3 d, float n, float seed, float rare) {
      vec3 a = abs(d);
      vec2 p; float s;
      if (a.x > a.y && a.x > a.z) { p = d.yz / a.x; s = d.x > 0. ? 1. : 2.; }
      else if (a.y > a.z) { p = d.xz / a.y; s = d.y > 0. ? 3. : 4.; }
      else { p = d.xy / a.z; s = d.z > 0. ? 5. : 6.; }
      vec2 g = p * n, i = floor(g), f = fract(g) - .5;
      float r = h21(i + s * 17.3 + seed), b = h21(i.yx + s * 9.1 + seed + 3.7);
      if (r > rare) return vec3(0.);
      vec2 c = (vec2(b, fract(b * 57.3)) - .5) * .7;
      float px = fwd.w * n * (1. + dot(p, p)) * .78, l = length(f - c) / px, m = fract(r * 91.7);
      m = .10 + 1.6 * m * m * m * m * m;
      m *= .72 + .28 * sin(eye.w * (1.6 + 4. * b) + r * 400.) * smoothstep(.7, .1, d.y);
      return mix(vec3(1., .80, .62), vec3(.72, .84, 1.), smoothstep(.1, .6, fract(b * 13.7))) * m * exp(-l * l * 1.1);
    }
    /** Milchstraße: helles Band mit dunklen Staubgassen. */
    vec3 galaxy(vec3 d) {
      const vec3 P = vec3(.505, .404, .762), C = vec3(-.841, .032, .540);
      vec3 Q = cross(P, C);
      float b = dot(d, P), l = atan(dot(d, Q), dot(d, C));
      vec2 u = vec2(l * .3183, b) ;
      float n = nz(u * vec2(1., 1.6)).r, m = nz(u * vec2(3., 4.2) + .3).r, f = nz(u * vec2(7., 9.) + .7).g;
      float band = exp(-b * b * 16.), core = exp(-b * b * 60.) * (.55 + .45 * exp(-l * l * .8));
      float dust = smoothstep(.40, .68, m * .65 + n * .35 + (f - .5) * .25) * exp(-pow((b + (n - .5) * .16) * 9., 2.));
      vec3 c = vec3(.36, .46, .78) * band * (.35 + 1.1 * n * m) + vec3(1., .72, .50) * core * (.35 + .9 * m);
      return c * (1. - .86 * dust) * (.75 + .5 * f);
    }
    /** Scheibe des Monds: Meere, Krater mit Strahlen, zum Rand hin dunkler. a: Anteil der Scheibe. */
    vec4 moonAt(vec3 d) {
      const float R = .062;
      vec3 x = normalize(vec3(MOON.z, 0., -MOON.x)), y = cross(MOON, x);
      vec2 q = vec2(dot(d, x), dot(d, y)) / R;
      float l = length(q), px = fwd.w / R;
      if (l > 1. + px || dot(d, MOON) < 0.) return vec4(0.);
      float z = sqrt(max(1. - l * l, 0.));
      vec3 n = vec3(q, z);
      vec2 u = q / (1. + z) + .37; // aufgerollt, damit Krater am Rand schmal werden
      float sea = smoothstep(.47, .60, nz(u * .42).r * .72 + nz(u * 1.3 + .4).r * .28), al = mix(.92, .46, sea) * (.88 + .24 * nz(u * 3.1).g);
      vec2 g = vec2(0.);
      for (int k = 0; k < 4; k++) {
        float s = 3.2 * pow(1.9, float(k));
        vec2 w = u * s + float(k) * 11.3, i = floor(w);
        for (int j = 0; j < 4; j++) {
          vec2 o = i + vec2(j & 1, j >> 1) + floor(fract(w) - .5) ;
          float r = h21(o + 2.3), e = h21(o.yx + 7.9);
          if (r > .62) continue;
          vec2 v = w - o - .5 - (vec2(e, fract(e * 31.7)) - .5) * .5;
          float t = length(v) / (.13 + .22 * r);
          g += v / max(length(v), 1e-3) * (smoothstep(1.35, 1., t) * smoothstep(.55, .95, t) * 1.1 - smoothstep(1., 1.25, t) * smoothstep(1.7, 1.25, t) * .8) * (1. - .5 * sea);
          al += .20 * smoothstep(1.6, .4, t) * step(.5, e) - .06 * smoothstep(.8, .4, t);
          if (r < .05 && k < 2) al += .30 * exp(-t * .5) * smoothstep(.4, .9, nz(vec2(atan(v.y, v.x) * 1.9, t * .04)).g * 1.3);
        }
      }
      n = normalize(n + vec3(g, 0.) * .42);
      const vec3 S = vec3(-.62, .30, .72); // Sonne von links: fast voll, aber am Rand stehen Schatten in den Kratern
      float li = smoothstep(-.06, .55, dot(n, S)) * mix(.8, 1., z);
      return vec4(vec3(1., .97, .90) * al * li, smoothstep(1. + px, 1. - px, l));
    }
    /** Polarlicht: Vorhänge, nach oben ausgezogen. */
    vec3 aurora(vec3 d) {
      if (d.y < .015) return vec3(0.);
      const int N = TIER > 1 ? 34 : TIER > 0 ? 16 : 9;
      vec3 c = vec3(0.);
      float j = ign(gl_FragCoord.xy);
      for (int i = 0; i < N; i++) {
        float k = (float(i) + j) / float(N);
        vec2 p = d.xz * (1. + k * 1.15) / (d.y + .16);
        vec2 w = vec2(nz(p * .035 + eye.w * vec2(.0012, .0007)).r, nz(p.yx * .041 - eye.w * .0009).r) - .5;
        float r = nz(p * vec2(.030, .052) + w * .55 + eye.w * vec2(.0008, -.0005)).r;
        float fil = exp(-abs(r - .5) * 46.), ray = .45 + 1.1 * nz(p * .9 + w).g;
        c += mix(vec3(.10, 1., .46), vec3(.62, .22, .95), smoothstep(.12, .85, k)) * fil * ray * exp(-k * 2.4);
      }
      return c / float(N) * smoothstep(.015, .16, d.y) * smoothstep(.95, .5, d.y);
    }

    /** Der sichtbare Himmel. */
    vec3 heights(vec3 d) {
      vec3 c = air_(d);
      float low = smoothstep(.0, .16, d.y);
#if TIER > 0
      if (STARS > .01) c += (galaxy(d) * .10 + stars(d, 24., 0., .42) * 1.5 + stars(d, 84., 5.1, .40) * .32) * STARS * low;
#else
      if (STARS > .01) c += stars(d, 30., 0., .40) * 1.3 * STARS * low;
#endif
      if (AURORA > .01) c += aurora(d) * AURORA * 6.;
      if (FULLM > .01) {
        float m = dot(d, MOON);
        c += sunC.rgb * FULLM * (.05 * exp((m - 1.) * 40.) + .16 * exp((m - 1.) * 260.));
        vec4 k = moonAt(d);
        // Tief am Horizont färbt ihn die Luft, am Tag bleibt nur, was heller ist als der Himmel
        vec3 t = mix(vec3(1., .62, .34), vec3(1.), smoothstep(.0, .22, d.y + .02));
        c = mix(c, c * mix(1., .25, sunC.w), k.a * STARS) + k.rgb * k.a * t * FULLM;
      }
      vec4 o = skies(d, c, 0.);
      float s = length(d - ORB), R = .0115;
      if (DISC > 0. && s < .05) {
        float v = 1. - o.a;
        o.rgb += sunC.rgb * (12. * smoothstep(R * 1.08, R * .92, s) + 1.1 * exp(-s * s * 6000.)) * v * v * v * DISC * smoothstep(-.004, .006, d.y);
      }
      return o.rgb;
    }
  `;
  const VS = `
    out vec2 vQ;
    void main() { vQ = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; gl_Position = vec4(vQ, .999999, 1.); }`;
  const FS = `${FULL}
    uniform mat4 uI; // Bild -> Welt
    uniform vec4 uO; // offene See: Anteil, Umkreis um den Block, Dunkel des Zimmers
    in vec2 vQ; out vec4 o;
    void main() {
      vec4 q = uI * vec4(vQ, 1., 1.);
      vec3 d = normalize(q.xyz / q.w - eye.xyz);
      o = vec4(mix(vec3(uO.z), heights(d), uO.x), 1.);
    }`;

  // ---------- Wolken ----------
  // Rauschen im Raum, kachelbar: r Ballen aus Perlin- und Zellrauschen, gba Zellen in drei Größen
  const VOLUME = `
    in vec2 uv; out vec4 o; uniform float uZ;
    vec3 h3(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973) + .11); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
    float cell(vec3 p, float n) {
      p *= n;
      vec3 i = floor(p), f = p - i;
      float d = 9.;
      for (int k = 0; k < 27; k++) {
        vec3 w = vec3(k % 3, (k / 3) % 3, k / 9) - 1., v = w + h3(mod(i + w, n) + n * 3.7) - f;
        d = min(d, dot(v, v));
      }
      return 1. - min(sqrt(d), 1.);
    }
    float grad(vec3 p, float n) {
      p *= n;
      vec3 i = floor(p), f = p - i, s = f * f * f * (f * (f * 6. - 15.) + 10.);
      float r = 0.;
      for (int k = 0; k < 8; k++) {
        vec3 w = vec3(k & 1, (k >> 1) & 1, k >> 2), q = mix(1. - s, s, w);
        r += dot(h3(mod(i + w, n) + n * 5.3) * 2. - 1., f - w) * q.x * q.y * q.z;
      }
      return r;
    }
    void main() {
      vec3 p = vec3(uv, uZ), v = p + vec3(grad(p, 6.), grad(p + .37, 6.), grad(p + .71, 6.)) * .04; // verbogen: Zellgrenzen sind sonst Ebenen
      float a = cell(v, 4.), b = cell(v, 8.), c = cell(v, 16.), d = cell(v, 24.),
        g = clamp(.5 + .85 * (grad(p, 4.) + .5 * grad(p, 8.) + .25 * grad(p, 16.)), 0., 1.), w = a * .625 + b * .25 + c * .125;
      o = vec4(clamp((w + (g - .5) * .45 - .15) / .65, 0., 1.), b, c, d);
    }`;
  // Rundbild: u Winkel um den Betrachter, v Höhe über dem Horizont, bis 25 Grad fast gleichmäßig, darüber gedrängt. Kilometer; die Erde ist stark gewölbt, so liegen
  // auch ferne Wolken noch über dem Horizont, und zwar genau dort, wo pan() sie sucht
  const BAKE = `
    in vec2 uv; out vec4 o;
    uniform highp sampler3D tVol;
    uniform vec4 uL, uP, uQ; // Lichtrichtung, Zeit · Schwelle, Türme bis, Cirren, geschlossene Decke · Regenfahnen, Versatz durch den Wind, Dichte
    const float R = 150., H0 = 1.1;
    const int STEPS = TIER > 2 ? 230 : TIER > 1 ? 180 : TIER > 0 ? 110 : 60, LIGHT = TIER > 1 ? 6 : TIER > 0 ? 4 : 3;
    float re(float v, float a, float b) { return clamp((v - a) / (b - a), 0., 1.); }
    /** Wie tief der Feldpunkt x in einer Wolke liegt: unter 0 draußen, ab 1 im Kern; quer zum Rand steigt das um etwa 1 je Kilometer.
        Absichtlich grob: Das Feld gilt für die ganze Höhe, jede Feinheit zöge sich als Riffel den Turm hinauf. */
    float mass(vec2 x) { return (textureLod(tNoise, x * .0310, 2.).r * .40 + textureLod(tNoise, x * .1230 + .37, 3.).r * .60 - uP.x) * 5.; }
    /** Abstand zur Oberfläche: unten flach, oben eine Kuppel bis H. Ballen D wölben die Wand so weit hinaus wie die Kuppel hinauf. */
    float hull(float h, float H, float m, float D) {
      float k = smoothstep(0., .4, h);
      return min(h * 3., H * sqrt(clamp(m + D * (.5 + .5 * k), 0., 1.)) - h + D * k);
    }
    float high(vec3 p) { return length(p + vec3(0., R, 0.)) - R; }
    vec3 bulb(vec3 c) { c = 1. - c; return .28 - c * c; } // Zellen als runde Bäuche mit scharfen Furchen dazwischen, Mittel 0
    float knob, away; // Bauch oder Furche am zuletzt fein geprüften Ort, 0..1 · etwa so weit ist es von dort bis zur nächsten Wolke, km
    /** Dichte am Ort p; q: Höhe in der Wolke 0..1, m: Masse darüber 0..1. Auf der Kuppel und rundum an den Wänden sitzen Ballen in sechs
        Größen wie bei einem Blumenkohl. */
    float dens(vec3 p, bool fine, out float q, out float m) {
      vec2 f = p.xz - uQ.yz;
      float h = high(p) - H0, H = (uP.y - H0) * .92;
      // Das Feld wandert mit der Höhe: Türme lehnen sich und quellen über, statt wie ausgeschnitten senkrecht zu stehen
      m = mix(-.7, mass(f + sin(f.yx * vec2(1.1, .9) + h * vec2(1.25, -1.)) * .42), mix(smoothstep(8.2, 13., length(p.xz)), 1., uP.w)); // schönes Wetter: Wolken nur zum Horizont hin, im Scheitel bleibt es blau
      if (uP.w > 0.) h -= uP.w * (textureLod(tNoise, f * .047, 0.).r * 1.1 + textureLod(tNoise, f * .19, 0.).g * .3 - .5); // Decke: Wülste
      float i = m;
      m = clamp(m, 0., 1.);
      q = clamp(h / max(H * sqrt(m), .3), 0., 1.);
      away = max(-.4 - i, 0.) * .5;
      if (i < -.5 || h < 0. || h > H + .4) return 0.;
      vec3 v = vec3(f.x, h + uL.w, f.y), a = bulb(textureLod(tVol, v * .096, 0.).gba);
      float D = dot(a, vec3(.80, .42, .24)), s = hull(h, H, i, D);
      away = max(h * h / (H * H) - i - D, 0.) * .3;
      if (fine && s > -.25) {
        vec3 b = bulb(textureLod(tVol, v * .37, 0.).gba);
        s = hull(h, H, i, D + dot(b, vec3(.20, .12, .07)));
        knob = smoothstep(-.30, .22, a.z * .5 + b.x * .55 + b.y * .45);
      }
      return clamp(s * 11., 0., 1.);
    }
    void main() {
      float az = uv.x * 6.2831853, el = uv.y / sqrt(12. - 11. * uv.y * uv.y) * 1.5707963;
      vec3 d = vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el)), c = vec3(0.);
      float up = d.y * R, T = 1., t0 = -up + sqrt(up * up + 2. * R * H0 + H0 * H0), t1 = -up + sqrt(up * up + 2. * R * uP.y + uP.y * uP.y);
      float j = h21(gl_FragCoord.xy), st = min((t1 - t0) / float(STEPS) * .66, .11), q, m;
#if TIER > 0
      // Regenfahnen: unter der Wolke hängen Schleier, in der Ferne reichen sie bis zum Horizont
      if (uQ.x > 0.) for (int i = 0; i < 10; i++) {
        float t = mix(2.5, t0, (float(i) + j) / 10.);
        vec3 p = d * t;
        vec2 f = p.xz - uQ.yz;
        float a = smoothstep(.50, .64, textureLod(tNoise, f * .031 + .11, 1.).r) * (.55 + .9 * textureLod(tNoise, vec2(az * 2.2 + p.y * .035, t * .011), 0.).g) * smoothstep(0., .5, high(p) + .25);
        a = 1. - exp(-a * uQ.x * (t0 - 2.5) * .022);
        c += T * a * vec3(.02, .10, .34); T *= 1. - a;
      }
#endif
      // Bis zur Wolke so weit, wie sicher frei ist, darin mit kleinen Schritten. Bei schönem Wetter ist im Umkreis alles leer
      float t = (uP.w > 0. ? t0 : max(t0, 8.2 / max(cos(el), .01))) + j * st;
      for (int i = 0; i < STEPS; i++) {
        if (t > t1 || T < .015) break;
        vec3 p = d * t;
        float s = dens(p, TIER > 0, q, m);
        if (s <= 0.) { t += clamp(away, st, .6); continue; }
        t += st;
        float kn = TIER > 0 ? knob : .8;
        // Weg des Lichts durch die Wolke
        float l = 0., x = .05, a_, b_;
        for (int k = 0; k < LIGHT; k++) { l += dens(p + uL.xyz * x * 1.5, k < 2, a_, b_) * x; x *= TIER > 1 ? 1.85 : 2.5; }
        l *= 13. * uQ.w;
        float a = 1. - exp(-s * st * 17. * uQ.w);
        float sun_ = exp(-l) + .20 * exp(-l * .28), amb = exp(-(1. - q) * m * min(uP.y - H0, 3.2) * .40 * uQ.w) * mix(.62, 1., q) + .13;
        // Unter der geschlossenen Decke ist es mal heller, mal finster, je nachdem, wie dick sie gerade ist
        if (uP.w > 0.) { vec2 f = p.xz - uQ.yz; amb *= mix(1., .30 + 2.2 * pow(textureLod(tNoise, f * .052 + .2, 0.).r * .7 + textureLod(tNoise, f * .17, 0.).r * .3, 1.6), uP.w); }
        c += T * a * vec3(sun_ * .84 * mix(.50, 1.12, kn), exp(-l * .11), amb * mix(.62, 1.04, kn));
        T *= 1. - a;
      }
      // Cirren in 7 km: einzelne Federn aus feinen Fäden, vorn ein Haken, hinten lang ausgezogen, dazwischen viel Blau
      if (uP.z > .01 && T > .02) {
        float t = -up + sqrt(up * up + 2. * R * 6.5 + 42.25), a = 0.;
        vec2 f = mat2(.93, -.37, .37, .93) * (d.xz * t - uQ.yz * 1.5), g = f / vec2(9., 5.);
        f += (textureLod(tNoise, f * .021, 1.).rg - .5) * 1.6;
        for (int k = 0; k < 12; k++) { // eine Feder ragt bis zu zwei Felder weit nach hinten
          vec2 i = floor(g) + vec2(k % 4 - 2, k / 4 - 1);
          float r = h21(i + 3.1), e = h21(i.yx + 8.7), z = h21(i + 51.7);
          if (r > .25 + uP.z * .55) continue;
          vec2 w = f - (i + .5 + vec2(e - .5, z - .5) * .7) * vec2(9., 5.);
          float L = 9. + 9. * z, x = w.x / L + .3; // 0 am Haken, 1 am Ende
          if (x < -.12 || x > 1.) continue;
          float y = (w.y - (e - .5) * 2.6 * x * x + .30 * exp(-x * 9.)) / (.40 + 1.2 * x);
          float fib = textureLod(tNoise, vec2(w.x * .012 + e, y * .085 + r * 7.), 0.).g * .6 + textureLod(tNoise, vec2(w.x * .03 + z, y * .21 + e * 5.), 0.).g * .4;
          a += (1. - a) * smoothstep(.36, .80, fib + .10 * (1. - x)) * exp(-y * y * 1.8) * smoothstep(-.12, .10, x) * pow(1. - x, 1.3);
        }
        a *= .22 + min(uP.z, 1.) * .16;
        c += T * a * vec3(.92, .9, .9); T *= 1. - a;
      }
      o = vec4(sqrt(c), 1. - T);
    }`;
  const SIZE = [[1024, 160, 48], [2048, 320, 64], [5120, 640, 96], [6144, 704, 128]], // je Güte: Breite und Höhe des Rundbilds, Kante des Rauschens
    PARTS = 64, // in so vielen Streifen entsteht ein Rundbild
    TIME = 1.1, // s, die das nebenher dauert
    BLEND = 1.4; // s Überblendung zum neuen Bild
  let X = null, // Werkzeug aus gl.js: { gl, tier, prog, FULL, bind }
    pVol = null,
    pBake = null,
    vol = null, // { t, n } Rauschen im Raum
    A = null, // gezeigtes Rundbild { t, f, w, h, key, off }
    B = null, // das nächste, nur während ein neues Licht heraufzieht
    job = null, // { key, i } wird gerade gebacken
    fade = 0,
    was = null, // Schlüssel des vorigen Bildes
    clock = 0;
  const drift = [0, 0]; // so weit ist das Wolkenfeld gezogen, km

  /** Was das Rundbild bestimmt: Richtung des Lichts, Wolken. */
  function keyOf(e) {
    const m = e.night > 0.9,
      d = m ? e.moon : e.orb;
    return [...norm([d[0], max(d[1], 0.045), d[2]]), ...e.puff];
  }
  const gap = (a, b) => {
    let d = 0;
    for (let i = 0; i < a.length; i++) d = max(d, abs(a[i] - b[i]) * (i == 4 ? 0.12 : 1));
    return d;
  };
  function setup(x) {
    X = x;
    pVol = X.prog("wolken-rauschen", X.FULL, VOLUME);
    pBake = X.prog("wolken", X.FULL, BAKE);
  }
  function reset() {
    vol = A = B = job = was = null;
    fade = 0;
  }
  const drop = (p) => p && (X.gl.deleteTexture(p.t), X.gl.deleteFramebuffer(p.f));
  function paper([w, h]) {
    const gl = X.gl,
      t = gl.createTexture(),
      f = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, t);
    w = min(w, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    gl.texStorage2D(gl.TEXTURE_2D, 5, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h, tier: X.tier, key: null, off: [0, 0] };
  }
  /** Rauschen und ein leeres Rundbild für die laufende Güte. */
  function build(size) {
    const gl = X.gl,
      n = size[2];
    drop(A);
    drop(B);
    if (!vol || vol.n != n) {
      if (vol) gl.deleteTexture(vol.t);
      vol = { t: gl.createTexture(), n };
      gl.activeTexture(gl.TEXTURE29);
      gl.bindTexture(gl.TEXTURE_3D, vol.t);
      gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, n, n, n);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.viewport(0, 0, n, n);
      pVol.use();
      for (let z = 0; z < n; z++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, vol.t, 0, z);
        pVol.set({ uZ: (z + 0.5) / n });
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.deleteFramebuffer(f);
    }
    A = paper(size);
    B = job = null;
    fade = 0;
  }
  /** Backt die Streifen a bis b des Rundbilds p. */
  function bake(p, key, a, b) {
    const gl = X.gl,
      x = Math.floor((a * p.w) / PARTS);
    gl.bindFramebuffer(gl.FRAMEBUFFER, p.f);
    gl.viewport(0, 0, p.w, p.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, 0, Math.floor((b * p.w) / PARTS) - x, p.h);
    const c = key[3],
      // Schwelle im Rauschen, über der Wolken stehen: mittig dicht, an den Rändern dünn besetzt
      thr = 0.5 - 0.105 * Math.log(max(c, 0.01) / max(1 - c, 0.01)) + 0.012;
    pBake.use().set({ tVol: 29, uL: [key[0], key[1], key[2], p.at * 0.004], uP: [thr, key[4], key[5], key[7]], uQ: [key[6], p.off[0], p.off[1], 1 + key[7] * 0.5] });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    if (b < PARTS) return;
    X.bind(30, p.t);
    gl.generateMipmap(gl.TEXTURE_2D);
    p.key = key;
  }
  const start = (p) => {
    p.off = [...drift];
    p.at = clock;
  };

  // ---------- Je Bild ----------
  const K = new Float32Array(14 * 4);
  /** Packt die Farben und Richtungen des Himmels für die Shader. */
  function pack(env) {
    const up = (v) => clamp((v + 0.06) / 0.08),
      set = (i, c, w = 0) => {
        K[i * 4] = c[0];
        K[i * 4 + 1] = c[1];
        K[i * 4 + 2] = c[2];
        K[i * 4 + 3] = w;
      },
      { orb = env.sun, moon = env.sun, night = 0, wet = 0, dust = 0, snow = 0 } = env,
      open = min(env.open ?? 1, 1 - max(wet, snow, dust * 0.8));
    set(0, orb, up(orb[1]) * (night < 0.6 ? 1 : 0) * open);
    set(1, moon, up(moon[1]) * soft(clamp((night - 0.36) / 0.2)) * open ** 1.7); // am hellen Tag sähe die große Scheibe wie ein Fehler aus
    set(2, env.zen || env.sky, env.stars || 0);
    set(3, env.mid || env.sky, env.aurora || 0);
    set(4, env.halo || [0, 0, 0]);
    set(5, env.lit || env.sunC, soft(clamp((night - 0.85) / 0.1)));
    set(6, env.dim || env.sky);
    set(7, env.ember || [0, 0, 0]);
  }
  /** Vor dem Umgebungsbild jedes Bildes. now: Uhr in s; icon: kleines Bild ohne Himmel, lässt die Wolken in Ruhe. */
  function tick(env, now, icon) {
    pack(env);
    K[33] = 0;
    if (icon || !env.puff) return;
    const gl = X.gl,
      n = SIZE[X.tier],
      dt = clamp(now - clock, 0, 0.5);
    clock = now;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    X.full();
    if (!A || A.tier != X.tier) build(n);
    const w = env.wind || [0, 0];
    drift[0] += w[0] * dt * 0.012;
    drift[1] += w[1] * dt * 0.012;
    gl.activeTexture(gl.TEXTURE29);
    gl.bindTexture(gl.TEXTURE_3D, vol.t);
    const key = keyOf(env);
    if (!A.key || (was && gap(key, was) > 0.2 && !env.goal)) {
      // Erstes Bild oder Schnitt: sofort ganz, und zu jedem Licht gehört ein anderes Stück Himmel
      const n = key.reduce((s, v, i) => s + v * (i + 1), 0);
      drift[0] = (n * 971.3) % 40;
      drift[1] = (n * 613.7) % 40;
      start(A);
      bake(A, key, 0, PARTS);
      drop(B);
      B = job = null;
      fade = 0;
    } else {
      const to = env.goal ? keyOf(env.goal) : key;
      if (fade > 0) {
        fade += dt / BLEND;
        if (fade >= 1) drop(A), (A = B), (B = null), (fade = 0);
      }
      if (job && gap(to, job.key) > 0.15) job = null;
      if (!job && !fade && (gap(to, A.key) > 0.02 || hypot(drift[0] - A.off[0], drift[1] - A.off[1]) > 0.5)) {
        job = { key: to, i: 0 };
        start((B ||= paper(n)));
      }
      if (job && dt > 0) {
        const i = min(PARTS, job.i + max(1, Math.ceil((PARTS * dt) / TIME)));
        bake(B, job.key, job.i, i);
        job.i = i;
        if (i == PARTS) (job = null), (fade = 1e-4);
      }
    }
    was = key;
    K[32] = soft(fade);
    K[33] = env.there ?? 1;
    for (const [i, p] of [A, B || A].entries()) {
      K[36 + i * 2] = (p.off[0] - drift[0]) / 1.1; // in Wolkenhöhen, siehe pan()
      K[37 + i * 2] = (p.off[1] - drift[1]) / 1.1;
    }
    X.bind(30, A.t);
    X.bind(31, (B || A).t);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }
  const bind = (p) => p.set({ uK: K, tPanA: 30, tPanB: 31 });

  return { HOURS, WEATHER, LANDS, day, mix, GLSL, FULL, VS, FS, setup, reset, tick, bind, sig: K };
})();
