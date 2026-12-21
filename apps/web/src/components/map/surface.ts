/** Pure raster maths for the risk surface. No Leaflet and no DOM here, so it can be tested on its own. */
export type RGB = [number, number, number]
const RISK: [number, RGB][] = [[0, [20, 66, 66]], [0.2, [32, 112, 78]], [0.38, [108, 152, 62]], [0.52, [218, 200, 78]], [0.68, [232, 132, 52]], [0.84, [208, 56, 44]], [1, [150, 22, 34]]]
const LAND: [number, RGB][] = [[0, [42, 96, 70]], [0.12, [74, 128, 70]], [0.35, [168, 170, 78]], [0.7, [206, 140, 66]], [1, [176, 78, 52]]]
const SEA: [number, RGB][] = [[0, [22, 62, 78]], [0.3, [14, 40, 54]], [1, [10, 24, 36]]]
const FLOODED: [number, RGB][] = [[0, [120, 196, 222]], [0.5, [58, 134, 176]], [1, [28, 82, 128]]]

export function ramp(stops: [number, RGB][], t: number): RGB {
  const v = Math.max(0, Math.min(1, t))
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) {
    const [a, ca] = stops[i - 1], [b, cb] = stops[i], k = (v - a) / (b - a)
    return [ca[0] + (cb[0] - ca[0]) * k, ca[1] + (cb[1] - ca[1]) * k, ca[2] + (cb[2] - ca[2]) * k]
  }
  return stops[stops.length - 1][1]
}
export const riskRgb = (v: number) => ramp(RISK, v)

/** Three box passes are close to a Gaussian and cost the same at any radius. */
export function blur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius)), n = r * 2 + 1
  let a = Float32Array.from(src), b = new Float32Array(src.length)
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let x = -r; x <= r; x++) s += a[o + Math.max(0, Math.min(w - 1, x))]; for (let x = 0; x < w; x++) { b[o + x] = s / n; s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)] } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += b[Math.max(0, Math.min(h - 1, y)) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = s / n; s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x] } }
  }
  return a
}

/** Terrarium tiles store height as red*256 + green + blue/256 - 32768 metres. */
export const terrariumMetres = (r: number, g: number, b: number) => r * 256 + g + b / 256 - 32768

export interface SurfaceInput { w: number; h: number; elevation: Float32Array; exposure: Float32Array; waterLevelM?: number }
/**
 * Risk view: low ground plus nearness to risk zones and active hazards, with a contour where the level changes.
 * Water view: everything at or below the chosen water level, for illustration.
 */
export function paint({ w, h, elevation, exposure, waterLevelM }: SurfaceInput): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(new ArrayBuffer(w * h * 4)), level = new Int16Array(w * h), water = waterLevelM !== undefined
  for (let i = 0; i < w * h; i++) {
    const e = elevation[i]
    let c: RGB, l: number
    if (e <= 0) { const d = Math.min(1, -e / 14); c = ramp(SEA, d); l = -1 - Math.floor(d * 3) }
    else if (water && e <= waterLevelM) { const d = (waterLevelM - e) / Math.max(4, waterLevelM); c = ramp(FLOODED, d); l = 200 + Math.floor(d * 4) }
    else if (water) { const t = Math.sqrt(Math.min(1, e / 90)); c = ramp(LAND, t); l = Math.floor(t * 22) }
    else { const low = 1 - Math.min(1, e / 32), v = Math.min(1, 0.32 * low + 0.86 * exposure[i]); c = ramp(RISK, v); l = Math.floor(v * 20) }
    level[i] = l
    out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = 255
  }
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x
    if (level[i] === level[i + 1] && level[i] === level[i + w]) continue
    const k = level[i] < 0 && level[i + 1] < 0 && level[i + w] < 0 ? 0.82 : 0.66
    out[i * 4] *= k; out[i * 4 + 1] *= k; out[i * 4 + 2] *= k
  }
  return out
}
