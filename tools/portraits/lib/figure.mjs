// Setzt aus Kopf und Kleidung eine Figur zusammen und beantwortet die Fragen des Strahlrechners.
import { rot, turn, smax } from "./sdf.mjs";
import { makeHead, neckOf, BASE } from "./head.mjs";

/**
 * Eine Figur (Dateien in figures/) besteht aus:
 *   dims    Maße des Kopfes, soweit sie von BASE in head.mjs abweichen
 *   pose    yaw/pitch/roll des Kopfes, turn/lean des Rumpfs im Bogenmaß, up: Rumpf höher,
 *           S Bildpunkte je Einheit, cx/cy Bildort der Augenlinie
 *   head    (x, y, z, put, skull, shade)  Haar, Mütze, Brille …; skull ist der nackte Kopf, shade: nur Schattenwurf
 *   body    (x, y, z, put, part, neck)    Kleidung; part ist die Lage, die gerade entsteht, oder "all" für Schatten
 *           put(Abstand, Stoff) meldet eine Form an, die nächste gewinnt
 *   layers  Lagen von hinten nach vorn (body head front), je Lage die Stoffe in Zeichenreihenfolge mit ihren Tonstufen,
 *           siehe USUAL in tones.mjs; pal nimmt die Farben eines anderen Stoffs
 *   light   nur wenn das Licht anders fällt: Richtungen für head und body, soft (kleiner = weichere Schatten)
 *   rimX    Gegenlicht erst rechts von diesem Bildpunkt (sonst 120)
 */
const LIGHT = { head: [-0.55, 0.62, 0.62], body: [-0.8, 0.46, 0.44], soft: 14 }; // von links oben vorn

/** Die vollständigen Maße des Kopfes */
export const measure = (fig) => ({ ...BASE, ...fig.dims });

/**
 * Abstandsfelder einer Lage: map die Lage selbst, all alles, was Schatten wirft; mat() nennt nach map(…) den Stoff.
 */
export function field(fig, layer) {
  const P = measure(fig),
    { pose } = fig,
    skull = makeHead(P),
    H = rot(pose.yaw, pose.pitch, pose.roll),
    B = rot(pose.turn, 0, pose.lean),
    light = { ...LIGHT, ...fig.light };
  let d = 0,
    mat = "";
  const put = (e, k) => {
    if (e < d) {
      d = e;
      mat = k;
    }
  };
  // Kopf und Rumpf drehen sich um verschiedene Punkte: Kinnansatz und Brustbein
  const head = (X, Y, Z, shade) => {
    const [x, y, z] = turn(H, X, Y + 0.5, Z + 0.15);
    d = 99;
    fig.head(x, y - 0.5, z - 0.15, put, skull(x, y - 0.5, z - 0.15), shade);
    return d;
  };
  const body = (X, Y, Z, part) => {
    const [x, y, z] = turn(B, X, Y + 2 - pose.up, Z + 0.4),
      neck = neckOf(x, y - 2, z - 0.4, P);
    d = 99;
    if (part != "front") put(smax(neck, y - 2 + 0.8, 0.05), "skin");
    fig.body(x, y - 2, z - 0.4, put, part, neck);
    return d;
  };
  return {
    map: layer == "head" ? (x, y, z) => head(x, y, z, false) : (x, y, z) => body(x, y, z, layer),
    all: (x, y, z) => Math.min(head(x, y, z, true), body(x, y, z, "all")),
    mat: () => mat,
    key: layer == "head" ? light.head : light.body,
    soft: light.soft,
    pose,
  };
}

// ---------- Übliche Tonstufen ----------
/** Haut im Gesicht und am Hals */
export const FACE = { t: [0.11, 0.28, 0.48, 0.8], base: 3, r: 3.4, tol: 1.45, rim: true, under: 4.5 };
export const NECK = { t: [-1, 0.28, 0.5, 0.78], base: 2, tol: 1.45 };
/** Rock oder Mantel: große ruhige Flächen, Glanzlichter nur, wenn sie groß sind */
export const COAT = {
  t: [0.12, 0.28, 0.5, 0.84], base: 3, rim: true, under: 4.5, min: 8, tmin: [8, 60, 160, 500, 2500],
};
/** Filz und Leder von Mützen; heller Stoff ohne tiefste Stufe; Metall mit hartem Glanz */
export const FELT = { t: [0.14, 0.28, 0.48, 0.76], base: 3 };
export const PALE = { t: [-1, 0.28, 0.5, 0.78], base: 3 };
export const METAL = { t: [0.2, 0.2, 0.5, 0.8], base: 3, r: 1.2, min: 5 };
