// Rechnet Musik oder Geräusche offline im Browser aus, misst sie und schreibt eine WAV-Datei.
//   node tests/audio.mjs out.wav --sec 20 --js "Score.fill(D, 0, 20)" [--load audio,score,sfx] [--spec out.png]
// --js läuft mit D = Mischpult (Snd.desk). Ausgabe: Spitze, Lautheit (LUFS), leiseste Sekunde, Schwerpunkt.
// Endet mit Fehler, wenn das Ergebnis übersteuert, stumm ist oder ungültige Werte enthält.
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { launch, ROOT, serve } from "./lib/chrome.mjs";

const A = process.argv.slice(2),
  opt = (k, d) => (A.includes("--" + k) ? A[A.indexOf("--" + k) + 1] : d),
  out = A[0],
  sec = +opt("sec", 10),
  load = opt("load", "audio,score,sfx").split(",");
const srv = await serve(ROOT),
  { page, close } = await launch({ w: 400, h: 300 });
let bad = 0;
try {
  await page.goto(srv.url + "tests/dev/blank.html");
  for (const f of load)
    await page.eval(`new Promise((ok, no) => { const s = document.createElement("script"); s.src = "../../tidewar/js/${f}.js"; s.onload = ok; s.onerror = () => no(new Error("${f}.js fehlt")); document.head.append(s); })`);
  const r = await page.eval(`(async () => {
    const t0 = performance.now(), b = await Snd.bounce(${sec}, async (D) => { ${opt("js", "")} }), ms = performance.now() - t0;
    const L = b.getChannelData(0), R = b.getChannelData(1), n = L.length, pcm = new Int16Array(n * 2);
    let peak = 0, nan = 0;
    const s = new Array(Math.ceil(n / 44100)).fill(0);
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(L[i]) || !Number.isFinite(R[i])) nan++;
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      s[(i / 44100) | 0] += L[i] * L[i] + R[i] * R[i];
      pcm[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767; pcm[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
    }
    const db = s.map((x) => Math.round(10 * Math.log10(x / 88200 + 1e-12)));
    const u = new Uint8Array(pcm.buffer); let str = "";
    for (let i = 0; i < u.length; i += 32768) str += String.fromCharCode(...u.subarray(i, i + 32768));
    return { peak, nan, db, ms, pcm: btoa(str) };
  })()`);
  const d = Buffer.from(r.pcm, "base64"),
    h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + d.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(44100, 24);
  h.writeUInt32LE(176400, 28);
  h.writeUInt16LE(4, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(d.length, 40);
  writeFileSync(out, Buffer.concat([h, d]));
  console.log(`Spitze ${r.peak.toFixed(3)} · gerechnet in ${Math.round(r.ms)} ms · dB je Sekunde: ${r.db.join(" ")}`);
  const m = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", out, "-af", "ebur128=framelog=quiet", "-f", "null", "-"], { encoding: "utf8" });
  const lufs = /I:\s+(-?[\d.]+) LUFS/.exec(m.stderr || "")?.[1];
  if (lufs) console.log(`Lautheit ${lufs} LUFS`);
  if (opt("spec")) execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", out, "-lavfi", "showspectrumpic=s=1200x500:mode=combined:color=intensity:scale=log:fscale=log", opt("spec")]);
  if (r.nan) bad = console.log(`FEHLER: ${r.nan} ungültige Werte`) || 1;
  if (r.peak > 0.99) bad = console.log("FEHLER: übersteuert") || 1;
  if (r.peak < 0.02) bad = console.log("FEHLER: praktisch stumm") || 1;
  if (page.errors.length) bad = console.log("FEHLER:", page.errors.join("\n")) || 1;
} finally {
  await close();
  await srv.close();
}
process.exit(bad ? 1 : 0);
