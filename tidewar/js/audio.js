function tone(f, t, d, ty, v) {
  const o = ac.createOscillator(),
    a = ac.createGain();
  o.type = ty;
  o.frequency.setValueAtTime(f, t);
  a.gain.setValueAtTime(v, t);
  a.gain.exponentialRampToValueAtTime(0.001, t + d);
  o.connect(a);
  a.connect(out);
  o.start(t);
  o.stop(t + d);
}
function noise(t, d, v) {
  const n = (ac.sampleRate * d) | 0,
    b = ac.createBuffer(1, n, ac.sampleRate),
    a = b.getChannelData(0);
  for (let i = 0; i < n; i++) a[i] = Math.random() * 2 - 1;
  const s = ac.createBufferSource(),
    gn = ac.createGain();
  s.buffer = b;
  gn.gain.setValueAtTime(v, t);
  gn.gain.exponentialRampToValueAtTime(0.001, t + d);
  s.connect(gn);
  gn.connect(out);
  s.start(t);
}
function pad(f, t, d) {
  const o = ac.createOscillator(),
    fl = ac.createBiquadFilter(),
    a = ac.createGain();
  o.type = "sawtooth";
  o.frequency.value = f;
  o.detune.value = Math.random() * 14 - 7;
  fl.type = "lowpass";
  fl.frequency.value = 700;
  a.gain.setValueAtTime(0.001, t);
  a.gain.linearRampToValueAtTime(0.03, t + 0.6);
  a.gain.setValueAtTime(0.03, t + d - 0.5);
  a.gain.linearRampToValueAtTime(0.001, t + d);
  o.connect(fl);
  fl.connect(a);
  a.connect(out);
  o.start(t);
  o.stop(t + d);
}
function brass(f, t, d) {
  [-6, 6].forEach((c) => {
    const o = ac.createOscillator(),
      fl = ac.createBiquadFilter(),
      a = ac.createGain();
    o.type = "sawtooth";
    o.frequency.value = f;
    o.detune.value = c;
    fl.type = "lowpass";
    fl.frequency.setValueAtTime(500, t);
    fl.frequency.exponentialRampToValueAtTime(2600, t + 0.12);
    fl.frequency.exponentialRampToValueAtTime(900, t + d);
    a.gain.setValueAtTime(0.001, t);
    a.gain.linearRampToValueAtTime(0.06, t + 0.05);
    a.gain.setValueAtTime(0.05, t + d * 0.7);
    a.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(fl);
    fl.connect(a);
    a.connect(out);
    o.start(t);
    o.stop(t + d);
  });
}
function music() {
  clearInterval(tmr);
  if (!mus || !ac) return;
  let nt = ac.currentTime + 0.1;
  tmr = setInterval(() => {
    while (nt < ac.currentTime + 0.3) {
      const i = step % 64,
        b = i >> 3,
        s = i % 8;
      if (s == 0) {
        CH[b].forEach((m) => pad(fq(m), nt, ST * 8));
        tone(fq(BAS[b]), nt, ST * 3.5, "sawtooth", 0.07);
      }
      if (s == 4) tone(fq(BAS[b]), nt, ST * 3, "sawtooth", 0.06);
      if (MS[i]) brass(fq(MS[i][0]), nt, MS[i][1] * ST * 0.95);
      if (s % 2) tone(fq(CH[b][s % 3] + 24), nt, 0.4, "triangle", 0.03);
      if (s == 0) timp(nt, 0.5);
      if (s == 3) timp(nt, 0.22);
      if (s == 6) timp(nt, 0.3);
      if (i == 0) noise(nt, 1.6, 0.05);
      nt += ST;
      step++;
    }
  }, 60);
}
function sfx(k) {
  if (!ac) return;
  const t = ac.currentTime;
  if (k == "s") {
    noise(t, 0.14, 0.18);
    tone(220, t, 0.12, "sawtooth", 0.05);
  }
  if (k == "b") {
    noise(t, 0.5, 0.3);
    tone(90, t, 0.4, "sawtooth", 0.15);
  }
  if (k == "m") tone(330, t, 0.05, "square", 0.03);
  if (k == "c") [523, 659, 784].forEach((f, i) => tone(f, t + i * 0.08, 0.15, "square", 0.05));
}
