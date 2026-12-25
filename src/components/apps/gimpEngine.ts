// Pure pixel-level image manipulation engine for GIMP (GNU Image Manipulation Program)

export type BlendMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export const BLEND_MODE_OPTIONS: { value: BlendMode; label: string }[] = [
  { value: 'source-over', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'darken', label: 'Darken only' },
  { value: 'lighten', label: 'Lighten only' },
  { value: 'color-dodge', label: 'Dodge' },
  { value: 'color-burn', label: 'Burn' },
  { value: 'hard-light', label: 'Hard light' },
  { value: 'soft-light', label: 'Soft light' },
  { value: 'difference', label: 'Difference' },
  { value: 'exclusion', label: 'Exclusion' },
  { value: 'hue', label: 'HSV Hue' },
  { value: 'saturation', label: 'HSV Saturation' },
  { value: 'color', label: 'HSL Color' },
  { value: 'luminosity', label: 'Luminosity' },
];

export type AdjustmentId =
  | 'brightness-contrast'
  | 'hue-saturation'
  | 'levels'
  | 'color-balance'
  | 'curves'
  | 'threshold'
  | 'posterize'
  | 'colorize'
  | 'gaussian-blur'
  | 'sharpen'
  | 'pixelate'
  | 'vignette'
  | 'noise'
  | 'chromatic'
  | 'glow'
  | 'scanlines'
  | 'drop-shadow'
  | 'rotate-arbitrary';

export interface AdjustmentParams {
  brightness: number; // -100..100
  contrast: number; // -100..100
  hue: number; // -180..180
  saturation: number; // -100..100
  lightness: number; // -100..100
  inBlack: number; // 0..254
  gamma: number; // 0.2..3.0
  inWhite: number; // 1..255
  cbRed: number; // -100..100
  cbGreen: number; // -100..100
  cbBlue: number; // -100..100
  curveLow: number; // 0..255
  curveMid: number; // 0..255
  curveHigh: number; // 0..255
  threshold: number; // 0..255
  posterize: number; // 2..16
  colorizeHue: number; // 0..360
  colorizeSat: number; // 0..100
  blurRadius: number; // 1..24
  sharpenAmount: number; // 0..5
  pixelSize: number; // 2..48
  vignetteStrength: number; // 0..100
  noiseAmount: number; // 0..100
  chromaticShift: number; // 1..24
  glowStrength: number; // 0..100
  scanlineGap: number; // 2..8
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowBlur: number;
  rotateAngle: number; // -180..180
}

export const DEFAULT_ADJUSTMENT_PARAMS: AdjustmentParams = {
  brightness: 0,
  contrast: 0,
  hue: 0,
  saturation: 0,
  lightness: 0,
  inBlack: 0,
  gamma: 1,
  inWhite: 255,
  cbRed: 0,
  cbGreen: 0,
  cbBlue: 0,
  curveLow: 64,
  curveMid: 128,
  curveHigh: 192,
  threshold: 128,
  posterize: 4,
  colorizeHue: 210,
  colorizeSat: 45,
  blurRadius: 4,
  sharpenAmount: 1.5,
  pixelSize: 10,
  vignetteStrength: 55,
  noiseAmount: 25,
  chromaticShift: 6,
  glowStrength: 45,
  scanlineGap: 3,
  shadowOffsetX: 8,
  shadowOffsetY: 10,
  shadowBlur: 12,
  rotateAngle: 15,
};

function clamp(v: number, lo = 0, hi = 255): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full || '000000', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((x) => clamp(Math.round(x)).toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hue2rgb(p: number, q: number, t: number): number {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = l * 255;
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    hue2rgb(p, q, h + 1 / 3) * 255,
    hue2rgb(p, q, h) * 255,
    hue2rgb(p, q, h - 1 / 3) * 255,
  ];
}

export function cloneImageData(src: ImageData): ImageData {
  return new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
}

// Build 256-entry smooth curve lookup table from 5 control points (0, 64, 128, 192, 255)
export function buildCurveLUT(low: number, mid: number, high: number): Uint8Array {
  const lut = new Uint8Array(256);
  const pts: [number, number][] = [
    [0, 0],
    [64, low],
    [128, mid],
    [192, high],
    [255, 255],
  ];
  for (let x = 0; x < 256; x++) {
    let i = 0;
    while (i < pts.length - 2 && x > pts[i + 1][0]) i++;
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const t = (x - p1[0]) / Math.max(1, p2[0] - p1[0]);
    const t2 = t * t;
    const t3 = t2 * t;
    // Catmull-Rom spline interpolation
    const y =
      0.5 *
      (2 * p1[1] +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
    lut[x] = clamp(Math.round(y));
  }
  return lut;
}

export function applyConvolution(
  src: ImageData,
  kernel: number[],
  divisor = 1,
  bias = 0
): ImageData {
  const w = src.width;
  const h = src.height;
  const s = src.data;
  const out = new Uint8ClampedArray(s.length);
  const kSize = Math.round(Math.sqrt(kernel.length));
  const half = Math.floor(kSize / 2);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let ky = 0; ky < kSize; ky++) {
        const sy = Math.min(h - 1, Math.max(0, y + ky - half));
        for (let kx = 0; kx < kSize; kx++) {
          const sx = Math.min(w - 1, Math.max(0, x + kx - half));
          const si = (sy * w + sx) * 4;
          const wt = kernel[ky * kSize + kx];
          r += s[si] * wt;
          g += s[si + 1] * wt;
          b += s[si + 2] * wt;
        }
      }
      const di = (y * w + x) * 4;
      out[di] = clamp(r / divisor + bias);
      out[di + 1] = clamp(g / divisor + bias);
      out[di + 2] = clamp(b / divisor + bias);
      out[di + 3] = s[di + 3];
    }
  }
  return new ImageData(out, w, h);
}

// Fast separable box-blur approximation of Gaussian blur (2 passes)
export function applyGaussianBlur(src: ImageData, radius: number): ImageData {
  const r = Math.max(1, Math.min(24, Math.round(radius)));
  const w = src.width;
  const h = src.height;
  let curr = new Uint8ClampedArray(src.data);
  let tmp = new Uint8ClampedArray(curr.length);

  for (let pass = 0; pass < 2; pass++) {
    // Horizontal
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x < w; x++) {
        let sr = 0, sg = 0, sb = 0, sa = 0, cnt = 0;
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(w - 1, x + r);
        for (let xi = x0; xi <= x1; xi++) {
          const i = row + xi * 4;
          sr += curr[i];
          sg += curr[i + 1];
          sb += curr[i + 2];
          sa += curr[i + 3];
          cnt++;
        }
        const di = row + x * 4;
        tmp[di] = sr / cnt;
        tmp[di + 1] = sg / cnt;
        tmp[di + 2] = sb / cnt;
        tmp[di + 3] = sa / cnt;
      }
    }
    // Vertical
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        let sr = 0, sg = 0, sb = 0, sa = 0, cnt = 0;
        const y0 = Math.max(0, y - r);
        const y1 = Math.min(h - 1, y + r);
        for (let yi = y0; yi <= y1; yi++) {
          const i = (yi * w + x) * 4;
          sr += tmp[i];
          sg += tmp[i + 1];
          sb += tmp[i + 2];
          sa += tmp[i + 3];
          cnt++;
        }
        const di = (y * w + x) * 4;
        curr[di] = sr / cnt;
        curr[di + 1] = sg / cnt;
        curr[di + 2] = sb / cnt;
        curr[di + 3] = sa / cnt;
      }
    }
  }
  return new ImageData(curr, w, h);
}

export function applySobelEdges(src: ImageData): ImageData {
  const w = src.width;
  const h = src.height;
  const s = src.data;
  const out = new Uint8ClampedArray(s.length);
  const gxK = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
  const gyK = [-1, -2, -1, 0, 0, 0, 1, 2, 1];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let gx = 0;
      let gy = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const sy = Math.min(h - 1, Math.max(0, y + ky));
        for (let kx = -1; kx <= 1; kx++) {
          const sx = Math.min(w - 1, Math.max(0, x + kx));
          const si = (sy * w + sx) * 4;
          const lum = 0.299 * s[si] + 0.587 * s[si + 1] + 0.114 * s[si + 2];
          const k = (ky + 1) * 3 + (kx + 1);
          gx += lum * gxK[k];
          gy += lum * gyK[k];
        }
      }
      const mag = clamp(Math.sqrt(gx * gx + gy * gy));
      const di = (y * w + x) * 4;
      out[di] = mag;
      out[di + 1] = mag;
      out[di + 2] = mag;
      out[di + 3] = s[di + 3];
    }
  }
  return new ImageData(out, w, h);
}

export function applyEmboss(src: ImageData): ImageData {
  return applyConvolution(src, [-2, -1, 0, -1, 1, 1, 0, 1, 2], 1, 128);
}

export function applyDesaturate(src: ImageData): ImageData {
  const out = cloneImageData(src);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = lum;
  }
  return out;
}

export function applyInvert(src: ImageData): ImageData {
  const out = cloneImageData(src);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 255 - d[i];
    d[i + 1] = 255 - d[i + 1];
    d[i + 2] = 255 - d[i + 2];
  }
  return out;
}

export function applySepia(src: ImageData): ImageData {
  const out = cloneImageData(src);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    d[i] = clamp(r * 0.393 + g * 0.769 + b * 0.189);
    d[i + 1] = clamp(r * 0.349 + g * 0.686 + b * 0.168);
    d[i + 2] = clamp(r * 0.272 + g * 0.534 + b * 0.131);
  }
  return out;
}

export function applyAutoStretchContrast(src: ImageData): ImageData {
  const out = cloneImageData(src);
  const d = out.data;
  let rMin = 255, gMin = 255, bMin = 255;
  let rMax = 0, gMax = 0, bMax = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 10) continue;
    if (d[i] < rMin) rMin = d[i];
    if (d[i] > rMax) rMax = d[i];
    if (d[i + 1] < gMin) gMin = d[i + 1];
    if (d[i + 1] > gMax) gMax = d[i + 1];
    if (d[i + 2] < bMin) bMin = d[i + 2];
    if (d[i + 2] > bMax) bMax = d[i + 2];
  }
  const rSpan = Math.max(1, rMax - rMin);
  const gSpan = Math.max(1, gMax - gMin);
  const bSpan = Math.max(1, bMax - bMin);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = ((d[i] - rMin) / rSpan) * 255;
    d[i + 1] = ((d[i + 1] - gMin) / gSpan) * 255;
    d[i + 2] = ((d[i + 2] - bMin) / bSpan) * 255;
  }
  return out;
}

export function applyAdjustment(
  src: ImageData,
  id: AdjustmentId,
  params: AdjustmentParams
): ImageData {
  const w = src.width;
  const h = src.height;

  switch (id) {
    case 'brightness-contrast': {
      const out = cloneImageData(src);
      const d = out.data;
      const bOff = params.brightness * 2.55;
      const cVal = params.contrast * 2.55;
      const factor = (259 * (cVal + 255)) / (255 * (259 - cVal));
      for (let i = 0; i < d.length; i += 4) {
        d[i] = clamp(factor * (d[i] + bOff - 128) + 128);
        d[i + 1] = clamp(factor * (d[i + 1] + bOff - 128) + 128);
        d[i + 2] = clamp(factor * (d[i + 2] + bOff - 128) + 128);
      }
      return out;
    }

    case 'hue-saturation': {
      const out = cloneImageData(src);
      const d = out.data;
      const hShift = params.hue / 360;
      const sScale = 1 + params.saturation / 100;
      const lShift = params.lightness / 100;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        let [hh, ss, ll] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
        hh = (hh + hShift + 1) % 1;
        ss = Math.max(0, Math.min(1, ss * sScale));
        ll = Math.max(0, Math.min(1, ll + lShift * (lShift > 0 ? 1 - ll : ll)));
        const [nr, ng, nb] = hslToRgb(hh, ss, ll);
        d[i] = clamp(nr);
        d[i + 1] = clamp(ng);
        d[i + 2] = clamp(nb);
      }
      return out;
    }

    case 'levels': {
      const out = cloneImageData(src);
      const d = out.data;
      const low = Math.min(254, params.inBlack);
      const high = Math.max(low + 1, params.inWhite);
      const invGamma = 1 / Math.max(0.15, params.gamma);
      const lut = new Uint8Array(256);
      for (let v = 0; v < 256; v++) {
        const norm = Math.max(0, Math.min(1, (v - low) / (high - low)));
        lut[v] = clamp(Math.round(Math.pow(norm, invGamma) * 255));
      }
      for (let i = 0; i < d.length; i += 4) {
        d[i] = lut[d[i]];
        d[i + 1] = lut[d[i + 1]];
        d[i + 2] = lut[d[i + 2]];
      }
      return out;
    }

    case 'color-balance': {
      const out = cloneImageData(src);
      const d = out.data;
      const dr = params.cbRed * 1.4;
      const dg = params.cbGreen * 1.4;
      const db = params.cbBlue * 1.4;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = clamp(d[i] + dr);
        d[i + 1] = clamp(d[i + 1] + dg);
        d[i + 2] = clamp(d[i + 2] + db);
      }
      return out;
    }

    case 'curves': {
      const out = cloneImageData(src);
      const d = out.data;
      const lut = buildCurveLUT(params.curveLow, params.curveMid, params.curveHigh);
      for (let i = 0; i < d.length; i += 4) {
        d[i] = lut[d[i]];
        d[i + 1] = lut[d[i + 1]];
        d[i + 2] = lut[d[i + 2]];
      }
      return out;
    }

    case 'threshold': {
      const out = cloneImageData(src);
      const d = out.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const v = lum >= params.threshold ? 255 : 0;
        d[i] = d[i + 1] = d[i + 2] = v;
      }
      return out;
    }

    case 'posterize': {
      const out = cloneImageData(src);
      const d = out.data;
      const levels = Math.max(2, Math.round(params.posterize));
      const step = 255 / (levels - 1);
      for (let i = 0; i < d.length; i += 4) {
        d[i] = Math.round(Math.round(d[i] / step) * step);
        d[i + 1] = Math.round(Math.round(d[i + 1] / step) * step);
        d[i + 2] = Math.round(Math.round(d[i + 2] / step) * step);
      }
      return out;
    }

    case 'colorize': {
      const out = cloneImageData(src);
      const d = out.data;
      const hh = params.colorizeHue / 360;
      const ss = params.colorizeSat / 100;
      for (let i = 0; i < d.length; i += 4) {
        const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        const [nr, ng, nb] = hslToRgb(hh, ss, lum);
        d[i] = clamp(nr);
        d[i + 1] = clamp(ng);
        d[i + 2] = clamp(nb);
      }
      return out;
    }

    case 'gaussian-blur':
      return applyGaussianBlur(src, params.blurRadius);

    case 'sharpen': {
      const a = params.sharpenAmount;
      return applyConvolution(src, [0, -a, 0, -a, 1 + 4 * a, -a, 0, -a, 0], 1, 0);
    }

    case 'pixelate': {
      const size = Math.max(2, Math.round(params.pixelSize));
      const out = cloneImageData(src);
      const d = out.data;
      for (let y = 0; y < h; y += size) {
        for (let x = 0; x < w; x += size) {
          let sr = 0, sg = 0, sb = 0, sa = 0, cnt = 0;
          for (let py = y; py < Math.min(h, y + size); py++) {
            for (let px = x; px < Math.min(w, x + size); px++) {
              const i = (py * w + px) * 4;
              sr += d[i];
              sg += d[i + 1];
              sb += d[i + 2];
              sa += d[i + 3];
              cnt++;
            }
          }
          const mr = sr / cnt, mg = sg / cnt, mb = sb / cnt, ma = sa / cnt;
          for (let py = y; py < Math.min(h, y + size); py++) {
            for (let px = x; px < Math.min(w, x + size); px++) {
              const i = (py * w + px) * 4;
              d[i] = mr;
              d[i + 1] = mg;
              d[i + 2] = mb;
              d[i + 3] = ma;
            }
          }
        }
      }
      return out;
    }

    case 'vignette': {
      const out = cloneImageData(src);
      const d = out.data;
      const cx = w / 2;
      const cy = h / 2;
      const maxD = Math.sqrt(cx * cx + cy * cy);
      const strength = params.vignetteStrength / 100;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.sqrt(dx * dx + dy * dy) / maxD;
          const vig = 1 - Math.pow(dist, 2.2) * strength * 0.92;
          const i = (y * w + x) * 4;
          d[i] = clamp(d[i] * vig);
          d[i + 1] = clamp(d[i + 1] * vig);
          d[i + 2] = clamp(d[i + 2] * vig);
        }
      }
      return out;
    }

    case 'noise': {
      const out = cloneImageData(src);
      const d = out.data;
      const amt = params.noiseAmount * 1.6;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const n = (Math.random() - 0.5) * amt;
        d[i] = clamp(d[i] + n);
        d[i + 1] = clamp(d[i + 1] + n);
        d[i + 2] = clamp(d[i + 2] + n);
      }
      return out;
    }

    case 'chromatic': {
      const shift = Math.round(params.chromaticShift);
      const s = src.data;
      const out = new Uint8ClampedArray(s.length);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const xr = Math.min(w - 1, Math.max(0, x + shift));
          const xb = Math.min(w - 1, Math.max(0, x - shift));
          const di = (y * w + x) * 4;
          out[di] = s[(y * w + xr) * 4];
          out[di + 1] = s[di + 1];
          out[di + 2] = s[(y * w + xb) * 4 + 2];
          out[di + 3] = s[di + 3];
        }
      }
      return new ImageData(out, w, h);
    }

    case 'glow': {
      const blur = applyGaussianBlur(src, 8);
      const s = src.data;
      const b = blur.data;
      const out = new Uint8ClampedArray(s.length);
      const mix = params.glowStrength / 100;
      for (let i = 0; i < s.length; i += 4) {
        // Screen blend glow layer onto source
        out[i] = clamp(s[i] + ((255 - (255 - s[i]) * (255 - b[i]) / 255) - s[i]) * mix);
        out[i + 1] = clamp(s[i + 1] + ((255 - (255 - s[i + 1]) * (255 - b[i + 1]) / 255) - s[i + 1]) * mix);
        out[i + 2] = clamp(s[i + 2] + ((255 - (255 - s[i + 2]) * (255 - b[i + 2]) / 255) - s[i + 2]) * mix);
        out[i + 3] = s[i + 3];
      }
      return new ImageData(out, w, h);
    }

    case 'scanlines': {
      const out = cloneImageData(src);
      const d = out.data;
      const gap = Math.max(2, Math.round(params.scanlineGap));
      for (let y = 0; y < h; y++) {
        if (y % gap !== 0) continue;
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          d[i] *= 0.62;
          d[i + 1] *= 0.62;
          d[i + 2] *= 0.62;
        }
      }
      return out;
    }

    default:
      return cloneImageData(src);
  }
}

export function floodFill(
  img: ImageData,
  startX: number,
  startY: number,
  fillHex: string,
  tolerance: number,
  alpha = 255
): ImageData {
  const w = img.width;
  const h = img.height;
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return img;

  const out = cloneImageData(img);
  const d = out.data;
  const si = (sy * w + sx) * 4;
  const tr = d[si], tg = d[si + 1], tb = d[si + 2], ta = d[si + 3];
  const [fr, fg, fb] = hexToRgb(fillHex);

  if (Math.abs(tr - fr) < 1 && Math.abs(tg - fg) < 1 && Math.abs(tb - fb) < 1 && ta === alpha) {
    return out;
  }

  const tolSq = tolerance * tolerance * 3;
  const visited = new Uint8Array(w * h);
  const stack: number[] = [sx, sy];

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const p = y * w + x;
    if (visited[p]) continue;
    const i = p * 4;
    const dr = d[i] - tr;
    const dg = d[i + 1] - tg;
    const db = d[i + 2] - tb;
    const da = d[i + 3] - ta;
    if (dr * dr + dg * dg + db * db + da * da > tolSq) continue;

    visited[p] = 1;
    d[i] = fr;
    d[i + 1] = fg;
    d[i + 2] = fb;
    d[i + 3] = alpha;

    stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
  }
  return out;
}

// Compute bounding box of fuzzy/magic-wand selection from seed pixel
export function fuzzySelectBounds(
  img: ImageData,
  startX: number,
  startY: number,
  tolerance: number
): { x: number; y: number; w: number; h: number } | null {
  const w = img.width;
  const h = img.height;
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return null;

  const d = img.data;
  const si = (sy * w + sx) * 4;
  const tr = d[si], tg = d[si + 1], tb = d[si + 2], ta = d[si + 3];
  const tolSq = tolerance * tolerance * 3;
  const visited = new Uint8Array(w * h);
  const stack: number[] = [sx, sy];
  let minX = sx, maxX = sx, minY = sy, maxY = sy;

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const p = y * w + x;
    if (visited[p]) continue;
    const i = p * 4;
    const dr = d[i] - tr;
    const dg = d[i + 1] - tg;
    const db = d[i + 2] - tb;
    const da = d[i + 3] - ta;
    if (dr * dr + dg * dg + db * db + da * da > tolSq) continue;
    visited[p] = 1;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
  }
  return { x: minX, y: minY, w: Math.max(1, maxX - minX + 1), h: Math.max(1, maxY - minY + 1) };
}

export function drawStarPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  points = 5
) {
  const innerR = outerR * 0.45;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / points) * i - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}
