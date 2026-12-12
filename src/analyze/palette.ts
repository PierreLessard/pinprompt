import sharp from "sharp";

export type Swatch = { hex: string; share: number; lab: [number, number, number] };

export function srgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let y = (R * 0.2126 + G * 0.7152 + B * 0.0722) / 1.0;
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  [x, y, z] = [f(x), f(y), f(z)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function labToHex(L: number, a: number, b: number): string {
  let y = (L + 16) / 116, x = a / 500 + y, z = y - b / 200;
  const inv = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  x = inv(x) * 0.95047; y = inv(y) * 1.0; z = inv(z) * 1.08883;
  let R = x * 3.2406 + y * -1.5372 + z * -0.4986;
  let G = x * -0.9689 + y * 1.8758 + z * 0.0415;
  let B = x * 0.0557 + y * -0.204 + z * 1.057;
  const gam = (c: number) => { c = c > 0.0031308 ? 1.055 * c ** (1 / 2.4) - 0.055 : 12.92 * c; return Math.max(0, Math.min(255, Math.round(c * 255))); };
  return "#" + [gam(R), gam(G), gam(B)].map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** Weighted k-means in Lab. points: [L,a,b,weight][] */
export function kmeans(points: number[][], k: number, iters = 20): Swatch[] {
  if (points.length === 0) return [];
  k = Math.min(k, points.length);
  // k-means++ seeding
  const centers: number[][] = [points[Math.floor(points.length / 2)]!.slice(0, 3)];
  while (centers.length < k) {
    let best = -1, bi = 0;
    for (let i = 0; i < points.length; i += Math.max(1, Math.floor(points.length / 2000))) {
      const d = Math.min(...centers.map((c) => dist2(c, points[i]!)));
      if (d > best) { best = d; bi = i; }
    }
    centers.push(points[bi]!.slice(0, 3));
  }
  const assign = new Array<number>(points.length).fill(0);
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < points.length; i++) {
      let bd = Infinity, bc = 0;
      for (let c = 0; c < centers.length; c++) { const d = dist2(centers[c]!, points[i]!); if (d < bd) { bd = d; bc = c; } }
      assign[i] = bc;
    }
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < points.length; i++) {
      const w = points[i]![3] ?? 1, s = sums[assign[i]!]!;
      s[0]! += points[i]![0]! * w; s[1]! += points[i]![1]! * w; s[2]! += points[i]![2]! * w; s[3]! += w;
    }
    for (let c = 0; c < centers.length; c++) {
      const s = sums[c]!;
      if (s[3]! > 0) centers[c] = [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!];
    }
  }
  const total = points.reduce((a, p) => a + (p[3] ?? 1), 0);
  const weights = centers.map(() => 0);
  for (let i = 0; i < points.length; i++) weights[assign[i]!]! += points[i]![3] ?? 1;
  return centers
    .map((c, i) => ({ lab: c as [number, number, number], hex: labToHex(c[0]!, c[1]!, c[2]!), share: weights[i]! / total }))
    .filter((s) => s.share > 0.005)
    .sort((a, b) => b.share - a.share);
}

function dist2(a: number[], b: number[]) {
  return (a[0]! - b[0]!) ** 2 + (a[1]! - b[1]!) ** 2 + (a[2]! - b[2]!) ** 2;
}

export async function imagePalette(input: Buffer | string, k = 6): Promise<Swatch[]> {
  const { data, info } = await sharp(input).resize(80, 80, { fit: "inside" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const pts: number[][] = [];
  for (let i = 0; i < data.length; i += info.channels) {
    const [L, a, b] = srgbToLab(data[i]!, data[i + 1]!, data[i + 2]!);
    pts.push([L, a, b, 1]);
  }
  return kmeans(pts, k);
}

/** Merge many per-pin palettes into one board palette. */
export function mergePalettes(palettes: Swatch[][], k = 8): Swatch[] {
  const pts = palettes.flatMap((p) => p.map((s) => [...s.lab, s.share]));
  return kmeans(pts, k, 30);
}
