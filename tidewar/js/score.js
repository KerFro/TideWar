// Filmmusik: adaptiver Orchestersatz, vollständig im Browser erzeugt. Grundlage ist Snd (audio.js).
//
//   Score.ready()                        Instrumente im Worker vorrechnen (Promise), einmal beim Laden aufrufen; das
//                                        verlangte Stück spielt, sobald seine Klänge da sind, der Rest folgt nebenher
//   Score.cue(name, { bar })             Stück wechseln, bar = Raster in Takten (1 nächster Taktstrich, 0 nächster Schlag)
//                                        title film camp brief plan battle night storm levi siege win lose
//   Score.soon(name)                     zieht die Klänge des Stücks vor; true, sobald alle da sind
//   Score.at(name) Score.part(name, s)   Stelle im laufenden Stück; Einstieg mittendrin (Vorspann, film.js)
//   Score.mood({ … })                    role "M"|"A", heat 0..1, night, tide -1..1, wx, side 1|2, danger 0..1
//   Score.sting(name)                    Akzent in der laufenden Tonart:
//                                        round attack move capture lost kill power tide omen siege medal
//   Score.stop(sec)                      ausblenden
//   Score.fill(D, cue, from, to, mood)   Zeitfenster auf ein beliebiges Mischpult legen (live und offline derselbe Weg)
//   Score.notes(cue, from, to, mood)     dieselben Noten als Liste (Tests, Notenbild)
//   Score.info                           alle Stücke mit Titel und Dauer; Score.now laufendes Stück, Score.title sein Titel
//
// Aufbau: 1 Harmonielehre · 2 Klangerzeugung · 3 Instrumente · 4 Spuren · 5 Themen und Stücke · 6 Planer · 7 Schnittstelle
// Das Leitmotiv (T1) ist das Originalthema des Spiels: d–a–d', dann B–F–C, zurück über g nach A.
const Score = (() => {
  const F = forge(Snd.dice), // Werkbank für die Klänge, bringt auch die Rechenhelfer mit
    { hz, db, clamp, mod, SET } = F;

  // ==================== 1 Harmonielehre ====================
  const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 },
    acc = (s) => (s == "#" ? 1 : s == "b" ? -1 : 0),
    CHORD = {
      "": [0, 4, 7],
      m: [0, 3, 7],
      5: [0, 7],
      6: [0, 4, 7, 9],
      m6: [0, 3, 7, 9],
      7: [0, 4, 7, 10],
      m7: [0, 3, 7, 10],
      maj7: [0, 4, 7, 11],
      mmaj7: [0, 3, 7, 11],
      9: [0, 4, 7, 10, 2],
      m9: [0, 3, 7, 10, 2],
      maj9: [0, 4, 7, 11, 2],
      add9: [0, 4, 7, 2],
      madd9: [0, 3, 7, 2],
      sus2: [0, 2, 7],
      sus4: [0, 5, 7],
      "7sus4": [0, 5, 7, 10],
      "7b9": [0, 4, 7, 10, 1],
      dim: [0, 3, 6],
      dim7: [0, 3, 6, 9],
      m7b5: [0, 3, 6, 10],
      aug: [0, 4, 8],
      lyd: [0, 4, 7, 11, 6],
    },
    MODE = {
      maj: [0, 2, 4, 5, 7, 9, 11],
      min: [0, 2, 3, 5, 7, 8, 10],
      dor: [0, 2, 3, 5, 7, 9, 10],
      phr: [0, 1, 3, 5, 7, 8, 10],
      lyd: [0, 2, 4, 6, 7, 9, 11],
      mix: [0, 2, 4, 5, 7, 9, 10],
      hm: [0, 2, 3, 5, 7, 8, 11],
      oct: [0, 1, 3, 4, 6, 7, 9, 10],
      iron: [0, 1, 3, 5, 6, 7, 8, 10], // phrygisch mit Tritonus: die Farbe des Pakts
    };
  /** "F#4" → 66 */
  function pitch(s) {
    const q = /^([A-G])(#|b|)(-?\d)$/.exec(s);
    if (!q) throw new Error("Note? " + s);
    return 12 * (+q[3] + 1) + NOTE[q[1]] + acc(q[2]);
  }
  const chords = new Map();
  /** Akkordsymbol + Tonart → { root, bass, pcs: Akkordtöne, sc: Leiter für Durchgänge }. */
  function chord(s, key) {
    const id = s + "|" + key;
    if (chords.has(id)) return chords.get(id);
    const q = /^([A-G])(#|b|)([^/]*?)(?:\/([A-G])(#|b|))?$/.exec(s),
      k = /^([A-G])(#|b|) (\w+)$/.exec(key);
    if (!q || !CHORD[q[3]] || !k) throw new Error(`Akkord? "${s}" in "${key}"`);
    const root = mod(NOTE[q[1]] + acc(q[2]), 12),
      iv = CHORD[q[3]],
      pcs = iv.map((x) => (x + root) % 12),
      sc = new Set(MODE[k[3]].map((x) => mod(x + NOTE[k[1]] + acc(k[2]), 12)));
    // Akkordtöne verdrängen ihre leiterfremden Nachbarn: über A-Dur wird in d-Moll aus c ein cis
    pcs.forEach((p, i) => {
      if (sc.has(p)) return;
      const up = [4, 11, 9, 2, 6].includes(iv[i]),
        n = [mod(p - 1, 12), mod(p + 1, 12)],
        x = up ? n[0] : n[1],
        y = up ? n[1] : n[0];
      if (sc.has(x) && !pcs.includes(x)) sc.delete(x);
      else if (sc.has(y) && !pcs.includes(y)) sc.delete(y);
      sc.add(p);
    });
    const bass = q[4] ? mod(NOTE[q[4]] + acc(q[5]), 12) : root;
    // Ein leiterfremder Basston (Dm/C#) verdrängt seinen tieferen oder höheren Nachbarn
    if (!sc.has(bass)) {
      const x = [mod(bass - 1, 12), mod(bass + 1, 12)].find((p) => sc.has(p) && !pcs.includes(p));
      if (x != null) sc.delete(x);
      sc.add(bass);
    }
    const c = { n: s, root, bass, pcs, sc: [...sc].sort((a, b) => a - b) };
    chords.set(id, c);
    return c;
  }
  /** Tonhöhenklasse pc im Bereich ab lo (eine Oktave) */
  const over = (pc, lo) => lo + mod(pc - lo, 12);
  /** Alle Töne einer Tonmenge zwischen lo und hi */
  function tones(pcs, lo, hi) {
    const l = [];
    for (let m = lo; m <= hi; m++) if (pcs.includes(mod(m, 12))) l.push(m);
    return l;
  }
  // Mögliche Halbtonabstände der Stufen 1–7
  const STEP = [[0], [2, 1], [4, 3], [5, 6], [7, 6, 8], [9, 8], [10, 11, 9]];
  /** Stufe d (1 = Grundton, 8 = Oktave, auch 0 und negativ) über dem Akkordgrundton, erste Oktave ab lo */
  function degree(c, d, lo) {
    const s = mod(d - 1, 7),
      iv = (l) => l.map((p) => mod(p - c.root, 12)),
      own = iv(c.pcs),
      all = iv(c.sc);
    const x = STEP[s].find((v) => own.includes(v)) ?? STEP[s].find((v) => all.includes(v)) ?? STEP[s][0];
    return over(c.root, lo) + 12 * Math.floor((d - 1) / 7) + x;
  }
  /**
   * Begleitlagen mit Stimmführung: für jede Harmonie n Töne zwischen lo und hi, so dass sich die Stimmen möglichst wenig
   * bewegen, keine Quint- und Oktavparallelen entstehen und unten nichts eng liegt. Suche mit den 9 besten Wegen.
   */
  function voicing(list, n, lo, hi) {
    const mid = (lo + hi) / 2,
      sets = list.map((c) => {
        const T = tones(c.pcs, lo, hi),
          out = [],
          need = c.pcs.slice(0, 3).filter((p, i) => i != 2 || c.pcs.length < 5),
          go = (i, v) => {
            if (v.length == n) {
              const have = new Set(v.map((m) => m % 12)),
                miss = need.filter((p) => !have.has(p)).length + (c.pcs[3] != null && !have.has(c.pcs[3]) ? 0.6 : 0);
              if (n >= 3 && miss >= 2) return;
              let s = miss * 7;
              for (let k = 1; k < n; k++) {
                const g = v[k] - v[k - 1];
                if (g < 3) s += v[k] < 60 ? 9 : 3;
                if (g < 5 && v[k - 1] < 48) s += 5;
                if (g > 9) s += (g - 9) * 0.7;
                // Kleine Sekunden und Nonen reiben in liegenden Akkorden
                for (let j = 0; j < k; j++) if ((v[k] - v[j]) % 12 == 1) s += 9;
              }
              // Terz nicht verdoppeln, Mitte des Bereichs bevorzugen
              if (v.filter((m) => m % 12 == c.pcs[1]).length > 1) s += 2.5;
              s += Math.abs(v.reduce((a, b) => a + b, 0) / n - mid) * 0.25;
              out.push([s, v]);
              return;
            }
            for (let k = i; k < T.length; k++) go(k + 1, [...v, T[k]]);
          };
        go(0, []);
        return out.sort((a, b) => a[0] - b[0]).slice(0, 70);
      });
    let beam = [[0, []]];
    for (const S of sets) {
      const nx = [];
      for (const [s0, path] of beam) {
        const a = path[path.length - 1];
        for (const [s1, v] of S) {
          let s = s0 + s1;
          if (a)
            for (let i = 0; i < n; i++) {
              const d = Math.abs(v[i] - a[i]);
              s += d + (d > 4 ? (d - 4) * 1.5 : 0) + (i == n - 1 && d > 2 ? 1 : 0);
              for (let k = 0; k < i; k++) {
                const g = (a[i] - a[k]) % 12;
                if ((g == 0 || g == 7) && (v[i] - v[k]) % 12 == g && v[i] != a[i]) s += 5;
              }
            }
          nx.push([s, path, v]);
        }
      }
      nx.sort((a, b) => a[0] - b[0]);
      beam = nx.slice(0, 9).map(([s, p, v]) => [s, [...p, v]]);
    }
    return beam[0][1];
  }
  // ==================== 2 Klangerzeugung ====================
  // Jeder Klang wird einmal vorgerechnet, und zwar im Worker, damit das Spiel dabei nicht stockt. Die Werkbank darf deshalb
  // nichts von außen benutzen (dice ist Snd.dice). Streicher, Bläser und Chor bestehen aus einzelnen Spielern, Gezupftes
  // und Geschlagenes aus gedämpften Schwingungen. Lange Töne sind mit ihrer Schleifenlänge periodisch. Was dauert, ist ein
  // Generator und gibt zwischendurch ab (yield): Ist kein Worker erlaubt, rechnet das Spiel selbst, in kleinen Scheiben.
  function forge(dice) {
    const TAU = 2 * Math.PI,
      hz = (m) => 440 * 2 ** ((m - 69) / 12),
      db = (x) => 10 ** (x / 20),
      clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x),
      mod = (a, n) => ((a % n) + n) % n,
      RATE = 32000,
      CR = 160, // Stützstellen je Sekunde für Tonhöhen- und Lautstärkekurven
      WAVE = 4096, // Stützstellen einer Schwingungsform
      curve = (sec, f) => Float32Array.from({ length: Math.round(sec * CR) + 1 }, (_, i) => f(i / CR)),
      kept = new Map(),
      /** Einmal gerechnet, dann gemerkt */
      keep = (key, f) => (kept.has(key) || kept.set(key, f()), kept.get(key));

    /** Addiert gedämpfte Sinusschwingungen zu y. M: [Hz, Pegel, T60, Phase]. Tonhöhe fällt anfangs um den Anteil gl. */
    function modal(y, rate, M, gl = 0, gt = 0.03) {
      for (const [f, a, t60, ph = 0] of M) {
        const d = 10 ** (-3 / (t60 * rate)),
          w = (TAU * f) / rate,
          end = Math.min(y.length, Math.ceil(t60 * rate * 1.2));
        let x = a * Math.cos(ph),
          s = a * Math.sin(ph),
          c1 = Math.cos(w) * d,
          s1 = Math.sin(w) * d;
        for (let i = 0; i < end; i++) {
          if (gl && !(i & 31)) {
            const g = w * (1 + gl * Math.exp(-i / rate / gt));
            c1 = Math.cos(g) * d;
            s1 = Math.sin(g) * d;
          }
          y[i] += s;
          const t = x * c1 - s * s1;
          s = x * s1 + s * c1;
          x = t;
        }
      }
      return y;
    }

    /** Beiwerte eines Bandpasses um f mit der Güte q */
    function band(f, q, rate) {
      const w = (TAU * f) / rate,
        al = Math.sin(w) / (2 * q);
      return [al / (1 + al), (-2 * Math.cos(w)) / (1 + al), (1 - al) / (1 + al)];
    }
    const twist = (h) => keep(
      "fft" + h,
      () => [Math.cos, Math.sin].map((f) => Float64Array.from({ length: h }, (_, k) => f((Math.PI * k) / h))),
    );
    /** Schnelle Fouriertransformation (Zweierpotenz) am Platz. Zurück geht es mit vertauschtem Real- und Imaginärteil. */
    function* fft(re, im) {
      const n = re.length;
      for (let i = 1, j = 0; i < n; i++) {
        let b = n >> 1;
        for (; j & b; b >>= 1) j ^= b;
        j ^= b;
        if (i < j) {
          let t = re[i];
          re[i] = re[j];
          re[j] = t;
          t = im[i];
          im[i] = im[j];
          im[j] = t;
        }
      }
      for (let h = 1; h < n; h <<= 1) {
        butterfly(re, im, h, ...twist(h));
        if (n > 1e4) yield;
      }
    }
    function butterfly(re, im, h, C, S) {
      for (let i = 0; i < re.length; i += h << 1)
        for (let k = 0; k < h; k++) {
          const p = i + k,
            q = p + h,
            x = re[q] * C[k] - im[q] * S[k],
            y = re[q] * S[k] + im[q] * C[k];
          re[q] = re[p] - x;
          im[q] = im[p] - y;
          re[p] += x;
          im[p] += y;
        }
    }

    // ---------- Klangkörper ----------
    // [Hz, dB]: Luftresonanz, Deckenmoden, Steghügel, Abfall nach oben
    const BODY = {
      vn: [
        [190, -16],
        [275, -4],
        [380, -8],
        [460, 0],
        [560, 0],
        [700, -6],
        [900, -5],
        [1250, -6],
        [1700, -5],
        [2300, -1],
        [2900, -1],
        [3800, -7],
        [5200, -15],
        [8000, -27],
        [13000, -42],
      ],
      va: [
        [125, -13],
        [220, -4],
        [340, -3],
        [430, 0],
        [600, -5],
        [1000, -5],
        [1500, -5],
        [2000, -3],
        [2600, -5],
        [3500, -11],
        [5000, -19],
        [8000, -32],
        [13000, -46],
      ],
      vc: [
        [60, -9],
        [98, -3],
        [150, -3],
        [180, 0],
        [225, 0],
        [310, -5],
        [450, -4],
        [700, -5],
        [1000, -4],
        [1500, -5],
        [2100, -9],
        [3000, -15],
        [5000, -26],
        [8000, -38],
        [13000, -50],
      ],
      cb: [
        [36, -9],
        [62, -3],
        [100, 0],
        [165, -2],
        [250, -4],
        [400, -6],
        [700, -9],
        [1100, -13],
        [2000, -20],
        [4000, -32],
        [9000, -48],
      ],
    };
    const lin = (pts, f) => {
      const n = pts.length - 1;
      if (f <= pts[0][0]) return pts[0][1] - 24 * Math.log2(pts[0][0] / f);
      if (f >= pts[n][0]) return pts[n][1] - 24 * Math.log2(f / pts[n][0]);
      const i = pts.findIndex((p) => p[0] >= f),
        [a, x] = pts[i - 1],
        [b, y] = pts[i];
      return x + ((y - x) * Math.log(f / a)) / Math.log(b / a);
    };
    /** Impulsantwort eines Streichinstruments: rund hundert gedämpfte Eigenschwingungen, die der Kurve folgen. */
    const body = (k, no) =>
      keep("body" + k + no, () => {
        const r = dice(k.charCodeAt(0) * 131 + k.charCodeAt(1) * 7 + no * 977),
          y = new Float32Array(0.065 * RATE),
          M = [];
        for (let f = BODY[k][0][0]; f < 11000; f += 30 + f * (0.035 + 0.04 * r())) {
          const B = f / (11 + 13 * r()); // Bandbreite
          M.push(
            [
              f * (0.98 + 0.04 * r()),
              (TAU * B * db(lin(BODY[k], f)) * (0.7 + 0.6 * r())) / RATE,
              2.2 / B,
              r() * TAU,
            ],
          );
        }
        return modal(y, RATE, M).map((v, i) => v * Math.min(1, (y.length - i) / 200));
      });
    /** Mischt die Gruppen to auf ch Kanäle. l: je Gruppe [Impulsantwort ihres Klangkörpers oder null, Platz im Stereobild] */
    function* seat(to, l, ch, sr) {
      const n = to[0].length,
        out = Array.from({ length: ch }, () => new Float32Array(n)),
        gain = l.map(
          ([, x]) => (ch < 2 || !x ? [1, 1] : [Math.cos, Math.sin].map((f) => f(((x + 1) * Math.PI) / 4))),
        );
      if (!l[0][0]) {
        out.forEach((o, c) => to.forEach((y, j) => y.forEach((v, i) => (o[i] += v * gain[j][c]))));
        return out;
      }
      // Schnelle Faltung in Blöcken. Zwei Gruppen teilen sich eine Transformation, ebenso die beiden Kanäle.
      const len = l[0][0].length,
        N = len > 1000 ? 8192 : 4096,
        step = N - len + 1,
        zero = [new Float64Array(N), new Float64Array(N)],
        [a, b, A, B] = Array.from({ length: 4 }, () => new Float64Array(N)),
        W = [];
      for (const [j, [ir]] of l.entries()) {
        W[j] = [new Float64Array(N), new Float64Array(N)];
        for (let c = 0; c < ch; c++) for (let i = 0; i < len; i++) W[j][c][i] = ir[i] * gain[j][c];
        yield* fft(...W[j]);
        yield;
      }
      for (let t = 0; t < n; t += step) {
        A.fill(0);
        B.fill(0);
        for (let j = 0; j < to.length; j += 2) {
          const x = to[j].subarray(t, t + step),
            y = to[j + 1] && to[j + 1].subarray(t, t + step),
            [P, Q] = W[j],
            [R, T] = W[j + 1] || zero;
          a.fill(0);
          b.fill(0);
          a.set(x);
          if (y) b.set(y);
          yield* fft(a, b);
          for (let k = 0; k < N; k++) {
            const q = (N - k) & (N - 1),
              xr = (a[k] + a[q]) / 2,
              xi = (b[k] - b[q]) / 2,
              yr = (b[k] + b[q]) / 2,
              yi = (a[q] - a[k]) / 2;
            A[k] += xr * P[k] - xi * Q[k] + yr * R[k] - yi * T[k];
            B[k] += xr * Q[k] + xi * P[k] + yr * T[k] + yi * R[k];
          }
        }
        yield* fft(B, A);
        const e = Math.min(N, n - t);
        for (let i = 0; i < e; i++) out[0][t + i] += A[i] / N;
        if (ch > 1) for (let i = 0; i < e; i++) out[1][t + i] += B[i] / N;
        yield;
      }
      return out;
    }

    // ---------- Spieler ----------
    /** Schwingungsform aus den Teiltönen h[0]..h[1] mit Pegel und Phase aus amp(k) */
    function wave(amp, h) {
      const M = [];
      for (let k = h[0]; k <= h[1]; k++) {
        const [a, ph = 0] = amp(k);
        M.push([k, a, Infinity, ph]);
      }
      const y = modal(new Float32Array(WAVE + 1), WAVE, M);
      y[WAVE] = y[0];
      return y;
    }
    /**
     * Eine Stimme auf y: Schwingungsform T mit der Frequenz f, Verstimmung c in Cent und Lautstärke a als Kurven, die Schwingung
     * beginnt um den Teil ph versetzt.
     */
    function voice(y, sr, T, f, c, a, ph = 0) {
      const len = sr / CR,
        k = (WAVE * f) / sr;
      let p = WAVE * (1 - ph),
        s = k * 2 ** (c[0] / 1200),
        v = a[0];
      for (let q = 1, i = 0; i < y.length; q++) {
        const s1 = k * 2 ** (c[q] / 1200),
          ds = (s1 - s) / len,
          dv = (a[q] - v) / len,
          e = Math.min(y.length, i + len);
        for (; i < e; i++) {
          if (p >= WAVE) p -= WAVE;
          const j = p | 0;
          y[i] += v * (T[j] + (T[j + 1] - T[j]) * (p - j));
          p += s;
          s += ds;
          v += dv;
        }
        s = s1;
        v = a[q];
      }
    }
    /**
     * Eigenheiten der n Spieler eines Satzes, einer nach dem anderen: Verstimmung, Vibrato, Einsatz, Unruhe in Tonhöhe und
     * Lautstärke. Drei Besetzungen k, damit benachbarte Töne nicht im Gleichschritt vibrieren.
     */
    function* cast(S, p, k) {
      const [A, L] = S.loop || [0, 2.4],
        r = dice(p.id.charCodeAt(0) * 7919 + p.id.length * 131 + k * 31 + p.n),
        // Langsame Bewegung aus Schwingungen, die in die Schleife passen
        sway = (ks, a, e) => ks.map(
          (q) => [(TAU * Math.max(1, Math.round(q * L))) / L, r() * TAU, (a * (0.5 + r())) / q ** e],
        ),
        sum = (l, t) => l.reduce((s, [w, q, a]) => s + a * Math.sin(w * t + q), 0);
      for (let i = 0; i < p.n; i++) {
        const [vd0, v0, v1, von] = p.vib,
          vr = Math.round((v0 + r() * (v1 - v0)) * L) / L,
          vd = vd0 * (0.7 + 0.6 * r()),
          vo = von * (0.7 + 0.6 * r()),
          vp = r() * TAU,
          t0 = r() * p.late,
          sc = (r() - 0.65) * p.scoop,
          D = sway([0.4, 0.8, 1.3, 2.1], p.drift, 0.5),
          J = sway([0.4, 0.9, 1.4], p.sway, 0.5),
          Z = sway([6.7, 10.3, 13.9], p.jit || 0, 0),
          von1 = (t) => clamp((t - vo) / 0.45),
          c = curve(
            S.sec,
            (t) =>
              sc * Math.exp(-Math.max(0, t - t0) / 0.07) +
              vd * von1(t) * Math.sin(TAU * vr * t + vp) +
              sum(D, t) +
              sum(Z, t),
          ),
          off = p.n > 1 ? (((i * 7) % p.n) / (p.n - 1) - 0.5) * 2 : 0;
        let mean = 0;
        for (let q = A * CR; q < (A + L) * CR; q++) mean += 2 ** (c[Math.round(q)] / 1200) / (L * CR);
        yield {
          det: off * p.det + (r() - 0.5) * p.det * 0.4,
          ph: p.n > 1 ? r() : 0,
          c,
          mean,
          amp: p.parts.map((w) =>
            curve(S.sec, (t) => {
              const a = 1 + (p.am || 0) * von1(t) * Math.sin(TAU * vr * t + vp + 0.8) + sum(J, t);
              return (a * p.env(t - t0 - (w.late || 0), i, w)) / Math.sqrt(p.n);
            }),
          ),
        };
      }
    }
    /** Rauschen durch einen Bandpass (f, q) auf y, Verlauf env(t). Wiederholt sich nach L Sekunden, passend zur Schleife. */
    function breath(y, sr, L, env, f, q) {
      const h = keep(`hiss${L}/${sr}`, () => {
          const r = dice(99);
          return Float32Array.from({ length: Math.round(L * sr) }, () => (r() * 2 - 1) * Math.sqrt(sr / RATE));
        }),
        e = curve(y.length / sr, env),
        [b0, a1, a2] = band(f, q, sr),
        len = sr / CR;
      let x1 = 0,
        x2 = 0,
        y1 = 0,
        y2 = 0;
      for (let i = 0, k = 0; i < y.length; i++) {
        const x = h[k],
          v = b0 * (x - x2) - a1 * y1 - a2 * y2,
          g = i / len,
          j = g | 0;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = v;
        y[i] += v * (e[j] + (e[j + 1] - e[j]) * (g - j));
        if (++k == h.length) k = 0;
      }
    }
    /**
     * Alle Spieler von p spielen den Ton m für den Klang S, verteilt auf die Plätze l (siehe seat). waves: je Teiltongruppe eine
     * Schwingungsform · air(y, i): Geräusche am Platz i. Liefert die Kanäle c und die mittlere Abweichung dev vom Sollton in
     * Cent (durch das Runden auf ganze Schwingungen je Schleife); sie wird beim Abspielen ausgeglichen.
     */
    function* tutti(S, m, p, waves, l, air) {
      const sr = S.rate || RATE,
        L = S.loop && S.loop[1],
        to = l.map(() => new Float32Array(Math.round(S.sec * sr))),
        // Die Besetzung gilt für alle Töne
        who = keep("cast" + p.id + (m % 3), () => ({ l: [], more: cast(S, p, m % 3) }));
      let dev = 0;
      for (let i = 0; i < p.n; i++) {
        const s = (who.l[i] ||= who.more.next().value),
          f = hz(m) * 2 ** (s.det / 1200),
          // ganze Zahl von Schwingungen je Schleife
          fr = L ? Math.max(1, Math.round(f * L)) / L / s.mean : f;
        dev += Math.log2((fr * s.mean) / hz(m));
        waves.forEach((w, j) => voice(to[i % l.length], sr, w, fr, s.c, s.amp[j], s.ph));
        yield;
      }
      for (const [i, y] of to.entries()) yield air(y, i);
      return { c: yield* seat(to, l, S.ch || 1, sr), dev: (1200 * dev) / p.n };
    }

    // ---------- Streicher ----------
    const rise = (t, at) => (t <= 0 ? 0 : 1 - Math.exp(-t / at)),
      BOW = {
        sus: {
          parts: [{}],
          env: (t) => rise(t, 0.085) * (1 + 0.25 * Math.exp(-t / 0.12)),
          nz: (t) => 1 + 3.5 * Math.exp(-t / 0.05),
        },
        // Springbogen: kurzer Biss, dann klingt nur noch der Korpus
        short: {
          parts: [{}],
          env: (t) => rise(t, 0.007) * (t < 0.055 ? 1 : Math.exp((0.055 - t) / 0.05)),
          nz: (t) => 5 * Math.exp(-t / 0.03),
        },
        // Tremolo: jeder Spieler streicht in eigenem Tempo hin und her
        trem: {
          parts: [{}],
          env(t, i) {
            // 10 bis 15 Striche je Sekunde, jeder Spieler für sich; auf halbe gerundet, damit die Schleife aufgeht
            const n = Math.round((10.5 + ((i * 37) % 11) * 0.42) * 2) / 2;
            return rise(t, 0.05) * (0.42 + 0.75 * Math.sin(Math.PI * (((t + 9) * n + i * 0.37) % 1)) ** 0.7);
          },
          nz: (t) => 1.6 + 2 * Math.exp(-t / 0.05),
        },
      },
      RUB = { vn: 3000, va: 2200, vc: 1500, cb: 800 }; // Lage des Bogengeräuschs
    function* bowed(S, m, k, p) {
      const l = [];
      for (const x of p.n < 2 ? [0] : S.ch > 1 ? [-0.55, 0.05, 0.6] : [0, 0]) yield l.push(
        [body(k, p.n > 1 ? l.length : 7), x],
      );
      const f = hz(m),
        B = BOW[p.bow],
        way = { det: 7, vib: [15, 5, 6.4, 0.18], late: 0.03, scoop: 26, drift: 3.2, sway: 0.06, am: 0.07 },
        w = wave((h) => [(h == 1 ? 1 : 0.92) / h ** 1.04, h * h * 0.013], [1, Math.min(90, Math.floor(15000 / f))]),
        rub = (t) => 0.05 * B.nz(t) * Math.min(1, t / 0.004 + 0.05);
      yield;
      return yield* tutti(S, m, { ...way, ...B, ...p }, [w], l, (y, i) =>
        breath(y, RATE, S.loop ? S.loop[1] : 1, rub, RUB[k] * (0.85 + i * 0.15), 0.7),
      );
    }

    // ---------- Blech ----------
    // fl: Schalltrichter unten, fc/s: obere Grenze und Steilheit für leise und laut, pk: Formant, at: Ansprechzeit
    const BRASS = {
      hn: { fl: 230, fc: [560, 1150], s: [3.0, 2.35], pk: [420, 1.25], at: 0.03 },
      tp: { fl: 480, fc: [1500, 2700], s: [2.8, 2.4], pk: [1250, 1.3], at: 0.016 },
      tb: { fl: 170, fc: [600, 1350], s: [2.6, 2.1], pk: [540, 1.3], at: 0.022 },
      tu: { fl: 60, fc: [230, 520], s: [2.6, 2.2], pk: [250, 1.2], at: 0.03 },
    };
    /** Je lauter, desto mehr Obertöne; hohe Teiltöne sprechen später an und schießen im Forte kurz über. */
    function blown(S, m, k, p, x) {
      const B = BRASS[k],
        f = hz(m),
        top = Math.min(80, Math.floor(14000 / f)),
        amp = (h) => {
          const g = h * f,
            peak = 1 + (B.pk[1] - 1) * Math.exp(-((Math.log2(g / B.pk[0]) * 2) ** 2)),
            low = Math.sqrt(1 + (B.fl / g) ** 2),
            high = 1 + (g / B.fc[x]) ** B.s[x];
          return [(0.4 * peak) / low / high, h * h * 0.02];
        },
        cut = [1, 4, 10, 81],
        waves = [0, 1, 2].filter((i) => cut[i] <= top).map(
          (i) => wave(amp, [cut[i], Math.min(top, cut[i + 1] - 1)]),
        ),
        way = {
          det: 5,
          vib: [2.5, 4.6, 5.4, 0.5],
          late: p.n > 1 ? 0.02 : 0.003,
          scoop: 36,
          drift: 1.4,
          jit: 1.3,
          sway: 0.035,
          am: 0.03,
          parts: [0, 1, 2].map(
            (i) => ({ late: i * 0.011, at: B.at * (1 + i * 0.75), over: (0.1 + i * 0.16) * (x ? 1 : 0.4) }),
          ),
          env: (t, i, w) => (t <= 0 ? 0 : (1 - Math.exp(-((t / w.at) ** 1.35))) * (1 + w.over * Math.exp(-t / 0.13))),
        },
        puffs = (t) => 0.006 + 0.05 * (1 + x) * Math.exp(-t / 0.022) * Math.min(1, t / 0.003);
      return tutti(S, m, { ...way, ...p, id: p.id + x }, waves, p.n > 1 ? [[null, -0.3], [null, 0.3]] : [[null, 0]], (y, i) =>
        i || breath(y, RATE, S.loop[1], puffs, clamp(f * 3, 400, 2600), 1.1),
      );
    }

    // ---------- Chor ----------
    // Formanten [Hz, dB, Bandbreite] für Männer/Frauen, „a“ und „u“
    const VOWEL = {
      ma: [[620, 0, 110], [1060, -5, 130], [2450, -11, 190], [2750, -12, 210], [3150, -20, 240]],
      mu: [[350, 0, 80], [640, -13, 110], [2450, -30, 200], [2750, -31, 220]],
      wa: [[800, 0, 130], [1180, -4, 150], [2850, -16, 230], [3600, -23, 260], [4600, -38, 300]],
      wu: [[400, 0, 100], [780, -13, 130], [2750, -33, 230], [3600, -38, 260]],
    };
    function sung(S, m, v) {
      const f = hz(m),
        sr = S.rate,
        // Drei Untergruppen mit etwas verschiedenen Mundräumen; die erste Resonanz folgt hohen Tönen
        l = [-0.7, 0, 0.7].map((x, i) => {
          const M = VOWEL[v].map(
            ([F, g, B], j) => [Math.max(F * [0.96, 1, 1.05][i], j ? 0 : f * 1.02), (TAU * B * db(g)) / sr, 2.2 / B],
          );
          return [modal(new Float32Array(0.03 * sr), sr, M), x];
        }),
        way = {
          id: v,
          n: 12,
          det: 10,
          vib: [25, 4.7, 6.1, 0.25],
          late: 0.08,
          scoop: 45,
          drift: 3,
          jit: 2,
          sway: 0.09,
          am: 0.1,
          parts: [{}],
          env: (t) => (t <= 0 ? 0 : 1 - Math.exp(-((t / 0.13) ** 1.5))),
        },
        w = wave(
          (h) => [1 / h ** (v[1] == "a" ? 1.05 : 1.3), h * h * 0.05],
          [1, Math.min(60, Math.floor(9000 / f))],
        );
      return tutti(
        S,
        m,
        way,
        [w],
        l,
        (y) => breath(y, sr, S.loop[1], (t) => 0.05 + 0.05 * Math.exp(-t / 0.1), 1900, 0.6),
      );
    }

    // ---------- Holz ----------
    // h: Pegel der Teiltöne in dB oder form: Formantkurve · air: Atem · vib, am: Vibrato in Tonhöhe und Lautstärke
    const WOOD = {
      fl: { h: [0, -9, -17, -24, -31, -36, -42], air: 0.045, vib: [7, 4.8, 5.4, 0.35], am: 0.13, at: 0.055 },
      cl: {
        h: [0, -30, -7, -29, -13, -27, -19, -31, -25, -34, -31, -37, -36],
        air: 0.006,
        vib: [1.5, 4, 5, 0.8],
        am: 0.015,
        at: 0.035,
      },
      eh: {
        form: [[260, 0], [520, 0], [930, 3], [1500, -6], [2400, -6], [3500, -18], [6000, -36]],
        air: 0.006,
        vib: [9, 5, 5.6, 0.4],
        am: 0.07,
        at: 0.03,
      },
    };
    function wood(S, m, k) {
      const W = WOOD[k],
        f = hz(m),
        top = Math.min(W.h ? W.h.length : 40, Math.floor(12000 / f)),
        dB = (h) => (W.h ? W.h[h - 1] - (k == "cl" && h > 1 ? Math.max(0, m - 70) * 0.55 : 0) : lin(W.form, h * f) - 4 * Math.log2(h)),
        amp = (h) => [0.5 * db(dB(h)), h * 0.7],
        way = {
          id: k,
          n: 1,
          det: 0,
          late: 0.002,
          scoop: 22,
          drift: 1.3,
          jit: 0.9,
          sway: 0.04,
          vib: W.vib,
          am: W.am,
          parts: [{ at: W.at }, { at: W.at * 1.7, late: 0.01 }],
          env: (t, i, w) => (t <= 0 ? 0 : 1 - Math.exp(-((t / w.at) ** 1.4))),
        },
        waves = [[1, 3], [4, top]].filter((h) => h[0] <= top).map((h) => wave(amp, [h[0], Math.min(top, h[1])])),
        air = (t) => W.air * (0.55 + 1.6 * Math.exp(-t / 0.05)) * Math.min(1, t / 0.01);
      return tutti(
        S,
        m,
        way,
        waves,
        [[null, 0]],
        (y) => breath(y, RATE, S.loop[1], air, clamp(f * 2, 700, 3800), 0.9),
      );
    }
    /** Ruf des Leviathans: ein sehr tiefer, langsam gleitender Ton in einem riesigen Körper */
    function* whale(S, m, x) {
      const y = new Float32Array(S.sec * RATE),
        path = x ? [0, 5, 9, 8, 3, -4, -7] : [0, -2, 6, 13, 12, 5, 1],
        T = wave((h) => [1 / h ** 1.1 / (1 + ((h * hz(m)) / 420) ** 2), h], [1, 24]),
        glide = (t) => {
          const q = (t / S.sec) * (path.length - 1),
            i = Math.min(path.length - 2, Math.floor(q)),
            u = q - i;
          return 100 * (path[i] + (path[i + 1] - path[i]) * u * u * (3 - 2 * u));
        },
        arch = (t) => Math.max(0, Math.sin((Math.PI * t) / S.sec)) ** 0.8;
      for (const i of [0, 1, 2]) {
        const c = curve(S.sec, (t) => glide(t) + 12 * Math.sin(TAU * (3.1 + i * 0.4) * t + i)),
          a = curve(S.sec, (t) => 0.4 * arch(t) * (1 + 0.22 * Math.sin(TAU * (11 + i * 1.7) * t)));
        voice(y, RATE, T, hz(m) * (1 + (i - 1) * 0.004), c, a);
        yield;
      }
      return { c: yield* seat([y], [[body("cb", 3 + x), 0]], 1, RATE) };
    }

    // ---------- Gezupft ----------
    /** Karplus-Strong mit Allpass-Stimmung. pos: Zupfstelle, wid: Breite des Fingers in s, s: Dämpfung der Höhen */
    function pluck(m, sec, p, r) {
      const f = hz(m),
        y = new Float32Array(sec * RATE),
        N = Math.floor(RATE / f - p.s - 0.3),
        d = RATE / f - p.s - N,
        C = (1 - d) / (1 + d),
        g = 10 ** (-3 / (f * p.t60)),
        w = Math.max(1, Math.round(Math.min(p.wid * RATE, N / 5))),
        // Kraft am Steg: Rechteck je nach Zupfstelle, durch die Fingerbreite geglättet, dazu ein Hauch Rauschen
        raw = Float32Array.from({ length: N }, (_, i) => (i < N * p.pos ? 1 - p.pos : -p.pos) + (r() - 0.5) * p.nz),
        l = raw.map((_, i) => {
          let v = 0,
            q = 0;
          for (let k = -w; k <= w; k++) {
            const h = 1 + Math.cos((Math.PI * k) / (w + 1));
            v += raw[(i + k + N) % N] * h;
            q += h;
          }
          return v / q;
        });
      let k = 0,
        x1 = 0,
        a1 = 0,
        o1 = 0;
      for (let i = 0; i < y.length; i++) {
        const x = l[k],
          a = g * ((1 - p.s) * x + p.s * x1);
        o1 = C * a + a1 - C * o1;
        x1 = x;
        a1 = a;
        l[k] = o1;
        y[i] = x;
        if (++k == N) k = 0;
      }
      return y;
    }

    // ---------- Geschlagen ----------
    /** Rauschstoß durch einen Bandpass: a = Pegel am Anfang, at = Anstieg, t0 = Beginn */
    function puff(y, r, { a, f, q, t60, at = 0.0005, t0 = 0 }) {
      const [b0, a1, a2] = band(f, q, RATE),
        i0 = Math.round(t0 * RATE),
        n = Math.min(y.length - i0, Math.ceil(t60 * RATE * 1.3)),
        k = 10 ** (-3 / (t60 * RATE));
      let x1 = 0,
        x2 = 0,
        y1 = 0,
        y2 = 0,
        e = a / Math.sqrt((1.571 * f) / q / (1.5 * RATE));
      for (let i = 0; i < n; i++) {
        const x = r() * 2 - 1,
          v = b0 * (x - x2) - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = v;
        e *= k;
        y[i0 + i] += v * e * Math.min(1, i / (at * RATE));
      }
      return y;
    }
    const buf = (sec) => new Float32Array(Math.round(sec * RATE)),
      SKIN = [
        1,
        1.594,
        2.136,
        2.296,
        2.653,
        2.918,
        3.156,
        3.501,
        3.6,
        3.652,
        4.06,
        4.154,
        4.6,
        4.83,
        5.13,
        5.42,
        5.96,
      ];
    /** Trommel: Eigenschwingungen einer Membran (Grundton f, Nachklang t60) und Anschlaggeräusche nz */
    function drum(r, sec, f, t60, { gl = 0.3, gt = 0.025, fall = 0.4, damp = 0.4, at = 0.0008, k = 17, nz = [] }) {
      const y = modal(
        buf(sec),
        RATE,
        SKIN.slice(0, k).map(
          (q, i) => [f * q * (0.99 + 0.02 * r()), 1 / (1 + i * fall), t60 / (1 + i * damp), r() * 0.8],
        ),
        gl,
        gt,
      );
      nz.forEach((q) => puff(y, r, q));
      for (let i = 0; i < at * RATE; i++) y[i] *= i / (at * RATE);
      return y;
    }
    /** Wirbel als Schleife: viele leise Schläge des Klangs y, über das Ende hinweg in den Anfang geschrieben */
    function roll(y, r, L, per) {
      const n = Math.round(L * RATE),
        out = new Float32Array(n),
        cnt = Math.round(L * per);
      for (let h = 0; h < cnt; h++) {
        const at = Math.round(((h + (r() - 0.5) * 0.25) / cnt) * n),
          a = (h % 2 ? 0.86 : 1) * (0.8 + 0.4 * r());
        for (let i = 0, k = mod(at, n); i < y.length; i++) {
          out[k] += y[i] * a;
          if (++k == n) k = 0;
        }
      }
      return out;
    }
    /**
     * Becken und Gongs: hunderte dicht liegende Eigenschwingungen je Band [von, bis, Anzahl, Pegel, T60, Anstieg]. Real- und
     * Imaginärteil der Rücktransformation sind zwei verschiedene Kanäle desselben Klangs. Ohne T60 entsteht eine Schleife.
     */
    function* metal(pow, rate, bands, r) {
      const n = 1 << pow,
        out = [new Float32Array(n), new Float32Array(n)];
      for (const [f0, f1, cnt, a, t60, at] of bands) {
        const re = new Float64Array(n),
          im = new Float64Array(n);
        for (let i = 0; i < cnt; i++) {
          const k = Math.round((f0 * (f1 / f0) ** r() * n) / rate),
            g = Math.sqrt(-Math.log(1 - r() * 0.999) / cnt),
            q = r() * TAU;
          re[k] += g * Math.cos(q);
          im[k] += g * Math.sin(q);
        }
        yield* fft(re, im);
        yield;
        const d = t60 ? 10 ** (-3 / (t60 * rate)) : 1,
          q = t60 ? Math.exp(-1 / (at * rate)) : 0;
        let e = a,
          u = t60 ? 1 : 0;
        for (let i = 0; i < n; i++) {
          const v = e * (1 - u);
          out[0][i] += re[i] * v;
          out[1][i] += im[i] * v;
          e *= d;
          u *= q;
        }
        yield;
      }
      return out;
    }

    // ---------- Klangvorrat ----------
    // Klangvorrat. r: [tiefster, höchster Ton, Abstand] · n: Lautstärkestufen oder Varianten · sec, loop: [Beginn, Länge]
    // even: Gruppe, deren Schwebungen geglättet werden · ch: Kanäle · mk(S, m, x): Spieler, Lautstärkestufe x ·
    // js(m, r, x): Rechenschleife mit eigenem Zufall r, Variante x
    const LS = [0.8, 2],
      LT = [0.4, 1.6],
      LB = [0.5, 1.5],
      LC = [0.8, 2.2],
      LW = [0.6, 1.4],
      str = (id, k, n, bow, x) => (S, m) => bowed(S, m, k(m), { id, n, bow, ...x }),
      vn = () => "vn",
      lo = (m) => (m < 56 ? "vc" : "va"),
      brass = (id, k, n) => (S, m, x) => blown(S, m, k, { id, n }, x),
      choir = (v) => (S, m) => sung(S, m, v),
      reed = (k) => (S, m) => wood(S, m, k),
      skin = (f, sec, t60, x) => (m, r) => drum(r, sec, f, t60, x),
      // Teiltöne [Verhältnis, Stärke, T60]: Pauke (fast harmonisch 2:3:4:5, dazu kurz klingende Zwischentöne)
      KETTLE = [
        [1, 1, 2.6],
        [1.504, 0.72, 2.1],
        [1.98, 0.46, 1.7],
        [2.44, 0.3, 1.3],
        [2.91, 0.2, 1],
        [3.4, 0.12, 0.7],
        [0.83, 0.7, 0.22],
        [1.72, 0.45, 0.16],
        [2.75, 0.3, 0.12],
        [3.9, 0.22, 0.09],
        [5.1, 0.14, 0.06],
      ],
      // Glocke: Unterton, Prime, Terz, Quinte, Oktave und die hellen Schlagtöne
      BELL = [
        [0.5, 0.35, 7],
        [1.003, 0.8, 5.5],
        [0.998, 0.5, 5],
        [1.19, 0.5, 4],
        [1.503, 0.3, 3],
        [2, 1, 3.4],
        [2.006, 0.5, 3.1],
        [2.52, 0.22, 1.9],
        [2.67, 0.22, 1.7],
        [3.01, 0.3, 1.5],
        [4.17, 0.2, 0.9],
        [5.43, 0.1, 0.6],
        [6.8, 0.05, 0.35],
      ],
      tuned = (l, f) => l.map(([q, a, t]) => [f * q, a, t]),
      timp = (m, r) => {
        const y = modal(buf(2.4), RATE, tuned(KETTLE, hz(m)), 0.018, 0.05);
        puff(y, r, { a: 0.5, f: 420, q: 0.6, t60: 0.07 });
        return puff(y, r, { a: 0.16, f: 1500, q: 0.7, t60: 0.03 });
      },
      snare = skin(
        182,
        0.45,
        0.16,
        {
          gl: 0.12,
          gt: 0.012,
          k: 7,
          fall: 0.5,
          damp: 0.2,
          nz: [
            { a: 0.75, f: 1900, q: 0.5, t60: 0.23 },
            { a: 0.3, f: 4200, q: 0.8, t60: 0.15 },
            { a: 0.6, f: 650, q: 0.6, t60: 0.04 },
          ],
        },
      ),
      /** Angeschlagenes Metall: Teiltöne l(Grundfrequenz), dazu Anschlaggeräusche */
      ring =
        (sec, l, ...nz) =>
        (m, r) => {
          const tones = l(m == 60 ? 1 : hz(m)).filter((q) => q[0] < 14000);
          return nz.reduce((y, q) => puff(y, r, q), modal(buf(sec), RATE, tones));
        },
      // Tickende Uhr, k: Tonhöhe, q: Dauer
      tick2 = (k, q) =>
        ring(
          0.12,
          () => [[2090 * k, 1, 0.035 * q], [3340 * k, 0.4, 0.022 * q], [1180 * k, 0.4, 0.03 * q]],
          { a: 0.5, f: 2400, q: 0.8, t60: 0.006 },
        );
    const SET = {
      vn: { even: 1, r: [55, 95, 4], sec: 2.9, loop: LS, ch: 2, mk: str("vn", vn, 12, "sus") },
      lo: {
        even: 1,
        r: [36, 68, 4],
        sec: 2.9,
        loop: LS,
        ch: 2,
        mk: str("lo", lo, 10, "sus", { vib: [12, 4.8, 6, 0.2] }),
      },
      cb: {
        even: 1,
        r: [24, 44, 5],
        sec: 2.9,
        loop: LS,
        mk: str("cb", () => "cb", 5, "sus", { vib: [6, 4.5, 5.2, 0.3], det: 6 }),
      },
      sol: {
        r: [36, 76, 4],
        sec: 2.9,
        loop: LS,
        mk: str(
          "sol",
          lo,
          1,
          "sus",
          { vib: [19, 5.2, 5.8, 0.28], drift: 2.6, jit: 1.8, sway: 0.06, am: 0.1, late: 0.001 },
        ),
      },
      vnS: { r: [55, 95, 5], sec: 0.65, mk: str("vnS", vn, 12, "short", { late: 0.014 }) },
      loS: { r: [36, 71, 5], sec: 0.7, mk: str("loS", lo, 10, "short", { late: 0.014 }) },
      cbS: { r: [24, 44, 5], sec: 0.8, mk: str("cbS", () => "cb", 5, "short", { late: 0.012 }) },
      vnT: { even: 1, r: [57, 93, 6], sec: 2, loop: LT, mk: str("vnT", vn, 12, "trem") },
      loT: { even: 1, r: [33, 69, 6], sec: 2, loop: LT, mk: str("loT", lo, 10, "trem") },
      pz: {
        r: [28, 88, 5],
        sec: 1.1,
        js: (m, r) => pluck(
          m,
          1.1,
          { t60: 1.25 * 2 ** (-(m - 36) / 17), pos: 0.2, wid: 0.0004, s: 0.45, nz: 0.12 },
          r,
        ),
      },
      hn: { r: [43, 79, 4], sec: 2, loop: LB, mk: brass("hn", "hn", 1) },
      hs: { even: 1, r: [41, 77, 4], n: 2, sec: 2, loop: LB, mk: brass("hs", "hn", 4) },
      tp: { even: 1, r: [54, 86, 4], n: 2, sec: 2, loop: LB, mk: brass("tp", "tp", 3) },
      tb: { even: 1, r: [34, 70, 4], n: 2, sec: 2, loop: LB, mk: brass("tb", "tb", 3) },
      tu: { r: [22, 47, 5], sec: 2.4, loop: [0.5, 1.9], mk: (S, m) => blown(S, m, "tu", { id: "tu", n: 1 }, 0) },
      ma: { even: 1, r: [40, 64, 6], sec: 3.1, loop: LC, ch: 2, rate: 24000, mk: choir("ma") },
      mu: { even: 1, r: [40, 64, 6], sec: 3.1, loop: LC, ch: 2, rate: 24000, mk: choir("mu") },
      wa: { even: 1, r: [58, 82, 6], sec: 3.1, loop: LC, ch: 2, rate: 24000, mk: choir("wa") },
      wu: { even: 1, r: [58, 82, 6], sec: 3.1, loop: LC, ch: 2, rate: 24000, mk: choir("wu") },
      fl: { r: [60, 95, 5], sec: 2.1, loop: LW, mk: reed("fl") },
      cl: { r: [48, 83, 5], sec: 2.1, loop: LW, mk: reed("cl") },
      eh: { r: [52, 82, 5], sec: 2.1, loop: LW, mk: reed("eh") },
      wh: { r: [38, 38, 1], n: 2, sec: 6.5, mk: whale },
      hp: {
        r: [26, 98, 4],
        js: (m, r) => pluck(
          m,
          clamp(4 - (m - 28) * 0.045, 1.3, 3.6),
          {
            t60: 6.2 * 2 ** (-(m - 28) / 19),
            pos: 0.31,
            wid: 0.00022,
            s: clamp(0.4 - (m - 28) * 0.005, 0.06, 0.4),
            nz: 0.05,
          },
          r,
        ),
      },
      pn: {
        r: [24, 60, 6],
        *js(m, r) {
          // Klavier: gestreckte Teiltöne, Hammer bei einem Achtel der Saite, zwei Ausklänge
          const y = buf(3),
            B = 0.00012 * 2 ** ((m - 24) / 14);
          for (let k = 1; k < 40 && k * hz(m) < 7000; k++) {
            const f = k * hz(m) * Math.sqrt(1 + B * k * k),
              a = (Math.abs(Math.sin(k * 0.38)) / k ** 0.75) * Math.exp(-f / 2400);
            modal(y, RATE, [[f, a, 7 / (1 + k * 0.12), r() * TAU]]);
            if (k < 12) modal(y, RATE, [[f * 1.0006, a * 0.5, 11 / (1 + k * 0.15), r() * TAU]]);
            yield;
          }
          return puff(y, r, { a: 0.3, f: 320, q: 0.8, t60: 0.09 });
        },
      },
      cel: {
        r: [58, 106, 6],
        js: ring(
          2.2,
          (f) => [
            [f, 1, 2.6 * (f / 523) ** -0.4],
            [f * 2.003, 0.05, 1.1],
            [f * 4.02, 0.12, 0.5],
            [f * 6.9, 0.03, 0.12],
          ],
          { a: 0.12, f: 900, q: 1, t60: 0.03 },
        ),
      },
      glo: {
        r: [72, 102, 6],
        js: ring(
          2.6,
          (f) => [[f, 1, 3.4], [f * 2.756, 0.25, 1.3], [f * 5.404, 0.1, 0.5], [f * 8.93, 0.03, 0.2]],
          { a: 0.05, f: 3000, q: 1, t60: 0.015 },
        ),
      },
      bel: { r: [38, 86, 12], js: ring(4.5, (f) => tuned(BELL, f), { a: 0.1, f: 1800, q: 0.7, t60: 0.02 }) },
      tim: { r: [36, 56, 4], js: timp },
      tir: { r: [38, 53, 5], loop: [0, 1.5], js: (m, r) => roll(timp(m, r).subarray(0, RATE), r, 1.5, 15) },
      tk1: {
        n: 2,
        js: skin(
          56,
          1.8,
          1.5,
          {
            gl: 0.42,
            gt: 0.022,
            fall: 0.3,
            damp: 0.42,
            nz: [
              { a: 1.5, f: 230, q: 0.7, t60: 0.14 },
              { a: 0.9, f: 800, q: 0.6, t60: 0.05 },
              { a: 0.35, f: 2500, q: 0.7, t60: 0.018 },
            ],
          },
        ),
      },
      tk2: {
        n: 2,
        js: skin(
          96,
          1.2,
          0.8,
          {
            gl: 0.3,
            gt: 0.02,
            fall: 0.3,
            damp: 0.4,
            nz: [
              { a: 1.3, f: 400, q: 0.7, t60: 0.09 },
              { a: 0.7, f: 1250, q: 0.6, t60: 0.035 },
              { a: 0.3, f: 3000, q: 0.7, t60: 0.015 },
            ],
          },
        ),
      },
      tk3: {
        n: 2,
        js: skin(
          235,
          0.6,
          0.3,
          {
            gl: 0.12,
            gt: 0.015,
            fall: 0.3,
            damp: 0.25,
            nz: [{ a: 0.8, f: 1100, q: 0.6, t60: 0.06 }, { a: 0.4, f: 2600, q: 0.7, t60: 0.03 }],
          },
        ),
      },
      ka: {
        n: 2,
        js: ring(
          0.25,
          () => [[820, 0.8, 0.07], [1240, 1, 0.06], [1890, 0.7, 0.045], [2730, 0.4, 0.03], [3600, 0.2, 0.02]],
          { a: 0.6, f: 1800, q: 0.6, t60: 0.012 },
        ),
      },
      bd: {
        js: skin(
          39,
          2.4,
          2.2,
          {
            gl: 0.2,
            gt: 0.04,
            fall: 0.35,
            damp: 0.5,
            at: 0.005,
            nz: [{ a: 1.3, f: 110, q: 0.6, t60: 0.35 }, { a: 0.6, f: 380, q: 0.6, t60: 0.08 }],
          },
        ),
      },
      sn: { n: 2, js: snare },
      snr: { loop: [0, 1.2], js: (m, r) => roll(snare(m, r), r, 1.2, 25) },
      sn2: {
        n: 2,
        js: skin(
          118,
          0.55,
          0.26,
          {
            gl: 0.12,
            gt: 0.014,
            k: 8,
            fall: 0.35,
            damp: 0.25,
            nz: [
              { a: 0.9, f: 1500, q: 0.5, t60: 0.27 },
              { a: 0.3, f: 3200, q: 0.8, t60: 0.15 },
              { a: 0.8, f: 500, q: 0.6, t60: 0.05 },
            ],
          },
        ),
      },
      // Der Amboss ist auf d gestimmt (d''' = 1175 Hz) und wird passend zum Grundton transponiert
      anv: {
        js: ring(
          1.6,
          () => [
            [587, 0.35, 0.6],
            [1174.7, 1, 1.6],
            [1177.5, 0.5, 1.4],
            [1760, 0.7, 1.2],
            [2393, 0.55, 1],
            [3170, 0.33, 0.7],
            [3925, 0.2, 0.5],
            [5240, 0.08, 0.3],
            [168, 1.2, 0.09],
            [262, 0.9, 0.07],
          ],
          { a: 0.6, f: 2200, q: 0.6, t60: 0.02 },
        ),
      },
      clk: {
        n: 2,
        js: ring(
          0.7,
          () => [
            [146.8, 1, 0.16],
            [231, 0.8, 0.2],
            [347, 0.75, 0.24],
            [523, 0.6, 0.26],
            [688, 0.5, 0.22],
            [941, 0.35, 0.2],
            [1307, 0.25, 0.16],
            [1830, 0.15, 0.12],
          ],
          { a: 1.2, f: 300, q: 0.7, t60: 0.06 },
          { a: 0.3, f: 2600, q: 0.6, t60: 0.3, at: 0.03, t0: 0.03 },
        ),
      },
      tic: { n: 2, js: (m, r, x) => (x ? tick2(0.68, 1.3) : tick2(1, 1))(m, r) },
      boo: {
        *js(m, r) {
          const y = buf(2.2);
          let ph = 0;
          for (let i = 0; i < y.length; i++) {
            if (i % 2e4 == 0) yield;
            const t = i / RATE;
            ph += (TAU * (34 + 30 * Math.exp(-t / 0.16))) / RATE;
            y[i] = Math.tanh(Math.sin(ph) * Math.exp(-t / 0.55) * Math.min(1, t / 0.004) * 2.1);
          }
          return puff(y, r, { a: 0.6, f: 130, q: 0.7, t60: 0.2 });
        },
      },
      cra: {
        js: (m, r) => metal(
          17,
          RATE,
          [
            [280, 700, 60, 0.16, 3.6, 0.002],
            [700, 1500, 110, 0.3, 3.2, 0.003],
            [1500, 3000, 180, 0.42, 2.6, 0.005],
            [3000, 5500, 260, 0.42, 1.9, 0.008],
            [5500, 9000, 300, 0.26, 1.3, 0.012],
            [9000, 14000, 260, 0.1, 0.8, 0.01],
          ],
          r,
        ),
      },
      cyr: {
        loop: [0, 2.048],
        js: (m, r) => metal(
          16,
          RATE,
          [
            [300, 800, 50, 0.25],
            [800, 1800, 90, 0.4],
            [1800, 3600, 150, 0.4],
            [3600, 6500, 200, 0.28],
            [6500, 12000, 200, 0.12],
          ],
          r,
        ),
      },
      tam: {
        rate: 22050,
        js: (m, r) => metal(
          17,
          22050,
          [
            [55, 140, 14, 0.7, 9, 0.02],
            [140, 320, 34, 0.75, 8, 0.05],
            [320, 750, 70, 0.6, 6.5, 0.12],
            [750, 1700, 130, 0.42, 5, 0.25],
            [1700, 3600, 190, 0.24, 3.4, 0.4],
            [3600, 8000, 220, 0.08, 2.2, 0.5],
          ],
          r,
        ),
      },
      pls: {
        r: [26, 50, 6],
        js(m) {
          // Tiefer Synthesizer-Puls: Sägezahn, dessen Teiltöne von oben her verlöschen
          const M = [];
          for (let k = 1; k * hz(m) < 3200; k++) M.push(
            [k * hz(m), (0.6 / k ** 0.8) * (k % 2 ? 1 : 0.75), 0.55 / (1 + k * 0.07)],
            [k * hz(m) * 1.004, 0.4 / k ** 0.8, 0.45 / (1 + k * 0.07)],
          );
          return modal(buf(0.6), RATE, M);
        },
      },
    };

    // ---------- Fertigstellen ----------
    const REF = -20; // Alle Klänge werden auf dieselbe Lautheit gebracht (dB, K-bewertet)
    /** Energie je 10 ms, K-bewertet nach BS.1770, alle Kanäle ch zusammen */
    function* energy(ch, sr) {
      const w = Math.round(sr / 100),
        E = new Float32Array(Math.ceil(ch[0].length / w)),
        k1 = Math.tan((Math.PI * 1681.97) / sr),
        k2 = Math.tan((Math.PI * 38.135) / sr),
        a0 = 1 + k1 / 0.7072 + k1 * k1,
        c0 = 1 + k2 / 0.5003 + k2 * k2,
        p0 = (1.5849 + 1.2587 * (k1 / 0.7072) + k1 * k1) / a0,
        p1 = (2 * (k1 * k1 - 1.5849)) / a0,
        p2 = (1.5849 - 1.2587 * (k1 / 0.7072) + k1 * k1) / a0,
        p3 = (2 * (k1 * k1 - 1)) / a0,
        p4 = (1 - k1 / 0.7072 + k1 * k1) / a0,
        q1 = (2 * (k2 * k2 - 1)) / c0,
        q2 = (1 - k2 / 0.5003 + k2 * k2) / c0;
      for (const d of ch) {
        let x1 = 0,
          x2 = 0,
          y1 = 0,
          y2 = 0,
          z1 = 0,
          z2 = 0;
        for (let j = 0, i = 0; j < E.length; j++) {
          let s = 0;
          for (const e = Math.min(d.length, i + w); i < e; i++) {
            const x = d[i] + 1e-20, // sonst rechnet der Prozessor nach dem Ausklang mit winzigen Zahlen, und das dauert
              y = p0 * x + p1 * x1 + p2 * x2 - p3 * y1 - p4 * y2,
              z = y - 2 * y1 + y2 - q1 * z1 - q2 * z2;
            x2 = x1;
            x1 = x;
            y2 = y1;
            y1 = y;
            z2 = z1;
            z1 = z;
            s += z * z;
          }
          E[j] += s / w;
        }
        yield;
      }
      return E;
    }
    /**
     * Klang fertigstellen: Schleifennaht glätten, das langsame An- und Abschwellen einer Gruppe (Schwebungen zwischen den
     * Spielern) auf ein Drittel mindern, Lautheit messen. Liefert { c: Kanäle, sr: Rate, m: Ton, g: Ausgleich }.
     */
    function* finish(S, ch, m) {
      const sr = S.rate || RATE,
        L = S.loop;
      if (L && S.mk) {
        const n = Math.round(0.03 * sr),
          e = Math.round((L[0] + L[1]) * sr),
          a = Math.round(L[0] * sr);
        for (const d of ch)
          for (let i = 0; i < n; i++) d[e - n + i] += ((d[a - n + i] - d[e - n + i]) * (i + 1)) / n;
      }
      const E = yield* energy(ch, sr),
        mean = (i, j) => {
          let s = 0;
          for (let k = i; k < j; k++) s += E[Math.min(k, E.length - 1)];
          return s / (j - i);
        };
      const l = L ? mean(Math.round(L[0] * 100), Math.round((L[0] + L[1]) * 100)) : mean(0, S.sec > 4 ? 600 : 40);
      yield;
      if (S.even) {
        const A = Math.round(L[0] * 100),
          N = Math.round(L[1] * 100),
          wrap = (k) => (k < A + N ? k : A + ((k - A) % N)),
          w = Math.round(sr / 100),
          G = Float32Array.from(E, (_, j) => {
            const c = Math.max(14, j);
            let s = 0;
            for (let k = -9; k <= 9; k++) s += E[wrap(c + k < A && c >= A ? c + k + N : c + k)];
            return (l / (s / 19 + 1e-9)) ** 0.34;
          });
        for (const d of ch) {
          for (let j = 0, i = 0; j < G.length; j++) {
            const g0 = G[j],
              st = ((G[wrap(j + 1)] ?? g0) - g0) / w;
            for (let k = 0; k < w && i < d.length; k++, i++) d[i] *= g0 + st * k;
          }
          yield;
        }
      }
      return { c: ch, sr, m, g: db(REF + 0.691 - 10 * Math.log10(l + 1e-12)) };
    }
    /** Klang k, Stufe oder Variante x, Ton m */
    function* make(k, x, m) {
      const S = SET[k],
        y = S.js ? S.js(m, dice(m * 97 + x * 13 + k.length * 7 + k.charCodeAt(0)), x) : S.mk(S, m, x),
        z = y.next ? yield* y : y;
      yield;
      return yield* finish(S, z.c || [].concat(z), m + (z.dev || 0) / 100);
    }
    return { TAU, hz, db, clamp, mod, RATE, SET, make };
  }

  // ==================== 3 Instrumente ====================
  // Pulte im Orchester. s: Klangvorrat · pan: Platz · hall: Hallanteil · g: Pegel in dB · lp: Filter leise/laut in Hz
  // at, rel: Ein- und Ausklang in s · lead: so viel früher einsetzen, damit der Ton auf dem Schlag „da“ ist
  // f: pro = Vorrang bei Stimmenknappheit
  const INS = {
    v1: { s: "vn", pan: -0.5, hall: 0.34, g: -3, lp: [2600, 14000], at: 0.03, rel: 0.3, lead: 0.05 },
    v2: { s: "vn", pan: -0.24, hall: 0.36, g: -4, lp: [2300, 12500], at: 0.03, rel: 0.3, lead: 0.05 },
    va: {
      s: (m) => (m > 68 ? "vn" : "lo"),
      pan: 0.16,
      hall: 0.34,
      g: -4,
      lp: [2000, 11000],
      at: 0.03,
      rel: 0.3,
      lead: 0.05,
    },
    vc: {
      s: (m) => (m > 70 ? "vn" : "lo"),
      pan: 0.4,
      hall: 0.3,
      g: -3,
      lp: [1700, 9500],
      at: 0.03,
      rel: 0.3,
      lead: 0.05,
    },
    cb: { s: "cb", pan: 0.5, hall: 0.22, g: -4, lp: [900, 5000], at: 0.03, rel: 0.25, lead: 0.05 },
    v1s: { s: "vnS", pan: -0.5, hall: 0.26, g: -4, lp: [2800, 13000], alt: 1 },
    v2s: { s: "vnS", pan: -0.24, hall: 0.26, g: -5, lp: [2600, 12000], alt: 1 },
    vas: { s: (m) => (m > 72 ? "vnS" : "loS"), pan: 0.16, hall: 0.26, g: -5, lp: [2200, 11000], alt: 1 },
    vcs: { s: "loS", pan: 0.4, hall: 0.22, g: -4, lp: [1800, 9500], alt: 1 },
    cbs: { s: "cbS", pan: 0.5, hall: 0.16, g: -5, lp: [1000, 6000], alt: 1 },
    v1t: { s: "vnT", pan: -0.45, hall: 0.36, g: -5, lp: [2400, 12000], at: 0.05, rel: 0.25, lead: 0.02 },
    v2t: { s: "vnT", pan: -0.2, hall: 0.36, g: -6, lp: [2200, 11000], at: 0.05, rel: 0.25, lead: 0.02 },
    vat: { s: "loT", pan: 0.16, hall: 0.34, g: -6, lp: [1700, 9000], at: 0.05, rel: 0.25, lead: 0.02 },
    vct: { s: "loT", pan: 0.4, hall: 0.3, g: -5, lp: [1200, 7500], at: 0.05, rel: 0.25, lead: 0.02 },
    vnp: { s: "pz", pan: -0.4, hall: 0.3, g: -6 },
    vap: { s: "pz", pan: 0.14, hall: 0.3, g: -6 },
    vcp: { s: "pz", pan: 0.4, hall: 0.28, g: -4 },
    cbp: { s: "pz", pan: 0.5, hall: 0.22, g: -4 },
    sol: { s: "sol", pan: 0.22, hall: 0.4, g: -2, lp: [1900, 10500], at: 0.02, rel: 0.22, lead: 0.03, solo: 1 },
    hn: { s: "hn", pan: -0.2, hall: 0.55, g: -2, lp: [1150, 7500], at: 0.01, rel: 0.2, lead: 0.02, solo: 1 },
    hns: { s: "hs", pan: -0.3, hall: 0.5, g: -2, lp: [1050, 10500], at: 0.005, rel: 0.18, lead: 0.02 },
    tpt: { s: "tp", pan: 0.12, hall: 0.42, g: -4, lp: [2100, 13000], at: 0.005, rel: 0.14, lead: 0.01 },
    tbn: { s: "tb", pan: 0.32, hall: 0.4, g: -3, lp: [950, 10000], at: 0.005, rel: 0.16, lead: 0.015 },
    tub: { s: "tu", pan: 0.4, hall: 0.34, g: -5, lp: [500, 4800], at: 0.005, rel: 0.18, lead: 0.02 },
    chm: { s: "ma", pan: 0.14, hall: 0.6, g: -3.5, lp: [1500, 9000], at: 0.06, rel: 0.4, lead: 0.07 },
    chw: { s: "wa", pan: -0.14, hall: 0.6, g: -3.5, lp: [2000, 10500], at: 0.06, rel: 0.4, lead: 0.07 },
    oom: { s: "mu", pan: 0.14, hall: 0.6, g: -5, at: 0.1, rel: 0.5, lead: 0.07 },
    oow: { s: "wu", pan: -0.14, hall: 0.6, g: -6, at: 0.1, rel: 0.5, lead: 0.07 },
    fl: { s: "fl", pan: -0.1, hall: 0.45, g: -5, at: 0.01, rel: 0.14, lead: 0.02, solo: 1 },
    cl: { s: "cl", pan: 0.08, hall: 0.42, g: -4, at: 0.01, rel: 0.14, lead: 0.02, solo: 1 },
    eh: { s: "eh", pan: 0.02, hall: 0.42, g: -4, lp: [2400, 9500], at: 0.01, rel: 0.14, lead: 0.02, solo: 1 },
    wal: { s: "wh", pan: -0.1, hall: 1, g: 0 },
    hrp: { s: "hp", pan: -0.55, hall: 0.4, g: -4, lp: [2200, 13000] },
    pno: { s: "pn", pan: -0.35, hall: 0.4, g: -4, lp: [900, 8000] },
    cel: { s: "cel", pan: -0.36, hall: 0.5, g: -9 },
    glo: { s: "glo", pan: 0.3, hall: 0.5, g: -12 },
    bel: { s: "bel", pan: 0.28, hall: 0.6, g: -10, lp: [2200, 10000] },
    tim: { s: "tim", pan: -0.06, hall: 0.36, g: -2, lp: [500, 5000] },
    tir: { s: "tir", pan: -0.06, hall: 0.36, g: -3, lp: [300, 3500], at: 0.03, rel: 0.4 },
    tk1: { s: "tk1", pan: -0.12, hall: 0.34, g: -1, lp: [600, 9000] },
    tk2: { s: "tk2", pan: 0.2, hall: 0.32, g: 1, lp: [900, 10000] },
    tk3: { s: "tk3", pan: 0.42, hall: 0.3, g: -3, lp: [1500, 9000] },
    ka: { s: "ka", pan: 0.36, hall: 0.3, g: -5 },
    bd: { s: "bd", pan: 0.06, hall: 0.36, g: -2, lp: [300, 4000] },
    sn: { s: "sn", pan: 0.24, hall: 0.3, g: -5, lp: [2600, 10000] },
    snr: { s: "snr", pan: 0.24, hall: 0.3, g: -7, lp: [2200, 9000], at: 0.05, rel: 0.12 },
    sn2: { s: "sn2", pan: 0.26, hall: 0.34, g: -4, lp: [1800, 9000] },
    anv: { s: "anv", pan: 0.48, hall: 0.4, g: -6, lp: [3500, 9000] },
    clk: { s: "clk", pan: 0.44, hall: 0.34, g: -4, lp: [1300, 8000] },
    tic: { s: "tic", pan: 0.3, hall: 0.16, g: -11 },
    boo: { s: "boo", pan: 0, hall: 0.12, g: -2 },
    cra: { s: "cra", pan: -0.3, hall: 0.36, g: -4, lp: [4000, 13000] },
    cyr: { s: "cyr", pan: -0.34, hall: 0.4, g: -6.5, lp: [2200, 12000], at: 0.2, rel: 0.9 },
    tam: { s: "tam", pan: 0.34, hall: 0.5, g: -5, lp: [800, 8000] },
    pls: { s: "pls", pan: 0, hall: 0.12, g: -5, lp: [250, 3000] },
  };

  // ---------- Vorrechnen ----------
  const Z = {}, // Name → [Stufe][Zone] { b: AudioBuffer, m: Ton, g: Ausgleich }
    jobs = [], // alle Klänge: [Name, Stufe, Ton, Zone]
    open = {}, // Name → wie viele davon noch fehlen
    crew = []; // laufende Worker
  let todo = [], // noch nicht vergebene Klänge
    loading = null,
    loaded = false,
    next = null, // Stück, das nach dem ersten gebraucht wird
    dead = false, // Laden misslungen: das Spiel läuft ohne Musik weiter
    longest = 0; // längster eigener Block im Hauptthread (ms)
  for (const [k, S] of Object.entries(SET)) {
    const [a, b, st] = S.r || [60, 60, 1];
    Z[k] = Array.from({ length: S.n || 1 }, () => []);
    for (let x = 0; x < Z[k].length; x++) for (let m = a, i = 0; m <= b; m += st) jobs.push([k, x, m, i++]);
    open[k] = (Z[k].length * (b - a)) / st + Z[k].length;
  }
  const clock = (t) => (longest = Math.max(longest, performance.now() - t));
  /** Fertigen Klang aufnehmen */
  function store([k, x, , i], { c, sr, m, g }) {
    if (Z[k][x][i]) return;
    const t = performance.now(),
      b = new AudioBuffer({ length: c[0].length, numberOfChannels: c.length, sampleRate: sr });
    c.forEach((d, q) => b.copyToChannel(d, q));
    Z[k][x][i] = { b, m, g };
    open[k]--;
    clock(t);
  }
  /** Ein Worker arbeitet die Liste ab. Zwei Aufträge liegen immer bereit, falls das Spiel gerade beschäftigt ist. */
  const hire = (url) =>
    new Promise((ok, no) => {
      const w = new Worker(url);
      let busy = 0;
      const next = () => {
        for (; busy < 2 && todo.length; busy++) w.postMessage(todo.shift());
        if (!busy) ok(w.terminate());
      };
      crew.push(w);
      w.onmessage = ({ data }) => {
        busy--;
        store(...data);
        next();
      };
      w.onerror = (e) => {
        e.preventDefault();
        no(e);
      };
      next();
    });
  /** Ohne Worker: in kleinen Scheiben, dazwischen kommt der Browser zum Zug */
  async function alone() {
    while (todo.length) {
      const j = todo.shift(),
        g = F.make(...j);
      for (let s = {}; !s.done; ) {
        const t = performance.now();
        do s = g.next();
        while (!s.done && performance.now() - t < 4);
        clock(t);
        if (s.done) store(j, s.value);
        await new Promise((ok) => setTimeout(ok, 4));
      }
    }
  }
  /** Zieht vor, was das Stück P braucht. Dazu wird es einmal Takt für Takt durchgeblättert. */
  async function prefer(P) {
    if (P.need || loaded) return;
    P.need = [];
    const dk = start(null, P, 0, feel),
      s = new Set();
    for (let t = performance.now(); dk.cyc < 1; ) {
      more(dk);
      for (const n of dk.q.splice(0)) s.add(setOf(n.i, n.m));
      if (performance.now() - t < 3) continue;
      clock(t);
      await new Promise((ok) => setTimeout(ok, 8));
      t = performance.now();
    }
    P.need = [...s];
    todo.sort((a, b) => s.has(b[0]) - s.has(a[0]));
  }
  /** Sind alle Klänge für das Stück P da? */
  const able = (P) => loaded || (!!P.need?.length && !P.need.some((k) => open[k]));
  async function load() {
    todo = [...jobs];
    if (next) await prefer(next);
    await prefer(PIECES[want ? pick(want.name, feel) : "title"]);
    try {
      const src = `const F = (${forge})(${Snd.dice});
        onmessage = ({ data: j }) => {
          const g = F.make(...j);
          let s;
          do s = g.next();
          while (!s.done);
          postMessage([j, s.value], s.value.c.map((d) => d.buffer));
        };`,
        url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      // Nicht alle Kerne belegen: Bild, Ton und Geräusche rechnen gleichzeitig
      const n = clamp(((navigator.hardwareConcurrency || 4) >> 1) - 1, 1, 2);
      await Promise.all(Array.from({ length: n }, () => hire(url)));
      URL.revokeObjectURL(url);
    } catch (x) {
      // Worker nicht erlaubt oder abgestürzt
      crew.forEach((w) => w.terminate());
      todo = jobs.filter(([k, x, , i]) => !Z[k][x][i]);
      await alone();
    }
    loaded = true;
  }
  const fail = (x) => {
    dead = true;
    console.warn("Musik fällt aus:", x);
  };
  /** Rechnet alle Instrumente im Hintergrund vor. Mehrfaches Aufrufen schadet nicht. */
  const ready = () => (loading ||= load().catch(fail));


  // ==================== 4 Spuren ====================
  // Eine Spur ist eine Funktion (X), die für einen Takt Noten ablegt. X: b Takt im Abschnitt, n Taktzahl, cyc Durchlauf,
  // bt Schläge je Takt, z() Zufall, at(Schlag) Harmonie, dyn(Schlag) Lautstärke, S Abschnitt,
  // put(Instrument, Schlag, Länge, Ton, Stärke, { l: Schicht, leg, sw: [Anfang, Mitte, Ende], gl: gleitet von Ton })
  const ramp = (x, a, b) => clamp((x - a) / (b - a)),
    lines = new Map();
  /** "D4 A4 D5/2 | r C5>/1.5" → Noten { t, d, m } in Zähleinheiten. > betont, ' kurz, ~ hineingleiten, r Pause */
  function line(s) {
    if (lines.has(s)) return lines.get(s);
    let t = 0;
    const l = [];
    for (const w of s.split(/[\s|]+/).filter(Boolean)) {
      const q = /^(r|[A-G][#b]?-?\d)([>'~]*)(?:\/([\d.]+))?$/.exec(w);
      if (!q) throw new Error(`Note? "${w}" in "${s}"`);
      const d = +(q[3] || 1);
      if (q[1] != "r") l.push(
        { t, d, m: pitch(q[1]), hi: q[2].includes(">"), st: q[2].includes("'"), gl: q[2].includes("~") },
      );
      t += d;
    }
    const ms = l.map((n) => n.m),
      r = { l, len: t, lo: Math.min(...ms), hi: Math.max(...ms) };
    lines.set(s, r);
    return r;
  }
  /** Ton k Akkordstufen unter der Melodie; Durchgangsnoten bekommen eine Leiterterz bzw. -sexte */
  function under(c, m, k) {
    const inC = c.pcs.includes(m % 12),
      l = tones(inC ? c.pcs : c.sc, m - 24, m - (inC ? 3 : 1)).reverse();
    return l[inC ? k - 1 : k == 1 ? 1 : 4] ?? m - 12;
  }
  /** Gerade Achtel → Triolen: halbe Schläge rutschen auf das letzte Drittel (6/8-Schwung) */
  const lilt = (t) => {
    const k = Math.floor(t + 1e-9),
      x = t - k;
    return k + (x < 0.5 ? (x * 4) / 3 : 2 / 3 + ((x - 0.5) * 2) / 3);
  };
  /**
   * Geschriebene Stimme. i: Instrument oder Liste [Instrument, Versatz in Halbtönen, Stärke, Akkordstufe darunter].
   * u: Einheiten je Schlag · at: Beginn in Takten · d: Verzögerung in Schlägen (Kanon) · o: Versatz · len: Notenlänge · tri: Triolen
   */
  const mel = (i, s, o = {}) => {
    const to = (Array.isArray(i) ? i : [i]).map((x) => (Array.isArray(x) ? x : [x]));
    return (X) => {
      const u = o.u || 1,
        L = line(s),
        b0 = (X.b - (o.at || 0)) * X.bt - (o.d || 0);
      L.l.forEach((n, k) => {
        const go = (t) => (o.tri ? lilt(t / u) : t / u),
          b = go(n.t) - b0;
        if (b < -1e-6 || b >= X.bt - 1e-6) return;
        const p = L.l[k - 1],
          leg = o.leg !== 0 && !n.st && p && !p.st && Math.abs(p.t + p.d - n.t) < 1e-6 && p.m != n.m,
          arc = ((n.m - L.lo) / Math.max(5, L.hi - L.lo) - 0.5) * 0.16 + (b < 0.01 ? 0.04 : 0) + (n.hi ? 0.14 : 0),
          d = (go(n.t + n.d) - go(n.t)) * (n.st ? 0.45 : o.len || 1),
          c = X.at(b);
        for (const [j, up = 0, f = 1, deg = 0] of to) {
          const m = n.m + (o.o || 0) + up;
          X.put(j, b, d, deg ? under(c, m, deg) : m, (o.v || 0.6) * f * (1 + arc) * X.dyn(b), {
            l: o.l || "mel",
            leg,
            sw: o.sw || (n.d / u >= 2 ? [0.86, 1, 0.8] : null),
            gl: n.gl && p ? p.m + (o.o || 0) + up : 0,
          });
        }
      });
    };
  };
  /**
   * Liegende Harmonien: ein Ton je Instrument, Stimmführung über den ganzen Abschnitt. Gemeinsame Töne bleiben liegen
   * (höchstens tie Takte). lo, hi: Bereich · v: Stärke · sw: Atem je Note
   */
  const pad = (ins, o = {}) => {
    const memo = new Map();
    return (X) => {
      const S = X.S;
      if (!memo.has(S)) {
        const V = voicing(S.slots.map((s) => s.c), ins.length, o.lo || 48, o.hi || 76),
          seg = [];
        ins.forEach((_, i) => {
          let c = null;
          S.slots.forEach((s, j) => {
            if (c && c.m == V[j][i] && c.d + s.d <= (o.tie || 2) * X.bt) c.d += s.d;
            else seg.push((c = { i, b: s.b, d: s.d, m: V[j][i] }));
          });
        });
        memo.set(S, seg);
      }
      for (const s of memo.get(S)) {
        const b = s.b - X.b * X.bt;
        if (b < -1e-6 || b >= X.bt - 1e-6) continue;
        X.put(ins[s.i], b, s.d, s.m, (o.v || 0.45) * X.dyn(b) * (s.i == ins.length - 1 ? 1.06 : 1), {
          l: o.l || "bed",
          leg: s.b > 0 && !o.re,
          sw: o.sw || [0.8, 1, 0.82],
        });
      }
    };
  };
  /**
   * Basslinie aus den Basstönen der Harmonien: die Oktave wählt den kürzeren Weg, gleiche Töne werden gebunden (höchstens tie
   * Takte). i: Liste [Instrument, Versatz, Stärke] · lo: tiefster Ton
   */
  const bass = (i, o = {}) => {
    const to = (Array.isArray(i) ? i : [i]).map((x) => (Array.isArray(x) ? x : [x, 0])),
      memo = new Map(),
      lo = o.lo || 26,
      plan = (S) => {
        const seg = [];
        let c = null;
        for (const s of S.slots) {
          const a = over(s.c.bass, lo),
            m = c && a + 12 <= lo + (o.w || 16) && Math.abs(a + 12 - c.m) < Math.abs(a - c.m) - 1 ? a + 12 : a;
          if (c && c.m == m && c.d + s.d <= (o.tie || 2) * S.bt) c.d += s.d;
          else seg.push((c = { b: s.b, d: s.d, m }));
        }
        return seg;
      };
    return (X) => {
      if (!memo.has(X.S)) memo.set(X.S, plan(X.S));
      for (const s of memo.get(X.S)) {
        const b = s.b - X.b * X.bt;
        if (b < -1e-6 || b >= X.bt - 1e-6) continue;
        for (const [j, up, f = 1] of to)
          X.put(j, b, s.d * (o.len || 1), s.m + up, (o.v || 0.5) * f * X.dyn(b), {
            l: o.l || "bed",
            leg: s.b > 0 && !o.re,
            sw: o.sw || [0.85, 1, 0.85],
          });
      }
    };
  };
  /** Zeichen → Ton ab lo: r Basston, 1-9 Leiterstufe über dem Grundton, a-j Akkordton */
  const sign = (c, w, lo) =>
    w == "r" ? over(c.bass, lo) : /\d/.test(w) ? degree(c, +w, lo) : tones(c.pcs, lo, lo + 48)[w.charCodeAt(0) - 97];
  /**
   * Muster, gleichmäßig über den Takt verteilt, mehrere Takte mit | getrennt. Zeichen: r Basston, 1-9 Leiterstufe über dem
   * Grundton, a-j Akkordton ab lo, . Pause, _ weiterklingen; dahinter ' , Oktave höher/tiefer, > betont, - leise.
   */
  const pat = (i, s, o = {}) => {
    const B = s.split("|").map((x) => x.trim().split(/\s+/)),
      lo = o.lo || 36;
    return (X) => {
      const l = B[X.b % B.length],
        st = X.bt / l.length;
      l.forEach((w, k) => {
        if (w == "." || w == "_") return;
        const q = /^([a-jr]|\d+)([',]*)([>-]?)$/.exec(w);
        if (!q) throw new Error(`Muster? "${w}" in "${s}"`);
        let n = 1;
        while (l[k + n] == "_") n++;
        const c = X.at(k * st),
          oct = [...q[2]].reduce((a, x) => a + (x == "'" ? 12 : -12), 0),
          m = oct + sign(c, q[1], lo),
          f = q[3] == ">" ? 1.28 : q[3] == "-" ? 0.7 : 1;
        if (o.p != null && X.z() > o.p) return;
        X.put(i, k * st, st * n * (o.len || 0.96), m, (o.v || 0.5) * f * X.dyn(k * st), {
          l: o.l || "flow",
          leg: o.leg && k > 0 && l[k - 1] != ".",
          sw: o.sw,
        });
      });
    };
  };
  const HIT = { X: 1, x: 0.7, o: 0.45, "-": 0.28 };
  /** Schlagzeug: "X..x|o.x." Zeichen gleichmäßig über den Takt, Takte mit | getrennt. m: Tonhöhe (60 = wie vorgerechnet) */
  const hit = (i, s, o = {}) => {
    const B = s.split("|").map((x) => x.replace(/\s/g, ""));
    return (X) => {
      const l = B[X.b % B.length],
        st = X.bt / l.length;
      [...l].forEach((w, k) => {
        if (!HIT[w] || (o.p != null && X.z() > o.p)) return;
        const m = o.root ? over(X.at(k * st).bass, o.root) : o.m || 60;
        X.put(i, k * st, o.d || st, m, (o.v || 0.7) * HIT[w] * X.dyn(k * st), { l: o.l || "drum" });
      });
    };
  };
  /** Einzelereignis in Takt b (auch Liste), Schlag q. what: Zeichen wie bei pat, Tonname oder leer für Schlagzeug */
  const ev = (b, q, i, d, what, v = 0.6, o = {}) => (X) => {
    if (![].concat(b).some((x) => (x < 0 ? X.n + x : x) == X.b)) return;
    const c = X.at(q),
      m = !what ? o.m || 60 : /^[A-G]/.test(what) ? pitch(what) : sign(c, what, o.lo || 36);
    X.put(i, q, d, m, v * X.dyn(q), { l: o.l || "mel", sw: o.sw });
  };
  /** Anschwellender Wirbel über die letzten d Schläge des Takts b */
  const swell = (i, b, d, v = 0.6, o = {}) => ev(
    b,
    o.q ?? -1,
    i,
    d,
    o.what,
    v,
    { l: "drum", ...o, sw: [0.03, 0.3, 1] },
  );
  /** Lauf durch die Leiter (oder den Akkord) von Ton a nach e, n Noten über d Schläge, endet vor dem Zielschlag */
  const run = (i, b, q, d, a, e, n, v = 0.5, o = {}) => (X) => {
    if (![].concat(b).some((x) => (x < 0 ? X.n + x : x) == X.b)) return;
    const A = pitch(a),
      E = pitch(e);
    for (let k = 0; k < n; k++) {
      const bt = q + (d * k) / n,
        c = X.at(Math.min(bt, X.bt - 0.01)),
        want = A + ((E - A) * k) / n,
        l = tones(o.arp ? c.pcs : c.sc, Math.round(want) - 4, Math.round(want) + 4),
        m = l.reduce((x, y) => (Math.abs(y - want) < Math.abs(x - want) ? y : x), l[0]);
      X.put(
        i,
        bt,
        (o.hold || d / n) * 1.1,
        m,
        v * (0.55 + (0.45 * k) / n) * X.dyn(bt),
        { l: o.l || "flow", leg: k > 0 && !o.arp },
      );
    }
  };
  /** Je Durchlauf eine andere Spur (oder eine Gruppe von Spuren, oder nichts) */
  const alt = (...l) => (X) => [].concat(l[X.cyc % l.length] || []).forEach((t) => t(X));
  /** Nur in den Takten, für die f(X) gilt */
  const when = (f, ...l) => (X) => f(X) && l.forEach((t) => t(X));

  // ==================== 5 Themen und Stücke ====================
  // T1 Vordersatz (das Originalthema, offen auf der Dominante), T2 Nachsatz (schließt), C1/C2 Gegenstimmen dazu.
  // H1/H2 das Hafenthema der Meridianliga (F-Dur), K1/K2 seine Gegenstimmen. Alles in d-Moll notiert, 4 Schläge je Takt.
  const T1 = "D4 A4 D5/2 | Bb4 D5 F5/2 | C5/1.5 A4/.5 C5 F5 | E5 C5 G4/2 | D5 F5 A5/2 | G5 F5 D5 Bb4 | D5 G5 F5 D5 | C#5 E5 A5/2",
    T2 = "D4 A4 D5/2 | Bb4 D5 F5/2 | A5/1.5 G5/.5 F5 C5 | E5 G5 E5 C5 | D5 F5 Bb5/2 | A5 G5 D5 Bb4 | D5/2 C#5 E5 | D5/4",
    C1 = "r/2 F4 E4 | D4/2 D4 F4 | A4/2 G4 F4 | G4/2 E4 C4 | F4/2 A4 G4 | D4/2 F4 G4 | Bb4/2 A4 G4 | A4 G4 F4 E4",
    C2 = "r/2 F4 E4 | D4/2 F4 D4 | C4 F4 A4 F4 | G4/2 E4 G4 | F4/2 D4 F4 | G4/2 Bb4 G4 | A4/2 G4/2 | F4/2 E4/2",
    H1 = "C5 F5/2 G5 | E5/3 C5 | D5 A5/2 G5 | F5/3 D5 | Bb5/2 A5 G5 | A5/2 F5 C5 | D5 F5 G5 Bb5 | G5/2 E5 C5",
    H2 = "C5 F5/2 G5 | E5/3 C5 | D5 A5/2 C6 | Bb5/3 F5 | G5 Bb5 D6/2 | C6 Bb5 G5/2 | A5/2 D5 E5 | C#5/4",
    K1 = "A4/3 Bb4 | G4 E4 G4 C5 | A4/3 C5 | D5 Bb4 F4 Bb4 | G4 Bb4 D5/2 | C5/2 A4 F4 | F4/2 Bb4 D5 | E5/2 C5 G4",
    K2 = "A4/3 Bb4 | G4 E4 G4 C5 | A4/3 A4 | F4 Bb4 D5/2 | D5/2 Bb4 G4 | G4 Eb4 G4 Bb4 | A4/4 | A4 G4 E4/2",
    PIECES = { __proto__: null };

  // Meer vor Sonnenaufgang: das Horn allein, dann steigen Streicher und Chor wie eine Flut. 12/8, vier Schläge je Takt.
  const SEA = "r 5 1' 3' 5' 3' 1'' 5' 3' 1' 5 1'"; // Harfenwelle
  PIECES.title = {
    n: "Before the Tide",
    bpm: 66,
    key: "D min",
    plain: 1,
    form: ["I", "A", "A2", "B", "B2", "C", "A3", "A4", "O", "O2"],
    loop: 1,
    g: 0,
    S: {
      I: {
        g: 3.5,
        ch: "D5 | % | Bbmaj7/D | D5",
        dy: [0.7, 0.8],
        tr: [
          bass([["cb", 0], ["vc", 12, 0.8]], { v: 0.42, tie: 4 }),
          ev([0, 2], 0, "cyr", 7.6, "", 0.4, { l: "sea", sw: [0.04, 1, 0.05] }),
          pat("hrp", "r . . 5 . . 1' . . 5' . .", { lo: 38, v: 0.42 }),
          ev(0, 0, "bel", 4, "A4", 0.3),
          mel("hn", "r/4 | D3 A3 D4/2 | r/4 | r/4", { v: 0.6 }),
          mel("eh", "r/4 | r/4 | r/2 D4 A4 | D5/3 r", { v: 0.42 }),
          ev(2, 0, "v2", 8, "A4", 0.3, { l: "bed", sw: [0.3, 0.7, 1] }),
        ],
      },
      A: {
        ch: "Dm | Bb/D | F/C | C/E | Dm/F | Bb | Gm | A A7/C#",
        dy: [0.8, 0.95],
        tr: [
          alt(
            mel("hn", T1, { o: -12, v: 0.66, tri: 1 }),
            mel("sol", T1, { o: -12, v: 0.7, tri: 1 }),
            mel("eh", T1, { v: 0.6, tri: 1 }),
          ),
          alt([], mel("hn", C1, { o: -12, v: 0.42, l: "bed" }), mel("vc", C1, { o: -12, v: 0.45, l: "bed" })),
          bass([["cb", 0], ["vc", 12, 0.8]], { v: 0.42 }),
          pad(["va", "va", "v2"], { lo: 53, hi: 71, v: 0.36 }),
          pat("hrp", SEA, { lo: 38, v: 0.4 }),
          ev([0, 4], 0, "cyr", 7, "", 0.34, { l: "sea", sw: [0.04, 1, 0.05] }),
        ],
      },
      A2: {
        g: -1.5,
        ch: "Dm | Bb | F/A | C | Bb | Gm | Asus4 A | Dm C7/E",
        dy: [0.85, 1.05],
        tr: [
          mel([["v1"], ["v2", -12, 0.9]], T2, { v: 0.62, tri: 1 }),
          mel("hn", C2, { o: -12, v: 0.55, l: "low" }),
          bass([["cb", 0], ["vc", 12, 0.85]], { v: 0.5 }),
          pad(["va", "va"], { lo: 53, hi: 67, v: 0.4 }),
          pad(["oom", "oow", "oow"], { lo: 53, hi: 74, v: 0.5, l: "choir" }),
          pat("hrp", SEA, { lo: 38, v: 0.44 }),
          swell("tir", 3, 4, 0.34, { m: 48, q: 0 }),
          swell("cyr", 7, 3, 0.5, { q: 1 }),
        ],
      },
      B: {
        ch: "F | C/E | Dm | Bb | Gm7 | F/A | Bb | C C7/Bb",
        key: "F maj",
        dy: [0.86, 0.96],
        tr: [
          mel([["v1"], ["v2", 0, 0.7]], H1, { v: 0.64, tri: 1 }),
          mel([["vc", 0, 1], ["hn", 0, 0.75]], K1, { o: -12, v: 0.55, l: "low" }),
          bass([["cb", 0], ["vcp", 12, 0.9]], { v: 0.46, re: 1 }),
          pad(["va", "va", "cl"], { lo: 55, hi: 72, v: 0.38 }),
          pat("hrp", "a c e f h f e c a c e c", { lo: 41, v: 0.44 }),
          alt([], mel("fl", H1, { o: 12, v: 0.34, tri: 1 })),
        ],
      },
      B2: {
        g: -1.5,
        ch: "F/A | C/G | Dm/F | Bb | Gm | Eb | Asus4 | A A7/G",
        key: "F maj",
        dy: [0.96, 1.1, 0.9],
        tr: [
          mel([["v1"], ["v2", -12, 0.95], ["fl", 0, 0.7]], H2, { v: 0.68, tri: 1 }),
          mel([["vc", 0, 1], ["hns", 0, 0.8]], K2, { o: -12, v: 0.58, l: "low" }),
          bass([["cb", 0], ["vcp", 12, 0.9]], { v: 0.52, re: 1 }),
          pad(["va", "va", "oow", "oow"], { lo: 53, hi: 74, v: 0.44 }),
          pat("hrp", "a c e f h f e c a c e c", { lo: 41, v: 0.46 }),
          swell("cyr", 3, 2, 0.45, { q: 2 }),
          ev(4, 0, "tim", 2, "", 0.5, { m: 43, l: "drum" }),
        ],
      },
      // Steigen: der Themenkopf wandert von den Celli bis in die Trompeten, jede Stufe einen Schritt höher
      C: {
        g: -1,
        ch: "Dm | Dm/F | Eb | Eb/G | F/A | Gm/Bb | Asus4 | A",
        dy: [0.62, 1.15],
        tr: [
          mel(
            [["vc", 0, 1], ["hn", 0, 0.8]],
            "D3 A3 D4/2 | r/4 | Eb3 Bb3 Eb4/2 | r/4 | F3 C4 F4/2 | G3 D4 G4/2 | A3 E4 A4/2 | A3 E4 A4/2",
            { v: 0.66 },
          ),
          mel(
            [["v2"], ["va", -12]],
            "r/4 | D4 A4 D5/2 | r/4 | Eb4 Bb4 Eb5/2 | r/2 F4 C5 | F5 r G4 D5 | G5 r A4 E5 | A5/2 G5 E5",
            { v: 0.62 },
          ),
          mel("tpt", "r/16 | r/4 | r/2 G4 D5 | D5/2 A4 E5 | A5/2 G5 E5", { v: 0.6, l: "brass" }),
          mel("v1t", "D5/4 | F5/4 | Eb5/4 | G5/4 | A5/4 | Bb5/4 | D6/4 | C#6/4", { v: 0.5, l: "flow" }),
          bass([["cb", 0], ["vct", 12, 0.9]], { v: 0.55 }),
          pad(["oom", "oow", "oow"], { lo: 53, hi: 76, v: 0.56, l: "choir" }),
          pat("hrp", SEA, { lo: 38, v: 0.44 }),
          hit("tim", "x.....o.....|........o.o.", { root: 38, v: 0.6 }),
          swell("tir", 6, 8, 0.7, { m: 45, q: 0 }),
          swell("cyr", 6, 8, 0.75, { q: 0 }),
          run("v2", 7, 2, 2, "A4", "C#6", 6, 0.6),
        ],
      },
      A3: {
        g: -3.5,
        ch: "Dm | Bb | F | C | Dm/F | Bb | Gm | C C7/E",
        dy: [1.02, 1.1],
        tr: [
          mel(
            [["v1"], ["v2"], ["hns", -12, 1.05], ["fl", 12, 0.6]],
            T1.replace("C#5 E5 A5/2", "C5 E5 G5/2"),
            { v: 0.76, tri: 1 },
          ),
          mel([["vc", -12, 1], ["tbn", -12, 0.7]], C1.replace("A4 G4 F4 E4", "G4/2 Bb4 G4"), { v: 0.66, l: "low" }),
          bass([["cb", 0], ["tub", 0, 0.8]], { v: 0.6 }),
          pad(["chm", "chm", "chw", "chw"], { lo: 50, hi: 74, v: 0.6, l: "choir" }),
          pat("va", "a c d e d c a c d e d c", { lo: 50, v: 0.46, leg: 1 }),
          pat("hrp", SEA, { lo: 38, v: 0.5 }),
          hit("tim", "X.....x.....|X.......x.x.", { root: 38, v: 0.7 }),
          hit("bd", "X...........|............", { v: 0.6 }),
          ev(0, 0, "cra", 4, "", 0.7, { l: "drum" }),
          swell("cyr", 7, 4, 0.75, { q: 0 }),
          swell("tir", 7, 2, 0.6, { m: 48, q: 2 }),
        ],
      },
      // Rückung um eine kleine Terz nach oben, Schluss des Themas
      A4: {
        g: -4,
        ch: "Dm | Bb | F/A | C | Bb | Gm | Asus4 A | Dm",
        up: 3,
        dy: [1.12, 1.18, 0.9],
        tr: [
          mel([["v1"], ["v2", -12, 1], ["tpt", 0, 0.85], ["hns", -12, 1]], T2, { v: 0.8, tri: 1 }),
          mel([["vc", -12, 1], ["tbn", -12, 0.8]], C2, { v: 0.7, l: "low" }),
          bass([["cb", 0], ["tub", 0, 0.9]], { v: 0.66 }),
          pad(["chm", "chm", "chw", "chw"], { lo: 50, hi: 73, v: 0.68, l: "choir" }),
          pat("va", "a c d e d c a c d e d c", { lo: 50, v: 0.5, leg: 1 }),
          pat("hrp", SEA, { lo: 38, v: 0.5 }),
          hit("tim", "X.....x.....|X...x...x.x.", { root: 38, v: 0.78 }),
          hit("bd", "X.....o.....", { v: 0.66 }),
          ev([0, 4], 0, "cra", 4, "", 0.75, { l: "drum" }),
          swell("cyr", 3, 4, 0.7, { q: 0 }),
          run("v1", 7, 1, 3, "D6", "D5", 9, 0.4, { l: "flow" }),
        ],
      },
      O: {
        g: 4.5,
        ch: "Db | Ab/C | Bbm7 | Db/Ab",
        key: "F min",
        dy: [0.8, 0.6],
        tp: [1, 0.96],
        tr: [
          mel([["v1"], ["fl", 0, 0.7]], "F5/2 Eb5 Db5 | C5/3 Ab4 | Db5/2 C5 Bb4 | Ab4/4", { v: 0.6 }),
          bass([["cb", 0], ["vc", 12, 0.8]], { v: 0.48 }),
          pad(["va", "va", "v2", "oow"], { lo: 51, hi: 72, v: 0.42 }),
          pat("hrp", SEA, { lo: 38, v: 0.42 }),
        ],
      },
      O2: {
        g: 7.5,
        ch: "Gm7 | Eb/G | Asus4 | A",
        dy: [0.62, 0.55],
        tp: [0.96, 0.9, 1],
        tr: [
          mel("cl", "F4 Bb4 D5/2 | r/8 | r/4", { v: 0.5 }),
          mel("hn", "r/4 | G3 Bb3 Eb4/2 | D4/2 A3/2 | E4/3 r", { v: 0.52 }),
          bass([["cb", 0], ["vc", 12, 0.8]], { v: 0.42 }),
          pad(["va", "va", "v2"], { lo: 53, hi: 71, v: 0.36 }),
          pat("hrp", "r . . 5 . . 1' . . 5' . .", { lo: 38, v: 0.4 }),
          ev(2, 0, "bel", 4, "A4", 0.28),
          ev(2, 0, "cyr", 7, "", 0.36, { l: "sea", sw: [0.04, 1, 0.05] }),
        ],
      },
    },
  };

  // Vorspann (film.js): Jeder Abschnitt gehört zu einer oder mehreren Einstellungen, seine Länge steht auch dort. Das Licht,
  // Ebbe, Flut; auf Schlag 4 von D erlischt die Lampe und mit ihr die Musik. Dann ticken nur noch Uhren, der Pakt landet (E),
  // vier Schläge (F), ein Trugschluss in den Morgen (G) und das Leitmotiv über dem Schriftzug (H).
  PIECES.film = {
    n: "Keeper's Point",
    bpm: 72,
    key: "D min",
    plain: 1,
    form: ["A", "B", "C", "D", "E", "F", "G", "H", "Z"],
    loop: 8,
    g: 0,
    S: {
      A: {
        g: 2,
        ch: "D5 | Bbmaj7/D",
        dy: [0.8, 0.95],
        tr: [
          bass([["cb", 0], ["vc", 12, 0.8]], { v: 0.42, tie: 4 }),
          ev(0, 0, "cyr", 7.6, "", 0.44, { l: "sea", sw: [0.04, 1, 0.05] }),
          pat("hrp", "r . . 5 . . 1' . . 5' . .", { lo: 38, v: 0.42 }),
          ev(0, 0, "bel", 4, "A4", 0.34),
          mel("hn", "r D3 A3 D4/3 r/2", { v: 0.64 }),
          mel("eh", "r/6 F4 A4", { v: 0.4 }),
          ev(0, 2, "v2", 6, "A4", 0.3, { l: "bed", sw: [0.3, 0.7, 1] }),
        ],
      },
      B: {
        ch: "Bb F/A | Gm7 C",
        key: "F maj",
        dy: [0.9, 1.05],
        tr: [
          mel([["v1"], ["fl", 0, 0.8]], "D5/1.5 C5/.5 A4 F5 | D5/2 E5 G5", { v: 0.6 }),
          mel([["vc", 0, 1], ["hn", 0, 0.7]], "F3/2 A3 C4 | Bb3/2 G3/2", { v: 0.52, l: "low" }),
          bass([["cb", 0], ["vcp", 12, 0.9]], { v: 0.46, re: 1 }),
          pad(["va", "va", "v2"], { lo: 55, hi: 72, v: 0.36 }),
          pat("hrp", SEA, { lo: 41, v: 0.46 }),
          swell("cyr", 1, 4, 0.4, { q: 0 }),
        ],
      },
      C: {
        g: -1,
        ch: "Gm | A7sus4 A7",
        dy: [0.92, 1.18],
        tr: [
          mel([["v1"], ["v2", -12, 0.95]], "Bb5/2 A5 G5 | A5/2 G5 E5", { v: 0.64 }),
          mel([["hns", 0, 1], ["vc", 0, 0.8]], "G3 D4 G4/2 | E4 A3 C#4/2", { v: 0.6, l: "low" }),
          bass([["cb", 0], ["vct", 12, 0.8]], { v: 0.52 }),
          pad(["va", "oom", "oow", "oow"], { lo: 52, hi: 74, v: 0.48, l: "choir" }),
          pat("hrp", SEA, { lo: 38, v: 0.48 }),
          swell("tir", 1, 4, 0.5, { m: 45, q: 0 }),
          swell("cyr", 1, 4, 0.55, { q: 0 }),
        ],
      },
      D: {
        g: 2,
        ch: "Dm | D5",
        dy: [0.8, 0.8],
        tr: [
          ev(0, 0, "v1", 2.9, "A5", 0.44, { l: "bed", sw: [0.9, 0.9, 0.8] }),
          ev(0, 0, "v2", 2.9, "F5", 0.4, { l: "bed", sw: [0.9, 0.9, 0.8] }),
          ev(0, 0, "va", 2.9, "D4", 0.4, { l: "bed", sw: [0.9, 0.9, 0.8] }),
          mel("cel", "D6' A5' F6' r | r/4", { v: 0.44 }),
          ev(0, 0, "vc", 2.9, "D3", 0.42, { l: "bed" }),
          ev(0, 3, "bd", 3, "", 0.6, { l: "drum" }),
          ev(0, 3, "tam", 5, "", 0.3, { l: "bed" }),
          ev(0, 3, "cb", 5, "D2", 0.44, { l: "bed", sw: [0.7, 0.8, 1] }),
          hit("tic", "............x.x.|x.x.x.x.x.x.x.x.", { v: 0.6 }),
          ev(1, 1, "vct", 3, "D3", 0.44, { l: "low", sw: [0.05, 0.4, 1] }),
        ],
      },
      E: {
        g: 0.5,
        ch: "D5 | Eb5/D D5",
        key: "D iron",
        dy: [0.8, 1.16],
        tr: [
          hit("tic", "xoxoxoxoxoxoxoxo", { v: 0.56 }),
          pat("pls", "r> r- r r- r> r- r r-", { lo: 38, v: 0.54 }),
          bass([["cb", 0], ["vct", 12, 0.9]], { v: 0.5, tie: 1 }),
          mel([["tbn"], ["tub", -12, 0.95]], "D3/1.5 D3/.5 D3 Eb3 | Bb3/1.5 G3/.5 A3/2", { v: 0.76 }),
          ev(0, 0, "v1t", 4, "D5", 0.44, { l: "high", sw: [0.3, 0.6, 1] }),
          ev(1, 0, "v1t", 2, "Eb5", 0.5, { l: "high", sw: [0.8, 0.9, 1] }),
          ev(1, 2, "v1t", 2, "D5", 0.56, { l: "high", sw: [0.8, 0.9, 1] }),
          hit("bd", "....X.......X...", { v: 0.72 }),
          hit("anv", "................|....X.......X.xx", { v: 0.5, l: "iron" }),
          ev(0, 1, "tam", 6, "", 0.4, { l: "drum" }),
          swell("tir", 1, 4, 0.7, { m: 38, q: 0 }),
          swell("cyr", 1, 4, 0.7, { q: 0 }),
        ],
      },
      F: {
        g: -1.5,
        ch: "Dm Bb Gm A7",
        dy: [1.08, 1.2],
        tr: [
          mel([["tbn", 0, 1], ["hns", 0, 0.9]], "D4 F4 G4 E4", { v: 0.86, leg: 0, len: 0.8 }),
          mel("tpt", "A4 D5 D5 C#5", { v: 0.7, leg: 0, len: 0.8, l: "brass" }),
          mel([["v1"], ["v2", -12, 1]], "D6 F6 G6 E6", { v: 0.66, leg: 0, len: 0.9 }),
          bass([["cb", 0], ["tub", 0, 0.95]], { v: 0.66, re: 1 }),
          pat("vas", "a c b c a c b c a c b c a c b c", { lo: 55, v: 0.56 }),
          pat("vcs", "r> r r r r> r r r r> r r r r> r r r", { lo: 38, v: 0.6 }),
          pad(["chm", "chw"], { lo: 53, hi: 72, v: 0.6, l: "choir" }),
          hit("bd", "X...X...X...X...", { v: 0.8 }),
          hit("tk1", "X..xX..xX..xX.xx", { v: 0.74 }),
          hit("sn2", "X...X...X...X.xx", { v: 0.6 }),
          hit("cra", "X.......X.......", { v: 0.66 }),
          hit("anv", "X...X...X...X...", { v: 0.5, l: "iron" }),
        ],
      },
      G: {
        g: 3,
        ch: "Bbmaj7",
        dy: [0.76, 1.05],
        tr: [
          bass([["cb", 0], ["vc", 12, 0.8]], { v: 0.42 }),
          pad(["va", "va", "v2"], { lo: 53, hi: 71, v: 0.36 }),
          mel("eh", "r F4 A4 D5", { v: 0.52 }),
          pat("hrp", "r . . 5 . . 1' . . 5' . .", { lo: 34, v: 0.42 }),
          ev(0, 0, "bel", 4, "D5", 0.3),
          run("hrp", 0, 2, 2, "D4", "A6", 14, 0.5, { arp: 1, hold: 0.8 }),
          swell("tir", 0, 3, 0.66, { m: 45, q: 1 }),
          swell("cyr", 0, 3, 0.7, { q: 1 }),
        ],
      },
      H: {
        g: -3.5,
        ch: "Dm | Bb C | {Dmaj} D",
        dy: [1.1, 1.18, 0.86],
        tr: [
          mel([["v1"], ["v2"], ["hns", -12, 1.05], ["tpt", 0, 0.85]], "D4 A4 D5/2 | Bb4 D5 E5 G5 | A5/4", { v: 0.82 }),
          mel([["vc", -12, 1], ["tbn", -12, 0.8]], "F4/2 E4 D4 | D4/2 E4/2 | F#4/4", { v: 0.68, l: "low" }),
          bass([["cb", 0], ["tub", 0, 0.85]], { v: 0.62 }),
          pad(["chm", "chm", "chw", "chw"], { lo: 50, hi: 74, v: 0.64, l: "choir" }),
          pat("va", "a c d e d c a c d e d c", { lo: 50, v: 0.48, leg: 1 }),
          pat("hrp", SEA, { lo: 38, v: 0.5 }),
          hit("tim", "X.....x.....|X.....x.x.x.|X...........", { root: 38, v: 0.74 }),
          hit("bd", "X...........|............|X...........", { v: 0.66 }),
          ev([0, 2], 0, "cra", 4, "", 0.72, { l: "drum" }),
          swell("cyr", 1, 4, 0.7, { q: 0 }),
        ],
      },
      Z: {
        g: 6,
        ch: "{Dmaj} D | %",
        dy: [0.6, 0.6],
        tr: [
          bass([["cb", 0], ["vc", 12, 0.8]], { v: 0.42, tie: 4 }),
          pad(["va", "va", "v2"], { lo: 53, hi: 71, v: 0.34 }),
          alt(
            pat("hrp", "r . . 5 . . 1' . . 5' . .", { lo: 38, v: 0.38 }),
            pat("hrp", "r . . 5 . . 3' . . 1' . .", { lo: 38, v: 0.38 }),
          ),
        ],
      },
    },
  };

  // Seekarte bei Lampenlicht: die Celesta spielt den Kopf des Leitmotivs umgekehrt, das Horn antwortet zuletzt mit dem
  // Leitmotiv selbst. g-Moll, 3/4.
  const LAMP = "r 5 1' 3' 1' 5";
  PIECES.camp = {
    n: "Soundings",
    bpm: 72,
    bt: 3,
    key: "G min",
    plain: 1,
    form: ["I", "A", "A2", "B", "C", "A3", "O"],
    loop: 1,
    S: {
      I: {
        g: 4.5,
        ch: "Gm | Eb/G | Cm6/G | D7sus4",
        dy: [0.8, 0.95],
        tr: [
          bass([["vc", 12]], { v: 0.42, tie: 3 }),
          pat("hrp", LAMP, { lo: 43, v: 0.46 }),
          pad(["va", "v2"], { lo: 58, hi: 70, v: 0.3 }),
          mel("cel", "r/3 | r/2 G5 | A5 Bb5 C6 | C6/3", { v: 0.5 }),
        ],
      },
      A: {
        g: 3,
        ch: "Gm | Eb | Bb/D | F/A | Cm | Gm/Bb | Am7b5 | D",
        tr: [
          alt(
            mel(
              "cel",
              "D6 G5 D5 | Eb5/2 G5 | F5 Bb5 D6 | C6/3 | Eb6 C6 G5 | Bb5/2 D6 | C6 A5 Eb5 | D5/3",
              { v: 0.62 },
            ),
            mel(
              ["fl", ["hrp", -12, 0.7]],
              "D6 G5 D5 | Eb5/2 G5 | F5 Bb5 D6 | C6/3 | Eb6 C6 G5 | Bb5/2 D6 | C6 A5 Eb5 | D5/3",
              { o: -12, v: 0.56 },
            ),
          ),
          bass([["cb", 0, 0.9], ["vc", 12]], { v: 0.44 }),
          pad(["vc", "va", "v2"], { lo: 53, hi: 69, v: 0.34 }),
          pat("hrp", LAMP, { lo: 43, v: 0.42 }),
        ],
      },
      A2: {
        g: 2,
        ch: "Gm | Eb | Cm7 | F | Bb | Eb | Am7b5 D | Gm",
        dy: [1, 1.05, 0.95],
        tr: [
          mel(
            "cel",
            "D6 G5 D5 | G5/2 Bb5 | Eb6 C6 Bb5 | A5/2 C6 | D6/2 Bb5 | G5 Bb5 Eb6 | D6/1.5 C6/.5 A5 | G5/3",
            { v: 0.62 },
          ),
          mel(
            [["cl", 0, 1], ["va", 0, 0.7]],
            "Bb4/3 | Bb4/2 G4 | G4/3 | F4/2 Eb4 | D4/3 | Eb4/2 G4 | Eb4/1.5 F#4/1.5 | G4/3",
            { v: 0.5, l: "low" },
          ),
          bass([["cb", 0, 0.9], ["vc", 12]], { v: 0.46 }),
          pad(["vc", "va", "v2"], { lo: 53, hi: 69, v: 0.34 }),
          pat("hrp", LAMP, { lo: 43, v: 0.42 }),
        ],
      },
      B: {
        g: 1.5,
        ch: "Bb | F/A | Eb/G | Bb/F | Ebmaj7 | Dm7 | Cm7 | F7sus4 F7",
        dy: [0.95, 1.1, 1],
        tr: [
          mel("cl", "F4 Bb4 D5 | C5/2 A4 | Bb4 G4 Eb4 | F4/3 | r/12", { v: 0.6 }),
          mel("sol", "r/12 | G3 Bb3 D4 | F4/2 D4 | Eb4 D4 C4 | Bb3/1.5 A3/1.5", { v: 0.68 }),
          mel("cel", "r/3 | r/3 | r/3 | r D6 F5 | r/3 | r/3 | r G5 Bb5 | r/1.5 C6/.5 Eb6", { v: 0.5 }),
          bass([["cb", 0, 0.9], ["vcp", 12, 1.1]], { v: 0.44, re: 1 }),
          pad(["va", "va", "v2", "v1"], { lo: 57, hi: 77, v: 0.36 }),
          pat("hrp", "a c e d f e", { lo: 46, v: 0.4 }),
        ],
      },
      // Der Finger verlässt die bekannten Gewässer: Ges-Dur, dann über den Halbton zurück nach g-Moll
      C: {
        g: 2,
        ch: "{Gbmaj} Gb | Db/F | Ebm | Bbm/Db | Cbmaj7 | Gb/Bb | {Gmin} Am7b5 | D7sus4 D7",
        dy: [0.9, 1.12, 0.92],
        tr: [
          mel(
            [["v1"], ["v2", -12, 0.8]],
            "Db5/2 Bb4 | Ab4/3 | Gb4 Bb4 Eb5 | Db5/3 | Eb5/2 Gb5 | F5 Eb5 Db5 | C5/2 Eb5 | D5/1.5 C5/1.5",
            { v: 0.52 },
          ),
          bass([["cb", 0, 0.9], ["vc", 12]], { v: 0.46 }),
          pad(["va", "va", "oow"], { lo: 54, hi: 72, v: 0.38 }),
          pat("hrp", "r 5 1' 3' 5' 1'", { lo: 41, v: 0.44 }),
          mel("cel", "r/3 | r Ab5 Db6 | r/3 | r Db6 Bb5 | r/3 | r/3 | r A5 C6 | r/3", { v: 0.44 }),
        ],
      },
      A3: {
        g: 2,
        ch: "Gm | Eb | Bb/D | F/A | Gm/Bb | Eb | Cm7 | D",
        dy: [0.95, 1.1, 1],
        tr: [
          mel(
            [["cel"], ["glo", 12, 0.5]],
            "D6 G5 D5 | Eb5/2 G5 | F5 Bb5 D6 | C6/3 | D6 Bb5 G5 | G5/2 Bb5 | C6 G5 Eb5 | D5/3",
            { v: 0.6 },
          ),
          mel(
            "hn",
            "G3 D4 G4 | Eb4 G4 Bb4 | F4/1.5 D4/.5 Bb4 | A4 F4 C4 | G4 Bb4 D5 | C5 Bb4 G4 | G4 C5 Bb4 | F#4 A4/2",
            { v: 0.52, l: "low" },
          ),
          bass([["cb", 0, 0.9], ["vc", 12]], { v: 0.46 }),
          pad(["vc", "va", "v2", "v1"], { lo: 53, hi: 74, v: 0.36 }),
          pat("hrp", LAMP, { lo: 43, v: 0.44 }),
        ],
      },
      O: {
        g: 4.5,
        ch: "Gm | Cm/G | D7sus4/G | Gm",
        dy: [0.9, 0.7],
        tp: [1, 0.94, 1],
        tr: [
          bass([["vc", 12]], { v: 0.42, tie: 4 }),
          pad(["va", "v2"], { lo: 58, hi: 70, v: 0.32 }),
          pat("hrp", LAMP, { lo: 43, v: 0.42 }),
          mel("cel", "r G5 D6 | r/3 | r A5 D6 | r/3", { v: 0.44 }),
          mel("sol", "r/3 | C4/2 G3 | A3/3 | Bb3/3", { v: 0.5 }),
        ],
      },
    },
  };

  // Lagebesprechung: tickender Puls über d, die Stimmen treten eine nach der anderen an den Tisch.
  const TICK8 = "1> 1- 5 1- 6 1- 5 1-",
    CLOCK = "x-o-x-o-x-o-x-oo";
  PIECES.brief = {
    n: "Council of War",
    bpm: 92,
    key: "D min",
    plain: 1,
    form: ["A", "A2", "B", "C", "A3", "D"],
    loop: 1,
    S: {
      A: {
        g: 6.5,
        ch: "Dm | % | Bb/D | % | Gm/D | % | A/D | Dm",
        dy: [0.72, 0.92],
        tr: [
          hit("tic", CLOCK, { v: 0.6 }),
          pat("vcs", TICK8, { lo: 38, v: 0.5 }),
          bass([["cb", 0]], { v: 0.44, tie: 4 }),
          pat("pls", "r . . . r . . .", { lo: 38, v: 0.46 }),
          mel("cl", "r/4 | r/2 D4 E4 | F4/3 r | r/2 F4 G4 | G4/2 Bb4/2 | A4/2 G4 F4 | E4/4 | D4/3 r", { v: 0.5 }),
        ],
      },
      A2: {
        g: 2.5,
        ch: "Dm | % | Bb/D | % | Gm/D | % | A7b9/D | Dm",
        dy: [0.88, 1],
        tr: [
          hit("tic", CLOCK, { v: 0.6 }),
          pat("vcs", TICK8, { lo: 38, v: 0.54 }),
          pat("vas", ". 3 . 3 . 4 . 3", { lo: 50, v: 0.44 }),
          bass([["cb", 0]], { v: 0.46, tie: 4 }),
          pat("pls", "r . . . r . r .", { lo: 38, v: 0.48 }),
          mel(
            [["sol"], ["cl", 12, 0.6]],
            "A3/3 G3 | F3/2 D3/2 | F3/3 G3 | Bb3/2 A3/2 | D4/3 C4 | Bb3/2 G3/2 | A3 Bb3 G3 E3 | F3/2 D3/2",
            { v: 0.62 },
          ),
          pad(["v2", "v1"], { lo: 62, hi: 76, v: 0.3, tie: 4 }),
          hit("tk2", "........|......oo", { v: 0.5 }),
        ],
      },
      // Das Leitmotiv, leise und gedehnt im Horn: der Auftrag
      B: {
        g: 1,
        ch: "Dm | Dm/C | Bbmaj7 | Bb6 | F/A | C/G | Gm7 | A",
        dy: [0.92, 1.08],
        tr: [
          mel(
            [["hn"], ["hns", 0, 0.6]],
            "D3/2 A3/2 | D4/4 | Bb3/2 D4/2 | F4/4 | C4/2 F4/2 | E4 C4 G3/2 | D4 F4 G4 Bb4 | A4/4",
            { v: 0.66 },
          ),
          hit("tic", CLOCK, { v: 0.56 }),
          pat("vcs", "1> 1- 5 1- 1' 1- 5 1-", { lo: 38, v: 0.52 }),
          pat("vas", ". 3 5 . 3 . 5 3", { lo: 50, v: 0.44 }),
          bass([["cb", 0]], { v: 0.5 }),
          pat("pls", "r . . r . . r .", { lo: 36, v: 0.5 }),
          pad(["va", "v2", "v1"], { lo: 58, hi: 77, v: 0.36 }),
          hit("tk2", "x.......|x.....oo", { v: 0.5 }),
        ],
      },
      C: {
        g: 1,
        ch: "Bb | C | Dm | Dm/F | Gm | Eb | A7sus4 | A7",
        dy: [0.92, 1.18],
        tr: [
          mel(
            [["v1"], ["v2", -12, 0.9]],
            "D5/2 F5/2 | E5/3 C5 | D5 F5 A5/2 | A5/2 G5 F5 | Bb5/2 G5 D5 | G5 Bb5/2 G5 | A5/2 D5 E5 | C#5/2 E5/2",
            { v: 0.58 },
          ),
          mel(
            [["hns", 0, 1], ["vc", 0, 0.8]],
            "F3 Bb3 D4/2 | G3 C4 E4/2 | A3 D4 F4/2 | D4/2 C4 A3 | G3 Bb3 D4/2 | Eb4/2 Bb3/2 | A3/4 | G3/2 E3/2",
            { v: 0.58, l: "low" },
          ),
          hit("tic", "xoxoxoxoxoxoxoxo", { v: 0.6 }),
          pat("vcs", "1> 1- 1 1- 5 1- 1' 1-", { lo: 36, v: 0.56 }),
          pat("vas", "a c b c a c b c", { lo: 52, v: 0.46 }),
          bass([["cb", 0]], { v: 0.54 }),
          pat("pls", "r . r . r . r .", { lo: 34, v: 0.52 }),
          hit("tk1", "x.......|o...o...", { v: 0.6 }),
          hit("tk2", "..o...o.|..o..ooo", { v: 0.5 }),
          swell("tir", 6, 8, 0.6, { m: 45, q: 0 }),
          swell("cyr", 7, 4, 0.55, { q: 0 }),
        ],
      },
      A3: {
        g: 5,
        ch: "Dm | % | Eb/D | % | Gm/D | Em7b5/D | A7/D | Dm",
        dy: [0.95, 0.85],
        tr: [
          hit("tic", CLOCK, { v: 0.6 }),
          pat("vcs", TICK8, { lo: 38, v: 0.54 }),
          pat("vnp", ". . 1' . . 5 . .|. . . 3' . . 1' .", { lo: 62, v: 0.5 }),
          bass([["cb", 0], ["tbn", 12, 0.6]], { v: 0.46, tie: 4 }),
          pat("pls", "r . . . r . r .", { lo: 38, v: 0.48 }),
          mel(
            [["tbn"], ["oom", 0, 0.8]],
            "r/8 | r/2 G3/2 | Bb3/2 G3/2 | Bb3/4 | G3/2 E3/2 | E3 G3 C#4/2 | D4/3 r",
            { v: 0.5 },
          ),
          alt(
            mel("eh", "A4 r/3 | r/2 D5 A4 | Bb4/4 | r/2 G4 Eb4 | D4/3 r | r/4 | r/2 E4 G4 | F4/3 r", { v: 0.46 }),
            mel("fl", "D5 r/3 | r/2 F5 D5 | Eb5/4 | r/2 Bb4 G4 | Bb4/3 r | r/4 | r/2 G4 C#5 | D5/3 r", { v: 0.46 }),
          ),
          hit("tk2", "x.......|......oo", { v: 0.5 }),
        ],
      },
      // Schlussüberlegung: Harmonien rücken in kleinen Terzen, dann wieder der Puls allein
      D: {
        g: 2.5,
        ch: "Dm | Fm/C | Abm/Cb | Bbm | Gm/Bb | A7sus4 | A7 | Dm",
        dy: [0.9, 1, 0.75],
        tr: [
          hit("tic", CLOCK, { v: 0.56 }),
          pad(["oom", "va", "v2", "v1"], { lo: 53, hi: 77, v: 0.4 }),
          bass([["cb", 0], ["vct", 12, 0.8]], { v: 0.5 }),
          pat("pls", "r . . . r . . .", { lo: 34, v: 0.48 }),
          mel("hn", "A3/2 D4/2 | C4/4 | Eb4/2 B3/2 | Db4/4 | D4/2 Bb3/2 | D4/4 | C#4/4 | D4/3 r", { v: 0.56 }),
          pat(
            "vcs",
            ". . . . . . . .|. . . . . . . .|. . . . . . . .|. . . . . . . .|1 . 1 . 1 . 1 .|1 . 1 . 1 . 1 .|1 1 1 1 1 1 1 1|1> 1- 5 1- 1 . . .",
            { lo: 38, v: 0.5 },
          ),
        ],
      },
    },
  };

  // ---------- Planung ----------
  // Beide Planungsstücke laufen oft viele Minuten. Deshalb: viele kurze Abschnitte mit eigenem Charakter, lange Pausen,
  // je Durchlauf ein anderes führendes Instrument und eine andere Tonart. Nach jeder Runde geht es beim nächsten Abschnitt
  // weiter (resume). Zug (M) hat Harfenwellen, Angriff (A) einen dunklen Puls und gedämpftes Blech.
  const lead = (s, o, ...l) => alt(...l.map(([i, up, v]) => mel(i, s, { ...o, o: up, v }))),
    drops = (s, v = 0.36) => pat("cel", s, { lo: 74, v, p: 0.62, l: "glint" }),
    TIDEWAVE = "r . 5 1' . 2' 5' . 2' 1' . 5";
  const planLay = (m) => ({
    flow: m.role == "A" ? 0.4 : 1,
    pulse: m.role == "A" ? 0.75 + 0.25 * m.heat : clamp(m.heat * 1.4 - 0.5),
    dark: m.role == "A" ? 0.9 : 0.25 * m.heat,
    glint: m.role == "A" ? 0.5 : 1,
  });
  PIECES.plan1 = {
    n: "Slack Water",
    bpm: 50,
    key: "D dor",
    six: 1,
    form: ["K", "L", "F", "S", "K2", "G", "H", "H2", "R"],
    resume: 1,
    up: (c) => [0, -2, 3, 1][c % 4],
    lay: planLay,
    S: {
      // Karte
      K: {
        g: 4,
        ch: "Dm9 | % | G/D | % | Fmaj7/C | C | Dm9 | % | Bbmaj7 | C | Dm9 | %",
        tr: [
          lead(
            "r/4 | A4 D5 E5/2 | D5/3 B4 | r/4 | C5/2 A4 E4 | G4/4 | r/4 | r A4 C5 D5 | F5/2 E5 D5 | E5/2 C5 G4 | A4/4 | r/4",
            {},
            ["cl", 0, 0.56],
            ["sol", -12, 0.62],
            ["fl", 0, 0.56],
            ["eh", 0, 0.5],
          ),
          bass([["cb", 0, 0.8], ["vc", 12]], { v: 0.38, tie: 2 }),
          pad(["va", "v2"], { lo: 55, hi: 72, v: 0.3 }),
          pat("hrp", TIDEWAVE + "|r . 5 1' . . 2' . . 5' . .", { lo: 38, v: 0.4 }),
          drops(". . . . . . . . . 5 . .|. . . . 2' . . . . . . .|. . . . . . . 1' . . . ."),
          pat("cbp", "r . . . . . r . . . . .", { lo: 33, v: 0.42, l: "pulse" }),
          mel("hns", "r/16 | r/16 | D3/2 F3/2 | E3/4 | D3/4 | r/4", { v: 0.4, l: "dark" }),
        ],
      },
      // Lot: gezupfte Töne, die nach unten sinken
      L: {
        g: 8.5,
        ch: "Am7 | Fmaj7 | Am7 | Fmaj7 | Dm7 | G | Em7 | Am",
        tr: [
          mel(
            [["cel"], ["hrp", -12, 0.8]],
            "A5 E5 B4/2 | r/4 | C6 G5 E5/2 | r/2 A5 E5 | F5 C5 A4/2 | r/2 G5 D5 | E5 B4 G4/2 | A4/4",
            { v: 0.5 },
          ),
          pat("vcp", "r . . . . 5 1' . . . . .|r . . . . 5 . . 1' . . .", { lo: 41, v: 0.46 }),
          pat("vap", ". . . 3 . . . . . 3 . .", { lo: 55, v: 0.34 }),
          pad(["va", "v2"], { lo: 57, hi: 72, v: 0.26 }),
          alt(
            mel("fl", "r/16 | r/4 | r/2 B4 D5 | E5/2 D5 B4 | C5/4", { v: 0.46 }),
            [],
            mel("cl", "r/16 | r/4 | r/2 B4 D5 | E5/2 D5 B4 | C5/4", { v: 0.46 }),
          ),
          pat("cbp", "r . . . . . r . . . . .", { lo: 33, v: 0.44, l: "pulse" }),
          pat("tk2", ". . . . . . . . . a . .", { lo: 60, v: 0.26, l: "pulse" }),
        ],
      },
      // Ferne: das Leitmotiv als Ruf über das Wasser, mit Echo
      F: {
        g: 2.5,
        ch: "{Bbmaj} Bbmaj7 | % | F/A | % | Gm7 | Dm/F | Ebmaj7 | % | Bb/D | C7sus4 C7 | F | %",
        dy: [0.9, 1.08, 0.95],
        tr: [
          mel(
            "hn",
            "r/4 | Bb3 F4 Bb4/2 | A4/3 F4 | r/4 | D4/1.5 F4/.5 Bb4 A4 | F4/4 | r/4 | Eb4 Bb4 D5/2 | D5 C5 Bb4 F4 | G4/2 E4/2 | F4/4 | r/4",
            { v: 0.56, tri: 1 },
          ),
          alt(
            mel(
              "eh",
              "r/8 | r/4 | A4 C5 F5/2 | r/4 | r/4 | G4/2 Bb4 D5 | r/4 | r/4 | r/4 | r/2 C5 A4 | F4/4",
              { v: 0.4 },
            ),
            mel(
              "cl",
              "r/8 | r/4 | A4 C5 F5/2 | r/4 | r/4 | G4/2 Bb4 D5 | r/4 | r/4 | r/4 | r/2 C5 A4 | F4/4",
              { v: 0.42 },
            ),
          ),
          bass([["cb", 0, 0.8], ["vc", 12]], { v: 0.42 }),
          pad(["va", "v2", "v2", "v1"], { lo: 53, hi: 77, v: 0.34 }),
          pat("hrp", TIDEWAVE + "|r . . 5 . . 1' . . 2' . .", { lo: 41, v: 0.36 }),
          pat("cbp", "r . . . . . 5 . . r . .", { lo: 33, v: 0.4, l: "pulse" }),
          ev([1, 7], 0, "cyr", 7, "", 0.3, { l: "bed", sw: [0.04, 1, 0.04] }),
        ],
      },
      // Strömung: die Bratschen setzen sich in Bewegung
      S: {
        g: 4.5,
        ch: "Dm7 | G/D | Cmaj7 | Am7 | Fmaj7 | G | Em7 | A7sus4 | Dm7 | G/B | Bbmaj7 | A7sus4 A7",
        dy: [0.86, 1.1, 0.9],
        tr: [
          pat("va", "1 3 5 1' 5 3 1 3 5 1' 5 3", { lo: 50, v: 0.36, leg: 1, l: "flow" }),
          pat("hrp", "r . . 5 . . 1' . . 5 . .", { lo: 38, v: 0.38 }),
          alt(
            mel(
              "v1",
              "r/4 | D5/3 B4 | E5/4 | C5/2 E5 G5 | A5/3 G5 | B4 D5 G5/2 | G5/2 E5 B4 | D5/4 | F5/2 E5 D5 | B4 D5 G5 F5 | D5/3 C5 | D5/2 C#5/2",
              { v: 0.48 },
            ),
            mel(
              [["vc"], ["cl", 0, 0.7]],
              "r/4 | D4/3 B3 | E4/4 | C4/2 E4 G4 | A4/3 G4 | B3 D4 G4/2 | G4/2 E4 B3 | D4/4 | F4/2 E4 D4 | B3 D4 G4 F4 | D4/3 C4 | D4/2 C#4/2",
              { v: 0.52 },
            ),
          ),
          bass([["cb", 0, 0.8], ["vcp", 12]], { v: 0.42, re: 1 }),
          pad(["v2", "oow"], { lo: 60, hi: 74, v: 0.32 }),
          drops(". . . . . . . . . . 5 .|. . . . . . 2' . . . . .|. . . . . . . . . . . ."),
          pat("cbp", "r . . r . . r . . 5 . .", { lo: 33, v: 0.4, l: "pulse" }),
          hit("tk2", "........o...", { v: 0.36, l: "pulse" }),
          mel("hns", "r/16 | r/12 | G3/4 | A3/4 | B3/4 | Bb3/4 | A3/4", { v: 0.42, l: "dark" }),
        ],
      },
      // Karte, eine Quarte höher und mit vertauschten Rollen
      K2: {
        g: 4.5,
        ch: "{Gdor} Gm9 | % | C/G | % | Ebmaj7 | F | Gm9 | % | {Dmin} A7sus4 | A7",
        tr: [
          lead(
            "r/4 | D5/2 G4 A4 | E4/3 G4 | r/4 | Bb4/2 G4 D4 | F4/2 A4 C5 | D5/4 | r/2 Bb4 A4 | D5/2 G4 E4 | C#4/3 r",
            {},
            ["eh", 0, 0.5],
            ["fl", 12, 0.5],
            ["sol", 0, 0.58],
            ["cl", 0, 0.54],
          ),
          bass([["cb", 0, 0.8], ["vc", 12]], { v: 0.38, tie: 2 }),
          pad(["va", "v2"], { lo: 55, hi: 72, v: 0.3 }),
          pat("hrp", "r . 5 1' . . 2' . . 5' . .|" + TIDEWAVE, { lo: 43, v: 0.4 }),
          pat("pno", "r . . . . . . . . . . .|. . . . . . . . . . . .", { lo: 31, v: 0.4, len: 2 }),
          drops(". . . 5 . . . . . . . .|. . . . . . . . 1' . . ."),
          pat("cbp", "r . . . . . r . . . . .", { lo: 31, v: 0.42, l: "pulse" }),
        ],
      },
      // Grund: fast nichts, tiefe Töne und Atem
      G: {
        g: 3.5,
        ch: "Dm | Bbmaj7/D | Gm6/D | A7sus4/D | Dm | Ebmaj7 | Gm/Bb | A7sus4 A",
        dy: [0.85, 1, 0.8],
        key: "D min",
        tr: [
          bass([["cb", 0], ["oom", 24, 0.7]], { v: 0.46, tie: 4 }),
          pat("pno", "r . . . . . . . . . . .", { lo: 26, v: 0.46, len: 3 }),
          pat("hrp", ". . . 1 . . 5 . . . . .|. . . 5 . . . . . 1' . .", { lo: 50, v: 0.34 }),
          lead(
            "r/2 D3 F3 | A3/3 F3 | r/2 E3 G3 | D4/4 | r/2 F3 A3 | G3/2 Bb3 D4 | D4/2 Bb3 G3 | A3/4",
            { l: "mel" },
            ["sol", 0, 0.58],
            ["hn", 0, 0.44],
            ["cl", 12, 0.46],
          ),
          pad(["va", "v2"], { lo: 57, hi: 70, v: 0.24 }),
          ev(0, 0, "tam", 6, "", 0.2, { l: "bed" }),
          hit("bd", "X...........|............", { v: 0.34, l: "pulse" }),
        ],
      },
      // Hafen: das Thema der Liga, ganz leise
      H: {
        g: 4,
        ch: "{Fmaj} F | C/E | Dm | Bb | Gm7 | F/A | Bb | C",
        dy: [0.92, 1.05],
        tr: [
          alt(
            mel([["v1"], ["v2", 0, 0.7]], H1, { v: 0.46, tri: 1 }),
            mel("cl", H1, { v: 0.54, tri: 1 }),
            mel("sol", H1, { o: -12, v: 0.62, tri: 1 }),
          ),
          alt(
            mel("vc", K1, { o: -12, v: 0.42 }),
            mel("va", K1, { o: 0, v: 0.36 }),
            mel("hn", K1, { o: -12, v: 0.4 }),
          ),
          bass([["cb", 0, 0.8], ["vcp", 12]], { v: 0.42, re: 1 }),
          pad(["va", "va"], { lo: 53, hi: 69, v: 0.3 }),
          pat("hrp", "a c e . f . e c . a c .", { lo: 41, v: 0.36 }),
          pat("cbp", "r . . . . . r . . . . .", { lo: 33, v: 0.4, l: "pulse" }),
        ],
      },
      H2: {
        g: 5,
        ch: "{Fmaj} F/A | Bb | C/E | Dm | Gm7 | Am7 | Bbmaj7 | C7sus4",
        dy: [1.02, 0.86],
        tr: [
          lead(
            "C5 F5/2 G5 | F5/2 D5 F5 | G5/2 E5 C5 | A4/4 | Bb4 D5 F5/2 | E5/2 C5 A4 | A4/2 D5/2 | C5/4",
            { tri: 1 },
            ["fl", 0, 0.52],
            ["v1", 0, 0.46],
            ["eh", 0, 0.5],
          ),
          bass([["cb", 0, 0.8], ["vc", 12]], { v: 0.4 }),
          pad(["va", "va", "v2"], { lo: 53, hi: 72, v: 0.32 }),
          pat("hrp", TIDEWAVE, { lo: 41, v: 0.38 }),
          drops(". . . . . . . . . 5 . .|. . . . . . . . . . . .", 0.32),
          mel("hns", "r/16 | D3/2 F3/2 | E3/4 | F3/4 | G3/4", { v: 0.42, l: "dark" }),
        ],
      },
      // Rückkehr: Bruchstücke des Nachsatzes führen heim
      R: {
        g: 4.5,
        ch: "{Dmin} Dm/F | Gm7 | Em7b5 | A7sus4 A7 | Bbmaj7 | Gm7 | Asus4 A | Dm9",
        dy: [0.92, 1, 0.8],
        tr: [
          lead(
            "A4 D5/2 r | D5 F5/2 r | E5/2 D5 Bb4 | A4/4 | D5 F5 A5/2 | G5/2 D5 Bb4 | D5/2 C#5 E5 | D5/4",
            { tri: 1 },
            ["eh", 0, 0.52],
            ["cl", 0, 0.54],
            ["fl", 0, 0.54],
            ["sol", -12, 0.6],
          ),
          mel("va", "F4/4 | F4/2 D4/2 | G4/4 | D4/2 E4/2 | F4/4 | D4/4 | E4/2 G4/2 | F4/4", { v: 0.32, l: "bed" }),
          bass([["cb", 0, 0.8], ["vc", 12]], { v: 0.4 }),
          pad(["va", "v2"], { lo: 53, hi: 70, v: 0.26 }),
          pat("hrp", "r . . 5 . . 1' . . 5' . .", { lo: 38, v: 0.38 }),
          ev(7, 0, "bel", 4, "A4", 0.22),
          pat("cbp", "r . . . . . r . . . . .", { lo: 33, v: 0.4, l: "pulse" }),
        ],
      },
    },
  };

  // Der Pakt rechnet: gerader Puls, tiefes Klavier, Eisen in der Ferne, Harmonien in kleinen Terzen.
  const GEAR = "x..x..x...x.x...",
    LOOM = "1> . 5- . 1 . 6- 5-";
  PIECES.plan2 = {
    n: "The Ledger",
    bpm: 69,
    key: "D min",
    form: ["W", "Z", "G", "M", "W2", "N", "T", "T2", "R"],
    resume: 1,
    up: (c) => [0, 3, -2, 1][c % 4],
    lay: (m) => ({ ...planLay(m), flow: 1, iron: m.role == "A" ? 1 : 0.6 }),
    S: {
      // Werk
      W: {
        g: 5.5,
        ch: "{Dphr} Dm | % | % | % | {Fphr} Fm | % | % | % | {Dmin} Dm | % | Bb/D | A5",
        dy: [0.92, 1.05, 0.95],
        tr: [
          pat("pls", "r> . . . r- . . r-", { lo: 38, v: 0.42, l: "flow" }),
          pat("pno", "r . . . 5 . . .|r . . . . . 2' .", { lo: 26, v: 0.46, len: 2 }),
          hit("clk", GEAR, { v: 0.34, l: "iron" }),
          mel(
            [["tbn"], ["hns", 0, 0.5]],
            "r/4 | D3/2 F3 Eb3 | D3/4 | r/4 | r/4 | F3/2 Ab3 Gb3 | F3/4 | r/4 | r/4 | A3/2 F3 E3 | D3/3 F3 | E3/4",
            { v: 0.42 },
          ),
          bass([["cb", 0]], { v: 0.42, tie: 4 }),
          pad(["oom", "va", "v2"], { lo: 50, hi: 69, v: 0.32, tie: 4 }),
          pat("cbp", "r . . r . . r .", { lo: 26, v: 0.44, l: "pulse" }),
          hit("tk2", "......o.|....o..o", { v: 0.36, l: "pulse" }),
        ],
      },
      // Zahlenkolonnen
      Z: {
        g: 5.5,
        ch: "Dm | Ebmaj7/D | Dm | Ebmaj7/D | Gm | A7b9 | Dm | Ebmaj7/D",
        tr: [
          pat("vcp", LOOM, { lo: 38, v: 0.44 }),
          pat("vap", ". . 3 . . . 3 .|. . 3 . . 5 . .", { lo: 53, v: 0.36 }),
          hit("tic", "x...o...x...o.o.", { v: 0.42, l: "iron" }),
          lead(
            "r/4 | r/2 G4 F4 | D4/3 r | r/2 Bb4 A4 | G4/2 Bb4 D5 | C#5/2 Bb4 G4 | F4/4 | r/4",
            {},
            ["cl", 0, 0.52],
            ["eh", 0, 0.46],
            ["cl", -12, 0.56],
          ),
          bass([["cb", 0]], { v: 0.36, tie: 2 }),
          pad(["va", "v2"], { lo: 57, hi: 70, v: 0.26 }),
          pat("pls", "r . . . r . . .", { lo: 38, v: 0.42, l: "pulse" }),
        ],
      },
      // Glut: ein Choral der tiefen Streicher, Dm–Fm–Abm–Bm schließt den Kreis
      G: {
        g: 4,
        ch: "Dm | Dm/C | {Fmin} Fm/C | Fm | {Abmin} Abm/Eb | Abm | {Bmin} Bm/F# | Bm | {Dmin} Gm/Bb | A7sus4 | Dm | Dm",
        dy: [0.86, 1.1, 0.85],
        tr: [
          pad(["vc", "va", "va", "v2"], { lo: 48, hi: 68, v: 0.42 }),
          pad(["oom", "oom"], { lo: 48, hi: 62, v: 0.36, l: "dark" }),
          bass([["cb", 0]], { v: 0.46 }),
          lead(
            "A4/2 F4/2 | E4/2 F4/2 | G4/2 Ab4/2 | C5/4 | B4/2 Ab4/2 | Eb5/2 Cb5/2 | D5/2 C#5/2 | B4/4 | D5/2 Bb4/2 | A4/2 D4/2 | F4/4 | r/4",
            {},
            ["v1", 0, 0.42],
            ["hn", -12, 0.5],
            ["sol", 0, 0.54],
          ),
          pat("pls", "r . . . . . . .", { lo: 36, v: 0.4, l: "flow" }),
          hit("anv", "................|............o...", { v: 0.3, m: 60, l: "iron" }),
          hit("bd", "X.......|........", { v: 0.36, l: "pulse" }),
        ],
      },
      // Marsch, sehr weit weg
      M: {
        g: 6,
        ch: "Dm | Bb/D | F/C | C | Dm/F | Bb | Gm | A",
        dy: [0.75, 1],
        tr: [
          hit("sn2", "x...x.oox...x...|x...x.oox.x.oooo", { v: 0.32, l: "iron" }),
          mel([["cl", 0, 1], ["tbn", 0, 0.62]], T1, { o: -12, v: 0.5 }),
          pat("vcp", "r . 5 . r . 5 .", { lo: 38, v: 0.44 }),
          bass([["cb", 0]], { v: 0.4 }),
          pad(["va", "v2"], { lo: 57, hi: 70, v: 0.26 }),
          pat("pls", "r . r . r . r .", { lo: 34, v: 0.38, l: "pulse" }),
        ],
      },
      W2: {
        g: 5.5,
        ch: "Dm | % | Abm/D# | % | Dm | % | Bbm/Db | C7 | Fm | % | Bb | A7",
        dy: [0.95, 1.06, 0.9],
        tr: [
          pat("pls", "r> . . r- . . r- .", { lo: 36, v: 0.42, l: "flow" }),
          pat("pno", "r . . . . . 5 .|r . . . 1' . . .", { lo: 26, v: 0.46, len: 2 }),
          hit("clk", "x.....x.x..x....", { v: 0.34, l: "iron" }),
          mel(
            [["hns"], ["oom", 0, 0.7]],
            "r/4 | A3/2 D4/2 | Eb4/3 B3 | r/4 | r/4 | D4/2 A3/2 | Bb3/2 Db4/2 | E4/4 | C4/2 F4/2 | Ab4/3 F4 | F4/2 D4/2 | C#4/4",
            { v: 0.44 },
          ),
          bass([["cb", 0]], { v: 0.42, tie: 4 }),
          pad(["va", "v2"], { lo: 53, hi: 69, v: 0.28 }),
          pat("cbp", "r . . r . . r .", { lo: 26, v: 0.42, l: "pulse" }),
          hit("tk2", "....o...|......oo", { v: 0.36, l: "pulse" }),
        ],
      },
      // Nachtschicht
      N: {
        g: 7.5,
        ch: "Dm9 | % | Ebmaj7 | % | Dm9 | % | Gm9 | A7sus4",
        dy: [0.8, 0.95, 0.8],
        tr: [
          pat("pno", "r . . . . . . .|. . 5' . . 2'' . .", { lo: 26, v: 0.46, len: 3 }),
          bass([["cb", 0], ["vct", 12, 0.6]], { v: 0.38, tie: 4 }),
          lead(
            "r/4 | A4/2 E4 F4 | G4/3 D4 | r/4 | r/4 | D5/2 C5 A4 | Bb4/2 A4 F4 | E4/4",
            {},
            ["eh", 0, 0.46],
            ["sol", 0, 0.52],
            ["fl", 0, 0.46],
          ),
          hit("anv", "............o...|................|......o.........|................", { v: 0.32, l: "iron" }),
          ev(0, 0, "tam", 6, "", 0.24, { l: "bed" }),
          pad(["va", "v2"], { lo: 57, hi: 72, v: 0.24 }),
          pat("pls", "r . . . . . . .", { lo: 38, v: 0.4, l: "pulse" }),
        ],
      },
      // Bilanz: ein gerades, ernstes Lied
      T: {
        g: 3.5,
        ch: "Dm | Gm/D | C/E | F | Bb | Gm | A7sus4 | A7",
        dy: [0.92, 1.05],
        tr: [
          lead(
            "D4/1.5 E4/.5 F4 A4 | G4/2 Bb4 G4 | E4/1.5 F4/.5 G4 C5 | A4/3 A4 | Bb4/1.5 A4/.5 G4 F4 | G4/2 Bb4 D5 | D5/2 A4 G4 | A4/2 G4 E4",
            {},
            ["sol", 0, 0.58],
            ["eh", 0, 0.5],
            ["va", 0, 0.52],
          ),
          pat("pls", "r> . r- . r . r- .", { lo: 36, v: 0.4, l: "flow" }),
          pat("vcp", "r . 5 . 1' . 5 .", { lo: 38, v: 0.42 }),
          bass([["cb", 0]], { v: 0.42 }),
          pad(["va", "v2"], { lo: 53, hi: 69, v: 0.3 }),
          hit("tic", "....x.......x...", { v: 0.42, l: "iron" }),
          hit("tk2", "........|......oo", { v: 0.36, l: "pulse" }),
        ],
      },
      T2: {
        g: 3.5,
        ch: "Dm | Gm/Bb | C | F/A | Bb | Eb | A7sus4 A7 | Dm",
        dy: [1.05, 0.95],
        tr: [
          lead(
            "D5/1.5 E5/.5 F5 D5 | D5/2 Bb4 G4 | C5/1.5 D5/.5 E5 C5 | C5/2 A4 F4 | F4/1.5 G4/.5 A4 Bb4 | Bb4/2 G4 Eb4 | D4/2 C#4 E4 | D4/4",
            {},
            ["v1", 0, 0.46],
            ["cl", 0, 0.52],
            ["hn", -12, 0.52],
          ),
          mel(
            [["vc"], ["tbn", 0, 0.45]],
            "A3/3 G3 | G3/2 F3/2 | E3/3 G3 | F3/4 | D3/3 F3 | G3/3 Bb3 | A3/2 G3/2 | F3/4",
            { v: 0.42, l: "bed" },
          ),
          pat("pls", "r> . r- . r . r- .", { lo: 36, v: 0.4, l: "flow" }),
          bass([["cb", 0]], { v: 0.42 }),
          pad(["va", "v2"], { lo: 53, hi: 69, v: 0.3 }),
          pat("pno", "r . . . . . . .", { lo: 26, v: 0.42, len: 2 }),
          hit("tic", "....x.......x...", { v: 0.42, l: "iron" }),
          hit("tk2", "........|......oo", { v: 0.36, l: "pulse" }),
        ],
      },
      R: {
        g: 6.5,
        ch: "Bbmaj7 | Gm6 | Dm/F | Em7b5 | A7sus4 | A7b9 | Dm | %",
        dy: [0.92, 0.75],
        tr: [
          pad(["vc", "va", "v2"], { lo: 50, hi: 69, v: 0.34 }),
          bass([["cb", 0]], { v: 0.42 }),
          pat("pno", "r . . . . 5 . .", { lo: 26, v: 0.44, len: 2 }),
          mel(
            [["tbn"], ["hns", 0, 0.5]],
            "r/4 | r/2 D3 E3 | F3/2 A3/2 | G3/4 | D3/4 | Bb3/2 A3 G3 | F3/2 E3/2 | D3/4",
            { v: 0.4 },
          ),
          hit("clk", "x.........x.....", { v: 0.32, l: "iron" }),
          pat("pls", "r . . . r . . .", { lo: 34, v: 0.38, l: "pulse" }),
        ],
      },
    },
  };

  // ---------- Schlacht ----------
  // Schichten: heat holt Trommeln, Blech und Läufe dazu; role A (Angriff) verstärkt Blech und Schläge, M (Zug) die
  // laufenden Streicher. Bei kleiner Hitze bleiben Ostinato, Trommelgrund und Thema übrig.
  const fightLay = (m) => {
      const h = clamp(m.heat + (m.role == "A" ? 0.12 : 0));
      return {
        drum: 0.8 + 0.2 * h,
        toms: 0.25 + 0.75 * ramp(h, 0.1, 0.6),
        snare: ramp(h, 0.25, 0.7),
        brass: 0.45 + 0.55 * ramp(h, 0.2, 0.75),
        high: 0.35 + 0.65 * ramp(h, 0.15, 0.65),
        choir: ramp(h, 0.35, 0.8),
        flow: m.role == "A" ? 0.85 : 1,
      };
    },
    // Galopp der See: lang-kurz-kurz in Triolen
    GALLOP = "1> . 1 5 . 1 1> . 1 5 1 5",
    SPRAY = "8> 5- 8- 10> 8- 5- 8> 5- 8- 10 9- 8-",
    DRUM1 = "X..x..X..x.x|X..x..X.xx.x",
    DRUM2 = "..x..o..x.ox|..x..oo.x.xx",
    // Gemeinsamer Satz der tiefen Streicher und Trommeln
    ride = (v = 0.6, o = {}) => [
      pat("vcs", o.low || GALLOP, { lo: 38, v }),
      pat("cbs", "r> . . r . . r> . . r . .", { lo: 26, v: v * 0.95 }),
      hit("tk1", o.d1 || DRUM1, { v: v * 1.12, l: "drum" }),
      hit("tk2", o.d2 || DRUM2, { v: v * 1.15, l: "toms" }),
      hit("bd", "X.....x.....", { v: v * 1.05, l: "drum" }),
    ];
  PIECES.battle1 = {
    n: "Run the Flood",
    bpm: 126,
    key: "D min",
    six: 1,
    into: "strike",
    form: ["I", "A", "A2", "B", "B2", "C", "D", "E", "A3", "A4", "Z"],
    loop: 1,
    entry: [0, 5, 1, 7],
    lay: fightLay,
    S: {
      I: {
        g: 0.5,
        ch: "D5 | % | Bb/D | C/D",
        dy: [0.85, 1.05],
        tr: [
          ...ride(0.6),
          pat("v2s", SPRAY, { lo: 50, v: 0.5, l: "flow" }),
          mel([["hns"], ["tbn", -12, 0.8]], "r/4 | r/2 D4 A4 | D5/4 | r/2 C4 G4", { v: 0.72, l: "brass" }),
          swell("cyr", 3, 4, 0.6, { q: 0 }),
        ],
      },
      A: {
        g: -2,
        ch: "Dm | Bb | F | C | Dm/F | Bb | Gm | A",
        dy: [0.98, 1.05],
        tr: [
          ...ride(0.6),
          mel([["hns", -12, 1], ["vc", -12, 0.8]], T1, { v: 0.86, tri: 1 }),
          mel([["tbn", -12, 0.9], ["va", 0, 0.8]], C1, { v: 0.62, l: "brass" }),
          pat("v2s", SPRAY, { lo: 50, v: 0.5, l: "flow" }),
          pad(["v2", "v1"], { lo: 62, hi: 77, v: 0.4, l: "high" }),
          ev(0, 0, "cra", 3, "", 0.6, { l: "drum" }),
          hit("sn", "o..o.oo..o.o|o..o.oo..ooo", { v: 0.70, l: "snare" }),
        ],
      },
      A2: {
        g: -3,
        ch: "Dm | Bb | F/A | C | Bb | Gm | Asus4 A | Dm C7/E",
        dy: [1, 1.1],
        tr: [
          ...ride(0.62),
          mel([["v1"], ["v2", 0, 0.8], ["va", -12, 1]], T2, { v: 0.76, tri: 1 }),
          mel([["tpt", 0, 0.8], ["hns", -12, 1]], T2, { v: 0.72, tri: 1, l: "brass" }),
          mel([["tbn", -12, 1], ["vc", -12, 1]], C2, { v: 0.66, l: "low" }),
          pat("vas", "a b c d c b a b c d c b", { lo: 55, v: 0.5, l: "flow" }),
          hit("sn", "o..o.oo..o.o|o..o.oooxoxo", { v: 0.74, l: "snare" }),
          swell("cyr", 7, 3, 0.6, { q: 1 }),
        ],
      },
      // Hafenthema: der Himmel reißt auf
      B: {
        g: -2,
        ch: "F | C/E | Dm | Bb | Gm7 | F/A | Bb | C",
        key: "F maj",
        dy: [1, 1.08],
        tr: [
          ...ride(0.56, { low: "1> . 5 1' . 5 1> . 5 1' . 5" }),
          mel([["v1"], ["v2", -12, 1]], H1, { v: 0.8, tri: 1 }),
          mel([["hns", -12, 1]], K1, { v: 0.76, l: "brass" }),
          pat("vas", "a c d f d c a c d f d c", { lo: 53, v: 0.48, l: "flow" }),
          pat("hrp", "a c e f h f e c a c e c", { lo: 41, v: 0.5, l: "flow" }),
          bass([["tub", 0]], { v: 0.5, l: "brass" }),
          ev(0, 0, "cra", 3, "", 0.62, { l: "drum" }),
          pad(["chw", "chw"], { lo: 60, hi: 76, v: 0.58, l: "choir" }),
        ],
      },
      // Rückung nach As-Dur
      B2: {
        g: -2.5,
        ch: "F | C/E | Dm | Bb | Gm | Eb | Asus4 | A",
        key: "F maj",
        up: 3,
        dy: [1.05, 1.15],
        tr: [
          ...ride(0.6, { low: "1> . 5 1' . 5 1> . 5 1' . 5" }),
          mel([["v1"], ["v2", -12, 1]], H2, { v: 0.84, tri: 1 }),
          mel([["tpt", -12, 0.9], ["hns", -12, 1]], K2, { v: 0.78, l: "brass" }),
          pat("vas", "a c d f d c a c d f d c", { lo: 50, v: 0.5, l: "flow" }),
          bass([["tub", 0], ["tbn", 12, 0.7]], { v: 0.56, l: "brass" }),
          pad(["chm", "chw", "chw"], { lo: 55, hi: 77, v: 0.62, l: "choir" }),
          hit(
            "sn",
            "............|............|............|............|............|............|o..o..o..o.o|ooxooxooxxxx",
            { v: 0.80, l: "snare" },
          ),
          swell("cyr", 7, 4, 0.7, { q: 0 }),
          run("v1s", 7, 1, 3, "C5", "C6", 12, 0.6, { l: "flow" }),
        ],
      },
      // Der Pakt antwortet: Motiv im tiefen Blech, dazwischen reden die Trommeln
      C: {
        g: -0.5,
        ch: "{Fphr} F5 | F5 | F5 | F5 | {Abphr} Ab5 | Ab5 | Gm7b5 | C",
        dy: [0.95, 1.1],
        tr: [
          mel(
            [["tbn", 0, 1], ["tbn", 7, 0.9], ["tub", -12, 0.9], ["cb", -12, 0.8]],
            "F3/1.5 F3/.5 F3 Gb3 | Ab3/1.5 Gb3/.5 F3/2 | r/8 | Ab3/1.5 Ab3/.5 Ab3 A3 | B3/1.5 A3/.5 Ab3/2 | r/8",
            { v: 0.84, tri: 1 },
          ),
          mel(
            [["hns"], ["tpt", 12, 0.6]],
            "r/8 | r/2 F3 C4 | F4/3 r | r/8 | r/2 G3 Db4 | E4/2 G4/2",
            { v: 0.78, l: "brass" },
          ),
          hit("tk1", "X..X..X..x.x|X..x..X.x.xx|X.xx.xX.xx.x|X.xX.xXxxXxx", { v: 0.76 }),
          hit("tk2", "..o..o..o.oo|.xo.xo.xoxox|x.ox.ox.oxxx|xoxxoxxxxxxx", { v: 0.72, l: "toms" }),
          hit("tk3", "......o.o...|...o..o..o.o|o..o.oo..o.o|o.oo.ooooooo", { v: 0.6, l: "toms" }),
          hit("ka", "..x..x..x..x", { v: 0.5, l: "snare" }),
          hit("bd", "X...........", { v: 0.7 }),
          pat("vcs", "r> r- r- r r- r- r> r- r- r r- r-", { lo: 41, v: 0.5 }),
          pad(["v1t", "v2t"], { lo: 65, hi: 80, v: 0.42, l: "high" }),
        ],
      },
      // Zweiter Anlauf in g-Moll, Themenköpfe im Kanon
      D: {
        g: -1.5,
        ch: "{Gmin} Gm | Eb | Bb | F | Gm/Bb | Eb | Cm | D",
        dy: [0.98, 1.08],
        tr: [
          ...ride(0.6),
          mel(
            [["v1"], ["v2", -12, 1]],
            "G4 D5 G5/2 | Eb5 G5 Bb5/2 | F5/1.5 D5/.5 F5 Bb5 | A5 F5 C5/2 | G5 Bb5 D6/2 | C6 Bb5 G5 Eb5 | G5 C6 Bb5 G5 | F#5 A5 D6/2",
            { v: 0.76, tri: 1 },
          ),
          mel(
            [["hns"], ["tbn", 0, 0.7]],
            "r/2 G3 D4 | G4/2 Eb4 G4 | Bb4/2 Bb3 D4 | F4/2 A3 C4 | D4/2 G3 Bb3 | Eb4/2 G4 Bb4 | C4/2 Eb4 G4 | A4/2 F#4 D4",
            { v: 0.74, tri: 1, l: "brass" },
          ),
          pat("vas", "a b c d c b a b c d c b", { lo: 55, v: 0.5, l: "flow" }),
          bass([["tub", 0]], { v: 0.5, l: "brass" }),
          hit("sn", "o..o.oo..o.o|o..o.oo..ooo", { v: 0.72, l: "snare" }),
        ],
      },
      // Orgelpunkt a: alles staut sich
      E: {
        g: -1.5,
        ch: "A5 | % | Bb/A | % | Gm/A | Em7b5/A | Asus4 | A",
        dy: [0.8, 1.2],
        tr: [
          pat("vcs", "r> r- r- r r- r- r> r- r- r r- r-", { lo: 36, v: 0.56 }),
          pat("cbs", "r> . . r . . r> . . r . .", { lo: 28, v: 0.6 }),
          mel(
            [["hns", 0, 1], ["vc", 0, 0.8]],
            "A3 E4 A4/2 | r/4 | Bb3 F4 Bb4/2 | r/4 | D4 G4 Bb4/2 | E4 G4 Bb4/2 | D4 A4 D5/2 | C#4 A4 C#5/2",
            { v: 0.76, l: "brass" },
          ),
          mel(
            [["v1"], ["v2", -12, 1]],
            "r/4 | A4 E5 A5/2 | r/4 | Bb4 F5 Bb5/2 | D5/2 G5/2 | G5/2 Bb5/2 | A5/2 D6/2 | C#6/2 E6/2",
            { v: 0.72 },
          ),
          pat("vas", "a b c a b c a b c a b c", { lo: 57, v: 0.5, l: "flow" }),
          pad(["chm", "chw", "chw"], { lo: 57, hi: 77, v: 0.68, l: "choir" }),
          hit("tim", "X..x..X..x..|X..x..X.xx.x", { m: 45, v: 0.7 }),
          hit("tk1", "X...........|X.....x.....|X..x..X..x..|X.xX.xXxxXxx", { v: 0.72 }),
          hit("tk2", "............|......o..ooo", { v: 0.66, l: "toms" }),
          swell("tir", 6, 8, 0.8, { m: 45, q: 0 }),
          swell("cyr", 6, 8, 0.8, { q: 0 }),
          run("v1s", 7, 2, 2, "A4", "C#6", 8, 0.7, { l: "flow" }),
        ],
      },
      A3: {
        g: -4.5,
        ch: "Dm | Bb | F | C | Dm/F | Bb | Gm | A",
        dy: [1.08, 1.12],
        tr: [
          ...ride(0.68),
          mel([["v1"], ["v2"], ["hns", -12, 1.05], ["tpt", 0, 0.85]], T1, { v: 0.86, tri: 1 }),
          mel([["vc", -12, 1], ["tbn", -12, 0.95]], C1, { v: 0.76, l: "low" }),
          bass([["tub", 0]], { v: 0.6, l: "brass" }),
          pat("vas", "a c d e d c a c d e d c", { lo: 50, v: 0.54, l: "flow" }),
          pad(["chm", "chm", "chw", "chw"], { lo: 50, hi: 77, v: 0.74, l: "choir" }),
          ev([0, 4], 0, "cra", 3, "", 0.75, { l: "drum" }),
          hit("tim", "X.....x..x..", { root: 38, v: 0.66 }),
          hit("sn", "o..o.oo..o.o|o..o.oooxoxo", { v: 0.78, l: "snare" }),
        ],
      },
      A4: {
        g: -5.5,
        ch: "Dm | Bb | F/A | C | Bb | Gm | Asus4 A | Dm",
        dy: [1.12, 1.18],
        tr: [
          ...ride(0.7, { d1: "X..x..X..x.x|X..x..X.xxxx" }),
          mel([["v1"], ["v2"], ["va", -12, 1], ["hns", -12, 1.05], ["tpt", 0, 0.9]], T2, { v: 0.88, tri: 1 }),
          mel([["vc", -12, 1], ["tbn", -12, 0.95]], C2, { v: 0.8, l: "low" }),
          bass([["tub", 0]], { v: 0.64, l: "brass" }),
          pat("vas", "a c d e d c a c d e d c", { lo: 50, v: 0.56, l: "flow" }),
          pad(["chm", "chm", "chw", "chw"], { lo: 50, hi: 77, v: 0.78, l: "choir" }),
          ev([0, 4, 7], 0, "cra", 3, "", 0.78, { l: "drum" }),
          hit("tim", "X.....x..x..|X..x..X.xx.x", { root: 38, v: 0.7 }),
          hit("sn", "o..o.oo..o.o|o..o.oooxoxo", { v: 0.80, l: "snare" }),
        ],
      },
      // Atemholen, bevor es von vorn beginnt
      Z: {
        g: 3.5,
        ch: "Dm | % | Ebmaj7/D | % | Gm6/D | % | A7sus4 | A7",
        dy: [0.85, 0.7, 0.95],
        tr: [
          ...ride(0.54, { d1: "X.....x.....", d2: "............|......o..ooo" }),
          mel(
            [["hn"], ["cl", 0, 0.7]],
            "r/4 | D4/2 A3/2 | G4/4 | D4/2 Bb3/2 | E4/2 G4/2 | Bb4/2 G4/2 | A4/2 D4/2 | E4/2 C#4/2",
            { v: 0.62 },
          ),
          pat("v2s", SPRAY, { lo: 50, v: 0.42, l: "flow" }),
          pad(["v1t", "v2t"], { lo: 65, hi: 79, v: 0.36, l: "high" }),
          swell("cyr", 7, 4, 0.6, { q: 0 }),
        ],
      },
    },
  };

  // Der Pakt: eine Maschine. Gerade Sechzehntel, Amboss, Puls, Power-Akkorde; das Leitmotiv marschiert im tiefen Blech.
  const PISTON = "r> r- r r- r> r- r r- r> r- r r- r> r- 5 6",
    IRON = "....X.......X..x|....X..x....X.x.",
    KRUPP = "D3/1.5 D3/.5 D3 Eb3 | F3/1.5 Eb3/.5 D3/2 | D3/1.5 D3/.5 Ab3 G3 | F3 Eb3 D3/2",
    mill = (v = 0.6, o = {}) => [
      pat("pls", o.pls || PISTON, { lo: 33, v: v * 0.9, l: "flow" }),
      pat("cbs", "r> . . r . . r . r> . . r . . r .", { lo: 26, v: v * 0.95 }),
      hit("bd", o.bd || "X.....x.X.......|X.....x.X...x...", { v: v * 1.15 }),
      hit("sn2", o.sn || "....X.......X...|....X.......X.oo", { v: v * 1.05, l: "drum" }),
      hit("anv", IRON, { v: v * 0.95, l: "iron" }),
      hit("clk", "x.o.x.o.x.o.x.oo", { v: v * 0.66, l: "iron" }),
    ],
    fifths = [["tbn", 0, 1], ["tbn", 7, 0.92], ["tub", -12, 0.95]];
  PIECES.battle2 = {
    n: "Iron Ebb",
    bpm: 118,
    key: "D iron",
    into: "strike",
    form: ["I", "A", "A2", "B", "C", "D", "B2", "E", "B3", "Z"],
    loop: 1,
    entry: [0, 3, 1, 5],
    lay: (m) => ({ ...fightLay(m), iron: 0.7 + 0.3 * m.heat }),
    S: {
      I: {
        g: 3.5,
        ch: "D5 | % | % | %",
        dy: [0.8, 1.05],
        tr: [
          pat("pls", PISTON, { lo: 38, v: 0.54, l: "flow" }),
          hit("clk", "x.o.x.o.x.o.x.oo", { v: 0.44, l: "iron" }),
          hit("anv", "................|............X...|....X.......X...|....X..x....X.xx", { v: 0.6, l: "iron" }),
          hit("bd", "X...............|X.......X.......|X.....x.X.......|X.....x.X...x.xx", { v: 0.7 }),
          pat("cbs", ". . . . . . . .|. . . . . . . .|r> . . r . . r .|r> . . r . r r r", { lo: 26, v: 0.6 }),
          swell("tir", 3, 4, 0.6, { m: 38, q: 0 }),
        ],
      },
      // Riff im tiefen Blech
      A: {
        g: -1,
        ch: "D5 | % | % | % | {Firon} F5 | F5 | {Diron} D5 | D5",
        tr: [
          ...mill(0.62),
          mel(
            fifths,
            KRUPP + " | F3/1.5 F3/.5 F3 Gb3 | Ab3/1.5 Gb3/.5 F3/2 | D3/1.5 D3/.5 Ab3 G3 | F3 Eb3 D3/2",
            { v: 0.82 },
          ),
          pat("vcs", "r> r- r- r- r> r- r- r- r> r- r- r- r> r- r- r-", { lo: 38, v: 0.46 }),
          mel(
            "hns",
            "r/4 | r/2 D4 Eb4 | D4 r/3 | r/4 | r/4 | r/2 F4 Gb4 | D4 r/3 | r/2 A3 D4",
            { v: 0.66, l: "brass" },
          ),
          hit("tk2", "..o...o...o...oo", { v: 0.66, l: "toms" }),
        ],
      },
      A2: {
        g: -1.5,
        ch: "Dm | % | {Bbmin} Bbm/Db | % | {Fmin} Fm/C | % | {Dmin} A7b9/C# | A7",
        key: "D min",
        dy: [1, 1.12],
        tr: [
          ...mill(0.64),
          mel(
            fifths.slice(0, 1).concat([["tub", -12, 0.95]]),
            "D3/1.5 D3/.5 D3 E3 | F3/1.5 E3/.5 D3/2 | Db3/1.5 Db3/.5 F3 Gb3 | F3/1.5 Db3/.5 Bb2/2 | C3/1.5 C3/.5 F3 G3 | Ab3/1.5 G3/.5 F3/2 | C#3/1.5 E3/.5 G3 Bb3 | A3 G3 E3 C#3",
            { v: 0.84 },
          ),
          pat("v2s", "a c b c a c b c a c b c a c b c", { lo: 57, v: 0.48, l: "high" }),
          pat("vas", "a c b c a c b c a c b c a c b c", { lo: 50, v: 0.5, l: "flow" }),
          mel(
            [["hns"], ["tpt", 12, 0.6]],
            "D4/3 r | A3/2 D4/2 | F4/3 r | Db4/2 F4/2 | Ab4/3 r | F4/2 Ab4/2 | G4/2 Bb4/2 | C#5/2 A4/2",
            { v: 0.68, l: "brass" },
          ),
          hit("tk2", "..o...o...o...oo|..o...o...o.oooo", { v: 0.68, l: "toms" }),
          swell("cyr", 7, 4, 0.6, { q: 0 }),
        ],
      },
      // Das Leitmotiv gehört auch ihnen: im Gleichschritt, tief
      B: {
        g: -2.5,
        ch: "Dm | Bb | F | C | Dm | Bb | Gm | A",
        key: "D min",
        dy: [1.02, 1.1],
        tr: [
          ...mill(0.66),
          mel([["tbn", -12, 1], ["hns", -12, 1], ["vc", -12, 0.8]], T1, { v: 0.88 }),
          bass([["tub", 0]], { v: 0.62, l: "brass" }),
          pat("v2s", "c c a c c a c c a c c a c a b c", { lo: 57, v: 0.5, l: "high" }),
          pat("vas", "a a b a a b a a b a a b a b b a", { lo: 53, v: 0.5, l: "flow" }),
          pad(["chm", "chm"], { lo: 48, hi: 62, v: 0.64, l: "choir" }),
          ev(0, 0, "cra", 3, "", 0.62, { l: "drum" }),
        ],
      },
      // Hochofen: Choral der Männer über kleinen Terzen
      C: {
        ch: "{Dmin} Dm | % | {Fmin} Fm | % | {Abmin} Abm | % | {Bmin} Bm | {Dmin} A7",
        dy: [0.88, 1.12],
        tr: [
          pat("pls", "r> . r . r> . r . r> . r . r> . r .", { lo: 34, v: 0.54, l: "flow" }),
          hit("bd", "X...............|X.......x.......", { v: 0.74 }),
          hit("anv", "............X...", { v: 0.56, l: "iron" }),
          hit("tk1", "X.......x.x.....|X.......x.x.x.xx", { v: 0.66 }),
          mel(
            [["chm"], ["hns", 0, 0.8]],
            "A3/2 D4/2 | E4/2 F4/2 | C4/2 F4/2 | G4/2 F4/2 | Eb4/2 Ab4/2 | Gb4/2 Eb4/2 | D4/2 F#4/2 | G4/2 E4/2",
            { v: 0.74 },
          ),
          pad(["tbn", "tbn"], { lo: 48, hi: 62, v: 0.6, l: "brass" }),
          pad(["chw", "chw"], { lo: 62, hi: 78, v: 0.58, l: "choir" }),
          bass([["tub", 0], ["cb", 0, 1]], { v: 0.62 }),
          pad(["v1t", "v2t", "vat"], { lo: 57, hi: 80, v: 0.42, l: "high" }),
          swell("cyr", [1, 3, 5, 7], 2, 0.55, { q: 2 }),
        ],
      },
      // Leerlauf: nur das Getriebe, dann zieht es wieder an
      D: {
        g: 2.5,
        ch: "D5 | % | Eb/D | D5 | {Dmin} Dm | Ebmaj7/D | Gm6/D | A7b9/D",
        dy: [0.8, 1.15],
        tr: [
          pat("pls", PISTON, { lo: 38, v: 0.54, l: "flow" }),
          hit("clk", "x.oox.oox.oox.oo", { v: 0.46, l: "iron" }),
          hit("anv", "..x...x...x...xx|X.....x...X.x...", { v: 0.54, l: "iron" }),
          hit("tk1", "X...............|......x.X.......|X.....x...x.....|X...x...X.x.x.xx", { v: 0.7 }),
          hit("tk2", "....o.......oo..|..o...o.......oo", { v: 0.66, l: "toms" }),
          pat(
            "vcs",
            ". . . . . . . .|. . . . . . . .|r . r r . r r .|r . r r . r r .|r r r r r r r r|r r r r r r r r|r r r r r r r r|r> r r r r r r r",
            { lo: 38, v: 0.54 },
          ),
          mel(
            [["tbn"], ["cl", 0, 0.8]],
            "r/8 | r/2 Eb3/2 | D3/4 | F3/3 E3 | G3/2 Eb3/2 | Bb3/2 G3/2 | C#4/2 Bb3/2",
            { v: 0.6 },
          ),
          mel("v1t", "r/16 | D5/4 | D5/4 | E5/4 | G5/4", { v: 0.46, l: "high" }),
          swell("tir", 7, 4, 0.72, { m: 38, q: 0 }),
          swell("cyr", 7, 4, 0.66, { q: 0 }),
        ],
      },
      B2: {
        g: -3,
        ch: "{Fmin} Fm | Db | Ab | Eb | {Dmin} Bb | Gm | A7sus4 | A7",
        dy: [1.05, 1.12],
        tr: [
          ...mill(0.68),
          mel(
            [["tbn", 0, 1], ["hns", 0, 1]],
            "F3 C4 F4/2 | Db4 F4 Ab4/2 | Eb4/1.5 C4/.5 Eb4 Ab4 | G4 Eb4 Bb3/2 | D4 F4 Bb4/2 | A4 G4 D4 Bb3 | D4/2 E4/2 | C#4 E4 A4/2",
            { v: 0.88 },
          ),
          mel(
            [["tpt"], ["v1"], ["v2"]],
            "r/2 C5 F5 | Ab5/2 F5/2 | r/2 Eb5 C5 | G5/2 Eb5/2 | r/2 F5 D5 | G5/2 Bb5/2 | A5/2 G5/2 | E5/2 G5/2",
            { v: 0.66, l: "high" },
          ),
          pat("vas", "a a b a a b a a b a a b a b b a", { lo: 53, v: 0.52, l: "flow" }),
          bass([["tub", 0]], { v: 0.64, l: "brass" }),
          pad(["chm", "chm"], { lo: 48, hi: 62, v: 0.68, l: "choir" }),
          ev([0, 4], 0, "cra", 3, "", 0.66, { l: "drum" }),
        ],
      },
      // Überdruck: der Bass steigt in Halbtönen
      E: {
        g: -1,
        ch: "D5 | Eb/D# | E5 | F5 | Bbm/F | F#5 | Gm | A7",
        key: "D min",
        dy: [0.88, 1.2],
        tr: [
          pat("pls", "r> r r- r r> r r- r r> r r- r r> r r r", { lo: 34, v: 0.6, l: "flow" }),
          pat("vcs", "r> r- r- r r- r- r r- r> r- r- r r- r- r r-", { lo: 38, v: 0.56 }),
          mel(
            [["hns", 0, 1], ["tbn", -12, 0.9]],
            "D4/1.5 D4/.5 A4/2 | Eb4/1.5 Eb4/.5 Bb4/2 | E4/1.5 E4/.5 B4/2 | F4/1.5 F4/.5 C5/2 | F4/1.5 F4/.5 Db5/2 | F#4/1.5 F#4/.5 C#5/2 | G4/1.5 Bb4/.5 D5/2 | C#4 E4 G4 A4",
            { v: 0.8, l: "brass" },
          ),
          pad(["chm", "chw"], { lo: 55, hi: 74, v: 0.68, l: "choir" }),
          bass([["tub", 0], ["cb", 0, 1]], { v: 0.62 }),
          mel("v1t", "A5/4 | Bb5/4 | B5/4 | C6/4 | Db6/4 | C#6/4 | D6/4 | E6/4", { v: 0.52, l: "high" }),
          hit("anv", "X...X...X...X...|X...X...X...X.xx", { v: 0.58, l: "iron" }),
          hit("bd", "X.......X.......|X.......X...x...", { v: 0.78 }),
          hit("tk1", "x.x.x.x.x.x.x.xx", { v: 0.6 }),
          hit(
            "tk2",
            "........|......xx|....x.xx|x.xxx.xx|........|......xx|....x.xx|xxxxxxxx",
            { v: 0.70, l: "toms" },
          ),
          swell("tir", 6, 8, 0.8, { m: 43, q: 0 }),
          swell("cyr", 6, 8, 0.8, { q: 0 }),
        ],
      },
      B3: {
        g: -4,
        ch: "Dm | Bb | F/A | C | Bb | Gm | Asus4 A | Dm",
        key: "D min",
        dy: [1.12, 1.18],
        tr: [
          ...mill(0.7),
          mel([["tbn", -12, 1], ["hns", -12, 1.05], ["tpt", 0, 0.9]], T2, { v: 0.92 }),
          mel([["v1"], ["v2"]], T2, { v: 0.74, l: "high" }),
          bass([["tub", 0]], { v: 0.7, l: "brass" }),
          pat("vas", "a a b a a b a a b a a b a b b a", { lo: 53, v: 0.54, l: "flow" }),
          pad(["chm", "chm", "chw", "chw"], { lo: 48, hi: 74, v: 0.74, l: "choir" }),
          ev([0, 4, 7], 0, "cra", 3, "", 0.72, { l: "drum" }),
          hit("tk1", "X.....x.X...x...", { v: 0.74 }),
          hit("tk2", "..o...o...o...oo|..o...o...o.oooo", { v: 0.72, l: "toms" }),
        ],
      },
      Z: {
        g: 2.5,
        ch: "D5 | % | Ebmaj7/D | D5",
        dy: [0.95, 0.85],
        tr: [
          pat("pls", PISTON, { lo: 38, v: 0.54, l: "flow" }),
          hit("clk", "x.o.x.o.x.o.x.oo", { v: 0.46, l: "iron" }),
          hit("anv", "............X...", { v: 0.56, l: "iron" }),
          hit("bd", "X.......X.......", { v: 0.7 }),
          mel(fifths, "D3/3 r | r/4 | Eb3/3 r | D3/3 r", { v: 0.66 }),
        ],
      },
    },
  };

  // ---------- Lagen ----------
  // Nacht auf See: Solo-Cello, Klarinette und Englischhorn lösen sich ab, dazwischen schwarzes Wasser. e-Moll, vier Viertel.
  PIECES.night = {
    n: "Black Water",
    bpm: 58,
    key: "E min",
    form: ["A", "B", "C", "A2", "D", "E"],
    resume: 1,
    lay: (m) => ({ pulse: m.role == "A" ? 0.6 + 0.4 * m.heat : 0.5 * m.heat, glint: 1 }),
    S: {
      A: {
        g: 3,
        ch: "Em9 | % | Cmaj7/E | % | Am9/E | % | B7sus4 | B7",
        dy: [0.85, 1],
        tr: [
          bass([["cb", 0], ["vct", 12, 0.6]], { v: 0.42, tie: 4 }),
          pad(["va", "v2"], { lo: 55, hi: 71, v: 0.28 }),
          mel(
            "sol",
            "r/4 | E3 B3 E4/2 | D4/1.5 B3/.5 G3/2 | r/4 | C4 E4 G4/2 | F#4/1.5 E4/.5 B3/2 | A3/2 E4/2 | D#4/3 r",
            { v: 0.62 },
          ),
          pat(
            "cel",
            ". . . . . 5 . .|. . . 2' . . . .|. . . . . . . 1'|. . . . . . . .",
            { lo: 76, v: 0.36, l: "glint" },
          ),
          pat("hrp", "r . 5 . 2' . . .|. . . . . . . .", { lo: 40, v: 0.38 }),
        ],
      },
      B: {
        g: 2.5,
        ch: "Em | Em/D | Cmaj7 | Am7 | F#m7b5 | B7 | Em | D/F#",
        tr: [
          bass([["cb", 0, 0.9], ["vc", 12]], { v: 0.4 }),
          pad(["va", "va", "v2"], { lo: 52, hi: 69, v: 0.3 }),
          mel(
            "cl",
            "G4/1.5 F#4/.5 E4 B4 | A4/3 G4 | E4/1.5 G4/.5 B4 D5 | C5/3 r | C5/1.5 B4/.5 A4 E4 | F#4/2 D#4/2 | E4/4 | r/4",
            { v: 0.54 },
          ),
          mel("sol", "r/16 | r/4 | r/2 B3 A3 | G3/2 B3/2 | A3/2 F#3/2", { v: 0.52 }),
          pat("hrp", "r . 5 . 1' . 3' .|r . 5 . 2' . . .", { lo: 40, v: 0.36 }),
          pat("cbp", "r . . . r . . .", { lo: 28, v: 0.4, l: "pulse" }),
        ],
      },
      // Mond bricht durch: C lydisch, dann As-Dur wie ein Schatten
      C: {
        g: 2,
        ch: "{Clyd} Cmaj7 | D/C | Cmaj7 | D/C | {Abmaj} Abmaj7 | Bb/Ab | {Emin} Am6 | B7sus4 B7",
        dy: [0.95, 1.12, 0.95],
        tr: [
          bass([["cb", 0], ["vc", 12]], { v: 0.44, tie: 2 }),
          pad(["va", "v2", "v2", "v1"], { lo: 55, hi: 79, v: 0.36 }),
          mel(
            [["hn"], ["cl", 12, 0.5]],
            "r/2 G3 B3 | F#4/3 E4 | D4/2 B3/2 | A3/4 | r/2 C4 Eb4 | F4/3 D4 | E4/2 C4/2 | B3/2 D#4/2",
            { v: 0.5 },
          ),
          pat("hrp", "r 5 2' 3' 5' 3' 2' 5", { lo: 43, v: 0.36 }),
          pat(
            "cel",
            ". . . . . . 5 .|. . 3' . . . . .|. . . . 2' . . .|. . . . . . . .",
            { lo: 76, v: 0.36, l: "glint" },
          ),
          mel(
            "oow",
            "E5/4 | D5/4 | E5/4 | F#5/4 | Eb5/4 | D5/4 | E5/4 | E5/2 D#5/2",
            { v: 0.4, l: "bed", sw: [0.7, 1, 0.7] },
          ),
        ],
      },
      A2: {
        g: 5,
        ch: "Em9 | % | Cmaj7/E | % | Am9/E | % | Fmaj7/E | B7",
        dy: [0.9, 1],
        tr: [
          bass([["cb", 0], ["vct", 12, 0.6]], { v: 0.42, tie: 4 }),
          pad(["va", "v2"], { lo: 55, hi: 71, v: 0.28 }),
          mel(
            "eh",
            "r/4 | E4 B4 E5/2 | D5/1.5 B4/.5 G4/2 | r/4 | C5 E5 G5/2 | F#5/1.5 E5/.5 B4/2 | A4/2 E5/2 | D#5/3 r",
            { v: 0.5 },
          ),
          mel("vc", "r/8 | r/4 | E3/2 G3/2 | A3/4 | r/4 | C4/2 A3/2 | F#3/3 r", { v: 0.42, l: "bed" }),
          pat("pno", "r . . . . . . .|. . . . . . . .", { lo: 28, v: 0.42, len: 3 }),
          pat("hrp", ". . 5 . 2' . 1' .|. . . . . . . .", { lo: 40, v: 0.36 }),
          pat("cbp", "r . . . r . . .", { lo: 28, v: 0.4, l: "pulse" }),
        ],
      },
      // Etwas bewegt sich da draußen
      D: {
        g: 4.5,
        ch: "Em | Bbmaj7/E | Em | Bbmaj7/E | Am | Eb/A | F#m7b5 | B7b9",
        dy: [0.85, 1.12],
        tr: [
          bass([["cb", 0], ["vct", 12, 0.8]], { v: 0.46, tie: 2 }),
          mel(
            [["cl", -12, 1], ["oom", -12, 0.8]],
            "E4/2 G4/2 | F4/3 D4 | E4/2 B4/2 | Bb4/3 A4 | C5/2 A4/2 | Bb4/2 G4/2 | A4/2 E4/2 | C5/2 A4/2".replace(
              "C5/2 A4/2 | Bb4",
              "A4/2 C5/2 | Bb4",
            ),
            { v: 0.5 },
          ),
          pad(["v1t", "v2t"], { lo: 64, hi: 82, v: 0.34, sw: [0.3, 1, 0.3] }),
          pat("cbp", "r . . r . . . .", { lo: 28, v: 0.46 }),
          hit("tim", "x.......|......o.", { root: 36, v: 0.42 }),
          ev(0, 0, "tam", 6, "", 0.26, { l: "bed" }),
          pat("pno", "r . . . . . . .", { lo: 28, v: 0.42, len: 2 }),
        ],
      },
      // Bis zum Morgen: das Leitmotiv in e-Moll, von fern
      E: {
        g: 2.5,
        ch: "Em | C | G/B | D/A | Em/G | C | Am | B7sus4 B7 | Em | %",
        dy: [0.9, 1.05, 0.75],
        tr: [
          mel(
            [["hn"]],
            "E3 B3 E4/2 | C4 E4 G4/2 | D4/1.5 B3/.5 D4 G4 | F#4 D4 A3/2 | E4 G4 B4/2 | A4 G4 E4 C4 | E4 A4 G4 E4 | F#4/2 D#4/2 | E4/4 | r/4",
            { v: 0.54 },
          ),
          mel(
            "sol",
            "r/2 G3 F#3 | E3/2 G3/2 | B3/2 G3/2 | A3/2 F#3/2 | G3/2 B3/2 | C4/2 G3/2 | A3/2 C4/2 | B3/2 A3/2 | G3/4 | E3/4",
            { v: 0.48, l: "bed" },
          ),
          bass([["cb", 0, 0.9], ["vc", 12, 0.8]], { v: 0.42 }),
          pad(["va", "v2", "v1"], { lo: 55, hi: 76, v: 0.32 }),
          pat("hrp", "r . 5 . 1' . 3' .", { lo: 40, v: 0.38 }),
          pat("cel", ". . . . . . 5 .|. . . . . . . .", { lo: 76, v: 0.34, l: "glint" }),
        ],
      },
    },
  };

  // Sturm: Wellen aus laufenden Streichern, Blechrufe gegen den Wind, Harmonien rücken in Terzen. c-Moll, 12/8.
  const WAVES = "1 2 3 5 1' 2' 3' 2' 1' 5 3 2",
    GUST = "x.....o.....|....o.......";
  PIECES.storm = {
    n: "Force Ten",
    bpm: 104,
    key: "C min",
    six: 1,
    into: "strike",
    form: ["I", "A", "A2", "B", "C", "A3", "Z"],
    loop: 1,
    entry: [0, 3],
    lay: fightLay,
    S: {
      I: {
        g: 5.5,
        ch: "Cm | % | Abmaj7/C | %",
        dy: [0.7, 1],
        tr: [
          pat("vas", WAVES, { lo: 48, v: 0.5 }),
          pat("v2s", WAVES, { lo: 60, v: 0.44, l: "high" }),
          bass([["cb", 0], ["vct", 12]], { v: 0.5, tie: 4 }),
          swell("cyr", 1, 4, 0.6, { q: 0 }),
          swell("cyr", 3, 4, 0.7, { q: 0 }),
          swell("tir", 3, 4, 0.6, { m: 48, q: 0 }),
          mel("hns", "r/4 | r/2 C4 G4 | Eb4/4 | r/4", { v: 0.6, l: "brass" }),
        ],
      },
      A: {
        g: -0.5,
        ch: "Cm | Ab | Eb | Bb | Cm/Eb | Ab | Fm | G",
        dy: [0.92, 1.08],
        tr: [
          pat("vas", WAVES, { lo: 48, v: 0.54 }),
          pat("v2s", WAVES, { lo: 60, v: 0.48, l: "high" }),
          bass([["cb", 0], ["vct", 12]], { v: 0.54 }),
          mel(
            [["hns", -12, 1.05], ["tbn", -12, 0.85]],
            "C4 G4 C5/2 | Ab4 C5 Eb5/2 | Bb4/1.5 G4/.5 Bb4 Eb5 | D5 Bb4 F4/2 | C5 Eb5 G5/2 | F5 Eb5 C5 Ab4 | C5 F5 Eb5 C5 | B4 D5 G5/2",
            { v: 0.8, tri: 1 },
          ),
          hit("tim", GUST, { root: 36, v: 0.64 }),
          hit("tk1", "X.....x.....", { v: 0.56, l: "toms" }),
          swell("cyr", [1, 3, 5, 7], 3, 0.62, { q: 1 }),
          run("v1s", [1, 5], 2, 2, "C5", "G6", 12, 0.5, { l: "high" }),
          run("v1s", [3, 7], 2, 2, "D6", "G4", 12, 0.5, { l: "high" }),
        ],
      },
      A2: {
        g: -0.5,
        ch: "Cm | Em/B | Cm | Em/B | Abm | Cm/G | Fm6 | G7sus4 G7",
        dy: [1, 1.12],
        tr: [
          pat("vas", "a b c d c b a b c d c b", { lo: 48, v: 0.54 }),
          pat("v2s", "a b c d c b a b c d c b", { lo: 60, v: 0.5, l: "high" }),
          bass([["cb", 0], ["vct", 12], ["tub", 0, 0.8]], { v: 0.58 }),
          mel(
            [["v1"], ["va", -12, 1]],
            "Eb5/2 G5/2 | G5/2 B5/2 | C6/2 G5/2 | E5/2 B4/2 | Cb5/2 Eb5/2 | G5/2 Eb5/2 | D5/2 Ab5/2 | G5/2 F5 D5",
            { v: 0.7 },
          ),
          mel(
            [["hns"], ["tpt", 12, 0.6]],
            "r/2 C4 G4 | E4/3 r | r/2 C4 Eb4 | E4/3 r | r/2 Ab3 Eb4 | G4/2 Eb4/2 | F4/2 D4/2 | C4/2 B3/2",
            { v: 0.72, l: "brass" },
          ),
          hit("tim", "x.....o.....|x...o.o...oo", { root: 36, v: 0.66 }),
          hit("bd", "X.....x.....", { v: 0.6, l: "toms" }),
          swell("cyr", [1, 3, 7], 4, 0.66, { q: 0 }),
          swell("tir", 7, 4, 0.7, { m: 43, q: 0 }),
        ],
      },
      // Auge des Sturms: einen Atemzug lang steht das Hafenthema in As
      B: {
        g: 0.5,
        ch: "{Abmaj} Ab | Eb/G | Fm | Db | Bbm7 | Ab/C | Db | {Cmin} G7sus4 G7",
        dy: [0.8, 0.95, 1.1],
        tr: [
          mel(
            [["v1"], ["fl", 0, 0.6]],
            "Eb5 Ab5/2 Bb5 | G5/3 Eb5 | F5 C6/2 Bb5 | Ab5/3 F5 | Db6/2 C6 Bb5 | C6/2 Ab5 Eb5 | F5 Ab5 Bb5 Db6 | C6/2 B5 D6",
            { v: 0.62, tri: 1 },
          ),
          mel(
            [["vc"], ["hn", 0, 0.8]],
            "C4/3 Db4 | Bb3 G3 Bb3 Eb4 | C4/3 Eb4 | F4 Db4 Ab3 Db4 | Bb3 Db4 F4/2 | Eb4/2 C4 Ab3 | Ab3/2 Db4 F4 | F4/2 G4 F4",
            { v: 0.56, l: "low" },
          ),
          pad(["va", "va", "oow", "oow"], { lo: 53, hi: 75, v: 0.42 }),
          pat("hrp", "a c e f h f e c a c e c", { lo: 41, v: 0.46 }),
          bass([["cb", 0]], { v: 0.5 }),
          swell("cyr", 7, 4, 0.7, { q: 0 }),
          swell("tir", 7, 4, 0.7, { m: 43, q: 0 }),
        ],
      },
      // Brecher: Terzrückungen, jede Welle höher
      C: {
        g: -1.5,
        ch: "{Cmin} Cm | Abm/Cb | {Emin} Em/B | {Gmin} Gm/Bb | {Dbmin} Dbm/Ab | {Fmin} Fm/Ab | {Cmin} G7sus4 | G7",
        dy: [0.95, 1.2],
        tr: [
          pat("vas", "a b c d c b a b c d c b", { lo: 48, v: 0.56 }),
          pat("v2s", "a b c d c b a b c d c b", { lo: 60, v: 0.5, l: "high" }),
          mel(
            [["tpt"], ["hns", -12, 1.1]],
            "C5 G5 C5/2 | Cb5 Ab5 Eb5/2 | B4 G5 E5/2 | Bb4 G5 D5/2 | E5 Ab5 Db5/2 | F5 Ab5 C5/2 | D5/2 F5/2 | D5/2 G5/2",
            { v: 0.78, l: "mel" },
          ),
          bass([["cb", 0], ["tub", 0, 0.8], ["tbn", 12, 0.8]], { v: 0.62 }),
          pad(["chm", "chw", "chw"], { lo: 55, hi: 78, v: 0.6, l: "choir" }),
          hit("tim", "X.....x.....|X..x..x.x.xx", { root: 36, v: 0.72 }),
          hit("tk1", "X..x..x..x..", { v: 0.6, l: "toms" }),
          hit("tk2", "..o..o..o.oo", { v: 0.56, l: "toms" }),
          swell("cyr", [0, 1, 2, 3, 4, 5], 4, 0.6, { q: 0 }),
          swell("cyr", 6, 8, 0.8, { q: 0 }),
          swell("tir", 6, 8, 0.8, { m: 43, q: 0 }),
          run("v1s", [0, 2, 4], 1, 3, "C5", "Ab6", 18, 0.56, { l: "high" }),
          run("v1s", [1, 3, 5], 1, 3, "Ab6", "C5", 18, 0.56, { l: "high" }),
        ],
      },
      A3: {
        g: -3,
        ch: "Cm | Ab | Eb/G | Bb | Ab | Fm | Gsus4 G | Cm",
        dy: [1.12, 1.18, 1],
        tr: [
          pat("vas", WAVES, { lo: 48, v: 0.56 }),
          pat("v2s", WAVES, { lo: 60, v: 0.5, l: "high" }),
          mel(
            [["v1"], ["tpt", -12, 0.9], ["hns", -12, 1.1], ["va", -12, 0.9]],
            "C5 G5 C6/2 | Ab5 C6 Eb6/2 | G5/1.5 F5/.5 Eb5 Bb4 | D5 F5 D5 Bb4 | C5 Eb5 Ab5/2 | G5 F5 C5 Ab4 | C5/2 B4 D5 | C5/4",
            { v: 0.84, tri: 1 },
          ),
          bass([["cb", 0], ["tub", 0, 0.8], ["tbn", 12, 0.7]], { v: 0.62 }),
          pad(["chm", "chm", "chw", "chw"], { lo: 50, hi: 75, v: 0.62, l: "choir" }),
          hit("tim", "X.....x.....|X..x..x.x.xx", { root: 36, v: 0.72 }),
          hit("bd", "X.....x.....", { v: 0.66, l: "toms" }),
          ev([0, 4], 0, "cra", 4, "", 0.72),
          swell("cyr", 3, 4, 0.66, { q: 0 }),
          run("v1s", 7, 1, 3, "G6", "C5", 18, 0.5, { l: "high" }),
        ],
      },
      Z: {
        g: 4.5,
        ch: "Cm | Abmaj7/C | Fm6/C | G7b9",
        dy: [0.95, 0.75, 0.95],
        tr: [
          pat("vas", WAVES, { lo: 48, v: 0.5 }),
          bass([["cb", 0], ["vct", 12]], { v: 0.52, tie: 3 }),
          pad(["v1t", "v2t"], { lo: 63, hi: 80, v: 0.4, l: "high" }),
          mel("eh", "r/4 | G4 C5 Eb5/2 | D5/2 C5 Ab4 | B4/4", { v: 0.52 }),
          hit("tim", GUST, { root: 36, v: 0.56 }),
          swell("cyr", 3, 4, 0.66, { q: 0 }),
        ],
      },
    },
  };

  // Leviathan: das Leitmotiv mit Tritonus statt Quinte (d–as–d'), Achttonleiter, ein Herzschlag je Takt.
  const DEEP = "D2' Eb2' D2' F2' D2' Eb2' D2' Ab2'";
  PIECES.levi = {
    n: "The Old One",
    bpm: 48,
    key: "D oct",
    into: "dark",
    form: ["A", "B", "C", "D"],
    wet: 1.25,
    lay: (m) => ({ heat: 0.4 + 0.6 * m.heat }),
    S: {
      A: {
        g: -0.5,
        ch: "Dm | % | Abm/D | % | Dm | Fm/D | Bm/D | Abm/D",
        dy: [0.8, 1.05],
        tr: [
          ev([0, 4], 0, "tam", 10, "", 0.5, { l: "bed" }),
          bass([["cb", 0], ["vct", 12, 0.8]], { v: 0.56, tie: 4 }),
          pad(["oom", "oom", "va"], { lo: 41, hi: 57, v: 0.44, sw: [0.4, 1, 0.4] }),
          mel(
            [["tub"], ["tbn", 12, 0.7]],
            "r/4 | D2/2 Ab2/2 | D3/3 C3 | B2/4 | r/4 | F2/2 B2/2 | F3/3 Eb3 | D3/4",
            { v: 0.62 },
          ),
          ev(1, 2, "wal", 6, "D2", 0.8, { l: "mel" }),
          ev(5, 1, "wal", 6, "F2", 0.8, { l: "mel" }),
          hit("boo", "X.o.....", { v: 0.52, l: "drum" }),
          pad(["v1t", "v2t"], { lo: 68, hi: 86, v: 0.24, sw: [0.2, 1, 0.2] }),
          pat("cel", ". . . . . 1 . .|. . . . . . . .|. . 5 . . . . .|. . . . . . . .", { lo: 80, v: 0.3 }),
        ],
      },
      // Auftauchen: Moll-Akkorde im Kleinterzkreis, der Chor öffnet sich
      B: {
        g: -1.5,
        ch: "Dm | Fm | Abm | Bm | D | F | Ab | B",
        dy: [0.75, 1.25],
        tr: [
          pad(["chm", "chm", "chw", "chw"], { lo: 45, hi: 76, v: 0.62, sw: [0.5, 1, 0.8] }),
          pad(["tbn", "tbn", "hns"], { lo: 41, hi: 65, v: 0.6, sw: [0.4, 1, 0.8] }),
          bass([["cb", 0], ["tub", 0, 0.9], ["vct", 12, 0.9]], { v: 0.6 }),
          mel(
            [["v1"], ["va", -12, 1]],
            "D4/2 Ab4/2 | C5/3 B4 | Ab4/2 Eb5/2 | F#5/3 F5 | D5/2 Ab5/2 | C6/3 B5 | Ab5/2 Eb6/2 | F#5/2 B5/2",
            { v: 0.6 },
          ),
          mel(
            "hns",
            "r/4 | F3/2 C4/2 | r/4 | B3/2 F#4/2 | D4/2 A4/2 | F4/2 C5/2 | Ab4/2 D5/2 | B4/2 D#5/2",
            { v: 0.7 },
          ),
          hit("boo", "X.o.....", { v: 0.6, l: "drum" }),
          hit("tk1", "X.......|X.....o.|X.....o.|X...o.oo", { v: 0.64, l: "drum" }),
          swell("cyr", [3, 5], 4, 0.6, { q: 0 }),
          swell("cyr", 7, 4, 0.8, { q: 0 }),
          swell("tir", 6, 8, 0.8, { m: 47, q: 0 }),
          hit("tim", "X.......", { root: 38, v: 0.62 }),
        ],
      },
      // Blick: plötzlich still, ein Auge
      C: {
        g: -0.5,
        ch: "Dmmaj7 | % | Ebmaj7/D | % | {Doct} Ddim7 | % | Abm/D | Bdim7/D",
        key: "D hm",
        dy: [0.9, 0.8, 1],
        tr: [
          ev(0, 0, "tam", 12, "", 0.62, { l: "bed" }),
          ev(0, 0, "bd", 4, "", 0.8, { l: "drum" }),
          bass([["cb", 0]], { v: 0.5, tie: 4 }),
          pad(["v1t", "v2t", "vat"], { lo: 62, hi: 86, v: 0.32, sw: [0.3, 1, 0.3] }),
          pad(["oom", "oow", "oow"], { lo: 55, hi: 76, v: 0.36, sw: [0.3, 1, 0.3] }),
          mel(
            "sol",
            "r/2 D3 A3 | C#4/3 D4 | r/2 G3 Bb3 | D4/4 | r/2 F3 Ab3 | B3/3 C4 | Ab3/2 Eb4/2 | D4/4",
            { v: 0.6 },
          ),
          ev(2, 1, "wal", 6, "D2", 0.7, { l: "mel" }),
          ev(6, 1, "wal", 6, "Ab1", 0.8, { l: "mel" }),
          pat("cel", ". . 5 . . . . .|. . . . 7 . . .|. . . 3' . . . .|. . . . . . . .", { lo: 74, v: 0.36 }),
          hit("boo", "X.o.....|........", { v: 0.52, l: "drum" }),
        ],
      },
      // Woge: das Tier bewegt sich
      D: {
        g: -2,
        ch: "Dm | Dm | Fm/D | Fm/D | Abm/D | Bm/D | Dm | Ab/D",
        dy: [0.92, 1.2],
        tr: [
          mel([["cbs"], ["vcs", 12, 1]], Array(8).fill(DEEP).join(" | "), { u: 2, v: 0.66 }),
          mel(
            [["tbn", 0, 1], ["tub", -12, 1], ["hns", 12, 0.9]],
            "D3/2 Ab3/2 | D3/3 Eb3 | F3/2 B3/2 | C4/3 B3 | Ab3/2 D4/2 | B3/2 F3/2 | D3/2 Ab3/2 | C4/2 Ab3/2".replace(
              "D4/2 | B3/2",
              "B3/2 | F#3/2",
            ),
            { v: 0.8 },
          ),
          pad(["chm", "chm", "chw", "chw"], { lo: 45, hi: 76, v: 0.64, sw: [1, 0.85, 0.7], re: 1 }),
          pad(["v1t", "v2t"], { lo: 68, hi: 88, v: 0.46 }),
          hit("tk1", "X...x...X..xx...|X...x...X.x.x.xx", { v: 0.72, l: "drum" }),
          hit("tk2", "..o...o...o.o.oo", { v: 0.6, l: "heat" }),
          hit("bd", "X.......X.......", { v: 0.7, l: "drum" }),
          hit("boo", "X.o.....", { v: 0.6, l: "drum" }),
          ev([0, 4], 0, "cra", 5, "", 0.66, { l: "drum" }),
          ev(0, 0, "tam", 8, "", 0.56, { l: "bed" }),
          ev(4, 0, "wal", 6, "D2", 0.95, { l: "mel" }),
          swell("cyr", [3, 7], 4, 0.7, { q: 0 }),
        ],
      },
    },
  };

  // Hauptquartier in Gefahr: Alarm in kleinen Sekunden, das Thema gegen den Widerstand
  const ALARM = "Bb5' A5' A5' Bb5' A5' A5' Bb5' A5'",
    RUSH = "1> 1- 1 1- 1> 1- 5 1-";
  PIECES.siege = {
    n: "Hold the Line",
    bpm: 144,
    key: "D min",
    into: "strike",
    form: ["A", "A2", "B", "C", "D", "B2"],
    loop: 1,
    S: {
      A: {
        g: -0.5,
        ch: "Dm | % | Bb/D | % | Gm/D | % | A7b9/D | %",
        dy: [0.9, 1],
        tr: [
          pat("vcs", RUSH, { lo: 38, v: 0.62 }),
          pat("cbs", "r> . r . r> . r .", { lo: 26, v: 0.62 }),
          mel([["v1s"], ["v2s", -12, 1]], ALARM + " | " + ALARM, { u: 2, v: 0.56 }),
          mel([["v1s"], ["v2s", -12, 1]], ALARM + " | " + ALARM, { u: 2, at: 2, v: 0.58 }),
          mel([["v1s"], ["v2s", -12, 1]], ALARM + " | " + ALARM, { u: 2, at: 6, v: 0.62 }),
          mel(
            [["v1s"], ["v2s", -12, 1]],
            "D6' Bb5' Bb5' D6' Bb5' Bb5' D6' Bb5' | D6' Bb5' Bb5' D6' Bb5' Bb5' D6' Bb5'",
            { u: 2, at: 4, v: 0.6 },
          ),
          mel(
            [["hns"], ["tbn", -12, 0.8]],
            "D4/4 | A3/4 | F4/4 | D4/4 | G4/4 | Bb4/4 | A4/4 | G4/2 E4/2",
            { v: 0.66 },
          ),
          hit("tim", "X.....x.X...x...", { root: 38, v: 0.66 }),
          hit("sn", "o.oox.oo|o.oox.ox", { v: 0.6 }),
          hit("tk1", "X.......x.x.....", { v: 0.66 }),
        ],
      },
      A2: {
        g: -1,
        ch: "Dm | % | Eb/D | % | Gm/Bb | % | A7sus4 | A7",
        dy: [0.96, 1.08],
        tr: [
          pat("vcs", RUSH, { lo: 38, v: 0.62 }),
          pat("cbs", "r> . r . r> . r .", { lo: 26, v: 0.62 }),
          pat("vas", "a c b c a c b c a c b c a c b c", { lo: 55, v: 0.52 }),
          mel(
            [["tpt"], ["hns", -12, 1.1]],
            "r/2 D5 A4 | D5/3 r | r/2 Eb5 Bb4 | Eb5/3 r | r/2 G5 D5 | G5/2 F5 D5 | E5/2 D5 E5 | C#5/4",
            { v: 0.72 },
          ),
          pad(["v1t", "v2t"], { lo: 65, hi: 82, v: 0.46 }),
          bass([["tub", 0], ["tbn", 12, 0.7]], { v: 0.56 }),
          hit("tim", "X.....x.X...x...", { root: 38, v: 0.68 }),
          hit("sn", "o.oox.oo|o.oox.oo|o.oox.oo|oxoxxxxx", { v: 0.62 }),
          hit("tk1", "X.......x.x.....|X.....x.x.x.....", { v: 0.68 }),
          swell("cyr", 7, 4, 0.66, { q: 0 }),
        ],
      },
      B: {
        g: -4.5,
        ch: "Dm | Bb | F | C | Dm/F | Bb | Gm | A",
        dy: [1.05, 1.12],
        tr: [
          pat("vcs", RUSH, { lo: 38, v: 0.64 }),
          pat("cbs", "r> . r . r> . r .", { lo: 26, v: 0.64 }),
          pat("vas", "a c b c a c b c a c b c a c b c", { lo: 53, v: 0.54 }),
          mel([["v1"], ["hns", -12, 1.1], ["tpt", 0, 0.85]], T1, { v: 0.84 }),
          mel([["vc", -12, 1], ["tbn", -12, 0.95]], C1, { v: 0.72 }),
          mel("v2s", "r/2 A5' A5' Bb5' A5'", { u: 2, v: 0.5 }),
          bass([["tub", 0]], { v: 0.6 }),
          pad(["chm", "chw", "chw"], { lo: 53, hi: 76, v: 0.56 }),
          hit("tim", "X.....x.X...x...", { root: 38, v: 0.7 }),
          hit("sn", "o.oox.oo|o.ooxoxx", { v: 0.62 }),
          hit("tk1", "X.....x.x.x...x.", { v: 0.7 }),
          ev(0, 0, "cra", 3, "", 0.66, { l: "drum" }),
        ],
      },
      // Der Boden gibt nach
      C: {
        g: -1.5,
        ch: "D5 | % | Eb/D | % | F5 | Gb/F | G | A7",
        dy: [0.85, 1.1],
        tr: [
          pat("cbs", "r> . r- r r- . r> . r- . r r- r> . r r", { lo: 26, v: 0.64 }),
          pat("vcs", "r> . r- r r- . r> . r- . r r- r> . r r", { lo: 38, v: 0.6 }),
          mel(
            [["tbn", 0, 1], ["tub", -12, 0.95]],
            "D3/3 A3 | D3/4 | Eb3/3 Bb3 | Eb3/4 | F3/3 C4 | F#3/2 C#4/2 | G3/2 D4/2 | A3/2 C#4/2".replace(
              "F#3/2 C#4/2",
              "Gb3/2 Db4/2",
            ),
            { v: 0.78 },
          ),
          mel(
            [["v1s"], ["v2s", -12, 1]],
            "r/8 | Bb5' A5' r Bb5' A5' r Bb5' A5' | r/8 | Bb5' G5' r Bb5' G5' r Bb5' G5' | r/8 | Db6' Bb5' r Db6' Bb5' r Db6' Bb5' | D6' B5' D6' B5' D6' B5' D6' B5' | E6' C#6' E6' C#6' E6' C#6' E6' C#6'",
            { u: 2, v: 0.6 },
          ),
          hit("tk1", "X...x.X...x.X.x.|X...x.X...x.x.xx", { v: 0.74 }),
          hit("tk2", "..o...o...o...oo", { v: 0.6 }),
          hit("sn", "................|............xxxx", { v: 0.62 }),
          swell("tir", 7, 4, 0.76, { m: 45, q: 0 }),
          swell("cyr", 7, 4, 0.7, { q: 0 }),
        ],
      },
      // Schritt für Schritt nach oben
      D: {
        g: -2.5,
        ch: "Gm | D7/F# | Bbm/F | Cm/Eb | {Fmin} Db | C7 | {Dmin} Em7b5 | A7",
        dy: [0.92, 1.18],
        tr: [
          pat("vcs", RUSH, { lo: 38, v: 0.62 }),
          pat("cbs", "r> . r . r> . r .", { lo: 26, v: 0.62 }),
          pat("vas", "a c b c a c b c a c b c a c b c", { lo: 55, v: 0.54 }),
          mel(
            [["v1"], ["va", -12, 1]],
            "G4 D5 G5/2 | F#5/3 A5 | Bb5 F5 Db5/2 | C5/2 G5/2 | Ab5 F5 Db5 F5 | G5/2 Bb5/2 | Bb5/2 G5 E5 | C#5 E5 A5/2",
            { v: 0.78 },
          ),
          mel(
            [["hns"], ["tpt", 0, 0.7]],
            "r/2 G3 Bb3 | D4/2 C4/2 | Db4/2 F4/2 | Eb4/2 C4/2 | F4/2 Ab4/2 | G4/2 E4/2 | G4/2 Bb4/2 | A4/2 C#5/2",
            { v: 0.72 },
          ),
          bass([["tub", 0], ["tbn", 12, 0.7]], { v: 0.6 }),
          hit("tim", "X.....x.X...x...", { root: 38, v: 0.7 }),
          hit("sn", "o.oox.oo|o.oox.oo|o.oox.oo|oxoxxxxx", { v: 0.62 }),
          hit("tk1", "X.....x.x.x...x.", { v: 0.7 }),
          swell("cyr", 7, 4, 0.7, { q: 0 }),
        ],
      },
      B2: {
        g: -5.5,
        ch: "Dm | Bb | F/A | C | Bb | Gm | Asus4 A | Dm",
        dy: [1.12, 1.18],
        tr: [
          pat("vcs", RUSH, { lo: 38, v: 0.66 }),
          pat("cbs", "r> . r . r> . r .", { lo: 26, v: 0.66 }),
          pat("vas", "a c b c a c b c a c b c a c b c", { lo: 53, v: 0.56 }),
          mel([["v1"], ["v2"], ["hns", -12, 1.1], ["tpt", 0, 0.9]], T2, { v: 0.88 }),
          mel([["vc", -12, 1], ["tbn", -12, 1]], C2, { v: 0.76 }),
          bass([["tub", 0]], { v: 0.64 }),
          pad(["chm", "chm", "chw", "chw"], { lo: 50, hi: 76, v: 0.62 }),
          hit("tim", "X.....x.X...x...", { root: 38, v: 0.72 }),
          hit("sn", "o.oox.oo|o.ooxoxx", { v: 0.64 }),
          hit("tk1", "X.....x.x.x...x.", { v: 0.72 }),
          ev([0, 4, 7], 0, "cra", 3, "", 0.7, { l: "drum" }),
        ],
      },
    },
  };

  // Sieg: das Leitmotiv in Dur, Schluss über B und C nach D (die beiden Akkorde, die es in Moll so ernst machen).
  // Danach ein leiser Epilog, der beliebig lange laufen darf.
  const V1 = "D4 A4 D5/2 | B4 D5 F#5/2 | E5/1.5 C#5/.5 E5 A5 | G5 E5 B4/2 | D5 F#5 A5/2 | B5 A5 F#5 D5 | E5 G5 F#5 E5 | C#5 E5 A5/2",
    V2 = "D4 A4 D5/2 | B4 D5 F#5/2 | A5/1.5 G5/.5 F#5 D5 | E5 G5 B5/2 | D5 F5 Bb5/2 | C6 Bb5 G5 E5 | D5 A5 D6/2 | D6/4";
  PIECES.win = {
    n: "High Water",
    bpm: 92,
    key: "D maj",
    plain: 1,
    into: "strike",
    form: ["I", "A", "A2", "B", "A3", "E", "E2"],
    loop: 5,
    S: {
      I: {
        g: -2,
        ch: "D5 | Bb/D | C/D | A7sus4",
        dy: [0.85, 1.1],
        tr: [
          mel([["tpt"], ["hns", -12, 1.1]], "D4 A4 D5/2 | F5/2 D5 F5 | E5/2 C5 E5 | D5/2 E5/2", { v: 0.78 }),
          mel([["tbn"], ["hns", 0, 0.9]], "D3/4 | Bb3/2 F3/2 | G3/2 C4/2 | A3/2 G3/2", { v: 0.7 }),
          bass([["cb", 0], ["tub", 0, 0.9], ["vct", 12]], { v: 0.62 }),
          hit("sn", "o.oox.oo|o.oox.oo|o.oox.oo|oxoxxxxx", { v: 0.56 }),
          swell("tir", 3, 4, 0.76, { m: 45, q: 0 }),
          swell("cyr", 3, 4, 0.76, { q: 0 }),
          hit("tim", "X.......X...x...", { root: 38, v: 0.66 }),
          run("v1", 3, 2, 2, "A4", "C#6", 8, 0.56),
          ev(0, 0, "cra", 4, "", 0.62, { l: "drum" }),
        ],
      },
      A: {
        g: -5,
        ch: "D | Bm | A/C# | Em | D/F# | G | Em7 | A",
        dy: [1.06, 1.1],
        tr: [
          mel([["v1"], ["v2"], ["hns", -12, 1.1], ["tpt", 0, 0.8]], V1, { v: 0.84 }),
          mel(
            [["vc", 0, 1], ["tbn", 0, 0.8]],
            "F#3/2 A3 G3 | F#3/2 F#3 A3 | C#4/2 B3 A3 | B3/2 G3 E3 | F#3/2 A3/2 | B3/2 D4 B3 | G3/2 B3/2 | A3 G3 F#3 E3",
            { v: 0.68 },
          ),
          bass([["cb", 0], ["tub", 0, 0.9]], { v: 0.62 }),
          pat("vas", "a c b c d c b c a c b c d c b c", { lo: 57, v: 0.5 }),
          pat("hrp", "r 5 1' 3' 5' 3' 1' 5", { lo: 38, v: 0.5 }),
          pad(["chm", "chm", "chw", "chw"], { lo: 50, hi: 76, v: 0.62 }),
          hit("tim", "X.......x.x.....", { root: 38, v: 0.68 }),
          hit("sn", "o.oox.oo|o.ooxoxx", { v: 0.52 }),
          ev([0, 4], 0, "cra", 4, "", 0.7, { l: "drum" }),
        ],
      },
      A2: {
        g: -6,
        ch: "D | Bm | D/F# | G | {Dmin} Bb | C | {Dmaj} D/A A7 | D",
        dy: [1.1, 1.2],
        tr: [
          mel(
            [["v1"], ["v2", 0, 1], ["hns", -12, 1.1], ["tpt", 0, 0.9]],
            V2.replace("D5 A5 D6/2", "D5 A5 C#5 E5").replace("D6/4", "D5/4"),
            { v: 0.88 },
          ),
          mel(
            [["vc", 0, 1], ["tbn", 0, 0.85]],
            "F#3/2 A3 G3 | F#3/2 B3 A3 | A3/2 D4 A3 | B3/2 D4/2 | Bb3/2 D4/2 | C4/2 E4/2 | F#4/2 G4 E4 | F#4/2 D4 A3",
            { v: 0.72 },
          ),
          bass([["cb", 0], ["tub", 0, 0.9]], { v: 0.66 }),
          pat("vas", "a c b c d c b c a c b c d c b c", { lo: 57, v: 0.52 }),
          pat("hrp", "r 5 1' 3' 5' 3' 1' 5", { lo: 38, v: 0.5 }),
          pad(["chm", "chm", "chw", "chw"], { lo: 50, hi: 76, v: 0.68 }),
          hit("tim", "X.......x.x...xx", { root: 38, v: 0.72 }),
          hit("sn", "o.oox.oo|o.ooxoxx", { v: 0.54 }),
          hit("bd", "X.......x.......", { v: 0.64 }),
          ev([0, 4, 7], 0, "cra", 4, "", 0.74, { l: "drum" }),
          pat("glo", "a . c . b . d .", { lo: 86, v: 0.46 }),
        ],
      },
      // Hafenthema: die Schiffe laufen ein
      B: {
        g: -1.5,
        ch: "D | A/C# | Bm | G | Em7 | D/F# | G | A",
        dy: [0.86, 1.05],
        tr: [
          mel([["v1"], ["va", -12, 0.9]], H1, { o: -3, v: 0.7 }),
          mel([["hns"], ["vc", 0, 0.8]], K1, { o: -15, v: 0.66 }),
          bass([["cb", 0], ["vcp", 12]], { v: 0.52, re: 1 }),
          pad(["v2", "chw", "chw"], { lo: 59, hi: 76, v: 0.46 }),
          pat("hrp", "a c e c f c e c", { lo: 41, v: 0.52 }),
          pat("glo", ". . . . . . a .", { lo: 84, v: 0.42 }),
          swell("cyr", 7, 4, 0.7, { q: 0 }),
          swell("tir", 7, 4, 0.66, { m: 45, q: 0 }),
        ],
      },
      A3: {
        g: -5.5,
        ch: "D | Bm | D/F# | G | {Dmin} Bb | C | {Dmaj} D | D",
        dy: [1.14, 1.2, 1],
        tp: [1, 1, 0.9],
        tr: [
          mel([["v1"], ["hns", -12, 1.1], ["tpt", 0, 0.9], ["v2", 0, 1]], V2, { v: 0.9 }),
          mel(
            [["vc", 0, 1], ["tbn", 0, 0.9]],
            "F#3/2 A3 G3 | F#3/2 B3 A3 | A3/2 D4 A3 | B3/2 D4/2 | Bb3/2 D4/2 | C4/2 E4/2 | F#4/2 A3 D4 | F#4/4",
            { v: 0.76 },
          ),
          bass([["cb", 0], ["tub", 0, 0.9]], { v: 0.68 }),
          pat("vas", "a c b c d c b c a c b c d c b c", { lo: 57, v: 0.52 }),
          pat("hrp", "r 5 1' 3' 5' 3' 1' 5", { lo: 38, v: 0.5 }),
          pad(["chm", "chm", "chw", "chw"], { lo: 50, hi: 78, v: 0.7 }),
          hit("tim", "X.......x.x...xx", { root: 38, v: 0.74 }),
          hit("bd", "X.......x.......", { v: 0.68 }),
          ev([0, 4, 6], 0, "cra", 4, "", 0.76, { l: "drum" }),
          swell("tir", 7, 4, 0.66, { m: 50, q: 0 }),
          ev([6, 7], 0, "bel", 3, "D5", 0.5),
        ],
      },
      E: {
        g: 2.5,
        ch: "D | G/D | Bm7 | Gmaj7 | Em7 | D/F# | G | A7sus4 A7",
        dy: [0.86, 0.95],
        tr: [
          mel(
            "hn",
            "r/2 D3 A3 | D4/3 B3 | D4/2 F#4/2 | r/4 | B3 E4 G4/2 | F#4/2 D4 A3 | B3/2 D4/2 | E4/2 C#4/2",
            { v: 0.54 },
          ),
          mel("fl", "r/4 | r/4 | r/4 | F#5/2 D5 B4 | r/4 | r/2 A4 D5 | G5/2 F#5 D5 | E5/4", { v: 0.46 }),
          bass([["cb", 0, 0.8], ["vc", 12]], { v: 0.4 }),
          pad(["va", "va", "v2"], { lo: 54, hi: 72, v: 0.34 }),
          pat("hrp", "r 5 1' 3' 5' 3' 1' 5", { lo: 38, v: 0.4 }),
        ],
      },
      E2: {
        g: 3,
        ch: "D/F# | G | Em7 | A | Bb | C | D | D",
        dy: [0.95, 0.85],
        tr: [
          mel(
            [["v1"], ["cl", 0, 0.6]],
            "A4/2 F#4 A4 | B4/3 D5 | G4/2 B4/2 | A4/4 | D5/2 F5/2 | E5/2 G4/2 | F#4/4 | r/4",
            { v: 0.46 },
          ),
          mel("hn", "r/16 | r/4 | r/4 | r/4 | D3 A3 D4/2", { v: 0.5 }),
          bass([["cb", 0, 0.8], ["vc", 12]], { v: 0.4 }),
          pad(["va", "va", "v2"], { lo: 54, hi: 72, v: 0.34 }),
          pat("hrp", "r 5 1' 3' 5' 3' 1' 5", { lo: 38, v: 0.4 }),
          pat("cel", ". . . . . . 5 .|. . . . . . . .", { lo: 74, v: 0.34 }),
          ev(6, 0, "bel", 4, "D5", 0.26),
        ],
      },
    },
  };

  // Niederlage: das Leitmotiv zerbricht. Das Cello bringt es nicht mehr bis zur Oktave, der Bass sinkt in Halbtönen.
  PIECES.lose = {
    n: "Ebb",
    bpm: 54,
    key: "D min",
    plain: 1,
    into: "dark",
    form: ["A", "B", "C", "D"],
    loop: 1,
    S: {
      A: {
        g: 2.5,
        ch: "D5 | % | Dm/C# | Dm/C | Bm7b5 | Bbmaj7 | A7sus4 | A",
        dy: [0.92, 1],
        tr: [
          ev(0, 0, "bd", 3, "", 0.62, { l: "drum" }),
          ev(0, 0, "tam", 8, "", 0.34, { l: "bed" }),
          mel(
            "sol",
            "r/4 | D3 A3 D4 r | r/2 A3/2 | F4/3 E4 | D4/2 B3/2 | r Bb3 D4 A3 | G3/2 E3/2 | C#3/3 r",
            { v: 0.68 },
          ),
          bass([["cb", 0], ["vct", 12, 0.6]], { v: 0.46 }),
          pad(["va", "va", "v2"], { lo: 52, hi: 69, v: 0.32 }),
          ev([0, 4], 0, "bel", 5, "D4", 0.34),
        ],
      },
      B: {
        g: 2.5,
        ch: "Dm | Gm/D | C/E | F | Bb | Gm6/Bb | Asus4 | A",
        dy: [0.9, 1.05, 0.9],
        tr: [
          mel(
            [["v1"], ["va", -12, 0.8]],
            "A4/3 F4 | Bb4/3 G4 | G4/2 C5/2 | A4/4 | D5/2 Bb4 F4 | E4/2 G4/2 | D4/4 | C#4/4",
            { v: 0.5 },
          ),
          mel(
            "vc",
            "F3/2 D3/2 | G3/2 Bb3/2 | E3/2 G3/2 | A3 C4 A3/2 | F3/2 D3/2 | E3/2 G3/2 | A3/2 G3/2 | E3/4",
            { v: 0.46, l: "bed" },
          ),
          bass([["cb", 0]], { v: 0.46 }),
          pad(["va", "v2"], { lo: 53, hi: 67, v: 0.3 }),
          pat("hrp", "r . . . 5 . . .", { lo: 38, v: 0.4 }),
          mel("oow", "r/16 | F4/2 D4/2 | E4/4 | D4/4 | C#4/4", { o: 12, v: 0.34 }),
        ],
      },
      C: {
        g: 3,
        ch: "Dm | Bb/D | F/C | Bm7b5 | Bbmaj7 | Gm | Em7b5 | A7b9",
        dy: [0.9, 1.1, 0.8],
        tr: [
          mel(
            "hn",
            "D3 A3 D4 r | Bb3 D4 F4 r | C4 A3 F3/2 | A3/2 F3/2 | r/4 | G3 Bb3 D4 r | Bb3/2 G3/2 | E3/3 r",
            { v: 0.54 },
          ),
          mel("sol", "r/4 | r/4 | r/4 | r/2 D4/2 | F4/2 D4 A3 | Bb3/4 | r/2 E4/2 | C#4/2 Bb3/2", { v: 0.56 }),
          bass([["cb", 0], ["vct", 12, 0.6]], { v: 0.46 }),
          pad(["va", "va", "v2"], { lo: 52, hi: 69, v: 0.32 }),
          pat("hrp", "r . . . 5 . . .|. . . . . . . .", { lo: 38, v: 0.4 }),
          ev([0, 4], 0, "tim", 3, "", 0.36, { m: 38, l: "drum" }),
        ],
      },
      // Bleibt offen: Septakkord ohne Lösung, die Glocke allein
      D: {
        g: 5,
        ch: "Dm | Dm/C | Bbmaj7 | Gm9 | Dm/A | A7sus4 | D5 | %",
        dy: [0.95, 0.65],
        tr: [
          mel("eh", "r/2 F4 E4 | D4/2 A4/2 | A4/2 F4 D4 | Bb4/2 A4/2 | F4/4 | E4/2 D4/2 | r/4 | r/4", { v: 0.48 }),
          mel("sol", "r/16 | r/4 | r/4 | D3 A3 C4/2 | A3/4", { v: 0.52 }),
          bass([["cb", 0], ["vc", 12, 0.7]], { v: 0.44, tie: 3 }),
          pad(["va", "v2"], { lo: 53, hi: 67, v: 0.3 }),
          ev([0, 3, 6], 0, "bel", 5, "D4", 0.34),
          ev(6, 0, "bd", 3, "", 0.44, { l: "drum" }),
        ],
      },
    },
  };

  // ---------- Stimmungsschichten ----------
  // Zusätzliche Spuren für jedes Stück im Spiel (nicht für die mit plain). Ihr Gewicht folgt allein Score.mood.
  const common = (m) => ({
      dread: ramp(m.danger, 0.15, 0.7),
      rain: { storm: 1, rain: 0.7 }[m.wx] || 0,
      mist: { fog: 1, dust: 0.6 }[m.wx] || 0,
      frost: m.wx == "snow" ? 1 : 0.85 * m.night,
      flood: ramp(m.tide, 0.2, 0.9),
      ebb: ramp(-m.tide, 0.2, 0.9),
    }),
    // Muster für Dreier- und Zweierteilung des Schlags
    both = (f, six, two) => {
      const a = f(six),
        b = f(two);
      return (X) => (X.P.six ? a : b)(X);
    },
    MOODY = [
      // Gefahr: Herzschlag der Pauke, Tremolo ganz unten und ganz oben
      both((s) => hit("tim", s, { root: 38, v: 0.46, l: "dread" }), "x..x........", "x.x....."),
      pat("vct", "r", { lo: 38, v: 0.5, l: "dread", sw: [0.6, 1, 0.6] }),
      pad(["v1t"], { lo: 76, hi: 89, v: 0.34, l: "dread", sw: [0.4, 1, 0.4] }),
      // Regen und Sturm: Tremolo, das mit jeder Harmonie anschwillt
      pad(["vat", "v2t"], { lo: 57, hi: 74, v: 0.42, l: "rain", tie: 1, re: 1, sw: [0.15, 1, 0.15] }),
      swell("cyr", -1, 4, 0.36, { q: 0, l: "rain" }),
      // Nebel und Staub: leise Stimmen ohne Worte
      pad(["oow", "oow"], { lo: 62, hi: 79, v: 0.36, l: "mist" }),
      // Schnee und Nacht: vereinzelte Lichter
      both(
        (s) => pat("glo", s, { lo: 77, v: 0.4, p: 0.5, l: "frost" }),
        ". . . . 5 . . . . . 1' .|. 3 . . . . . . . . . .",
        ". . 5 . . . 1' .|. . . . . 3 . .",
      ),
      // Flut: Wellen der Celli, sie steigen über den ganzen Takt; Ebbe: hohe Töne, die nach unten tropfen
      both(
        (s) => pat("vc", s, { lo: 43, v: 0.38, leg: 1, l: "flood" }),
        "1 3 5 1' 3' 5' 3' 1' 5 3 1 5,",
        "1 5 1' 3' 5' 3' 1' 5",
      ),
      both(
        (s) => pat("hrp", s, { lo: 72, v: 0.34, p: 0.8, l: "ebb" }),
        "5' . . 3' . . 1' . . 5 . .|. . . . . . . . . . . .",
        "5' . 3' . 1' . 5 .|. . . . . . . .",
      ),
    ];
  for (const k in PIECES) PIECES[k].id = k;

  // ==================== 6 Planer ====================
  // Ein Lauf (dk) ist ein Stück auf einem Mischpult: Er erzeugt Takt für Takt Noten und legt sie, sobald sie ins Zeitfenster
  // kommen, als Klangknoten ab. Zeiten zählen in Sekunden ab T0 (Zeit des Mischpults).
  const LEAD = 0.42, // Vorlauf in s
    TICK = 100, // Takt des Planers in ms
    MAXV = 60; // höchstens gleichzeitig klingende Stimmen
  const MOOD = { role: "M", heat: 0.5, night: 0, tide: 0, wx: "clear", side: 1, danger: 0 };
  const tidy = (m) => ({
    role: m.role == "A" ? "A" : "M",
    heat: clamp(+m.heat || 0),
    night: clamp(+m.night || 0),
    tide: clamp(+m.tide || 0, -1, 1),
    wx: m.wx || "clear",
    side: m.side == 2 ? 2 : 1,
    danger: clamp(+m.danger || 0),
  });
  let feel = { ...MOOD };
  /** Stück für Namen und Seite: "plan" → "plan2", wenn der Pakt eine eigene Fassung hat */
  const pick = (name, m) => [name + m.side, name].find((k) => PIECES[k]) || null;

  const comps = new Map();
  /** Abschnitt übersetzen: Harmonien auf Schläge verteilen */
  function comp(P, id) {
    const k = P.id + ":" + id;
    if (comps.has(k)) return comps.get(k);
    const A = P.S[id],
      bt = P.bt || 4,
      slots = [];
    let last = "",
      key = A.key || P.key;
    const B = A.ch.split("|").map((x) => x.trim().split(/\s+/));
    B.forEach((l, b) => {
      // {Gmin} wechselt die Tonart
      if (l[0][0] == "{") key = l.shift().replace(/^\{([A-G][#b]?)(\w+)\}$/, "$1 $2");
      l.forEach((s, i) => {
        if (s != "%") last = s;
        slots.push({ b: b * bt + (i * bt) / l.length, d: bt / l.length, c: chord(last, key) });
      });
    });
    const dy = [].concat(A.dy ?? 1),
      tp = [].concat(A.tp ?? 1),
      at = (l, x) => {
        const q = clamp(x) * (l.length - 1),
          i = Math.min(l.length - 2, Math.floor(q));
        return l.length < 2 ? l[0] : l[i] + (l[i + 1] - l[i]) * (q - i);
      },
      S = {
        id: k,
        n: B.length,
        bt,
        slots,
        tr: A.tr,
        up: A.up || 0,
        g: db(A.g || 0),
        dyn: (x) => at(dy, x / B.length),
        tempo: (x) => at(tp, x / B.length),
      };
    comps.set(k, S);
    return S;
  }
  /** Zeitplan eines Durchlaufs: { l: [{ id, t: Beginn in s, n: Takte }], end } */
  function outline(P) {
    let t = 0;
    const sec = 60 / P.bpm,
      l = P.form.map((id) => {
        const S = comp(P, id),
          a = t;
        for (let b = 0; b < S.n; b++) t += ((sec / S.tempo(b) + sec / S.tempo(b + 1)) / 2) * S.bt;
        return { id, t: a, n: S.n };
      });
    return { l, end: t };
  }
  const hash = (s) => {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  };

  /** Mischpultseite: Klangregelung und Hallweg für alle Läufe auf D */
  const stages = new WeakMap();
  function stage(D) {
    let s = stages.get(D);
    if (!s) {
      const c = D.ctx,
        eq = (type, f, o) => {
          const x = c.createBiquadFilter();
          x.type = type;
          x.frequency.value = f;
          for (const k in o) x[k].value = o[k];
          return x;
        },
        lowcut = eq("highpass", 32, { Q: 0.6 }),
        wet = c.createGain();
      // Bass zügeln, Höhen öffnen
      lowcut.connect(eq("lowshelf", 95, { gain: -2.5 })).connect(eq("highshelf", 3600, { gain: 5 })).connect(
        D.music,
      );
      wet.connect(D.wet?.music || D.hall);
      stages.set(D, (s = { dry: lowcut, wet, act: [], peak: 0, runs: new Map(), cuts: new Set() }));
      follow(D, s);
    }
    return s;
  }
  /** Laute Effekte ziehen die Musik kurz herunter (Snd.duck); der Hallweg folgt hier von Hand */
  function follow(D, s) {
    const v = D.duck ? D.duck.gain.value : 1;
    if (Math.abs(v - s.vol) < 0.004) return;
    if (s.vol == null) s.wet.gain.value = v;
    else s.wet.gain.setTargetAtTime(v, D.ctx.currentTime, 0.06);
    s.vol = v;
  }
  /** Ausgeklungene Stimmen abbauen */
  function sweep(D) {
    const s = stage(D),
      now = D.ctx.currentTime - 0.15;
    s.act = s.act.filter((a) => a.e > now || void a.n.forEach((x) => x.disconnect()));
  }

  /** Neuer Lauf des Stücks P ab Zeit T0. at: [Abschnitt der Form, Durchlauf]. Ein P ohne Form nimmt nur einzelne Noten auf. */
  function start(D, P, T0, m, at = [0, 0]) {
    const dk = {
      D,
      P,
      T0,
      fi: at[0],
      cyc: at[1],
      sb: 0,
      t: P.form ? 0 : Infinity,
      q: [],
      bars: [],
      wait: [],
      ch: new Map(),
      end: Infinity,
      from: -1,
      cnt: 0,
    };
    if (D) {
      const s = stage(D),
        c = D.ctx;
      dk.dry = c.createGain();
      dk.wet = c.createGain();
      dk.dry.gain.value = dk.wet.gain.value = db(P.g || 0);
      dk.dry.connect(s.dry);
      dk.wet.connect(s.wet);
    }
    weigh(dk, m, 0);
    return dk;
  }
  /** Schichten nach der Stimmung gewichten. Laufende Kanäle gleiten hinüber. */
  function weigh(dk, m, t) {
    dk.m = m;
    const w = { ...common(m), ...(dk.P.lay ? dk.P.lay(m) : {}) };
    dk.w = w;
    for (const [k, c] of dk.ch) {
      const v = clamp(w[c.l] ?? 1, 0, 1.5);
      if (Math.abs(v - c.v) < 0.01) continue;
      c.v = v;
      c.in.gain.setTargetAtTime(v, Math.max(t, dk.D.ctx.currentTime), v > 0.02 ? 0.45 : 0.7);
    }
  }
  /** Kanal eines Instruments in einer Schicht: Schichtregler → Platz im Orchester → trocken und Hall */
  function chan(dk, l, i) {
    const k = l + "/" + i;
    let c = dk.ch.get(k);
    if (!c) {
      const x = dk.D.ctx,
        I = INS[i],
        v = clamp(dk.w[l] ?? 1, 0, 1.5);
      c = { l, v, in: x.createGain(), pan: x.createStereoPanner(), send: x.createGain() };
      c.in.gain.value = v;
      c.pan.pan.value = I.pan;
      c.send.gain.value = I.hall * (dk.P.wet || 1);
      c.in.connect(c.pan);
      c.pan.connect(dk.dry);
      c.pan.connect(c.send);
      c.send.connect(dk.wet);
      dk.ch.set(k, c);
    }
    return c;
  }
  /** Den nächsten Takt schreiben */
  function more(dk) {
    const P = dk.P,
      id = P.form[dk.fi],
      S = comp(P, id),
      b = dk.sb,
      bt = S.bt,
      up = S.up + (P.up ? P.up(dk.cyc) : 0),
      sec = 60 / P.bpm,
      q0 = sec / S.tempo(b),
      q1 = sec / S.tempo(b + 1),
      t0 = dk.t,
      time = (x) => (x > bt ? time(bt) + (x - bt) * q1 : q0 * x + ((q1 - q0) * x * x) / (2 * bt)),
      seed = `${P.id}/${id}/${dk.cyc}/${b}/`,
      out = [];
    const X = {
      S,
      P,
      b,
      n: S.n,
      bt,
      cyc: dk.cyc,
      up,
      at(q) {
        const x = Math.min(b * bt + Math.max(0, q) + 1e-6, S.n * bt - 1e-3);
        let k = S.slots.length - 1;
        while (k > 0 && S.slots[k].b > x) k--;
        return S.slots[k].c;
      },
      dyn: (q) => S.dyn(b + q / bt),
      put(i, q, d, m, v, o = {}) {
        // Was den Geigen zu tief liegt, spielen die Bratschen
        if (m + up < 55 && (i == "v1" || i == "v2")) i = "va";
        const I = INS[i],
          hum = I.solo ? 0.012 : I.lead ? 0.009 : 0.005,
          t = t0 + time(q) + (X.z() + X.z() - 1) * hum,
          d0 = S.dyn(b + q / bt) || 1,
          d1 = S.dyn(b + (q + d) / bt);
        out.push({
          t: Math.max(0, t),
          d: Math.max(0.04, t0 + time(q + d) - t0 - time(q)),
          m: m + (m == 60 && !SET[typeof I.s == "string" ? I.s : "lo"].r ? 0 : up),
          v: clamp(v * (1 + (X.z() + X.z() - 1) * 0.07), 0.02, 1.15),
          i,
          l: o.l || "bed",
          leg: o.leg,
          gl: o.gl ? o.gl + up : 0,
          sw: o.sw && d > 0.9 ? [o.sw[0], (o.sw[1] * (d0 + d1)) / 2 / d0, (o.sw[2] * d1) / d0] : null,
          c: X.at(q),
          up,
          g: S.g,
        });
      },
    };
    S.tr.concat(P.plain ? [] : MOODY).forEach((f, k) => {
      X.z = Snd.dice(hash(seed + k));
      f(X);
    });
    dk.bars.push({ t: t0, e: t0 + time(bt), S, b, bt, up, time });
    dk.q = dk.q.concat(out).sort((a, c) => a.t - c.t);
    dk.t = t0 + time(bt);
    if (++dk.sb >= S.n) {
      dk.sb = 0;
      if (++dk.fi >= P.form.length) {
        dk.fi = P.loop || 0;
        dk.cyc++;
      }
    }
  }
  /** Harmonie zur Zeit t (Sekunden im Lauf), schon transponiert */
  function harmony(dk, t) {
    const B = dk.bars.find((x) => t < x.e) || dk.bars[dk.bars.length - 1];
    if (!B) return { ...chord("Dm", "D min"), beat: 0.6 };
    const q = clamp((t - B.t) / (B.e - B.t), 0, 0.999) * B.bt + B.b * B.bt;
    let k = B.S.slots.length - 1;
    while (k > 0 && B.S.slots[k].b > q + 1e-6) k--;
    const c = B.S.slots[k].c,
      s = (l) => l.map((p) => mod(p + B.up, 12));
    return {
      n: c.n,
      root: mod(c.root + B.up, 12),
      bass: mod(c.bass + B.up, 12),
      pcs: s(c.pcs),
      sc: s(c.sc).sort((a, b) => a - b),
      beat: (B.e - B.t) / B.bt,
    };
  }
  /** Alle Noten bis zur Zeit to (Sekunden im Lauf) ablegen */
  function play(dk, to) {
    while (dk.t < Math.min(to, dk.end) + 0.15) more(dk);
    while (dk.bars.length > 2 && dk.bars[0].e < to - 4) dk.bars.shift();
    let k = 0;
    while (k < dk.q.length && dk.q[k].t < to) {
      const n = dk.q[k++];
      if (n.t >= dk.end - 0.02 || n.t < dk.from) continue;
      if ((dk.w[n.l] ?? 1) >= 0.03) sound(dk, n, n.t, n.d);
      else if (n.d > 1.6 && SET[setOf(n.i, n.m)].loop) dk.wait.push(n);
    }
    dk.q.splice(0, k);
    // Liegende Töne, deren Schicht erst jetzt aufgeht, steigen mitten im Ton ein
    if (dk.wait.length)
      dk.wait = dk.wait.filter((n) => {
        const r = n.t + n.d - to;
        if (r < 0.8 || to > dk.end) return false;
        if ((dk.w[n.l] ?? 1) < 0.1) return true;
        sound(dk, { ...n, late: 1 }, to, r);
        return false;
      });
  }
  const setOf = (i, m) => (typeof INS[i].s == "string" ? INS[i].s : INS[i].s(m));
  /** Vorgerechneter Klang, der Ton m am nächsten liegt; bei I.alt abwechselnd der zweitnächste (kein Maschinengewehr) */
  function zone(i, m, v, cnt) {
    const s = setOf(i, m),
      S = SET[s],
      L = Z[s],
      lay = L[S.n > 1 ? (S.mk && S.loop ? (v > 0.62 ? 1 : 0) : cnt % S.n) : 0],
      [a, , st] = S.r || [60, 60, 1],
      x = (m - a) / st,
      k = Math.round(x),
      j = INS[i].alt && cnt & 1 ? (x > k ? k + 1 : k - 1) : k;
    return [S, open[s] ? null : lay[clamp(j, 0, lay.length - 1)]];
  }
  /** Eine Note als Klangknoten: Quelle → Filter → Hüllkurve → Kanal */
  function sound(dk, n, t, d) {
    if (dk.list) return void dk.list.push({ ...n, t, d });
    const I = INS[n.i],
      [S, z] = zone(n.i, n.m, n.v, dk.cnt++);
    if (!z) return;
    const D = dk.D,
      c = D.ctx,
      st = stage(D),
      now = c.currentTime;
    let t1 = dk.T0 + t - (n.leg ? (I.lead || 0) * 0.6 : I.lead || 0);
    // Zu spät (Hauptthread war beschäftigt): kurze Töne fallen weg, lange setzen verspätet ein
    if (t1 < now) {
      if (now - t1 > 0.12 && !(S.loop && d > 0.8)) return;
      d -= Math.max(0, now - t1);
      t1 = now + 0.003;
      if (d < 0.05) return;
    }
    let busy = 1;
    for (const a of st.act) if (a.e > t1 && a.s < t1 + 0.05) busy++;
    if (busy > MAXV && !I.solo && n.l != "mel") return;
    st.peak = Math.max(st.peak, busy);
    const src = c.createBufferSource(),
      g = c.createGain(),
      nodes = [src, g],
      amp = Math.min(1.1, n.v) ** 1.7 * z.g * db(I.g) * (n.g ?? 1),
      rate = 2 ** ((n.m - z.m) / 12);
    let end;
    src.buffer = z.b;
    if (n.gl) {
      src.playbackRate.setValueAtTime(rate * 2 ** (clamp(n.gl - n.m, -7, 7) / 12), t1);
      src.playbackRate.exponentialRampToValueAtTime(rate, t1 + 0.11);
    } else src.playbackRate.value = rate;
    let out = src;
    if (I.lp) {
      const cut = I.lp[0] * (I.lp[1] / I.lp[0]) ** clamp(n.v) * 2 ** (S.r ? (n.m - 60) / 30 : 0);
      if (cut < c.sampleRate * 0.4) {
        const f = c.createBiquadFilter();
        f.type = "lowpass";
        f.Q.value = 0.4;
        f.frequency.value = cut;
        // Beim Anschwellen wird der Klang auch heller
        if (n.sw && n.sw[2] / n.sw[0] > 1.6) {
          f.frequency.setValueAtTime(Math.max(200, cut * Math.max(0.2, n.sw[0])), t1);
          f.frequency.exponentialRampToValueAtTime(cut, t1 + d);
        }
        src.connect(f);
        nodes.push(f);
        out = f;
      }
    }
    out.connect(g);
    if (S.loop) {
      const a = n.late ? 0.5 : n.leg ? 0.07 : Math.min(I.at || 0.01, d * 0.4),
        rel = I.rel || 0.2,
        off = (n.leg || n.late) && S.mk ? 0.11 : 0,
        s = n.sw || [1, 1, 1],
        te = t1 + Math.max(a + 0.02, d + (n.leg ? 0.03 : 0));
      src.loop = true;
      src.loopStart = S.loop[0];
      src.loopEnd = S.loop[0] + S.loop[1];
      g.gain.setValueAtTime(0, t1);
      g.gain.linearRampToValueAtTime(amp * s[0], t1 + a);
      if (n.sw) {
        const tm = t1 + Math.max(a + 0.01, (te - t1) * 0.45);
        g.gain.linearRampToValueAtTime(amp * s[1], tm);
        if (te > tm + 0.02) g.gain.linearRampToValueAtTime(amp * s[2], te);
      } else g.gain.setValueAtTime(amp, te);
      g.gain.setTargetAtTime(0, te, rel / 3);
      end = te + rel * 1.7;
      src.start(t1, off);
      src.stop(end);
    } else {
      g.gain.value = amp;
      end = t1 + z.b.duration / rate;
      src.start(t1);
    }
    g.connect(chan(dk, n.l, n.i).in);
    st.act.push({ s: t1, e: end, n: nodes, src, dk });
  }

  // ---------- Übergänge ----------
  let want = null, // gewünschter Wechsel { name, bar }
    cur = null, // laufendes Stück
    ending = [], // verklingende Stücke
    extra = null, // Lauf ohne eigene Noten für Übergänge und Akzente
    fog = null, // Klangteppich, solange die Instrumente noch fehlen
    timer = 0;
  const mark = {}, // Stück → [Abschnitt, Durchlauf], mit dem es das nächste Mal beginnt
    FX = { id: "fx", bpm: 60 };
  /** Einzelne Note im Lauf dk ablegen: Zeit t in Sekunden des Mischpults */
  const note = (dk, i, t, d, m, v, o) => sound(dk, { i, m, v, l: "fx", ...o }, t, d);
  /** Nächster Punkt im Raster ab t: Taktstrich (alle bar Takte) oder Schlag (bar = 0). Lange Takte werden halbiert. */
  function grid(dk, t, bar) {
    for (let k = 0; k < 64; k++) {
      for (const B of dk.bars) {
        const half = B.e - B.t > 3.2 && B.bt % 2 == 0 && bar < 2,
          pts = !bar ? [...Array(B.bt).keys()] : B.b % bar ? [] : half ? [0, B.bt / 2] : [0];
        for (const q of pts) if (B.t + B.time(q) >= t) return B.t + B.time(q);
      }
      more(dk);
    }
    return t;
  }
  /**
   * Auftakt zum Stück P, das bei T mit Abschnitt at beginnt: ein Ton, der in beiden Harmonien liegt, dazu Beckenwirbel und je
   * nach Stück Pauke und Blech (strike), Tamtam (dark) oder eine Harfenwelle. So lang, wie bis T Zeit ist. Liefert seinen Lauf.
   */
  function bridge(D, old, P, at, T, now) {
    const S = comp(P, P.form[at[0]]),
      to = S.slots[0].c,
      up = S.up + (P.up ? P.up(at[1]) : 0),
      A = harmony(old, T - old.T0 - 0.05),
      pcs = to.pcs.map((p) => mod(p + up, 12)),
      root = over(mod(to.bass + up, 12), 38),
      from = (d) => Math.max(now + 0.06, T - d),
      dk = start(D, FX, 0, feel),
      n = (...a) => note(dk, ...a),
      near = [74, 73, 75, 72, 76, 71, 77, 70, 69, 78, 68, 67].filter((m) => pcs.includes(m % 12)),
      hold = near.find((m) => A.pcs.includes(m % 12)) ?? near.find((m) => A.sc.includes(m % 12)) ?? near[0],
      hard = P.into == "strike",
      t0 = from(1.3);
    n("v2", t0, T - t0 + 1.2, hold, hard ? 0.5 : 0.36, { sw: [0.25, 0.8, hard ? 0.9 : 0.5] });
    n("cyr", from(1.8), T - from(1.8) + 0.05, 60, hard ? 0.74 : 0.36, { sw: [0.03, 0.3, 1] });
    if (hard) {
      n("tir", t0, T - t0, root, 0.75, { sw: [0.1, 0.4, 1] });
      const q = Math.min(30 / P.bpm, 0.24),
        third = pcs.includes(mod(root + 4, 12)) ? 4 : 3;
      [7, third, 2].forEach((x, k) => {
        const t = T - q * (k + 1);
        if (t > now + 0.05) ["vcs", "tbn"].forEach((i) => n(i, t, q * 0.8, root - 12 + x, 0.75 - k * 0.12));
      });
      n("cra", T, 3, 60, 0.75);
      n("bd", T, 2, 60, 0.85);
    } else if (P.into == "dark") {
      n("tam", from(0.6), 5, 60, 0.42);
      n("vct", from(1.2), T - from(1.2) + 0.6, root, 0.55, { sw: [0.1, 0.5, 1] });
    } else {
      const l = tones(pcs, 50, 90).slice(0, 9),
        h = from(0.7);
      l.forEach((m, k) => n("hrp", h + ((T - h) * k) / l.length, 1, m, 0.32 + 0.03 * k));
    }
    dk.end = T;
    dk.off = Math.max(T, ...stage(D).act.filter((a) => a.dk == dk).map((a) => a.e));
    ending.push(dk);
    return dk;
  }
  /** Gewünschten Wechsel ausführen: Zeitpunkt suchen, altes Stück dort enden, neues dort beginnen lassen */
  function change(D, now) {
    const w = want,
      id = pick(w.name, feel),
      P = PIECES[id];
    want = null;
    // Das letzte Stück hat noch gar nicht begonnen (sehr kurze Runde): seinen Auftakt zurücknehmen, das alte spielt weiter
    if (cur && cur.old && now + LEAD < cur.T0) {
      const { old, lead } = cur;
      drop(cur);
      leave(lead, now, 0.1);
      cur = back(old);
    }
    if (cur && cur.P == P) return void (cur.name = w.name);
    const e = P.entry || [0],
      k = P.resume || !P.entry ? 0 : (P.turn = ((P.turn ?? -1) + 1) % e.length),
      at = w.at != null ? [w.at, 0] : (P.resume && mark[id]) || [e[k], 0],
      old = cur;
    let T = now + 0.12,
      lead = null;
    if (old) {
      T = old.T0 + grid(old, now - old.T0 + (w.bar === 0 ? 0.15 : 0.75), w.bar ?? 1);
      lead = bridge(D, old, P, at, T, now);
      leave(old, T, P.into == "strike" ? 0.22 : 0.5);
      old.old = old.lead = null;
    }
    cur = Object.assign(start(D, P, T, feel, at), { name: w.name, old, lead, skip: w.at ? outline(P).l[w.at].t : 0 });
    // Kam das Stück verspätet, blendet es sich in den Klangteppich ein
    if (fog)
      for (const { gain } of [cur.dry, cur.wet]) {
        gain.setValueAtTime(0, now);
        gain.setTargetAtTime(db(P.g || 0), T, 0.5);
      }
  }
  /** Lauf zur Zeit T (Mischpult) beenden und mit der Zeitkonstante tau verklingen lassen */
  function leave(dk, T, tau) {
    dk.end = T - dk.T0;
    if (dk.P.resume) {
      const F = dk.P.form,
        n = dk.fi + (dk.sb > 2 ? 1 : 0);
      mark[dk.P.id] = [n % F.length, dk.cyc + Math.floor(n / F.length)];
    }
    for (const g of [dk.dry, dk.wet]) {
      g.gain.cancelScheduledValues(T);
      g.gain.setTargetAtTime(0, T, tau);
    }
    dk.off = T + tau * 6;
    for (const a of stage(dk.D).act)
      if (a.dk == dk && a.e > dk.off) {
        a.was = a.e;
        a.src.stop((a.e = dk.off));
      }
    if (!ending.includes(dk)) ending.push(dk);
  }
  /** Ein leave widerrufen, das noch bevorsteht */
  function back(dk) {
    const T = dk.T0 + dk.end;
    for (const g of [dk.dry, dk.wet]) {
      g.gain.cancelScheduledValues(T);
      g.gain.setTargetAtTime(db(dk.P.g || 0), T, 0.3);
    }
    for (const a of stage(dk.D).act)
      if (a.dk == dk && a.was) {
        a.src.stop((a.e = a.was));
        a.was = 0;
      }
    dk.end = Infinity;
    dk.off = 0;
    ending = ending.filter((x) => x != dk);
    return dk;
  }
  /** Kanäle eines Laufs abbauen */
  function drop(dk) {
    for (const c of dk.ch.values()) [c.in, c.pan, c.send].forEach((x) => x.disconnect());
    dk.dry.disconnect();
    dk.wet.disconnect();
  }
  /** Musik kurz zurücknehmen, damit ein Akzent durchkommt */
  function dip(D, to, t, sec) {
    if (!cur || cur.D != D) return;
    const v = db(cur.P.g || 0);
    for (const g of [cur.dry, cur.wet]) {
      g.gain.setTargetAtTime(v * to, t, 0.04);
      g.gain.setTargetAtTime(v, t + sec, 0.3);
    }
  }

  // Akzente. H: laufende Harmonie · a(Instrument, Zeit, Dauer, Ton, Stärke) · R(lo): Grundton ab lo · F(lo): Quinte ab lo
  const fifth = (H) => H.pcs[H.pcs.length > 2 ? 2 : 1] ?? H.root,
    STING = {
      __proto__: null,
      // Schiffsglocke, zwei Schläge
      round: (H, a, R, F) => {
        const m = over(fifth(H), 74);
        a("bel", 0, 2, m, 0.62);
        a("bel", 0.3, 3, m, 0.55);
        tones(H.pcs, 50, 90).slice(0, 5).forEach((x, k) => a("hrp", 0.04 + k * 0.055, 1, x, 0.42 + k * 0.03));
        a("vcp", 0, 0.5, R(38), 0.6);
      },
      attack: (H, a, R) => {
        const q = Math.min(0.2, H.beat / 3);
        a("tk1", 0, 1, 60, 0.75);
        a("tbn", 0, 0.16, R(38), 0.8);
        a("tk1", q, 1, 60, 1);
        a("bd", q, 1, 60, 0.8);
        const l = [["tbn", R(38)], ["tbn", R(38) + 7], ["tub", R(26)], ["hns", R(50) + 7], ["cbs", R(26)]];
        l.forEach(([i, m]) => a(i, q, 0.55, m, 0.9, { sw: [1, 0.7, 0.5] }));
      },
      move: (H, a, R) => {
        a("hn", 0, 0.2, R(50) + (H.root % 12 > 7 ? -5 : 7), 0.6);
        a("hn", 0.2, 0.95, R(50) + (H.root % 12 > 7 ? 0 : 12), 0.72, { sw: [0.9, 1, 0.6], leg: 1 });
        tones(H.pcs, 55, 96).slice(0, 8).forEach((x, k) => a("hrp", 0.16 + k * 0.045, 1, x, 0.4));
      },
      // Kopf des Leitmotivs: Grundton, Quinte, Oktave
      capture: (H, a, R) => {
        const r = R(55);
        [[0, 0.12, 0], [0.13, 0.12, 7], [0.26, 1, 12]].forEach(([t, d, x], k) => {
          a("tpt", t, d, r + x, 0.66 + k * 0.08);
          a("hns", t, d, r + x - 12, 0.7 + k * 0.08);
        });
        a("sn", 0, 0.2, 60, 0.6);
        a("sn", 0.13, 0.2, 60, 0.5);
        a("cra", 0.26, 2, 60, 0.55);
        a("tim", 0.26, 1, over(H.root, 38), 0.85);
        a("glo", 0.26, 2, over(H.root, 84), 0.6);
      },
      // Dasselbe rückwärts, auf der Terz hängen geblieben
      lost: (H, a, R) => {
        const r = R(43),
          third = H.pcs.includes((H.root + 4) % 12) ? 4 : 3;
        [[0, 0.24, 12], [0.24, 0.24, 7], [0.48, 1.5, third]].forEach(([t, d, x], k) => {
          a("hns", t, d, r + x, 0.6 - k * 0.04, { leg: k });
          a("vc", t, d, r + x, 0.62);
        });
        a("tim", 0.48, 1, over(H.root, 36), 0.6);
        a("tam", 0.48, 3, 60, 0.3);
      },
      kill: (H, a, R) => {
        a("tk1", 0, 1, 60, 0.85);
        a("clk", 0, 1, 60, 0.4);
        ["cbs", "vcs", "vas", "v2s", "tbn", "hns"].forEach((i, k) => {
          a(i, 0, 0.14, [R(26), R(38), R(50) + 7, over(H.pcs[1], 62), R(38), R(50)][k], 0.85);
        });
      },
      power: (H, a, R) => {
        a("cyr", 0, 0.52, 60, 0.75, { sw: [0.05, 0.3, 1] });
        a("tir", 0, 0.52, over(H.root, 38), 0.7, { sw: [0.1, 0.4, 1] });
        tones(H.sc, 62, 90).slice(0, 10).forEach((x, k) => a("v1s", k * 0.05, 0.08, x, 0.4 + k * 0.045));
        a("cra", 0.52, 3, 60, 0.75);
        a("bd", 0.52, 2, 60, 0.9);
        const l = tones(H.pcs, 50, 80);
        ["tbn", "hns", "hns", "chm", "chw", "chw"].forEach(
          (i, k) => l[k] && a(i, 0.52, 1.5, l[k], 0.74, { sw: [1, 0.85, 0.5] }),
        );
        a("tub", 0.52, 1.3, R(26), 0.8);
      },
      // Harfenwelle: steigt mit der Flut, fällt mit der Ebbe
      tide: (H, a, R) => {
        const l = tones(H.sc, 48, 93).filter((x, k) => k % 7 != 3 && k % 7 != 6).slice(0, 18);
        if (feel.tide < 0) l.reverse();
        l.forEach((x, k) => a("hrp", k * 0.05, 1, x, 0.34 + 0.2 * Math.sin((Math.PI * k) / l.length)));
        a("cyr", 0, 1, 60, 0.5, { sw: [0.05, 1, 0.1] });
        ["cb", "vc", "va"].forEach(
          (i, k) => a(i, 0, 1.9, [R(26), R(38), R(50) + 7][k], 0.55, { sw: [0.15, 1, 0.1] }),
        );
      },
      omen: (H, a, R) => {
        a("tam", 0, 6, 60, 0.75);
        a("bd", 0, 2, 60, 0.8);
        a("wal", 0.35, 6, over(H.root, 33), 0.85);
        ["tub", "tbn", "tbn", "cb", "oom", "oom"].forEach((i, k) => {
          a(i, 0.1, 3.6, [R(24), R(36), R(36) + 1, R(24), R(43), R(43) + 1][k], 0.7, { sw: [0.2, 1, 0.15] });
        });
      },
      siege: (H, a, R) => {
        const m = over(fifth(H), 67);
        [0, 1, 2, 3, 4, 5].forEach((k) => {
          a("tpt", k * 0.13, k == 5 ? 0.6 : 0.09, m + (k % 2 ? 0 : 1), 0.7 + k * 0.03);
          a("tpt", k * 0.13, k == 5 ? 0.6 : 0.09, m - 5 + (k % 2 ? 0 : 1), 0.6);
        });
        a("tir", 0, 0.9, over(H.root, 38), 0.85, { sw: [0.4, 0.8, 1] });
        a("tk1", 0.65, 1, 60, 1);
        a("tbn", 0.65, 0.7, R(38), 0.9);
        a("tub", 0.65, 0.7, R(26), 0.9);
      },
      medal: (H, a, R) => {
        const l = tones(H.pcs, 72, 100).slice(0, 5);
        l.forEach((x, k) => (a("glo", k * 0.09, 2, x, 0.6), a("cel", k * 0.09, 2, x - 12, 0.6)));
        a("hn", 0.36, 1.1, over(H.pcs[1], 55), 0.55, { sw: [0.6, 1, 0.6] });
        a("hn", 0.36, 1.1, over(H.root, 50), 0.5, { sw: [0.6, 1, 0.6] });
      },
    };
  const struck = {}, // Akzent → wann zuletzt
    // So weit tritt die Musik hinter einen Akzent zurück
    LOUD = { attack: 0.75, capture: 0.65, kill: 0.85, power: 0.6, omen: 0.5, siege: 0.6, lost: 0.75, medal: 0.8 };
  /** Akzent auf Mischpult D zur Zeit t */
  function strike(D, name, t, H) {
    if (!extra || extra.D != D) extra = start(D, FX, 0, feel);
    STING[name](
      H,
      (i, dt, ...a) => note(extra, i, t + dt, ...a),
      (lo) => over(H.root, lo),
      (lo) => over(fifth(H), lo),
    );
  }

  // ==================== 7 Schnittstelle ====================
  /** Einfacher Klangteppich (leere Quinte d–a), bis die Instrumente fertig sind */
  function veil(D) {
    if (fog) return;
    const c = D.ctx,
      g = c.createGain(),
      f = c.createBiquadFilter(),
      t = c.currentTime;
    f.type = "lowpass";
    f.frequency.value = 520;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.018, t + 1.5);
    f.connect(g);
    g.connect(D.music);
    fog = { D, g, f, l: [38, 45, 50, 57].flatMap((m) => [-5, 5].map((x) => {
      const o = c.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = hz(m);
      o.detune.value = x;
      o.connect(f);
      o.start(t);
      return o;
    })) };
  }
  function lift() {
    const { D, g, f, l } = fog,
      t = D.ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setTargetAtTime(0, t, 0.6);
    l.forEach((o) => o.stop(t + 4));
    l[0].onended = () => (g.disconnect(), f.disconnect());
    fog = null;
  }
  /** Ein Schritt des Planers. Läuft alle 100 ms; ohne freigegebenen Ton geschieht nichts. */
  function tick() {
    const D = Snd.live;
    if (dead) return sleep(), stop();
    if (!D) return void (want || sleep());
    const now = D.ctx.currentTime;
    follow(D, stage(D));
    sweep(D);
    if (cur && cur.D != D) cur = null;
    if (want) {
      const P = PIECES[pick(want.name, feel)];
      if (able(P)) change(D, now);
      else {
        // Noch nicht alle Klänge da: vorziehen, solange spielt das alte Stück oder ein Klangteppich
        ready();
        prefer(P);
        if (!cur) veil(D);
      }
    }
    if (fog && (cur || !want)) lift();
    for (const dk of cur ? [...ending, cur] : ending) {
      if (now > (dk.off || Infinity)) continue;
      // Nach einem langen Aussetzer nicht nachholen, sondern an der alten Stelle weiterspielen
      const late = now - (dk.T0 + Math.min(dk.t, dk.end));
      if (dk == cur && late > 1.5) {
        dk.T0 += late + 0.2;
        dk.q = [];
      }
      play(dk, now + LEAD - dk.T0);
    }
    ending = ending.filter((dk) => now < dk.off + 0.5 || void drop(dk));
    if (!cur && !want && !ending.length && !stage(D).act.length) sleep();
  }
  /** Wie tick, aber ein Fehler schaltet die Musik ab, statt das Spiel alle 100 ms zu stören */
  function step() {
    try {
      tick();
    } catch (x) {
      fail(x);
    }
  }
  function wake() {
    if (!timer) timer = setInterval(step, TICK);
  }
  function sleep() {
    clearInterval(timer);
    timer = 0;
  }
  function cue(name, o = {}) {
    if (dead || !pick(name, feel)) return;
    want = { name, ...o };
    ready();
    wake();
    step();
  }
  function mood(o) {
    if (!o) return { ...feel };
    feel = tidy({ ...feel, ...o });
    if (cur) {
      weigh(cur, feel, 0);
      // Seitenwechsel: Stücke mit zwei Fassungen gehen in die andere über
      if (!want && PIECES[pick(cur.name, feel)] != cur.P) want = { name: cur.name };
    }
    return { ...feel };
  }
  function sting(name) {
    const D = Snd.live;
    if (!D || dead || !STING[name]) return;
    const now = D.ctx.currentTime;
    // Drei Einnahmen im selben Augenblick klingen wie eine
    if (Math.abs(now - struck[name]) < 1.2) return;
    struck[name] = now;
    let t = now + 0.05,
      H = { ...chord("Dm", "D min"), beat: 0.6 };
    if (cur && cur.D == D && now >= cur.T0) {
      const p = now - cur.T0;
      H = harmony(cur, p + 0.1);
      // Auf die nächste Achtel warten, wenn sie nah genug ist
      const B = cur.bars.find((x) => p < x.e);
      if (B) {
        const g = H.beat / 2,
          x = B.t + Math.ceil((p + 0.04 - B.t) / g) * g - p;
        if (x < 0.17) t = now + x;
      }
    }
    if (LOUD[name]) dip(D, LOUD[name], t, 0.7);
    strike(D, name, t, H);
    wake();
  }
  function stop(sec = 2) {
    want = null;
    if (fog) lift();
    // Auch, was gerade erst verklingen soll oder als Auftakt schon bereitliegt
    for (const dk of cur ? [...ending, cur] : ending) {
      const now = dk.D.ctx.currentTime;
      if (dk == cur || dk.T0 + dk.end > now) leave(dk, now, Math.max(0.05, sec / 4));
    }
    cur = null;
  }
  /**
   * Legt alle Noten von cue zwischen from und to (Sekunden im Stück) auf das Mischpult D. Aufeinanderfolgende Fenster setzen
   * das Stück fort. at: Zeit auf D, zu der from erklingt (sonst from selbst). Vor dem Laden liefert es ein Promise.
   */
  function fill(D, name, from, to, m, at) {
    if (!loaded) return ready().then(() => loaded && fill(D, name, from, to, m, at));
    const F = tidy({ ...MOOD, ...m }),
      id = PIECES[name] ? name : pick(name, F),
      st = stage(D),
      c = D.ctx;
    let dk = st.runs.get(id);
    if (!dk || Math.abs(dk.pos - from) > 1e-6) {
      st.runs.set(id, (dk = start(D, PIECES[id], (at ?? from) - from, F)));
      dk.from = from - 0.05;
    }
    dk.pos = to;
    // Offline in Scheiben ablegen: Tausende wartende Quellen würden sonst in jedem Rechenblock mitlaufen
    const cut = c.startRendering ? 2 : Infinity;
    for (let a = from; a < to; a += cut) {
      const e = Math.min(to, a + cut),
        go = () => {
          if (m) weigh(dk, F, dk.T0 + a);
          play(dk, e);
          sweep(D);
        };
      let f = Math.floor(((dk.T0 + a - 0.6) * c.sampleRate) / 128);
      if (f < 1 || !c.suspend) {
        go();
        continue;
      }
      while (st.cuts.has(f)) f++;
      st.cuts.add(f);
      c.suspend((f * 128) / c.sampleRate).then(() => (go(), c.resume()), go);
    }
  }
  /** Notenliste statt Klang: { t, d, m, v, i, l, c: Harmonie, up: Transposition } */
  function notes(name, from, to, m) {
    const F = tidy({ ...MOOD, ...m }),
      dk = start(null, PIECES[name] || PIECES[pick(name, F)], 0, F);
    dk.from = from - 0.05;
    dk.list = [];
    play(dk, to);
    return dk.list;
  }

  return {
    ready,
    cue,
    mood,
    sting,
    stop,
    fill,
    notes,
    tick,
    /** Stelle im Stück name in s (kurz vor dem Einsatz negativ); null, wenn es nicht spielt oder der Ton steht. */
    at: (name) => (cur && cur.name == name && cur.D.ctx.state == "running" ? cur.D.ctx.currentTime - cur.T0 + cur.skip : null),
    soon(name) {
      const P = PIECES[pick(name, feel)];
      if (!P || dead) return true;
      if (able(P)) return true;
      if (loading) prefer(P);
      else next = P;
      return false;
    },
    /** Abschnitt des Stücks name, der bei Sekunde s beginnt, für cue(name, { at }). −1: Dort beginnt keiner, oder es fehlen
        noch Klänge; die werden dann vorgezogen. */
    part(name, s) {
      const P = PIECES[pick(name, feel)];
      if (dead || !P || !Snd.live) return -1;
      if (!able(P)) return ready(), prefer(P), -1;
      return outline(P).l.findIndex((x) => Math.abs(x.t - s) < 0.25);
    },
    /** Gewünschtes oder laufendes Stück */
    get now() {
      return want ? want.name : cur ? cur.name : null;
    },
    /** Titel des laufenden Stücks */
    get title() {
      return cur ? cur.P.n : "";
    },
    /** Alle Stücke: [{ cue, side: 0 beide, 1 Liga, 2 Pakt, n: Titel, sec: Dauer eines Durchlaufs }] */
    get info() {
      return Object.values(PIECES).map((P) => ({
        cue: P.id.replace(/\d$/, ""),
        side: +/\d?$/.exec(P.id)[0],
        n: P.n,
        sec: Math.round(outline(P).end),
      }));
    },
    // Werkstattzugang für Tests und Messungen
    lab: {
      jobs,
      INS,
      SET,
      Z,
      PIECES,
      STING,
      comp,
      outline,
      chord,
      voicing,
      stage,
      strike,
      note,
      get longest() {
        return longest;
      },
      get cur() {
        return cur;
      },
      get ending() {
        return ending;
      },
      get loaded() {
        return loaded;
      },
    },
  };
})();
