import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';

const ROOT = process.cwd();
const CONFIG_PATH = path.join(ROOT, 'character.config.json');
const userCfg = fs.existsSync(CONFIG_PATH)
  ? JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
  : {};

const CFG = {
  name: userCfg.name || 'CYBER PUPPET // IP STUDIO',
  rawDir: userCfg.rawDir || 'raw-assets',
  files: {
    headBase: 'layer_head_base',
    frontHair: 'layer_front_hair',
    backHair: 'layer_back_hair',
    visor: 'layer_visor',
    torso: 'layer_torso_only',
    arms: 'layer_arms_only',
    ...(userCfg.files || {}),
  },
  features: {
    defringeDarkJacket: true,
    extractGoldEarring: true,
    crownDoodle: true,
    ...(userCfg.features || {}),
  },
  colors: {
    pantsBase: [39, 36, 45],
    shoeUpper: [33, 31, 40],
    shoeTongue: [124, 74, 210],
    shoeSoleAccent: [72, 232, 255],
    crownStroke: [255, 118, 28],
    ...(userCfg.colors || {}),
  },
  visorEyes: {
    rightX: 356.5,
    leftX: 506.5,
    y: 420.0,
    ...(userCfg.visorEyes || {}),
  },
};

const RAW_DIR = path.join(ROOT, CFG.rawDir);
const OUT_MODEL_DIR = path.join(ROOT, 'public', 'model');
const OUT_PARTS_DIR = path.join(OUT_MODEL_DIR, 'parts');
const PREVIEW_DIR = path.join(ROOT, 'preview-out');

fs.mkdirSync(OUT_PARTS_DIR, { recursive: true });
fs.mkdirSync(PREVIEW_DIR, { recursive: true });

for (const f of fs.readdirSync(OUT_PARTS_DIR)) {
  if (f.endsWith('.png')) fs.unlinkSync(path.join(OUT_PARTS_DIR, f));
}

const W = 864;
const SHEET_H = 1152;
const H = 1460;

function createEmpty(w = W, h = H) {
  const png = new PNG({ width: w, height: h });
  png.data.fill(0);
  return png;
}

function clonePng(src) {
  const out = new PNG({ width: src.width, height: src.height });
  src.data.copy(out.data);
  return out;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Load PNG or JPEG (at any resolution) and bilinear-resample onto the canonical 864x1152 upper sheet
 * placed at the top of the 864x1460 full-body canvas.
 */
function resolveInputFile(baseName) {
  const candidates = path.extname(baseName)
    ? [baseName]
    : [`${baseName}.png`, `${baseName}.jpg`, `${baseName}.jpeg`];
  for (const cand of candidates) {
    const p = path.join(RAW_DIR, cand);
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`Missing required layer image in ${RAW_DIR}: tried ${candidates.join(', ')}`);
}

function decodeImageFile(filePath) {
  const buf = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') {
    const dec = jpeg.decode(buf, { useTArray: true });
    return { width: dec.width, height: dec.height, data: dec.data };
  }
  const png = PNG.sync.read(buf);
  return { width: png.width, height: png.height, data: png.data };
}

function loadImageOntoFullCanvas(baseName) {
  const filePath = resolveInputFile(baseName);
  const raw = decodeImageFile(filePath);
  const full = createEmpty(W, H);
  for (let i = 0; i < W * H; i++) {
    full.data[i * 4] = 255;
    full.data[i * 4 + 1] = 255;
    full.data[i * 4 + 2] = 255;
    full.data[i * 4 + 3] = 255;
  }

  // Exact copy if already canonical 864x1152; otherwise smooth bilinear resize to 864x1152
  const targetH = raw.width === W && raw.height === H ? H : SHEET_H;
  if (raw.width === W && raw.height === targetH) {
    for (let y = 0; y < targetH; y++) {
      for (let x = 0; x < W; x++) {
        const si = (y * raw.width + x) * 4;
        const di = (y * W + x) * 4;
        full.data[di] = raw.data[si];
        full.data[di + 1] = raw.data[si + 1];
        full.data[di + 2] = raw.data[si + 2];
        full.data[di + 3] = raw.data[si + 3];
      }
    }
    return full;
  }

  const sxRatio = (raw.width - 1) / Math.max(1, W - 1);
  const syRatio = (raw.height - 1) / Math.max(1, targetH - 1);
  for (let y = 0; y < targetH; y++) {
    const sy = y * syRatio;
    const y0 = Math.floor(sy);
    const y1 = Math.min(raw.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < W; x++) {
      const sx = x * sxRatio;
      const x0 = Math.floor(sx);
      const x1 = Math.min(raw.width - 1, x0 + 1);
      const fx = sx - x0;
      const i00 = (y0 * raw.width + x0) * 4;
      const i10 = (y0 * raw.width + x1) * 4;
      const i01 = (y1 * raw.width + x0) * 4;
      const i11 = (y1 * raw.width + x1) * 4;
      const di = (y * W + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = raw.data[i00 + c] * (1 - fx) + raw.data[i10 + c] * fx;
        const bot = raw.data[i01 + c] * (1 - fx) + raw.data[i11 + c] * fx;
        full.data[di + c] = Math.round(top * (1 - fy) + bot * fy);
      }
    }
  }
  return full;
}

function removeWhiteMatte(src, extraSeeds = [], removeAllInteriorWhite = false) {
  const out = clonePng(src);
  const w = src.width;
  const h = src.height;
  const bg = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const isNearWhite = (x, y, thresh = 238, chromaMax = 18) => {
    const i = (y * w + x) * 4;
    const r = src.data[i];
    const g = src.data[i + 1];
    const b = src.data[i + 2];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    return mn >= thresh && mx - mn <= chromaMax;
  };

  const push = (x, y) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (bg[p]) return;
    if (!isNearWhite(x, y, 232, 22)) return;
    bg[p] = 1;
    queue[tail++] = p;
  };

  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }
  for (const [sx, sy] of extraSeeds) push(sx, sy);

  if (removeAllInteriorWhite) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (isNearWhite(x, y, 224, 24)) push(x, y);
      }
    }
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) push(x - 1, y);
    if (x < w - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < h - 1) push(x, y + 1);
  }

  const dist = new Uint8Array(w * h);
  dist.fill(9);
  for (let i = 0; i < w * h; i++) if (bg[i]) dist[i] = 0;
  for (let pass = 1; pass <= 3; pass++) {
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (dist[p] > pass) {
          if (
            dist[p - 1] === pass - 1 ||
            dist[p + 1] === pass - 1 ||
            dist[p - w] === pass - 1 ||
            dist[p + w] === pass - 1
          ) {
            dist[p] = pass;
          }
        }
      }
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const i = p * 4;
      if (bg[p]) {
        out.data[i] = 0;
        out.data[i + 1] = 0;
        out.data[i + 2] = 0;
        out.data[i + 3] = 0;
        continue;
      }
      const d = dist[p];
      if (d <= 2) {
        const r = out.data[i];
        const g = out.data[i + 1];
        const b = out.data[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 185) {
          const alpha = clamp((248 - lum) / 68, 0, 1);
          if (alpha < 0.04) {
            out.data[i] = 0;
            out.data[i + 1] = 0;
            out.data[i + 2] = 0;
            out.data[i + 3] = 0;
          } else {
            const invA = 1 / Math.max(0.22, alpha);
            out.data[i] = clamp(Math.round((r - (1 - alpha) * 255) * invA), 0, 255);
            out.data[i + 1] = clamp(Math.round((g - (1 - alpha) * 255) * invA), 0, 255);
            out.data[i + 2] = clamp(Math.round((b - (1 - alpha) * 255) * invA), 0, 255);
            out.data[i + 3] = Math.round(alpha * 255);
          }
        } else if (d === 1) {
          const whiteness = clamp((lum - 140) / 115, 0, 0.4);
          if (whiteness > 0) {
            const a = 1 - whiteness;
            out.data[i] = clamp(Math.round((r - whiteness * 255) / a), 0, 255);
            out.data[i + 1] = clamp(Math.round((g - whiteness * 255) / a), 0, 255);
            out.data[i + 2] = clamp(Math.round((b - whiteness * 255) / a), 0, 255);
            out.data[i + 3] = Math.round(a * 255);
          }
        }
      }
    }
  }
  return out;
}

function maskCopy(src, weightFn) {
  const out = createEmpty(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const i = (y * src.width + x) * 4;
      const a = src.data[i + 3];
      if (a === 0) continue;
      const w = clamp(weightFn(x, y, src.data[i], src.data[i + 1], src.data[i + 2], a), 0, 1);
      if (w <= 0.002) continue;
      out.data[i] = src.data[i];
      out.data[i + 1] = src.data[i + 1];
      out.data[i + 2] = src.data[i + 2];
      out.data[i + 3] = Math.round(a * w);
    }
  }
  return out;
}

function findBBox(png, alphaThreshold = 6) {
  let minX = png.width, minY = png.height, maxX = -1, maxY = -1;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      if (png.data[(y * png.width + x) * 4 + 3] > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function cropAndSave(png, id, pad = 8) {
  const rawBox = findBBox(png, 4);
  const x0 = Math.max(0, rawBox.x - pad);
  const y0 = Math.max(0, rawBox.y - pad);
  const x1 = Math.min(png.width - 1, rawBox.x + rawBox.w - 1 + pad);
  const y1 = Math.min(png.height - 1, rawBox.y + rawBox.h - 1 + pad);
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const cropped = createEmpty(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((y0 + y) * png.width + (x0 + x)) * 4;
      const di = (y * w + x) * 4;
      cropped.data[di] = png.data[si];
      cropped.data[di + 1] = png.data[si + 1];
      cropped.data[di + 2] = png.data[si + 2];
      cropped.data[di + 3] = png.data[si + 3];
    }
  }
  fs.writeFileSync(path.join(OUT_PARTS_DIR, `${id}.png`), PNG.sync.write(cropped));
  return { src: `./model/parts/${id}.png`, bounds: { x: x0, y: y0, w, h }, rawBox };
}

function blendOver(dst, src, opacity = 1) {
  for (let y = 0; y < dst.height; y++) {
    for (let x = 0; x < dst.width; x++) {
      const i = (y * dst.width + x) * 4;
      const sa = (src.data[i + 3] / 255) * opacity;
      if (sa <= 0.001) continue;
      const da = dst.data[i + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0.001) continue;
      for (let c = 0; c < 3; c++) {
        dst.data[i + c] = clamp(
          Math.round((src.data[i + c] * sa + dst.data[i + c] * da * (1 - sa)) / outA),
          0,
          255
        );
      }
      dst.data[i + 3] = clamp(Math.round(outA * 255), 0, 255);
    }
  }
}

function sdCapsule(px, py, ax, ay, bx, by, r) {
  const pax = px - ax, pay = py - ay, bax = bx - ax, bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}

function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdArcHappy(px, py, cx, cy, rx, ry, thickness) {
  const nx = (px - cx) / rx;
  if (Math.abs(nx) > 1.35) return 999;
  const cnx = clamp(nx, -1, 1);
  return Math.hypot(px - (cx + cnx * rx), py - (cy + (cnx * cnx - 0.55) * ry)) - thickness;
}

function sdFourStar(px, py, cx, cy, radius) {
  const dx = Math.abs(px - cx) / radius;
  const dy = Math.abs(py - cy) / radius;
  const val = Math.pow(Math.pow(dx + 1e-4, 0.56) + Math.pow(dy + 1e-4, 0.56), 1 / 0.56);
  return (val - 1.0) * radius * 0.45;
}

function drawGlowSDF(sdfFn, coreRGB = [178, 250, 255], glowRGB = [62, 224, 255], glowRadius = 11) {
  const png = createEmpty(W, H);
  for (let y = 340; y < 500; y++) {
    for (let x = 240; x < 624; x++) {
      const d = sdfFn(x, y);
      if (d > glowRadius) continue;
      const coreAlpha = clamp(0.5 - d * 0.85, 0, 1);
      const glowAlpha = Math.exp(-Math.max(0, d) / (glowRadius * 0.34)) * 0.58;
      const a = clamp(Math.max(coreAlpha, glowAlpha), 0, 1);
      if (a <= 0.005) continue;
      const mixCore = clamp(coreAlpha * 1.15, 0, 1);
      const i = (y * W + x) * 4;
      png.data[i] = Math.round(glowRGB[0] * (1 - mixCore) + coreRGB[0] * mixCore);
      png.data[i + 1] = Math.round(glowRGB[1] * (1 - mixCore) + coreRGB[1] * mixCore);
      png.data[i + 2] = Math.round(glowRGB[2] * (1 - mixCore) + coreRGB[2] * mixCore);
      png.data[i + 3] = Math.round(a * 255);
    }
  }
  return png;
}

/**
 * Synthesize golden 2.65-head chibi streetwear BAGGY WIDE-LEG CARGO PANTS + wide chunky skate/cyber sneakers!
 * Replaces skinny tight leggings with relaxed, stacked wide-leg techwear silhouette matching the oversized hoodie:
 * - Jacket hem spans x = 249..615 (width 366px), y = 1072
 * - Baggy cargo legs span y = 1025..1396 (~324px visible below jacket hem = 0.65 head unit!)
 * - Each baggy pant leg is ~142px wide (halfW 66..73px with stacked ankle drape + 3D side cargo pocket!),
 *   filling out ~324px across the lower body so upper & lower volumes match harmoniously!
 */
function buildProportionedLeg(hipX, sideSign, isBack = false) {
  const out = createEmpty(W, H);
  // Hip at y=1042, baggy stacked pant leg y=1024..1312, wide cuff y=1300..1326, wide chunky sneaker y=1318..1398
  for (let y = 1020; y <= 1406; y++) {
    for (let x = Math.round(hipX - 102); x <= Math.round(hipX + 102); x++) {
      const i = (y * W + x) * 4;

      // 1. Baggy Wide-Leg Streetwear Cargo Pant (y = 1024..1312, 288px tall, lush wide silhouette!)
      if (y <= 1316) {
        const t = clamp((y - 1024) / 288, 0, 1);
        const cx = hipX + sideSign * (t * 6.5);

        // Baggy parachute/cargo silhouette: starts 65px half-width at hip, swells outward to ~73px through
        // mid-leg cargo pocket & stacked lower folds, then gathers smoothly at the ankle cuff (t > 0.86)!
        const baggySwell = Math.sin(Math.pow(t, 0.78) * Math.PI) * 9.5;
        const stackWave1 = Math.exp(-Math.pow((y - 1236) / 22, 2)) * 4.2;
        const stackWave2 = Math.exp(-Math.pow((y - 1278) / 18, 2)) * 5.0;
        const ankleGather = -smoothstep(0.84, 1.0, t) * 14.0;
        // 3D outer box-cargo pocket bump on outer thigh/knee (y = 1125..1225)
        const isOuterSide = (x - cx) * sideSign > 0;
        const cargoBump =
          isOuterSide && y > 1118 && y < 1232
            ? Math.sin(clamp((y - 1118) / 114, 0, 1) * Math.PI) * 6.5
            : 0;

        const halfW = 64 + baggySwell + stackWave1 + stackWave2 + ankleGather + cargoBump;
        const dPant = sdRoundedBox(x, y, cx, 1168, halfW, 144, 24);

        if (dPant < 1.2) {
          const a = clamp(0.62 - dPant * 0.82, 0, 1);
          const nx = clamp((x - cx) / Math.max(1, halfW), -1, 1);
          const nz = Math.sqrt(Math.max(0.06, 1 - nx * nx));

          // Soft 2.5D vinyl studio shading (slightly lighter charcoal-slate #2A2733 so pants separate cleanly from #201E26 jacket!)
          const keyLight = clamp(-nx * 0.30 + nz * 0.88, 0, 1);
          const rimLight = Math.pow(1 - nz, 2.1) * 0.48;
          const hemAO = 0.68 + 0.32 * smoothstep(1064, 1118, y);
          const innerAO = 1 - 0.20 * clamp(-nx * sideSign, 0, 1);

          // Stacked baggy fabric drape folds near knee & ankle (authentic loose cargo cloth!)
          const fold1 = 1 - 0.17 * Math.exp(-Math.pow((y - 1218 + nx * sideSign * 10) / 5.5, 2)) * nz;
          const fold2 = 1 - 0.19 * Math.exp(-Math.pow((y - 1262 - nx * sideSign * 8) / 5.0, 2)) * nz;
          const fold3 = 1 - 0.15 * Math.exp(-Math.pow((y - 1294 + nx * sideSign * 6) / 4.2, 2)) * nz;
          const foldHighlight1 = 0.10 * Math.exp(-Math.pow((y - 1244 - nx * sideSign * 8) / 7.0, 2)) * nz;
          const foldHighlight2 = 0.11 * Math.exp(-Math.pow((y - 1280 + nx * sideSign * 6) / 6.0, 2)) * nz;

          // Side 3D cargo pocket flap & vertical seam stitch (smoothly feathered for 2.5D vinyl look)
          const pocketMaskX =
            smoothstep(0.18, 0.28, nx * sideSign) * (1 - smoothstep(0.86, 0.95, nx * sideSign));
          const pocketMaskY = smoothstep(1126, 1134, y) * (1 - smoothstep(1216, 1226, y));
          const pocketMask = pocketMaskX * pocketMaskY;
          const flapLift = !isBack
            ? pocketMask * (0.04 + 0.08 * (1 - smoothstep(1148, 1156, y)))
            : pocketMask * 0.04;
          const flapCrease = !isBack
            ? 1 - 0.18 * pocketMaskX * Math.exp(-Math.pow((y - 1154) / 2.4, 2))
            : 1.0;
          const outerSeam = Math.exp(-Math.pow((nx - sideSign * 0.58) / 0.038, 2)) * 0.11;

          const shade =
            (0.55 + keyLight * 0.54 + rimLight + outerSeam + foldHighlight1 + foldHighlight2 + flapLift) *
            hemAO *
            innerAO *
            fold1 *
            fold2 *
            fold3 *
            flapCrease;

          const [pr, pg, pb] = CFG.colors.pantsBase;
          out.data[i] = clamp(Math.round(pr * shade), 12, 230);
          out.data[i + 1] = clamp(Math.round(pg * shade), 12, 230);
          out.data[i + 2] = clamp(Math.round(pb * shade), 15, 235);
          out.data[i + 3] = Math.round(a * 255);
        }
      }

      // 2. Wide Gathered Elastic Cargo Cuff (y = 1298..1328)
      if (y >= 1296 && y <= 1330) {
        const cx = hipX + sideSign * 6.8;
        const dCuff = sdRoundedBox(x, y, cx, 1313, 52, 14, 8);
        if (dCuff < 1.2) {
          const a = clamp(0.62 - dCuff * 0.82, 0, 1);
          const nx = clamp((x - cx) / 52, -1, 1);
          const nz = Math.sqrt(Math.max(0.06, 1 - nx * nx));
          const rib = 0.92 + 0.08 * Math.sin((x - cx) * 0.95);
          const shade = (0.48 + nz * 0.52) * rib;
          const r = clamp(Math.round(33 * shade), 13, 74);
          const g = clamp(Math.round(30 * shade), 12, 68);
          const b = clamp(Math.round(40 * shade), 16, 84);
          if (a > 0.01) {
            const prevA = out.data[i + 3] / 255;
            const mixA = a + prevA * (1 - a);
            out.data[i] = Math.round((r * a + out.data[i] * prevA * (1 - a)) / mixA);
            out.data[i + 1] = Math.round((g * a + out.data[i + 1] * prevA * (1 - a)) / mixA);
            out.data[i + 2] = Math.round((b * a + out.data[i + 2] * prevA * (1 - a)) / mixA);
            out.data[i + 3] = Math.round(mixA * 255);
          }
        }
      }

      // 3. Wide Chunky Chibi Skate / Cyber Sneaker (y = 1316..1398, halfW up to 64px to anchor baggy pants!)
      if (y >= 1314 && y <= 1402) {
        const shoeCx = hipX + sideSign * (isBack ? 7.5 : 10.5);
        const sy = clamp((y - 1318) / 78, 0, 1);
        const halfW = 50 + Math.sin(Math.min(1, sy * 1.25) * (Math.PI * 0.5)) * 15;
        const dShoe = sdRoundedBox(x, y, shoeCx, 1358, halfW, 39, 20);
        if (dShoe < 1.2) {
          const a = clamp(0.65 - dShoe * 0.85, 0, 1);
          const nx = clamp((x - shoeCx) / Math.max(1, halfW), -1, 1);
          const nz = Math.sqrt(Math.max(0.06, 1 - nx * nx));

          let r, g, b;
          const soleCurveY = 1375 - (1 - nx * nx) * 3.5;
          if (y >= soleCurveY) {
            if (y >= 1391) {
              const s = 0.55 + nz * 0.42;
              r = Math.round(24 * s);
              g = Math.round(25 * s);
              b = Math.round(32 * s);
            } else {
              const midT = clamp((y - soleCurveY) / 16, 0, 1);
              const s = (0.72 + nz * 0.26) * (1 - midT * 0.18);
              r = clamp(Math.round(198 * s), 105, 226);
              g = clamp(Math.round(204 * s), 110, 232);
              b = clamp(Math.round(218 * s), 120, 244);

              const pillD = sdCapsule(
                x,
                y,
                shoeCx + sideSign * 13,
                soleCurveY + 7.2,
                shoeCx + sideSign * 34,
                soleCurveY + 7.2,
                2.6
              );
              if (pillD < 5.2) {
                const [ar, ag, ab] = CFG.colors.shoeSoleAccent;
                const glow = Math.pow(clamp(1 - Math.max(0, pillD) / 5.2, 0, 1), 1.35);
                r = Math.round(r * (1 - glow) + ar * glow);
                g = Math.round(g * (1 - glow) + ag * glow);
                b = Math.round(b * (1 - glow) + ab * glow);
              }
            }
          } else if (isBack) {
            const heelLoop =
              (1 - smoothstep(0.11, 0.18, Math.abs(nx))) *
              smoothstep(1321, 1325, y) *
              (1 - smoothstep(1344, 1349, y));
            const heelCounter =
              (1 - smoothstep(0.62, 0.72, Math.abs(nx))) * smoothstep(1344, 1350, y);
            const s = 0.54 + nz * 0.48;
            const baseR = 30 * s + heelCounter * 10 * s;
            const baseG = 28 * s + heelCounter * 10 * s;
            const baseB = 37 * s + heelCounter * 13 * s;
            r = clamp(Math.round(baseR * (1 - heelLoop) + 128 * s * heelLoop), 12, 195);
            g = clamp(Math.round(baseG * (1 - heelLoop) + 76 * s * heelLoop), 11, 130);
            b = clamp(Math.round(baseB * (1 - heelLoop) + 216 * s * heelLoop), 15, 245);
          } else {
            const tongueMask =
              (1 - smoothstep(0.28, 0.37, Math.abs(nx - sideSign * 0.04))) *
              smoothstep(1321, 1326, y) *
              (1 - smoothstep(1352, 1358, y));
            const laceBandMask =
              (1 - smoothstep(0.34, 0.43, Math.abs(nx - sideSign * 0.04))) *
              (Math.exp(-Math.pow((y - 1334) / 2.6, 2)) + Math.exp(-Math.pow((y - 1345) / 2.6, 2)));
            const laceMask = clamp(laceBandMask, 0, 1);
            const mudguardSeam = Math.exp(-Math.pow((y - (1356 + nx * nx * 5)) / 1.8, 2)) * 0.16;
            const toeGloss =
              Math.exp(-Math.pow((nx + 0.15) / 0.34, 2) - Math.pow((y - 1362) / 6.5, 2)) * 0.28;

            const [sur, sug, sub] = CFG.colors.shoeUpper;
            const [str, stg, stb] = CFG.colors.shoeTongue;
            const s = (0.52 + nz * 0.48) * (1 - mudguardSeam);
            let ur = sur * s + toeGloss * 52;
            let ug = sug * s + toeGloss * 56;
            let ub = sub * s + toeGloss * 70;

            if (tongueMask > 0.01) {
              const ts = 0.56 + nz * 0.46;
              ur = ur * (1 - tongueMask) + str * ts * tongueMask;
              ug = ug * (1 - tongueMask) + stg * ts * tongueMask;
              ub = ub * (1 - tongueMask) + stb * ts * tongueMask;
            }
            if (laceMask > 0.01) {
              const ls = 0.48 + nz * 0.46;
              ur = ur * (1 - laceMask * 0.88) + 25 * ls * (laceMask * 0.88);
              ug = ug * (1 - laceMask * 0.88) + 24 * ls * (laceMask * 0.88);
              ub = ub * (1 - laceMask * 0.88) + 32 * ls * (laceMask * 0.88);
            }

            r = clamp(Math.round(ur), 13, 210);
            g = clamp(Math.round(ug), 12, 185);
            b = clamp(Math.round(ub), 16, 242);
          }

          if (a > 0.01) {
            const prevA = out.data[i + 3] / 255;
            const mixA = a + prevA * (1 - a);
            out.data[i] = Math.round((r * a + out.data[i] * prevA * (1 - a)) / mixA);
            out.data[i + 1] = Math.round((g * a + out.data[i + 1] * prevA * (1 - a)) / mixA);
            out.data[i + 2] = Math.round((b * a + out.data[i + 2] * prevA * (1 - a)) / mixA);
            out.data[i + 3] = Math.round(mixA * 255);
          }
        }
      }
    }
  }
  return out;
}

/**
 * Sample median chest fabric RGB from `torso` so dark-fabric defringing adapts
 * to any dark jacket color (charcoal, navy, deep violet, forest green, etc.).
 */
function sampleTorsoFabricRgb(png) {
  let sr = 0, sg = 0, sb = 0, cnt = 0;
  for (let y = 720; y <= 840; y += 3) {
    for (let x = 315; x <= 385; x += 3) {
      const i = (y * png.width + x) * 4;
      if (png.data[i + 3] > 220) {
        sr += png.data[i];
        sg += png.data[i + 1];
        sb += png.data[i + 2];
        cnt++;
      }
    }
  }
  if (cnt === 0) return [35, 32, 40];
  return [Math.round(sr / cnt), Math.round(sg / cnt), Math.round(sb / cnt)];
}

/**
 * Remove white-background anti-aliased grey halo along dark fabric edges
 * using the sampled jacket color (skipped automatically for light/white jackets).
 */
function defringeDarkEdges(png, maxY, baseRgb, skipCenterZipper = false) {
  const [br, bg, bb] = baseRgb;
  const baseLum = 0.299 * br + 0.587 * bg + 0.114 * bb;
  if (!CFG.features.defringeDarkJacket || baseLum > 115) return png;

  const out = clonePng(png);
  const w = png.width;
  const h = Math.min(png.height, maxY);
  const lumThreshold = baseLum + 14;
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      if (skipCenterZipper && Math.abs(x - 431.5) < 26) continue;
      const i = (y * w + x) * 4;
      const a = png.data[i + 3];
      if (a < 8) continue;
      let nearEdge = false;
      for (let dy = -2; dy <= 2 && !nearEdge; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (png.data[((y + dy) * w + (x + dx)) * 4 + 3] < 45) {
            nearEdge = true;
            break;
          }
        }
      }
      if (!nearEdge) continue;
      const lum = 0.299 * png.data[i] + 0.587 * png.data[i + 1] + 0.114 * png.data[i + 2];
      if (lum > lumThreshold) {
        const f = clamp((255 - lum) / Math.max(20, 255 - baseLum), 0, 1);
        out.data[i] = br;
        out.data[i + 1] = bg;
        out.data[i + 2] = bb;
        out.data[i + 3] = Math.min(a, Math.round(f * 255));
      }
    }
  }
  return out;
}

console.log(`1. Loading character layers from ${CFG.rawDir}/ onto ${W}x${H} canvas...`);
const headClean = removeWhiteMatte(loadImageOntoFullCanvas(CFG.files.headBase));
const torsoRaw = removeWhiteMatte(loadImageOntoFullCanvas(CFG.files.torso), [[432, 590]]);
const jacketRgb = sampleTorsoFabricRgb(torsoRaw);
const torsoClean = defringeDarkEdges(torsoRaw, 1080, jacketRgb, true);
const armsClean = defringeDarkEdges(
  removeWhiteMatte(loadImageOntoFullCanvas(CFG.files.arms), [], true),
  952,
  jacketRgb,
  false
);
// Match spherical shoulder caps (y=600..720) to sampled jacket color and feather inner-top cap rim
if (CFG.features.defringeDarkJacket) {
  const [jr, jg, jb] = jacketRgb;
  for (let y = 598; y <= 720; y++) {
    for (let x = 232; x <= 632; x++) {
      const i = (y * W + x) * 4;
      if (armsClean.data[i + 3] < 8) continue;
      const dR = Math.hypot(x - 295, y - 654);
      const dL = Math.hypot(x - 568, y - 654);
      const capFactor = clamp(1 - Math.min(dR, dL) / 64, 0, 1);
      if (capFactor > 0) {
        const mix = capFactor * 0.72;
        armsClean.data[i] = Math.round(armsClean.data[i] * (1 - mix) + jr * mix);
        armsClean.data[i + 1] = Math.round(armsClean.data[i + 1] * (1 - mix) + jg * mix);
        armsClean.data[i + 2] = Math.round(armsClean.data[i + 2] * (1 - mix) + jb * mix);
      }
      if (y < 650) {
        const innerDist = Math.abs(x - 431.5);
        const topTrim = (1 - smoothstep(615, 650, y)) * (1 - smoothstep(104, 134, innerDist));
        if (topTrim > 0.01) {
          armsClean.data[i + 3] = Math.round(armsClean.data[i + 3] * (1 - topTrim));
        }
      }
    }
  }
}
const frontHairClean = removeWhiteMatte(loadImageOntoFullCanvas(CFG.files.frontHair), [[432, 420]], true);
const backHairClean = removeWhiteMatte(loadImageOntoFullCanvas(CFG.files.backHair), [], true);
const visorClean = removeWhiteMatte(loadImageOntoFullCanvas(CFG.files.visor));

console.log('2. Building 28 precision full-body 2D puppet layers...');
const faceCX = 431.5;

const faceBase = maskCopy(headClean, (x, y) => {
  if (y > 562) return 0;
  const jawKeep = 1 - smoothstep(553, 560, y);
  const tY = clamp((y - 385) / 120, 0, 1);
  const cheekHalfW = 180 - tY * tY * 50;
  const earRegion = smoothstep(385, 405, y) * (1 - smoothstep(495, 512, y));
  const earCut = earRegion > 0 ? 1 - earRegion * smoothstep(cheekHalfW - 4, cheekHalfW + 5, Math.abs(x - faceCX)) : 1;
  return jawKeep * earCut;
});

const earringR = CFG.features.extractGoldEarring
  ? maskCopy(headClean, (x, y, r, g, b) => {
      if (x < 258 || x > 280 || y < 467 || y > 492) return 0;
      return r > 165 && g > 115 && b < 110 && r - b > 65 ? 1 : 0;
    })
  : createEmpty(W, H);

const earR = maskCopy(headClean, (x, y) => (y < 388 || y > 508 || x > 296 ? 0 : 1 - smoothstep(276, 294, x)));
for (let y = 468; y <= 490; y++) {
  for (let x = 260; x <= 278; x++) {
    const i = (y * W + x) * 4;
    if (earringR.data[i + 3] > 20) {
      const si = ((y - 16) * W + x) * 4;
      if (earR.data[si + 3] > 180) {
        earR.data[i] = earR.data[si];
        earR.data[i + 1] = earR.data[si + 1];
        earR.data[i + 2] = earR.data[si + 2];
      }
    }
  }
}

const earL = maskCopy(headClean, (x, y) => (y < 388 || y > 508 || x < 567 ? 0 : smoothstep(569, 587, x)));

const bodyNeck = maskCopy(headClean, (x, y) => (y < 550 ? 0 : smoothstep(550, 558, y)));
for (let y = 516; y <= 558; y++) {
  const taper = smoothstep(516, 530, y);
  for (let x = 382; x <= 481; x++) {
    const si = (562 * W + x) * 4;
    const di = (y * W + x) * 4;
    if (headClean.data[si + 3] > 150) {
      const shade = 0.94 + 0.06 * ((y - 516) / 42);
      bodyNeck.data[di] = Math.round(headClean.data[si] * shade);
      bodyNeck.data[di + 1] = Math.round(headClean.data[si + 1] * shade);
      bodyNeck.data[di + 2] = Math.round(headClean.data[si + 2] * shade);
      bodyNeck.data[di + 3] = Math.round(headClean.data[si + 3] * taper);
    }
  }
}

const neckShadow = createEmpty(W, H);
for (let y = 542; y <= 586; y++) {
  for (let x = 376; x <= 486; x++) {
    const nx = (x - faceCX) / 52;
    const dy = y - (562 - nx * nx * 10);
    if (dy < -12 || dy > 22) continue;
    const a = (1 - smoothstep(2, 20, dy)) * smoothstep(-12, -2, dy) * (1 - smoothstep(0.75, 1.05, Math.abs(nx)));
    if (a <= 0.01) continue;
    const i = (y * W + x) * 4;
    neckShadow.data[i] = 152;
    neckShadow.data[i + 1] = 102;
    neckShadow.data[i + 2] = 94;
    neckShadow.data[i + 3] = Math.round(a * 145);
  }
}

// Clean sleeveless torso + rear collar arch from Nano Banana 3 layer_torso_only.png!
const isRearCollarArch = (x, y) => {
  if (y > 588 || x < 348 || x > 515) return 0;
  return smoothstep(348, 366, x) * (1 - smoothstep(497, 515, x)) * (1 - smoothstep(578, 588, y));
};

const jacketCollarBack = maskCopy(torsoClean, (x, y) => {
  if (y > 590 || x < 332 || x > 532) return 0;
  return (1 - smoothstep(574, 590, y)) * smoothstep(334, 352, x) * (1 - smoothstep(511, 529, x));
});

const jacketTorso = maskCopy(torsoClean, (x, y) => {
  const noBackCollar = 1 - isRearCollarArch(x, y);
  if (y > 645 && y < 745) {
    const t = Math.sin(((y - 645) / 100) * Math.PI);
    const inset = t * 4;
    const trimL = smoothstep(240 + inset, 250 + inset, x);
    const trimR = 1 - smoothstep(613 - inset, 623 - inset, x);
    return noBackCollar * trimL * trimR;
  }
  return noBackCollar;
});

const zipperPull = maskCopy(torsoClean, (x, y, r, g, b) => {
  if (x < 421 || x > 442 || y < 642 || y > 690) return 0;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 72 ? smoothstep(70, 95, lum) : 0;
});

const armR = maskCopy(armsClean, (x) => (x < 432 ? 1 : 0));
const armL = maskCopy(armsClean, (x) => (x >= 432 ? 1 : 0));

const legR = buildProportionedLeg(346, -1, false);
const legL = buildProportionedLeg(517, 1, false);

const backHair = backHairClean;
const ahoge = maskCopy(frontHairClean, (x, y) =>
  y > 152 || x < 305 || x > 530
    ? 0
    : (1 - smoothstep(126, 150, y)) * smoothstep(305, 325, x) * (1 - smoothstep(505, 528, x))
);
const hairSideR = maskCopy(frontHairClean, (x, y) =>
  x > 316 || y < 210 ? 0 : smoothstep(210, 265, y) * (1 - smoothstep(278, 314, x))
);
const hairSideL = maskCopy(frontHairClean, (x, y) =>
  x < 546 || y < 210 ? 0 : smoothstep(210, 265, y) * smoothstep(548, 584, x)
);
const hairBangs = maskCopy(frontHairClean, (x, y) => {
  const trimSideR = y > 265 ? smoothstep(262, 294, x) : 1;
  const trimSideL = y > 265 ? 1 - smoothstep(568, 600, x) : 1;
  const trimAhoge = x > 320 && x < 512 ? smoothstep(108, 134, y) : 1;
  return trimSideR * trimSideL * trimAhoge;
});

// Visor & glowing LEDs
const visorBody = visorClean;
const visorGlint = createEmpty(W, H);
for (let y = 370; y <= 468; y++) {
  for (let x = 258; x <= 606; x++) {
    const i = (y * W + x) * 4;
    const maskA = visorBody.data[i + 3] / 255;
    if (maskA <= 0.02) continue;
    const d1 = Math.abs(x - 318 + (y - 418) * 0.38);
    const d2 = Math.abs(x - 536 + (y - 418) * 0.38);
    const a = clamp(
      Math.exp(-(d1 * d1) / (2 * 16 * 16)) * 0.52 +
        Math.exp(-(d2 * d2) / (2 * 26 * 26)) * 0.28 +
        Math.exp(-Math.pow((y - 383) / 7, 2)) * 0.3,
      0,
      0.72
    );
    if (a <= 0.01) continue;
    visorGlint.data[i] = 225;
    visorGlint.data[i + 1] = 244;
    visorGlint.data[i + 2] = 255;
    visorGlint.data[i + 3] = Math.round(a * maskA * 255);
  }
}

const eyeRx = CFG.visorEyes.rightX;
const eyeLx = CFG.visorEyes.leftX;
const eyeY = CFG.visorEyes.y;
const ledEyeR = drawGlowSDF((x, y) => sdCapsule(x, y, eyeRx, eyeY - 16, eyeRx, eyeY + 16, 10));
const ledEyeL = drawGlowSDF((x, y) => sdCapsule(x, y, eyeLx, eyeY - 16, eyeLx, eyeY + 16, 10));
const ledExprHappy = drawGlowSDF((x, y) =>
  Math.min(sdArcHappy(x, y, eyeRx, eyeY + 2, 24, 20, 5.2), sdArcHappy(x, y, eyeLx, eyeY + 2, 24, 20, 5.2))
);
const ledExprWinkR = drawGlowSDF((x, y) =>
  Math.min(
    sdCapsule(x, y, eyeRx - 16, eyeY - 14, eyeRx + 14, eyeY, 5.2),
    sdCapsule(x, y, eyeRx + 14, eyeY, eyeRx - 16, eyeY + 14, 5.2)
  )
);
const ledExprStarry = drawGlowSDF(
  (x, y) => Math.min(sdFourStar(x, y, eyeRx, eyeY, 30), sdFourStar(x, y, eyeLx, eyeY, 30)),
  [230, 254, 255],
  [78, 232, 255],
  14
);
const ledExprTsun = drawGlowSDF((x, y) =>
  Math.min(
    sdCapsule(x, y, eyeRx - 20, eyeY - 8, eyeRx + 18, eyeY + 6, 6.2),
    sdCapsule(x, y, eyeLx + 20, eyeY - 8, eyeLx - 18, eyeY + 6, 6.2)
  )
);
const ledVoiceWave = drawGlowSDF(
  (x, y) => {
    const heights = [6, 11, 17, 13, 21, 14, 18, 10, 6];
    const startX = faceCX - (8 * 14) / 2;
    let minD = 999;
    for (let b = 0; b < 9; b++) {
      const bx = startX + b * 14;
      const bh = heights[b];
      const d = sdCapsule(x, y, bx, eyeY + 14 - bh * 0.5, bx, eyeY + 14 + bh * 0.5, 3.2);
      if (d < minD) minD = d;
    }
    return minD;
  },
  [185, 252, 255],
  [52, 224, 255],
  9
);

const crownDoodle = createEmpty(W, H);
if (CFG.features.crownDoodle) {
  const [cr, cg, cb] = CFG.colors.crownStroke;
  const crownPts = [
    [574, 118], [586, 70], [608, 100], [634, 62], [642, 106], [672, 82], [656, 132], [574, 118],
  ];
  for (let y = 42; y <= 156; y++) {
    for (let x = 550; x <= 696; x++) {
      let minD = 999;
      for (let s = 0; s < crownPts.length - 1; s++) {
        const d = sdCapsule(x, y, crownPts[s][0], crownPts[s][1], crownPts[s + 1][0], crownPts[s + 1][1], 4.2);
        if (d < minD) minD = d;
      }
      if (minD > 9) continue;
      const coreA = clamp(0.5 - minD * 0.85, 0, 1);
      const a = clamp(Math.max(coreA, Math.exp(-Math.max(0, minD) / 3.4) * 0.36), 0, 1);
      if (a <= 0.01) continue;
      const i = (y * W + x) * 4;
      crownDoodle.data[i] = clamp(Math.round(cr + coreA * 12), 0, 255);
      crownDoodle.data[i + 1] = clamp(Math.round(cg + coreA * 22), 0, 255);
      crownDoodle.data[i + 2] = clamp(Math.round(cb + coreA * 18), 0, 255);
      crownDoodle.data[i + 3] = Math.round(a * 255);
    }
  }
}

const partDefs = [
  { id: 'back_hair', label: '后发轮廓', group: 'hair', zIndex: 0, png: backHair, meshCols: 16, meshRows: 14, pivot: { x: 0.5, y: 0.35 } },
  { id: 'arm_R', label: '独立右臂 (肩肘双关节)', group: 'body', zIndex: 1, png: armR, meshCols: 12, meshRows: 24, pivot: { x: 0.8, y: 0.13 } },
  { id: 'arm_L', label: '独立左臂 (肩肘双关节)', group: 'body', zIndex: 2, png: armL, meshCols: 12, meshRows: 24, pivot: { x: 0.2, y: 0.13 } },
  { id: 'leg_R', label: '右腿工装裤与潮鞋', group: 'legs', zIndex: 3, png: legR, meshCols: 10, meshRows: 20, pivot: { x: 0.5, y: 0.08 } },
  { id: 'leg_L', label: '左腿工装裤与潮鞋', group: 'legs', zIndex: 4, png: legL, meshCols: 10, meshRows: 20, pivot: { x: 0.5, y: 0.08 } },
  { id: 'jacket_collar_back', label: '外套后衣领', group: 'body', zIndex: 7, png: jacketCollarBack, meshCols: 8, meshRows: 4, pivot: { x: 0.5, y: 0.5 } },
  { id: 'body_neck', label: '颈部与内搭', group: 'body', zIndex: 8, png: bodyNeck, meshCols: 16, meshRows: 36, pivot: { x: 0.5, y: 0.85 } },
  { id: 'neck_shadow', label: '下颌投影', group: 'body', zIndex: 9, png: neckShadow, meshCols: 6, meshRows: 4, pivot: { x: 0.5, y: 0.25 } },
  { id: 'jacket_torso', label: '外套躯干', group: 'body', zIndex: 10, png: jacketTorso, meshCols: 14, meshRows: 14, pivot: { x: 0.5, y: 0.72 } },
  { id: 'zipper_pull', label: '金属拉链头', group: 'accessory', zIndex: 12, png: zipperPull, meshCols: 4, meshRows: 6, pivot: { x: 0.5, y: 0.15 } },
  { id: 'ear_R', label: '右耳 (左视)', group: 'head', zIndex: 13, png: earR, meshCols: 4, meshRows: 4, pivot: { x: 0.8, y: 0.5 } },
  { id: 'earring_R', label: '金色方耳钉', group: 'accessory', zIndex: 14, png: earringR, meshCols: 4, meshRows: 4, pivot: { x: 0.5, y: 0.3 } },
  { id: 'ear_L', label: '左耳 (右视)', group: 'head', zIndex: 15, png: earL, meshCols: 4, meshRows: 4, pivot: { x: 0.2, y: 0.5 } },
  { id: 'face_base', label: '无耳脸部基底', group: 'head', zIndex: 16, png: faceBase, meshCols: 14, meshRows: 14, pivot: { x: 0.5, y: 0.82 } },
  { id: 'visor_body', label: '黑曜石护目镜', group: 'visor', zIndex: 17, png: visorBody, meshCols: 16, meshRows: 8, pivot: { x: 0.5, y: 0.5 } },
  { id: 'visor_glint', label: '镜面动态高光', group: 'visor', zIndex: 18, png: visorGlint, meshCols: 8, meshRows: 4, pivot: { x: 0.5, y: 0.5 } },
  { id: 'led_eye_R', label: 'LED 右眼 (左视)', group: 'visor', zIndex: 19, png: ledEyeR, meshCols: 6, meshRows: 6, pivot: { x: 0.5, y: 0.5 } },
  { id: 'led_eye_L', label: 'LED 左眼 (右视)', group: 'visor', zIndex: 20, png: ledEyeL, meshCols: 6, meshRows: 6, pivot: { x: 0.5, y: 0.5 } },
  { id: 'led_expr_happy', label: 'LED 开心弧眼', group: 'visor', zIndex: 21, png: ledExprHappy, meshCols: 10, meshRows: 4, pivot: { x: 0.5, y: 0.5 } },
  { id: 'led_expr_wink_R', label: 'LED 眨眼表情', group: 'visor', zIndex: 22, png: ledExprWinkR, meshCols: 6, meshRows: 4, pivot: { x: 0.5, y: 0.5 } },
  { id: 'led_expr_starry', label: 'LED 星星眼', group: 'visor', zIndex: 23, png: ledExprStarry, meshCols: 10, meshRows: 4, pivot: { x: 0.5, y: 0.5 } },
  { id: 'led_expr_tsun', label: 'LED 酷炫斜眼', group: 'visor', zIndex: 24, png: ledExprTsun, meshCols: 10, meshRows: 4, pivot: { x: 0.5, y: 0.5 } },
  { id: 'led_voice_wave', label: 'LED 语音声波', group: 'visor', zIndex: 25, png: ledVoiceWave, meshCols: 12, meshRows: 4, pivot: { x: 0.5, y: 0.5 } },
  { id: 'hair_side_R', label: '右侧鬓角发', group: 'hair', zIndex: 26, png: hairSideR, meshCols: 10, meshRows: 14, pivot: { x: 0.65, y: 0.12 } },
  { id: 'hair_side_L', label: '左侧鬓角发', group: 'hair', zIndex: 27, png: hairSideL, meshCols: 10, meshRows: 14, pivot: { x: 0.35, y: 0.12 } },
  { id: 'hair_bangs', label: '前刘海与顶发', group: 'hair', zIndex: 28, png: hairBangs, meshCols: 14, meshRows: 12, pivot: { x: 0.5, y: 0.16 } },
  { id: 'ahoge', label: '头顶呆毛', group: 'hair', zIndex: 30, png: ahoge, meshCols: 6, meshRows: 6, pivot: { x: 0.48, y: 0.9 } },
  { id: 'crown_doodle', label: '悬浮涂鸦皇冠', group: 'accessory', zIndex: 31, png: crownDoodle, meshCols: 6, meshRows: 6, pivot: { x: 0.5, y: 0.5 } },
];

const manifestParts = [];
const sanityDark = createEmpty(W, H);
for (let i = 0; i < W * H; i++) {
  sanityDark.data[i * 4] = 16;
  sanityDark.data[i * 4 + 1] = 18;
  sanityDark.data[i * 4 + 2] = 28;
  sanityDark.data[i * 4 + 3] = 255;
}

const hiddenInNeutral = new Set([
  'led_expr_happy', 'led_expr_wink_R', 'led_expr_starry', 'led_expr_tsun', 'led_voice_wave',
]);

const assetVer = Date.now();
for (const def of partDefs) {
  const saved = cropAndSave(def.png, def.id, 8);
  manifestParts.push({
    id: def.id,
    label: def.label,
    group: def.group,
    src: `${saved.src}?v=${assetVer}`,
    zIndex: def.zIndex,
    bounds: saved.bounds,
    pivot: def.pivot,
    meshCols: def.meshCols,
    meshRows: def.meshRows,
    defaultVisible: true,
  });
  if (!hiddenInNeutral.has(def.id)) {
    blendOver(sanityDark, def.png, def.id === 'visor_glint' ? 0.42 : 1);
  }
}

const manifest = {
  name: CFG.name,
  version: '2.1.0',
  canvas: { width: W, height: H },
  anchors: {
    headPivot: { x: 431.5, y: 548 },
    neckPivot: { x: 431.5, y: 598 },
    torsoPivot: { x: 431.5, y: 1035 },
    visorCenter: { x: 431.5, y: 419, w: 336, h: 91 },
    shoulderR: { x: 288, y: 652 },
    shoulderL: { x: 575, y: 652 },
    hipR: { x: 346, y: 1044 },
    hipL: { x: 517, y: 1044 },
  },
  parts: manifestParts,
};

fs.writeFileSync(path.join(OUT_MODEL_DIR, 'rig.json'), JSON.stringify(manifest, null, 2));
const sanityPath = path.join(PREVIEW_DIR, 'rig_fullbody_sanity.png');
fs.writeFileSync(sanityPath, PNG.sync.write(sanityDark));
console.log(`Extracted ${manifestParts.length} full-body parts & saved preview:`, sanityPath);
