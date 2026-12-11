import React, { useEffect, useRef } from 'react';

export type DynamicSceneId =
  | 'starfield'
  | 'cybercity'
  | 'techgrid'
  | 'deepspace'
  | 'station'
  | 'warp';

export type StageTheme = DynamicSceneId | 'dark' | 'light' | 'grid' | 'chroma';

export const DYNAMIC_SCENES: { id: DynamicSceneId; label: string; tag: string }[] = [
  { id: 'starfield', label: '星空', tag: 'Starry Sky' },
  { id: 'cybercity', label: '都市', tag: 'Cyber City' },
  { id: 'techgrid', label: '科技', tag: 'Holo Tech' },
  { id: 'deepspace', label: '太空', tag: 'Deep Space' },
  { id: 'station', label: '空间站', tag: 'Space Station' },
  { id: 'warp', label: '穿梭', tag: 'Hyperspace' },
];

export const UTILITY_THEMES: { id: 'dark' | 'light' | 'grid' | 'chroma'; label: string }[] = [
  { id: 'dark', label: '深空' },
  { id: 'light', label: '浅色' },
  { id: 'grid', label: '网格' },
  { id: 'chroma', label: '绿幕' },
];

export function isDynamicScene(theme: StageTheme): theme is DynamicSceneId {
  return (
    theme === 'starfield' ||
    theme === 'cybercity' ||
    theme === 'techgrid' ||
    theme === 'deepspace' ||
    theme === 'station' ||
    theme === 'warp'
  );
}

interface DynamicBackdropProps {
  scene: DynamicSceneId;
  /** Shared ref updated by the main animation loop for smooth zero-re-render 3D parallax */
  parallaxRef: React.RefObject<{ x: number; y: number; energy: number }>;
  /** Exposed canvas ref so PNG poster export & 60FPS WebM recorder can composite the live backdrop */
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
}

// Deterministic PRNG so scenes are rich yet visually consistent on every mount
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface StarParticle {
  x: number;
  y: number;
  z: number;
  r: number;
  twinklePhase: number;
  twinkleSpeed: number;
  hue: string;
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  life: number;
  maxLife: number;
}

interface Building {
  layer: number; // 0=far, 1=mid, 2=near
  xNorm: number; // -0.2..1.2
  wNorm: number;
  hNorm: number;
  hue: string;
  accent: string;
  hasSpire: boolean;
  hasBillboard: boolean;
  seed: number;
}

interface TrafficStreak {
  layer: number;
  x: number;
  yNorm: number;
  speed: number;
  len: number;
  color: string;
}

interface WarpStar {
  angle: number;
  radius: number;
  z: number;
  prevZ: number;
  speed: number;
  color: string;
}

interface DustMote {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  color: string;
}

export const DynamicBackdrop: React.FC<DynamicBackdropProps> = ({
  scene,
  parallaxRef,
  canvasRef,
}) => {
  const sceneRef = useRef<DynamicSceneId>(scene);
  useEffect(() => {
    sceneRef.current = scene;
  }, [scene]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const rand = mulberry32(20261211);

    // Pre-allocate procedural geometry pools (zero per-frame allocations)
    const starPalette = ['#ffffff', '#e0f2fe', '#c4b5fd', '#67e8f9', '#f5d0fe', '#fde68a'];
    const stars: StarParticle[] = Array.from({ length: 240 }, () => ({
      x: rand() * 1.4 - 0.2,
      y: rand() * 1.4 - 0.2,
      z: 0.15 + rand() * 0.95,
      r: 0.5 + rand() * 1.8,
      twinklePhase: rand() * Math.PI * 2,
      twinkleSpeed: 1.2 + rand() * 3.4,
      hue: starPalette[Math.floor(rand() * starPalette.length)],
    }));

    const meteors: Meteor[] = [];
    let nextMeteorAt = 1.6;

    const cityPalette = ['#38e8ff', '#a855f7', '#f472b6', '#fbbf24', '#818cf8'];
    const buildings: Building[] = [];
    for (let layer = 0; layer < 3; layer++) {
      const count = layer === 0 ? 22 : layer === 1 ? 18 : 12;
      let cursor = -0.18;
      for (let i = 0; i < count; i++) {
        const wNorm = (layer === 0 ? 0.045 : layer === 1 ? 0.058 : 0.085) * (0.7 + rand() * 0.75);
        const hNorm =
          (layer === 0 ? 0.28 : layer === 1 ? 0.22 : 0.17) +
          rand() * (layer === 0 ? 0.34 : layer === 1 ? 0.28 : 0.2);
        buildings.push({
          layer,
          xNorm: cursor,
          wNorm,
          hNorm,
          hue: layer === 0 ? '#11162c' : layer === 1 ? '#0e1326' : '#090c1a',
          accent: cityPalette[Math.floor(rand() * cityPalette.length)],
          hasSpire: rand() < 0.35,
          hasBillboard: layer >= 1 && rand() < 0.42,
          seed: Math.floor(rand() * 10000),
        });
        cursor += wNorm * (0.78 + rand() * 0.34);
      }
    }

    const traffic: TrafficStreak[] = Array.from({ length: 34 }, () => {
      const dir = rand() > 0.5 ? 1 : -1;
      const layer = rand() > 0.45 ? 1 : 0;
      return {
        layer,
        x: rand() * 1.4 - 0.2,
        yNorm: 0.52 + rand() * 0.34,
        speed: dir * (0.06 + rand() * 0.16) * (layer === 1 ? 1.5 : 0.8),
        len: 28 + rand() * 75,
        color: dir > 0 ? '#38e8ff' : '#f472b6',
      };
    });

    const warpPalette = ['#ffffff', '#67e8f9', '#a855f7', '#c084fc', '#38bdf8'];
    const warpStars: WarpStar[] = Array.from({ length: 280 }, () => {
      const z = 0.05 + rand() * 1.0;
      return {
        angle: rand() * Math.PI * 2,
        radius: 0.12 + rand() * 1.15,
        z,
        prevZ: z,
        speed: 0.45 + rand() * 0.85,
        color: warpPalette[Math.floor(rand() * warpPalette.length)],
      };
    });

    const dust: DustMote[] = Array.from({ length: 64 }, () => ({
      x: rand(),
      y: rand(),
      z: 0.3 + rand() * 0.9,
      vx: (rand() - 0.5) * 0.015,
      vy: -0.006 - rand() * 0.014,
      r: 0.8 + rand() * 2.4,
      alpha: 0.18 + rand() * 0.42,
      color: rand() > 0.5 ? '#67e8f9' : '#c084fc',
    }));

    let cssW = 1;
    let cssH = 1;
    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      const pw = Math.max(1, Math.floor(cssW * dpr));
      const ph = Math.max(1, Math.floor(cssH * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(canvas);

    let smoothPx = 0;
    let smoothPy = 0;
    let clock = 0;
    let prevNow = performance.now();
    let rafId = 0;

    const drawStarfield = (w: number, h: number, dt: number, px: number, py: number, energy: number) => {
      // Deep cosmos vertical gradient
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#040612');
      bg.addColorStop(0.5, '#0a0d22');
      bg.addColorStop(1, '#120b24');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Volumetric drifting nebula clouds with 3D depth parallax
      const nebulae = [
        { cx: 0.28 + Math.sin(clock * 0.11) * 0.03, cy: 0.32, r: 0.48, depth: 22, c0: 'rgba(124, 58, 237, 0.24)', c1: 'rgba(124, 58, 237, 0)' },
        { cx: 0.74 + Math.cos(clock * 0.09) * 0.03, cy: 0.54, r: 0.44, depth: 34, c0: 'rgba(56, 232, 255, 0.16)', c1: 'rgba(56, 232, 255, 0)' },
        { cx: 0.52, cy: 0.72 + Math.sin(clock * 0.14) * 0.02, r: 0.38, depth: 16, c0: 'rgba(244, 114, 182, 0.13)', c1: 'rgba(244, 114, 182, 0)' },
      ];
      for (const n of nebulae) {
        const nx = n.cx * w - px * n.depth;
        const ny = n.cy * h + py * n.depth * 0.7;
        const nr = Math.max(w, h) * n.r * (1 + energy * 0.06);
        const g = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
        g.addColorStop(0, n.c0);
        g.addColorStop(1, n.c1);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }

      // Multi-depth parallax stars
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const driftX = (s.x + clock * 0.0028 * s.z) % 1.4;
        const sx = (driftX - 0.2) * w - px * (14 + s.z * 58);
        const sy = s.y * h + py * (10 + s.z * 38);
        if (sx < -10 || sx > w + 10 || sy < -10 || sy > h + 10) continue;
        const tw = 0.48 + 0.52 * Math.sin(clock * s.twinkleSpeed + s.twinklePhase);
        const r = s.r * (0.65 + s.z * 0.75);
        ctx.globalAlpha = tw * (0.4 + s.z * 0.6);
        ctx.fillStyle = s.hue;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        if (r > 1.75 && tw > 0.78) {
          ctx.globalAlpha = tw * 0.28;
          ctx.strokeStyle = s.hue;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(sx - r * 3.2, sy);
          ctx.lineTo(sx + r * 3.2, sy);
          ctx.moveTo(sx, sy - r * 3.2);
          ctx.lineTo(sx, sy + r * 3.2);
          ctx.stroke();
        }
      }

      // Occasional shooting stars
      if (clock >= nextMeteorAt) {
        nextMeteorAt = clock + 2.2 + Math.random() * 3.4;
        meteors.push({
          x: w * (0.2 + Math.random() * 0.75),
          y: h * (0.04 + Math.random() * 0.3),
          vx: -460 - Math.random() * 280,
          vy: 200 + Math.random() * 140,
          len: 90 + Math.random() * 90,
          life: 0,
          maxLife: 0.75 + Math.random() * 0.4,
        });
      }
      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.life += dt;
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.life >= m.maxLife) {
          meteors.splice(i, 1);
          continue;
        }
        const a = Math.sin((m.life / m.maxLife) * Math.PI);
        const norm = Math.hypot(m.vx, m.vy) || 1;
        const tx = m.x - (m.vx / norm) * m.len;
        const ty = m.y - (m.vy / norm) * m.len;
        const g = ctx.createLinearGradient(m.x, m.y, tx, ty);
        g.addColorStop(0, `rgba(224, 242, 254, ${0.95 * a})`);
        g.addColorStop(0.35, `rgba(56, 232, 255, ${0.55 * a})`);
        g.addColorStop(1, 'rgba(168, 85, 247, 0)');
        ctx.globalAlpha = 1;
        ctx.strokeStyle = g;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    const drawCyberCity = (w: number, h: number, dt: number, px: number, py: number, energy: number) => {
      // Twilight neon sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#070818');
      sky.addColorStop(0.52, '#151034');
      sky.addColorStop(0.8, '#281548');
      sky.addColorStop(1, '#090914');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Distant city horizon glow + cyber moon/halo
      const hx = w * 0.5 - px * 18;
      const hy = h * 0.58 + py * 12;
      const glow = ctx.createRadialGradient(hx, hy, 12, hx, hy, Math.max(w, h) * 0.56);
      glow.addColorStop(0, `rgba(244, 114, 182, ${0.26 + energy * 0.1})`);
      glow.addColorStop(0.45, 'rgba(124, 58, 237, 0.2)');
      glow.addColorStop(1, 'rgba(7, 8, 24, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // Upper sky faint stars
      for (let i = 0; i < 65; i++) {
        const s = stars[i];
        const sx = s.x * w - px * 10;
        const sy = s.y * h * 0.52 + py * 6;
        ctx.globalAlpha = 0.25 + 0.35 * Math.sin(clock * s.twinkleSpeed + s.twinklePhase);
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(sx, sy, s.r, s.r);
      }
      ctx.globalAlpha = 1;

      // 3 parallax skyline planes
      const horizonY = h * 0.84 + py * 18;
      for (let layer = 0; layer < 3; layer++) {
        const depthShift = (layer === 0 ? 18 : layer === 1 ? 42 : 74) * px;
        const depthY = (layer === 0 ? 8 : layer === 1 ? 18 : 30) * py;
        const baseY = horizonY + layer * h * 0.055 + depthY;

        for (const b of buildings) {
          if (b.layer !== layer) continue;
          const bx = b.xNorm * w - depthShift;
          const bw = b.wNorm * w;
          const bh = b.hNorm * h;
          const by = baseY - bh;
          if (bx + bw < -40 || bx > w + 40) continue;

          // Building silhouette
          ctx.fillStyle = b.hue;
          ctx.fillRect(bx, by, bw, bh + h * 0.2);

          // Neon rim highlight
          ctx.fillStyle = b.accent;
          ctx.globalAlpha = layer === 0 ? 0.18 : layer === 1 ? 0.32 : 0.45;
          ctx.fillRect(bx, by, bw, 2);
          ctx.fillRect(bx, by, 1.5, bh);

          // Rooftop antenna spire & blinking beacon
          if (b.hasSpire) {
            const sx = bx + bw * 0.5;
            ctx.globalAlpha = 0.45;
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(sx, by);
            ctx.lineTo(sx, by - 26);
            ctx.stroke();
            const blink = 0.35 + 0.65 * Math.max(0, Math.sin(clock * 2.8 + b.seed));
            ctx.globalAlpha = blink;
            ctx.fillStyle = '#f43f5e';
            ctx.beginPath();
            ctx.arc(sx, by - 26, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }

          // Lit window grid
          const cols = Math.max(2, Math.floor(bw / (layer === 2 ? 14 : 10)));
          const rows = Math.max(4, Math.floor(bh / (layer === 2 ? 16 : 12)));
          const cellW = (bw - 10) / cols;
          const cellH = (bh - 16) / rows;
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const hash = ((b.seed * 31 + r * 17 + c * 13) % 97) / 97;
              if (hash < 0.52) continue;
              const pulse = hash > 0.88 ? 0.5 + 0.5 * Math.sin(clock * 2.2 + hash * 20) : 0.85;
              ctx.globalAlpha = (layer === 0 ? 0.22 : layer === 1 ? 0.42 : 0.6) * pulse;
              ctx.fillStyle = hash > 0.78 ? b.accent : '#e2e8f0';
              ctx.fillRect(bx + 5 + c * cellW, by + 10 + r * cellH, Math.max(2, cellW - 4), Math.max(2, cellH - 6));
            }
          }

          // Holographic neon vertical sign
          if (b.hasBillboard && bw > 34) {
            ctx.globalAlpha = 0.42 + 0.18 * Math.sin(clock * 3.1 + b.seed);
            ctx.fillStyle = b.accent;
            ctx.fillRect(bx + bw - 8, by + 18, 4, Math.min(54, bh * 0.36));
          }
          ctx.globalAlpha = 1;
        }

        // Flying cyber-traffic light trails between skyline planes
        if (layer < 2) {
          for (const tr of traffic) {
            if (tr.layer !== layer) continue;
            tr.x += tr.speed * dt;
            if (tr.x > 1.35) tr.x = -0.35;
            if (tr.x < -0.35) tr.x = 1.35;
            const tx = tr.x * w - depthShift;
            const ty = tr.yNorm * h + depthY;
            const dir = tr.speed > 0 ? 1 : -1;
            const grad = ctx.createLinearGradient(tx, ty, tx - dir * tr.len, ty);
            grad.addColorStop(0, tr.color);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.strokeStyle = grad;
            ctx.lineWidth = layer === 1 ? 2.2 : 1.4;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(tx - dir * tr.len, ty);
            ctx.stroke();
          }
        }
      }

      // Wet reflective street haze along bottom
      const mist = ctx.createLinearGradient(0, h * 0.74, 0, h);
      mist.addColorStop(0, 'rgba(10, 12, 26, 0)');
      mist.addColorStop(0.6, 'rgba(56, 232, 255, 0.08)');
      mist.addColorStop(1, 'rgba(8, 10, 20, 0.92)');
      ctx.fillStyle = mist;
      ctx.fillRect(0, h * 0.74, w, h * 0.26);
    };

    const drawTechGrid = (w: number, h: number, dt: number, px: number, py: number, energy: number) => {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#050814');
      bg.addColorStop(0.5, '#091124');
      bg.addColorStop(1, '#060916');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const vpX = w * 0.5 - px * 65;
      const vpY = h * 0.52 + py * 40;

      // Ambient central core glow behind character
      const core = ctx.createRadialGradient(vpX, vpY, 10, vpX, vpY, Math.max(w, h) * 0.52);
      core.addColorStop(0, `rgba(56, 232, 255, ${0.22 + energy * 0.14})`);
      core.addColorStop(0.45, 'rgba(139, 92, 246, 0.14)');
      core.addColorStop(1, 'rgba(5, 8, 20, 0)');
      ctx.fillStyle = core;
      ctx.fillRect(0, 0, w, h);

      // Infinite scrolling 3D perspective floor + ceiling cyber grid
      const drawPlane = (isFloor: boolean) => {
        const sign = isFloor ? 1 : -1;
        const planeSpan = isFloor ? h - vpY : vpY;
        if (planeSpan < 20) return;

        // Horizontal depth lines moving continuously toward camera
        const lines = 16;
        const scroll = (clock * 0.55) % 1;
        for (let i = 0; i < lines; i++) {
          const z = (i + scroll) / lines; // 0 (horizon) -> 1 (near camera)
          const persp = z * z * z;
          const y = vpY + sign * persp * planeSpan;
          ctx.strokeStyle = isFloor
            ? `rgba(56, 232, 255, ${0.06 + persp * 0.42})`
            : `rgba(168, 85, 247, ${0.04 + persp * 0.24})`;
          ctx.lineWidth = 0.8 + persp * 1.1;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }

        // Radial perspective depth rays
        const rayCount = 18;
        for (let i = -rayCount; i <= rayCount; i++) {
          const spread = (i / rayCount) * w * 1.75;
          const endX = vpX + spread;
          const endY = isFloor ? h : 0;
          const grad = ctx.createLinearGradient(vpX, vpY, endX, endY);
          grad.addColorStop(0, 'rgba(56, 232, 255, 0.02)');
          grad.addColorStop(1, isFloor ? 'rgba(56, 232, 255, 0.34)' : 'rgba(168, 85, 247, 0.2)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(vpX, vpY);
          ctx.lineTo(endX, endY);
          ctx.stroke();
        }
      };
      drawPlane(true);
      drawPlane(false);

      // Rotating concentric holographic HUD rings centered behind character
      const ringCx = w * 0.5 - px * 28;
      const ringCy = h * 0.46 + py * 20;
      const baseR = Math.min(w, h) * 0.29;
      ctx.save();
      ctx.translate(ringCx, ringCy);

      // Outer dashed cyan ring
      ctx.save();
      ctx.rotate(clock * 0.22);
      ctx.strokeStyle = `rgba(56, 232, 255, ${0.34 + energy * 0.2})`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([14, 10, 4, 10]);
      ctx.beginPath();
      ctx.arc(0, 0, baseR * 1.18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Mid purple arc segments
      ctx.save();
      ctx.rotate(-clock * 0.34);
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.48)';
      ctx.lineWidth = 3;
      ctx.setLineDash([]);
      for (let k = 0; k < 4; k++) {
        const a0 = (k * Math.PI) / 2 + 0.2;
        ctx.beginPath();
        ctx.arc(0, 0, baseR * 0.96, a0, a0 + 0.92);
        ctx.stroke();
      }
      ctx.restore();

      // Inner precision tick dial
      ctx.save();
      ctx.rotate(clock * 0.14);
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)';
      ctx.lineWidth = 1.2;
      for (let t = 0; t < 36; t++) {
        const a = (t / 36) * Math.PI * 2;
        const r0 = baseR * (t % 3 === 0 ? 0.72 : 0.77);
        const r1 = baseR * 0.82;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.restore();
      ctx.restore();

      // Floating data particles
      for (const m of dust) {
        m.y += m.vy * dt * 1.8;
        m.x += m.vx * dt;
        if (m.y < -0.05) m.y = 1.05;
        const mx = m.x * w - px * (20 + m.z * 55);
        const my = m.y * h + py * (15 + m.z * 35);
        ctx.globalAlpha = m.alpha * (0.7 + 0.3 * Math.sin(clock * 3 + m.x * 12));
        ctx.fillStyle = m.color;
        ctx.fillRect(mx, my, m.r * 1.4, m.r * 1.4);
      }
      ctx.globalAlpha = 1;
    };

    const drawDeepSpace = (w: number, h: number, dt: number, px: number, py: number, energy: number) => {
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#03040c');
      bg.addColorStop(0.5, '#08071b');
      bg.addColorStop(1, '#140928');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Rich cosmic nebula veil
      const neb = ctx.createRadialGradient(
        w * 0.34 - px * 22,
        h * 0.62 + py * 18,
        10,
        w * 0.34 - px * 22,
        h * 0.62 + py * 18,
        Math.max(w, h) * 0.64
      );
      neb.addColorStop(0, 'rgba(139, 92, 246, 0.25)');
      neb.addColorStop(0.42, 'rgba(56, 189, 248, 0.14)');
      neb.addColorStop(1, 'rgba(3, 4, 12, 0)');
      ctx.fillStyle = neb;
      ctx.fillRect(0, 0, w, h);

      // Background starfield
      for (const s of stars) {
        const sx = s.x * w - px * (10 + s.z * 42);
        const sy = s.y * h + py * (8 + s.z * 28);
        if (sx < -6 || sx > w + 6 || sy < -6 || sy > h + 6) continue;
        ctx.globalAlpha = (0.35 + 0.65 * Math.sin(clock * s.twinkleSpeed + s.twinklePhase)) * (0.35 + s.z * 0.65);
        ctx.fillStyle = s.hue;
        ctx.beginPath();
        ctx.arc(sx, sy, s.r * (0.55 + s.z * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Sculpted ringed gas-giant planet on upper-right horizon
      const pCx = w * 0.76 - px * 32;
      const pCy = h * 0.32 + py * 24;
      const pR = Math.min(w, h) * 0.19;

      // Back half of planetary ring
      ctx.save();
      ctx.translate(pCx, pCy);
      ctx.rotate(-0.32);
      ctx.scale(1, 0.28);
      ctx.beginPath();
      ctx.arc(0, 0, pR * 1.95, Math.PI, Math.PI * 2);
      ctx.strokeStyle = 'rgba(196, 181, 253, 0.34)';
      ctx.lineWidth = pR * 0.32;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, pR * 1.65, Math.PI, Math.PI * 2);
      ctx.strokeStyle = 'rgba(56, 232, 255, 0.22)';
      ctx.lineWidth = pR * 0.1;
      ctx.stroke();
      ctx.restore();

      // Planet atmospheric halo
      const halo = ctx.createRadialGradient(pCx, pCy, pR * 0.85, pCx, pCy, pR * 1.48);
      halo.addColorStop(0, `rgba(56, 232, 255, ${0.32 + energy * 0.1})`);
      halo.addColorStop(0.55, 'rgba(139, 92, 246, 0.16)');
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(pCx, pCy, pR * 1.48, 0, Math.PI * 2);
      ctx.fill();

      // Planet sphere shading
      const pGrad = ctx.createRadialGradient(
        pCx - pR * 0.38,
        pCy - pR * 0.34,
        pR * 0.08,
        pCx,
        pCy,
        pR * 1.05
      );
      pGrad.addColorStop(0, '#67e8f9');
      pGrad.addColorStop(0.32, '#4c1d95');
      pGrad.addColorStop(0.72, '#171133');
      pGrad.addColorStop(1, '#070615');
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(pCx, pCy, pR, 0, Math.PI * 2);
      ctx.fill();

      // Front half of planetary ring (sweeping in front of planet)
      ctx.save();
      ctx.translate(pCx, pCy);
      ctx.rotate(-0.32);
      ctx.scale(1, 0.28);
      ctx.beginPath();
      ctx.arc(0, 0, pR * 1.95, 0, Math.PI);
      ctx.strokeStyle = 'rgba(196, 181, 253, 0.5)';
      ctx.lineWidth = pR * 0.32;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, pR * 1.65, 0, Math.PI);
      ctx.strokeStyle = 'rgba(56, 232, 255, 0.42)';
      ctx.lineWidth = pR * 0.1;
      ctx.stroke();
      ctx.restore();

      // Drifting foreground cosmic ice motes
      for (const m of dust) {
        m.x = (m.x + (m.vx + 0.008 * m.z) * dt + 1) % 1;
        m.y = (m.y + m.vy * dt + 1) % 1;
        const mx = m.x * w - px * (26 + m.z * 62);
        const my = m.y * h + py * (18 + m.z * 42);
        ctx.globalAlpha = m.alpha * 0.85;
        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.arc(mx, my, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const drawSpaceStation = (w: number, h: number, dt: number, px: number, py: number, energy: number) => {
      // Deep space outside observation bay viewport
      ctx.fillStyle = '#030612';
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < 140; i++) {
        const s = stars[i];
        const sx = s.x * w - px * (10 + s.z * 26);
        const sy = s.y * h * 0.78 + py * (8 + s.z * 20);
        ctx.globalAlpha = 0.35 + 0.6 * Math.sin(clock * s.twinkleSpeed + s.twinklePhase);
        ctx.fillStyle = s.hue;
        ctx.fillRect(sx, sy, s.r, s.r);
      }
      ctx.globalAlpha = 1;

      // Curving sunlit blue-violet Earth/planet limb below the observation bay
      const earthCx = w * 0.5 - px * 24;
      const earthR = Math.max(w, h) * 1.15;
      const earthCy = h * 0.74 + earthR + py * 20;

      // Atmospheric sunrise glow arc
      const atmo = ctx.createRadialGradient(earthCx, earthCy, earthR * 0.96, earthCx, earthCy, earthR * 1.07);
      atmo.addColorStop(0, 'rgba(56, 232, 255, 0.72)');
      atmo.addColorStop(0.35, 'rgba(99, 102, 241, 0.38)');
      atmo.addColorStop(1, 'rgba(3, 6, 18, 0)');
      ctx.fillStyle = atmo;
      ctx.beginPath();
      ctx.arc(earthCx, earthCy, earthR * 1.07, 0, Math.PI * 2);
      ctx.fill();

      const planetGrad = ctx.createRadialGradient(
        earthCx,
        earthCy - earthR * 0.98,
        10,
        earthCx,
        earthCy,
        earthR
      );
      planetGrad.addColorStop(0, '#1e3a8a');
      planetGrad.addColorStop(0.25, '#0f172a');
      planetGrad.addColorStop(1, '#020617');
      ctx.fillStyle = planetGrad;
      ctx.beginPath();
      ctx.arc(earthCx, earthCy, earthR, 0, Math.PI * 2);
      ctx.fill();

      // Distant orbital docking ring structure floating outside
      const ringX = w * 0.26 - px * 32;
      const ringY = h * 0.28 + py * 22;
      ctx.save();
      ctx.translate(ringX, ringY);
      ctx.rotate(-0.22 + Math.sin(clock * 0.18) * 0.04);
      ctx.scale(1, 0.32);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(w, h) * 0.14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(56, 232, 255, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 10]);
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(w, h) * 0.14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Panoramic metallic Space Station observation deck ribs (foreground parallax!)
      const frameShiftX = -px * 52;
      const frameShiftY = py * 34;
      const ribGrad = ctx.createLinearGradient(0, 0, 0, h);
      ribGrad.addColorStop(0, '#14192b');
      ribGrad.addColorStop(0.5, '#0b0f1d');
      ribGrad.addColorStop(1, '#111629');

      // Top & bottom curved bulkhead canopy
      ctx.fillStyle = ribGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w, 0);
      ctx.lineTo(w, h * 0.12 + frameShiftY);
      ctx.quadraticCurveTo(w * 0.5 + frameShiftX, h * 0.04 + frameShiftY, 0, h * 0.12 + frameShiftY);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(w, h);
      ctx.lineTo(w, h * 0.87 + frameShiftY);
      ctx.quadraticCurveTo(w * 0.5 + frameShiftX, h * 0.94 + frameShiftY, 0, h * 0.87 + frameShiftY);
      ctx.closePath();
      ctx.fill();

      // Angled panoramic viewport struts
      const struts = [0.16, 0.84];
      for (const sNorm of struts) {
        const topX = sNorm * w + frameShiftX * 0.7;
        const botX = (sNorm < 0.5 ? sNorm - 0.05 : sNorm + 0.05) * w + frameShiftX * 1.1;
        ctx.strokeStyle = '#141a2e';
        ctx.lineWidth = Math.max(14, w * 0.018);
        ctx.beginPath();
        ctx.moveTo(topX, 0);
        ctx.lineTo(botX, h);
        ctx.stroke();

        // Cyan architectural strip light along inner strut edge
        ctx.strokeStyle = `rgba(56, 232, 255, ${0.28 + energy * 0.25})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(topX + (sNorm < 0.5 ? 8 : -8), h * 0.1);
        ctx.lineTo(botX + (sNorm < 0.5 ? 8 : -8), h * 0.88);
        ctx.stroke();
      }

      // Subtle glass reflection sweep & cabin zero-G dust
      for (const m of dust) {
        m.x = (m.x + m.vx * dt + 1) % 1;
        m.y = (m.y + m.vy * dt * 0.6 + 1) % 1;
        const mx = m.x * w - px * (30 + m.z * 50);
        const my = m.y * h + py * (20 + m.z * 35);
        ctx.globalAlpha = m.alpha * 0.5;
        ctx.fillStyle = '#bae6fd';
        ctx.beginPath();
        ctx.arc(mx, my, m.r * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const drawWarp = (w: number, h: number, dt: number, px: number, py: number, energy: number) => {
      const vpX = w * 0.5 - px * 95;
      const vpY = h * 0.46 + py * 65;

      // Deep relativistic tunnel backdrop
      const bg = ctx.createRadialGradient(vpX, vpY, 6, vpX, vpY, Math.max(w, h) * 0.78);
      bg.addColorStop(0, `rgba(125, 211, 252, ${0.22 + energy * 0.18})`);
      bg.addColorStop(0.22, 'rgba(109, 40, 217, 0.28)');
      bg.addColorStop(0.6, '#09091e');
      bg.addColorStop(1, '#03040b');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const speedBoost = 1 + energy * 1.45;
      const scale = Math.max(w, h) * 0.62;

      // Expanding concentric hyperspace energy shockwave rings
      for (let k = 0; k < 5; k++) {
        const phase = (clock * 0.55 * speedBoost + k / 5) % 1;
        const r = Math.pow(phase, 2.2) * Math.max(w, h) * 0.85;
        const a = Math.sin(phase * Math.PI) * 0.22;
        ctx.strokeStyle = k % 2 === 0 ? `rgba(56, 232, 255, ${a})` : `rgba(168, 85, 247, ${a})`;
        ctx.lineWidth = 1.2 + phase * 3;
        ctx.beginPath();
        ctx.arc(vpX, vpY, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 3D Z-tunnel starlight streaks rushing past camera
      for (let i = 0; i < warpStars.length; i++) {
        const st = warpStars[i];
        st.prevZ = st.z;
        st.z -= st.speed * dt * 0.68 * speedBoost;
        if (st.z <= 0.025) {
          st.z = 1.0;
          st.prevZ = 1.0;
          st.angle = Math.random() * Math.PI * 2;
          st.radius = 0.12 + Math.random() * 1.1;
        }
        const cosA = Math.cos(st.angle);
        const sinA = Math.sin(st.angle);
        const x1 = vpX + (cosA * st.radius * scale) / st.z;
        const y1 = vpY + (sinA * st.radius * scale) / st.z;
        const zTail = Math.min(1.05, st.prevZ + 0.055 * speedBoost);
        const x0 = vpX + (cosA * st.radius * scale) / zTail;
        const y0 = vpY + (sinA * st.radius * scale) / zTail;

        const proximity = Math.max(0, 1 - st.z);
        ctx.strokeStyle = st.color;
        ctx.globalAlpha = Math.min(1, proximity * 1.25);
        ctx.lineWidth = 0.7 + proximity * 2.4;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    const tick = (now: number) => {
      const dt = Math.min(Math.max((now - prevNow) / 1000, 0.001), 0.05);
      prevNow = now;
      clock += dt;

      const target = parallaxRef.current ?? { x: 0, y: 0, energy: 0 };
      const lerp = Math.min(1, dt * 6.5);
      smoothPx += (target.x - smoothPx) * lerp;
      smoothPy += (target.y - smoothPy) * lerp;

      const curScene = sceneRef.current;
      if (curScene === 'starfield') {
        drawStarfield(cssW, cssH, dt, smoothPx, smoothPy, target.energy);
      } else if (curScene === 'cybercity') {
        drawCyberCity(cssW, cssH, dt, smoothPx, smoothPy, target.energy);
      } else if (curScene === 'techgrid') {
        drawTechGrid(cssW, cssH, dt, smoothPx, smoothPy, target.energy);
      } else if (curScene === 'deepspace') {
        drawDeepSpace(cssW, cssH, dt, smoothPx, smoothPy, target.energy);
      } else if (curScene === 'station') {
        drawSpaceStation(cssW, cssH, dt, smoothPx, smoothPy, target.energy);
      } else {
        drawWarp(cssW, cssH, dt, smoothPx, smoothPy, target.energy);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [canvasRef, parallaxRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-0"
    />
  );
};
