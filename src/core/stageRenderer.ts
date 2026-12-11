import type {
  CharacterRigData,
  RigLayerSpec,
  RigPose,
  SecondaryMotionState,
  StageDrawConfig,
} from './rigTypes';
import { hermiteCurve, puppetDeltaReg, writePuppetField } from './verletSolver';

/**
 * Clean-Room WebGL2 2.5D Puppet & Rig Stage Renderer
 *
 * - Concentric 3D ellipsoid head/visor/hair projection (±35° yaw, 0px visor slip)
 * - 3D torso cylinder projection (±25° twist) with coupled clavicle/shoulder lift
 * - Dual-joint Shoulder->Elbow->Wrist (true sleeve bone-axis) & Hip->Knee->Ankle skinning
 * - Stencil-masked glowing visor LEDs with real-time GLSL HSV/YIQ hue rotation
 * - Alpha-cutout tight contour mesh & zero-GC per-frame scratch registers
 */

interface GpuLayer {
  spec: RigLayerSpec;
  tex: WebGLTexture;
  vbo: WebGLBuffer;
  uvVbo: WebGLBuffer;
  triIbo: WebGLBuffer;
  edgeIbo: WebGLBuffer;
  triCount: number;
  edgeCount: number;
  cols: number;
  rows: number;
  restPos: Float32Array;
  livePos: Float32Array;
  texCoord: Float32Array;
  alphaGrid: Uint8Array;
  alphaW: number;
  alphaH: number;
  dynamicZ: number;
  frameOpacity: number;
}

const STAGE_VERT_GLSL = `#version 300 es
precision highp float;

layout(location = 0) in vec2 in_xy;
layout(location = 1) in vec2 in_uv;

uniform mat3 u_projMat;
uniform vec2 u_shiftPx;

out vec2 v_texUv;

void main() {
  v_texUv = in_uv;
  vec3 clip = u_projMat * vec3(in_xy + u_shiftPx, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
`;

const STAGE_FRAG_GLSL = `#version 300 es
precision highp float;

in vec2 v_texUv;

uniform sampler2D u_sampler;
uniform int u_pass;        // 0=sprite, 1=wireframe, 2=shadow-tint, 3=stencil-mask
uniform float u_alpha;
uniform float u_bloom;
uniform float u_hueRad;
uniform float u_blush;
uniform float u_eqPhase;

out vec4 fragOut;

vec3 rotateHue(vec3 col, float angle) {
  const vec3 k = vec3(0.577350269);
  float c = cos(angle);
  return col * c + cross(k, col) * sin(angle) + k * dot(k, col) * (1.0 - c);
}

void main() {
  if (u_pass == 1) {
    fragOut = vec4(0.24, 0.88, 1.0, 0.28);
    return;
  }

  vec4 texel = texture(u_sampler, v_texUv);

  if (u_pass == 3) {
    if (texel.a < 0.45) discard;
    fragOut = vec4(0.0);
    return;
  }

  if (texel.a <= 0.003) discard;
  vec3 rgb = texel.rgb / texel.a;

  if (u_pass == 2) {
    float sa = texel.a * u_alpha;
    vec3 shadowColor = vec3(0.22, 0.13, 0.40);
    fragOut = vec4(shadowColor * sa, sa);
    return;
  }

  if (abs(u_hueRad) > 0.005) {
    rgb = clamp(rotateHue(rgb, u_hueRad), 0.0, 1.0);
  }

  if (u_bloom > 0.001) {
    float b = max(0.32, u_bloom);
    vec3 glowTint = abs(u_hueRad) > 0.005
      ? clamp(rotateHue(vec3(0.20, 0.86, 1.0), u_hueRad), 0.0, 1.0)
      : vec3(0.20, 0.86, 1.0);
    rgb = min(vec3(1.0), rgb * (0.64 + b * 0.46) + glowTint * max(0.0, b - 0.88) * 0.34);
  }

  if (u_eqPhase > 0.001) {
    float pulse = 0.72 + 0.28 * sin(v_texUv.x * 26.0 + u_eqPhase * 14.0);
    rgb = min(vec3(1.0), rgb * (0.86 + pulse * 0.32));
  }

  if (u_blush > 0.001) {
    float dLeft = length((v_texUv - vec2(0.22, 0.74)) * vec2(1.0, 1.45));
    float dRight = length((v_texUv - vec2(0.78, 0.74)) * vec2(1.0, 1.45));
    float mask = (smoothstep(0.25, 0.02, dLeft) + smoothstep(0.25, 0.02, dRight)) * u_blush * 0.44;
    rgb = mix(rgb, vec3(1.0, 0.42, 0.56), clamp(mask, 0.0, 0.52));
  }

  float outA = texel.a * u_alpha;
  fragOut = vec4(rgb * outA, outA);
}
`;

function buildShader(gl: WebGL2RenderingContext, kind: number, source: string): WebGLShader {
  const s = gl.createShader(kind);
  if (!s) throw new Error('Unable to allocate WebGL2 shader');
  gl.shaderSource(s, source);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`GLSL error: ${info}`);
  }
  return s;
}

function buildProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vs = buildShader(gl, gl.VERTEX_SHADER, STAGE_VERT_GLSL);
  const fs = buildShader(gl, gl.FRAGMENT_SHADER, STAGE_FRAG_GLSL);
  const p = gl.createProgram();
  if (!p) throw new Error('Unable to create WebGL2 program');
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`Program link failure: ${gl.getProgramInfoLog(p)}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return p;
}

function fetchImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Image load failed: ${src}`));
    el.src = src;
  });
}

const regA = new Float32Array(2);
const regB = new Float32Array(2);
const regElbow = new Float32Array(2);

function spinInto(out: Float32Array, x: number, y: number, cx: number, cy: number, rad: number): void {
  const dx = x - cx;
  const dy = y - cy;
  const cs = Math.cos(rad);
  const sn = Math.sin(rad);
  out[0] = cx + dx * cs - dy * sn;
  out[1] = cy + dx * sn + dy * cs;
}

function clampVal(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothRange(e0: number, e1: number, x: number): number {
  const t = clampVal((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Exact revolution-ellipsoid horizontal radius of `face_base` at scanline `ry`
 * (calibrated to pixel scan: 160->109, 220->160, 300->187, 420->178, 460->162, 500->136, 540->90).
 */
function skullRadiusAt(ry: number): number {
  const ey = clampVal((ry - 342) / 224, -0.96, 0.96);
  return 187 * Math.sqrt(1 - ey * ey) + 3;
}

/**
 * Horizontal half-width of `jacket_torso` at scanline `ry`
 * (calibrated to pixel scan: collar 560->104, shoulder 620->172, waist 780->156, hem 1050->177).
 */
function torsoRadiusAt(ry: number): number {
  if (ry < 620) {
    return 96 + smoothRange(542, 620, ry) * 76;
  }
  const waistDip = Math.exp(-Math.pow((ry - 770) / 85, 2)) * 16;
  const hemFlare = smoothRange(820, 940, ry) * 5;
  return 172 - waistDip + hemFlare;
}

/**
 * 3D cylindrical torso surface projection that rotates interior front details
 * (V-collar, inner tee, zipper track, silver pull, and front pockets: |u| <= 0.76)
 * around the 3D chest cylinder while keeping the outer charcoal garment silhouette
 * (|u| -> 1.0) locked to the full torso contour — zero vertical torso split or hem step!
 */
function projectTorsoSurfaceX(
  x: number,
  ry: number,
  axisX: number,
  radius: number,
  thetaB: number,
  cB: number,
  pinSilhouette: boolean
): number {
  const rotated = projectHeadSphereX(x, axisX, radius, thetaB, cB);
  if (!pinSilhouette) return rotated;
  // Only pin outer silhouette on the solid body below the open V-collar (ry >= 618);
  // let the upper V-collar lapels (ry <= 588) wrap cleanly around the neck without leaving a rear collar tab!
  const bodyPinZone = smoothRange(588, 622, ry);
  if (bodyPinZone <= 0.005) return rotated;
  const uAbs = Math.abs(x - axisX) / Math.max(24, radius);
  const interiorWeight = 1 - smoothRange(0.74, 0.96, uAbs) * bodyPinZone;
  return x * (1 - interiorWeight) + rotated * interiorWeight;
}

/**
 * Unified 3D concentric-ellipsoid projection shared by `face_base`, `visor_body`,
 * `visor_glint`, `led_*`, `hair_bangs`, and `hair_side_R/L`.
 * Guarantees exact identity `hx === x` at 0°, 0px visor detachment in tracking,
 * and smooth horizon clamping with zero triangle fold-over across -180°..+180°.
 */
function projectHeadSphereX(
  x: number,
  axisX: number,
  radius: number,
  thetaH: number,
  cH: number
): number {
  const dx = x - axisX;
  const rSafe = Math.max(24, radius);
  const u = dx / rSafe;
  let nx0: number;
  let spikeOut = 0;
  if (Math.abs(u) <= 1) {
    nx0 = u;
  } else {
    nx0 = u < 0 ? -1 : 1;
    spikeOut = dx - nx0 * rSafe;
  }
  // Use monotonic angular clamping `clamp(phi0 + thetaH, -PI/2, +PI/2)` so points rotating
  // past 180° stay clamped to the SAME horizon they exited instead of wrapping across the back of the head!
  const phi0 = Math.asin(clampVal(nx0, -1, 1));
  const phiRot = phi0 + thetaH;
  const nxClamped = Math.sin(clampVal(phiRot, -Math.PI * 0.5, Math.PI * 0.5));
  const nz1 = Math.cos(phiRot);
  const baseOut = 0.25 + 0.75 * Math.max(0, cH);
  const spikeScale = nz1 >= 0 ? baseOut : smoothRange(-0.55, 0.0, nz1) * baseOut;
  return axisX + rSafe * nxClamped + spikeOut * spikeScale;
}

function extractAlphaDownsampled(img: HTMLImageElement, maxDim = 96): {
  grid: Uint8Array;
  w: number;
  h: number;
} {
  const scale = Math.min(1, maxDim / Math.max(1, img.width, img.height));
  const w = Math.max(4, Math.round(img.width * scale));
  const h = Math.max(4, Math.round(img.height * scale));
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  const grid = new Uint8Array(w * h);
  if (!ctx) {
    grid.fill(255);
    return { grid, w, h };
  }
  ctx.drawImage(img, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < w * h; i++) grid[i] = rgba[i * 4 + 3];
  return { grid, w, h };
}

function cellHasOpaqueAlpha(
  alphaGrid: Uint8Array,
  aw: number,
  ah: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number
): boolean {
  const x0 = Math.max(0, Math.floor(u0 * aw) - 1);
  const y0 = Math.max(0, Math.floor(v0 * ah) - 1);
  const x1 = Math.min(aw - 1, Math.ceil(u1 * aw) + 1);
  const y1 = Math.min(ah - 1, Math.ceil(v1 * ah) + 1);
  for (let y = y0; y <= y1; y++) {
    const row = y * aw;
    for (let x = x0; x <= x1; x++) {
      if (alphaGrid[row + x] > 4) return true;
    }
  }
  return false;
}

export class CharacterStageRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram | null = null;
  private rig: CharacterRigData | null = null;
  private layers: GpuLayer[] = [];
  private sortedDrawList: GpuLayer[] = [];
  private byId = new Map<string, GpuLayer>();
  private destroyed = false;
  private contextLost = false;

  private cssWidth = 1;
  private cssHeight = 1;
  private resizeObs: ResizeObserver | null = null;

  private projMat = new Float32Array(9);
  private locProj: WebGLUniformLocation | null = null;
  private locShift: WebGLUniformLocation | null = null;
  private locSampler: WebGLUniformLocation | null = null;
  private locPass: WebGLUniformLocation | null = null;
  private locAlpha: WebGLUniformLocation | null = null;
  private locBloom: WebGLUniformLocation | null = null;
  private locHueRad: WebGLUniformLocation | null = null;
  private locBlush: WebGLUniformLocation | null = null;
  private locEqPhase: WebGLUniformLocation | null = null;

  private readonly onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private readonly onContextRestored = () => {
    this.contextLost = false;
    this.initProgram();
    if (this.rig) void this.mountRig(this.rig);
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      stencil: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 context unavailable');
    this.gl = gl;
    this.initProgram();

    this.cssWidth = Math.max(1, canvas.clientWidth);
    this.cssHeight = Math.max(1, canvas.clientHeight);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const cr = entry.contentRect;
          if (cr.width > 0 && cr.height > 0) {
            this.cssWidth = cr.width;
            this.cssHeight = cr.height;
          }
        }
      });
      this.resizeObs.observe(canvas);
    }

    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private initProgram(): void {
    const gl = this.gl;
    this.prog = buildProgram(gl);
    this.locProj = gl.getUniformLocation(this.prog, 'u_projMat');
    this.locShift = gl.getUniformLocation(this.prog, 'u_shiftPx');
    this.locSampler = gl.getUniformLocation(this.prog, 'u_sampler');
    this.locPass = gl.getUniformLocation(this.prog, 'u_pass');
    this.locAlpha = gl.getUniformLocation(this.prog, 'u_alpha');
    this.locBloom = gl.getUniformLocation(this.prog, 'u_bloom');
    this.locHueRad = gl.getUniformLocation(this.prog, 'u_hueRad');
    this.locBlush = gl.getUniformLocation(this.prog, 'u_blush');
    this.locEqPhase = gl.getUniformLocation(this.prog, 'u_eqPhase');
  }

  public async mountRig(rig: CharacterRigData): Promise<void> {
    const gl = this.gl;
    this.releaseLayers();
    this.rig = rig;

    const ordered = [...rig.parts].sort((a, b) => a.zIndex - b.zIndex);
    const bitmaps = await Promise.all(ordered.map((l) => fetchImage(l.src)));
    if (this.destroyed || this.contextLost) return;

    for (let i = 0; i < ordered.length; i++) {
      const spec = ordered[i];
      const img = bitmaps[i];
      const alphaMap = extractAlphaDownsampled(img, 96);

      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);

      const cols = Math.max(2, spec.meshCols);
      const rows = Math.max(2, spec.meshRows);
      const count = (cols + 1) * (rows + 1);
      const restPos = new Float32Array(count * 2);
      const livePos = new Float32Array(count * 2);
      const texCoord = new Float32Array(count * 2);

      let ptr = 0;
      for (let r = 0; r <= rows; r++) {
        const v = r / rows;
        const py = spec.bounds.y + v * spec.bounds.h;
        for (let c = 0; c <= cols; c++) {
          const u = c / cols;
          const px = spec.bounds.x + u * spec.bounds.w;
          restPos[ptr] = px;
          restPos[ptr + 1] = py;
          livePos[ptr] = px;
          livePos[ptr + 1] = py;
          texCoord[ptr] = u;
          texCoord[ptr + 1] = v;
          ptr += 2;
        }
      }

      const tris: number[] = [];
      const edgeSet = new Set<number>();
      const pushEdge = (i0: number, i1: number) => {
        const lo = Math.min(i0, i1);
        const hi = Math.max(i0, i1);
        edgeSet.add((lo << 16) | hi);
      };

      for (let r = 0; r < rows; r++) {
        const v0 = r / rows;
        const v1 = (r + 1) / rows;
        for (let c = 0; c < cols; c++) {
          const u0 = c / cols;
          const u1 = (c + 1) / cols;
          if (!cellHasOpaqueAlpha(alphaMap.grid, alphaMap.w, alphaMap.h, u0, v0, u1, v1)) {
            continue;
          }
          const a = r * (cols + 1) + c;
          const b = a + 1;
          const d = a + (cols + 1);
          const e = d + 1;
          tris.push(a, d, b, b, d, e);
          pushEdge(a, b);
          pushEdge(a, d);
          pushEdge(a, e);
          pushEdge(b, e);
          pushEdge(d, e);
        }
      }

      const edges: number[] = [];
      for (const packed of edgeSet) edges.push(packed >>> 16, packed & 0xffff);

      const vbo = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, livePos, gl.DYNAMIC_DRAW);

      const uvVbo = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, uvVbo);
      gl.bufferData(gl.ARRAY_BUFFER, texCoord, gl.STATIC_DRAW);

      const triIbo = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(tris), gl.STATIC_DRAW);

      const edgeIbo = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, edgeIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(edges), gl.STATIC_DRAW);

      const gpuLayer: GpuLayer = {
        spec,
        tex,
        vbo,
        uvVbo,
        triIbo,
        edgeIbo,
        triCount: tris.length,
        edgeCount: edges.length,
        cols,
        rows,
        restPos,
        livePos,
        texCoord,
        alphaGrid: alphaMap.grid,
        alphaW: alphaMap.w,
        alphaH: alphaMap.h,
        dynamicZ: spec.zIndex,
        frameOpacity: 1,
      };
      this.layers.push(gpuLayer);
      this.byId.set(spec.id, gpuLayer);
    }
    this.sortedDrawList = [...this.layers];
  }

  private computeProjection(viewW: number, viewH: number, zoom: number, panX: number, panY: number): void {
    const cw = this.rig!.canvas.width;
    const ch = this.rig!.canvas.height;
    const modelAspect = cw / ch;
    const viewAspect = viewW / viewH;
    const sx = (viewAspect > modelAspect ? modelAspect / viewAspect : 1) * zoom;
    const sy = (viewAspect > modelAspect ? 1 : viewAspect / modelAspect) * zoom;

    this.projMat[0] = (2 / cw) * sx;
    this.projMat[1] = 0;
    this.projMat[2] = 0;
    this.projMat[3] = 0;
    this.projMat[4] = -(2 / ch) * sy;
    this.projMat[5] = 0;
    this.projMat[6] = -sx + panX;
    this.projMat[7] = sy + panY;
    this.projMat[8] = 1;
  }

  public projectLiveAnchorToClient(
    anchorX: number,
    anchorY: number,
    offsetX: number,
    offsetY: number,
    layerId: string | undefined,
    cam: { zoom: number; panX: number; panY: number }
  ): { x: number; y: number } {
    if (!this.rig || this.cssWidth <= 0 || this.cssHeight <= 0) return { x: 0, y: 0 };

    let mx = anchorX + offsetX;
    let my = anchorY + offsetY;

    const layer = layerId ? this.byId.get(layerId) : undefined;
    if (layer && layer.frameOpacity > 0.01) {
      const { bounds } = layer.spec;
      const u = clampVal((anchorX - bounds.x) / Math.max(1, bounds.w), 0, 1);
      const v = clampVal((anchorY - bounds.y) / Math.max(1, bounds.h), 0, 1);
      const col = Math.min(layer.cols, Math.round(u * layer.cols));
      const row = Math.min(layer.rows, Math.round(v * layer.rows));
      const idx = (row * (layer.cols + 1) + col) * 2;
      mx = layer.livePos[idx];
      my = layer.livePos[idx + 1];
    }

    this.computeProjection(this.cssWidth, this.cssHeight, cam.zoom, cam.panX, cam.panY);
    const ndcX = this.projMat[0] * mx + this.projMat[6];
    const ndcY = this.projMat[4] * my + this.projMat[7];
    return {
      x: (ndcX + 1) * 0.5 * this.cssWidth,
      y: (1 - ndcY) * 0.5 * this.cssHeight,
    };
  }

  public projectModelRadiusToClientPx(modelRadius: number, zoom: number): number {
    if (!this.rig) return 40;
    this.computeProjection(this.cssWidth, this.cssHeight, zoom, 0, 0);
    return Math.max(16, this.projMat[0] * modelRadius * 0.5 * this.cssWidth);
  }

  public unprojectClient(
    cx: number,
    cy: number,
    cam: { zoom: number; panX: number; panY: number }
  ): { x: number; y: number } {
    if (!this.rig || this.cssWidth <= 0 || this.cssHeight <= 0) return { x: 0, y: 0 };
    this.computeProjection(this.cssWidth, this.cssHeight, cam.zoom, cam.panX, cam.panY);
    const ndcX = (cx / this.cssWidth) * 2 - 1;
    const ndcY = 1 - (cy / this.cssHeight) * 2;
    return {
      x: (ndcX - this.projMat[6]) / this.projMat[0],
      y: (ndcY - this.projMat[7]) / this.projMat[4],
    };
  }

  public hitTestLayerAtModelPoint(
    mx: number,
    my: number,
    layerVisibility: Record<string, boolean>
  ): RigLayerSpec | null {
    for (let i = this.sortedDrawList.length - 1; i >= 0; i--) {
      const layer = this.sortedDrawList[i];
      const id = layer.spec.id;
      if (layer.frameOpacity <= 0.05 || layerVisibility[id] === false) continue;
      if (id.startsWith('led_expr_') || id === 'led_voice_wave' || id === 'visor_glint' || id === 'neck_shadow') {
        continue;
      }
      const b = layer.spec.bounds;
      if (mx < b.x || mx > b.x + b.w || my < b.y || my > b.y + b.h) continue;
      const u = (mx - b.x) / Math.max(1, b.w);
      const v = (my - b.y) / Math.max(1, b.h);
      const ax = Math.min(layer.alphaW - 1, Math.max(0, Math.floor(u * layer.alphaW)));
      const ay = Math.min(layer.alphaH - 1, Math.max(0, Math.floor(v * layer.alphaH)));
      if (layer.alphaGrid[ay * layer.alphaW + ax] > 28) {
        return layer.spec;
      }
    }
    return null;
  }

  /**
   * Ellipsoidal 360° torso spine & cylinder projection.
   * Preserves 74% volume width at 90° side profile so torso NEVER flattens to a line!
   */
  private transformTorsoInto(
    out: Float32Array,
    x: number,
    y: number,
    pose: RigPose,
    sec: SecondaryMotionState,
    sB: number,
    volScaleB: number
  ): void {
    const tp = this.rig!.anchors.torsoPivot;
    const tiltRad = (pose.torsoTilt * Math.PI) / 180;
    const pitchNorm = (pose.torsoPitch + pose.stageTiltY * 0.5) / 20;
    const breathDelta = pose.breath - 0.35;
    const chestZone = clampVal(1 - Math.abs(y - (tp.y - 180)) / 280, 0, 1);
    const shrugLift = y < tp.y - 220 ? pose.shoulderShrug * 18 * smoothRange(tp.y - 220, tp.y - 380, y) : 0;

    // Ellipsoidal width scaling around vertical spine axis tp.x
    const dxSpine = x - tp.x;
    let bx = tp.x + dxSpine * volScaleB * (1 + breathDelta * 0.015 * chestZone);
    let by = y - breathDelta * 7.5 * chestZone - shrugLift - pose.hop * 32 + sec.kneeSpring * 9;

    // Subtle 3D chest forward arc on turntable yaw & torso pitch
    const relH = clampVal((tp.y - by) / 420, -0.2, 1.2);
    bx += sB * 10 * relH;
    by += pitchNorm * 14 * relH;

    spinInto(out, bx, by, tp.x, tp.y, tiltRad);
  }

  /**
   * Neck bend with strict bottom collar-lock (`frac = 0` at collar) and top chin-lock (`frac = 1` at headPivot).
   */
  private bendNeckInto(
    out: Float32Array,
    x: number,
    y: number,
    pose: RigPose,
    sec: SecondaryMotionState,
    sB: number,
    volScaleB: number,
    sH: number
  ): void {
    const np = this.rig!.anchors.neckPivot;
    const hp = this.rig!.anchors.headPivot;
    this.transformTorsoInto(regB, np.x, np.y, pose, sec, sB, volScaleB);
    const liveNx = regB[0];
    const liveNy = regB[1];

    // Strict collar lock below y=585 so inner tee never slides outside jacket collar!
    const frac = hermiteCurve((liveNy - 10 - y) / Math.max(20, np.y - 10 - hp.y));
    const rollRad = (pose.headRoll * Math.PI) / 180;
    spinInto(out, x, y, liveNx, liveNy, rollRad * frac * 0.48);
    out[0] += sH * 10 * frac;
    out[1] -= ((pose.headPitch / 30) * 10 + pose.neckExtend * 14) * frac;
  }

  private updateMeshVertices(
    layer: GpuLayer,
    pose: RigPose,
    sec: SecondaryMotionState,
    cfg: StageDrawConfig,
    thetaB: number,
    cB: number,
    sB: number,
    volScaleB: number,
    thetaH: number,
    cH: number,
    sH: number
  ): void {
    const { id, bounds, pivot } = layer.spec;
    const rest = layer.restPos;
    const live = layer.livePos;
    const uvs = layer.texCoord;
    const vertTotal = rest.length / 2;

    const axisX = this.rig!.anchors.headPivot.x; // 431.5
    const hp = this.rig!.anchors.headPivot;
    this.transformTorsoInto(regA, hp.x, hp.y, pose, sec, sB, volScaleB);
    this.bendNeckInto(regA, regA[0], regA[1], pose, sec, sB, volScaleB, sH);
    const liveHx = regA[0];
    const liveHy = regA[1];
    const headShiftX = liveHx - hp.x;
    const headShiftY = liveHy - hp.y;

    const pitch = (pose.headPitch + pose.stageTiltY * 0.6) / 30;
    const rollRad = (pose.headRoll * Math.PI) / 180;
    const breathDelta = pose.breath - 0.35;

    const isLegLayer = id === 'leg_R' || id === 'leg_L';
    const isArmLayer = id === 'arm_R' || id === 'arm_L';
    const isTorsoCore =
      id === 'jacket_collar_back' ||
      id === 'body_neck' ||
      id === 'neck_shadow' ||
      id === 'jacket_torso' ||
      id === 'zipper_pull';
    const isVisorOrLed = id === 'visor_body' || id === 'visor_glint' || id.startsWith('led_');

    for (let k = 0; k < vertTotal; k++) {
      const rx = rest[k * 2];
      const ry = rest[k * 2 + 1];
      const u = uvs[k * 2];
      const v = uvs[k * 2 + 1];
      let x = rx;
      let y = ry;

      // 1. Soft-body Verlet strand deformations
      if (id === 'back_hair') {
        const lower = v * v;
        const sway = v < 0.5 ? sec.backMid * (v * 2) * 16 : sec.backMid * 16 + sec.backTip * ((v - 0.5) * 2) * 24;
        // Crown lock: top of hair (v < 0.28) stays pinned to skull silhouette!
        const crownFree = smoothRange(0.18, 0.52, v);
        x += (sway + (u - 0.5) * v * (Math.abs(sec.backTip) * 10 + breathDelta * 4)) * crownFree;
        y += -Math.abs(sec.backTip) * lower * 6 * crownFree;
      } else if (id === 'hair_bangs') {
        const tipWeight = smoothRange(0.26, 0.78, v);
        x += (sec.bangsSway * v * v * 20 + Math.sin(u * Math.PI) * sec.bangsSway * v * 7) * tipWeight;
        y += (-Math.abs(sec.bangsSway) * v * 5 - pitch * v * 5) * tipWeight;
      } else if (id === 'hair_side_R' || id === 'hair_side_L') {
        const sideSign = id === 'hair_side_R' ? -1 : 1;
        const tipWeight = smoothRange(0.18, 0.65, v);
        x += (sec.sideMid * v * 15 + sec.sideTip * v * v * 22 + sideSign * v * Math.abs(sec.sideTip) * 8) * tipWeight;
        y += -Math.abs(sec.sideTip) * v * 5 * tipWeight;
      } else if (id === 'face_base') {
        const cheekBand = smoothRange(0.55, 0.95, v);
        x += (u - 0.5) * 2 * cheekBand * (pose.blush * 3.0 + pose.happyArc * 2.2);
        y += cheekBand * (-pitch * 5.0);
      } else if (id === 'jacket_torso') {
        const lowerHem = smoothRange(0.25, 0.95, v);
        x += sec.jacketSway * lowerHem * lowerHem * 12 + (u - 0.5) * breathDelta * 5 * (1 - v * 0.4);
        y += -breathDelta * 5 * (1 - v);
        // Coupled clavicle / shoulder fabric lift when raising right or left arm
        if (ry < 790) {
          if (rx < 420 && Math.abs(pose.armRightAngle) > 0.5) {
            const dR = Math.hypot((rx - 285) * 0.95, (ry - 648) * 0.82);
            const liftR = clampVal(pose.armRightAngle / 85, -0.25, 1.1) * Math.exp(-(dR * dR) / (2 * 78 * 78));
            y -= liftR * 17;
            x += liftR * 6;
          } else if (rx > 443 && Math.abs(pose.armLeftAngle) > 0.5) {
            const dL = Math.hypot((rx - 578) * 0.95, (ry - 648) * 0.82);
            const liftL = clampVal(pose.armLeftAngle / 85, -0.25, 1.1) * Math.exp(-(dL * dL) / (2 * 78 * 78));
            y -= liftL * 17;
            x -= liftL * 6;
          }
        }
      }

      // 2. Skeletal & 360° Turnaround Projection
      if (isLegLayer) {
        const isRight = id === 'leg_R';
        const hip = isRight ? this.rig!.anchors.hipR : this.rig!.anchors.hipL;
        const sideSign = isRight ? -1 : 1;

        // Continuous 3D circular hip orbit around axisX (431.5) — zero sign-flip jump at 90°!
        const hipOffset = hip.x - axisX;
        const orbitedHipX = axisX + hipOffset * cB;
        const localLegX = rx - hip.x;
        const cylThickness = 0.88 + 0.12 * Math.abs(cB);
        x = orbitedHipX + localLegX * cylThickness;

        // Dual-Joint Hip -> Knee -> Ankle Smooth Skinning (with waist-lock under jacket hem!)
        const waistLock = smoothRange(0.04, 0.22, v);
        const hipDeg = isRight ? -pose.legRightHip : pose.legLeftHip;
        const kneeDeg = isRight ? pose.legRightKnee : pose.legLeftKnee;
        const hopAir = Math.max(0, pose.hop);
        const squat = Math.max(0, -pose.hop) + Math.max(0, sec.kneeSpring * 0.45);

        const legRotDir = clampVal(cB * 2.2, -1, 1);
        const thighRad = ((hipDeg * (Math.abs(cB) > 0.25 ? legRotDir : (sB >= 0 ? -1 : 1))) * Math.PI) / 180 * waistLock;
        spinInto(regA, x, y, orbitedHipX, hip.y, thighRad);
        x = regA[0];
        y = regA[1];

        // Compute live knee joint (at v = 0.45, y = hip.y + 148) and bend lower calf/sneaker smoothly
        const totalKneeDeg = kneeDeg + squat * 26;
        if (Math.abs(totalKneeDeg) > 0.2 && v > 0.36) {
          spinInto(regElbow, orbitedHipX, hip.y + 148, orbitedHipX, hip.y, thighRad);
          const kneeWeight = smoothRange(0.36, 0.58, v);
          const kneeDir = Math.abs(sB) > 0.35 ? (sB > 0 ? -1 : 1) : sideSign * 0.55;
          const kneeRad = ((totalKneeDeg * kneeDir) * Math.PI) / 180 * kneeWeight;
          spinInto(regA, x, y, regElbow[0], regElbow[1], kneeRad);
          x = regA[0];
          y = regA[1] - Math.abs(totalKneeDeg) * 0.22 * kneeWeight;
        }

        const pelvisFollow = 1 - smoothRange(0.15, 0.85, v);
        const torsoHipShiftX = ((pose.torsoTilt / 18) * 8 + sec.jacketSway * 9) * pelvisFollow;
        x += torsoHipShiftX;
        y += -hopAir * 32 + squat * 14 * pelvisFollow + (pose.stageTiltY / 20) * 10 * (v - 0.5);
      } else if (isArmLayer) {
        const isRight = id === 'arm_R';
        const shX = isRight ? 295 : 568;
        const shYBase = 654;
        const wristRestX = isRight ? 111 : 752;
        const wristRestY = 1020;

        // True 2D sleeve bone axis vector (shoulder -> wrist) for shear-free elbow bending
        const bx0 = wristRestX - shX;
        const by0 = wristRestY - shYBase;
        const boneLen = Math.hypot(bx0, by0); // ~409px
        const sBone = ((rx - shX) * (bx0 / boneLen) + (ry - shYBase) * (by0 / boneLen)) / boneLen;

        // Continuous 3D shoulder socket & bone centerline orbit (slightly centered back on deltoid in 90° profile!)
        const profileBackOffset = -sB * 8;
        const orbitedShX = axisX + (shX - axisX) * cB + profileBackOffset;
        const shY = shYBase - pose.shoulderShrug * 16;

        const boneT = clampVal((ry - shYBase) / by0, -0.16, 1.12);
        const boneRestX = shX + bx0 * boneT;
        const radialOffset = rx - boneRestX;

        const orbitedBoneX = axisX + (boneRestX - axisX) * cB + profileBackOffset;
        const sleeveCyl = 0.86 + 0.14 * Math.abs(cB);
        x = orbitedBoneX + radialOffset * sleeveCyl;
        y = ry - pose.shoulderShrug * 16;

        const upperDeg = isRight ? pose.armRightAngle : pose.armLeftAngle;
        const elbowDeg = isRight ? pose.armRightElbow : pose.armLeftElbow;
        const follow = isRight ? sec.armFollowR : sec.armFollowL;
        const breathSwing = (isRight ? 1 : -1) * 0.038 * breathDelta * cB;

        // Smooth C^1 arm swing direction across 0° (outward), ±90° (forward), and 180° (outward)
        const armDir = isRight
          ? clampVal((cB - sB) * 2.2, -1, 1)
          : clampVal((-cB - sB) * 2.2, -1, 1);

        // Rigid spherical ball-joint rotation around shoulder center (0 swirl distortion!)
        const upperRad = ((upperDeg * armDir) * Math.PI) / 180 + breathSwing + follow * 0.12 * armDir;
        spinInto(regA, x, y, orbitedShX, shY, upperRad);
        x = regA[0];
        y = regA[1];

        // True axial bone-projected elbow crease bend (perpendicular to sleeve, zero diagonal shear!)
        if (Math.abs(elbowDeg) > 0.2 && sBone > 0.34) {
          const restElbowX = axisX + (shX + bx0 * 0.48 - axisX) * cB;
          const restElbowY = shY + by0 * 0.48;
          spinInto(regElbow, restElbowX, restElbowY, orbitedShX, shY, upperRad);
          const elbowWeight = smoothRange(0.35, 0.58, sBone);
          const elbowRad = ((elbowDeg * armDir) * Math.PI) / 180 * elbowWeight;
          spinInto(regA, x, y, regElbow[0], regElbow[1], elbowRad);
          x = regA[0];
          y = regA[1];
        }

        const tp = this.rig!.anchors.torsoPivot;
        const breathChest = breathDelta * 7.5 * 0.85;
        y = y - breathChest - pose.hop * 32 + sec.kneeSpring * 9;
        spinInto(regA, x, y, tp.x, tp.y, (pose.torsoTilt * Math.PI) / 180);
        x = regA[0];
        y = regA[1];
      } else if (isTorsoCore) {
        const tp = this.rig!.anchors.torsoPivot;
        if (id === 'zipper_pull') {
          spinInto(regA, x, y, bounds.x + bounds.w * 0.5, bounds.y + bounds.h * 0.15, sec.zipperSwing * 0.34);
          x = regA[0];
          y = regA[1];
        }

        // Rotate interior front torso features (`jacket_torso`, `zipper_pull`, and lower V-neck `body_neck`)
        // on the 3D chest cylinder while pinning `jacket_torso`'s outer edges to the full torso silhouette!
        if (id === 'jacket_torso') {
          x = projectTorsoSurfaceX(x, ry, tp.x, torsoRadiusAt(ry), thetaB, cB, true);
        } else if (id === 'zipper_pull') {
          x = projectTorsoSurfaceX(x, ry, tp.x, torsoRadiusAt(ry), thetaB, cB, false);
        } else if (id === 'body_neck' || id === 'neck_shadow') {
          const chestWrap = smoothRange(552, 598, ry);
          if (chestWrap > 0.005) {
            const wrappedX = projectTorsoSurfaceX(x, ry, tp.x, torsoRadiusAt(ry), thetaB, cB, false);
            x = x * (1 - chestWrap) + wrappedX * chestWrap;
          }
        }

        this.transformTorsoInto(regA, x, y, pose, sec, sB, volScaleB);
        x = regA[0];
        y = regA[1];

        if (id === 'body_neck' || id === 'neck_shadow') {
          this.bendNeckInto(regA, x, y, pose, sec, sB, volScaleB, sH);
          x = regA[0];
          y = regA[1];
          if (id === 'neck_shadow') {
            x += sH * 6;
            y -= pitch * 6;
          }
        }
      } else {
        // HEAD, EARS, HAIR, VISOR & CROWN (Unified Concentric 3D Ellipsoid Skinning!)
        let hx = x;
        let hy = y;
        const rSkull = skullRadiusAt(ry);

        if (isVisorOrLed) {
          if (id === 'visor_glint') {
            x = clampVal(x + sH * 16, 268, 595);
            y -= pitch * 5;
          } else if (id === 'led_eye_R' || id === 'led_eye_L') {
            const isRightEye = id === 'led_eye_R';
            const open = isRightEye ? pose.eyeRightOpen : pose.eyeLeftOpen;
            const ecx = bounds.x + bounds.w * 0.5 + (isRightEye ? -1 : 1) * pose.eyeSpacing * 20;
            const ecy = bounds.y + bounds.h * 0.5;
            const sy = clampVal(open, 0.08, 1.28) * pose.eyeScale;
            const sx = (open < 0.25 ? 1 + (0.25 - open) * 0.55 : 1) * pose.eyeScale;
            x = clampVal(ecx + (rx - (bounds.x + bounds.w * 0.5)) * sx + pose.gazeX * 16 + sec.eyeBounceX * 4, 274, 589);
            y = ecy + (ry - (bounds.y + bounds.h * 0.5)) * sy - pose.gazeY * 11 + sec.eyeBounceY * 3.5;
          } else if (id.startsWith('led_expr_')) {
            const ecx = bounds.x + bounds.w * 0.5;
            const ecy = bounds.y + bounds.h * 0.5;
            const pop = (id === 'led_expr_starry' ? 1 + Math.sin(cfg.clockSec * 7.5) * 0.05 : 1) * pose.eyeScale;
            const sideBias = x < axisX ? -pose.eyeSpacing * 16 : pose.eyeSpacing * 16;
            x = clampVal(ecx + (rx - ecx) * pop + sideBias + pose.gazeX * 14 + sec.eyeBounceX * 3.5, 272, 591);
            y = ecy + (ry - ecy) * pop - pose.gazeY * 10 + sec.eyeBounceY * 3.0;
          } else if (id === 'led_voice_wave') {
            const wcy = bounds.y + bounds.h * 0.5;
            const amp = 0.25 + pose.voiceEq * (0.65 + 0.35 * Math.abs(Math.sin(cfg.clockSec * 15 + u * 10)));
            y = wcy + (ry - wcy) * amp;
          }

          // Concentric visor shell (rSkull + 4px): locked 1:1 to face_base cheek curvature!
          const rVisor = skullRadiusAt(y) + 4;
          hx = projectHeadSphereX(x, axisX, rVisor, thetaH, cH);
          const frontArc = Math.sqrt(Math.max(0, 1 - Math.min(1, Math.pow((hx - axisX) / Math.max(24, rVisor), 2))));
          hy = y - pitch * (9 + 6 * frontArc);
        } else if (id === 'ear_R' || id === 'earring_R' || id === 'ear_L') {
          // Continuous 3D vector ear orbit: exact identity at 0°, backward helix at ±90°, outer mirror at 180°!
          const isRightEar = id === 'ear_R' || id === 'earring_R';
          const earBaseCenter = isRightEar ? 256 : 607;
          const rEarOrbit = 175.5;
          const radialOut = isRightEar ? earBaseCenter - x : x - earBaseCenter;
          const phiEar = (isRightEar ? -Math.PI * 0.5 : Math.PI * 0.5) + thetaH;
          hx =
            axisX +
            (rEarOrbit + radialOut) * Math.sin(phiEar) -
            radialOut * 0.55 * Math.cos(phiEar) * (isRightEar ? 1 : -1);
          hy = y - pitch * 6;
        } else if (id === 'ahoge') {
          const pivX = bounds.x + bounds.w * pivot.x;
          const pivY = bounds.y + bounds.h * pivot.y;
          spinInto(regA, x, y, pivX, pivY, sec.ahogeSway * 0.28);
          hx = axisX + (regA[0] - axisX) * cH;
          hy = regA[1] - pitch * 7;
        } else if (id === 'crown_doodle') {
          const cx = bounds.x + bounds.w * 0.5;
          const cy = bounds.y + bounds.h * 0.5;
          spinInto(regA, x, y, cx, cy, sec.crownFloat * 0.14 + Math.sin(cfg.clockSec * 2.1) * 0.04);
          const orbitedCx = axisX + (cx - axisX) * cH;
          hx = orbitedCx + (regA[0] - cx) * (0.68 + 0.32 * Math.abs(cH));
          hy = regA[1] - (sec.crownFloat * 15 + Math.sin(cfg.clockSec * 2.4) * 5 + pose.crownOffset * 28) - pitch * 10;
        } else if (id === 'face_base') {
          hx = projectHeadSphereX(x, axisX, rSkull, thetaH, cH);
          const frontArc = Math.sqrt(Math.max(0, 1 - Math.min(1, Math.pow((hx - axisX) / Math.max(24, rSkull), 2))));
          hy = y - pitch * (8 + 5 * frontArc);
        } else if (id === 'hair_bangs' || id === 'hair_side_R' || id === 'hair_side_L') {
          // Unified front-hair shell (rSkull + 8px at visor, +38px fluffy dome boost at upper crown)
          // keeps bangs & side-hair seams fused and locked over the visor/forehead!
          const domeBoost = (1 - smoothRange(190, 325, ry)) * 38;
          const rHair = rSkull + 8 + domeBoost;
          hx = projectHeadSphereX(x, axisX, rHair, thetaH, cH);
          const frontArc = Math.sqrt(Math.max(0, 1 - Math.min(1, Math.pow((hx - axisX) / Math.max(24, rHair), 2))));
          hy = y - pitch * (8 + 6 * frontArc);
        } else {
          // `back_hair` & `back_hair_cap`: full fluffy rear cranium volume; on ±90° side profile,
          // tuck the front-facing cheek/chin edge inside `rSkull - 6` so rear hair never pokes out past nose/visor!
          const dx = x - axisX;
          const isFrontProfileSide = dx * sH > 0;
          const profileTuck =
            isFrontProfileSide
              ? (cH >= 0 ? Math.abs(sH) : Math.abs(sH) * (1 - smoothRange(0, 0.20, -cH))) *
                smoothRange(235, 335, ry)
              : 0;
          const absDx = Math.abs(dx) * (0.93 + 0.07 * Math.abs(cH));
          const tuckedAbs = absDx * (1 - profileTuck) + Math.min(absDx, Math.max(40, rSkull - 7)) * profileTuck;
          const rearShift = -10 * sH * (1 - smoothRange(0.15, 0.85, Math.max(0, -cH)));
          hx = axisX + (dx < 0 ? -tuckedAbs : tuckedAbs) + rearShift;
          hy = y - pitch * 7;
        }

        spinInto(regA, hx + headShiftX, hy + headShiftY, liveHx, liveHy, rollRad);
        x = regA[0];
        y = regA[1];
      }

      // 3. Coupled Elastic Puppet Pin Deformation Field (zero cross-layer tear!)
      if (cfg.puppetHandles.length > 0) {
        writePuppetField(rx, ry, id, cfg.puppetHandles, cfg.coupledPinning);
        x += puppetDeltaReg[0];
        y += puppetDeltaReg[1];
      }

      live[k * 2] = x;
      live[k * 2 + 1] = y;
    }
  }

  private drawLayer(
    layer: GpuLayer,
    pass: number,
    alpha: number,
    bloom = 0,
    hueRad = 0,
    blush = 0,
    eqPhase = 0,
    shiftX = 0,
    shiftY = 0
  ): void {
    if (layer.triCount === 0 || alpha <= 0.004) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, layer.livePos);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, layer.uvVbo);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, layer.tex);
    gl.uniform1i(this.locSampler, 0);
    gl.uniform1i(this.locPass, pass);
    gl.uniform1f(this.locAlpha, alpha);
    gl.uniform1f(this.locBloom, bloom);
    gl.uniform1f(this.locHueRad, hueRad);
    gl.uniform1f(this.locBlush, blush);
    gl.uniform1f(this.locEqPhase, eqPhase);
    gl.uniform2f(this.locShift, shiftX, shiftY);

    if (pass === 1) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, layer.edgeIbo);
      gl.drawElements(gl.LINES, layer.edgeCount, gl.UNSIGNED_SHORT, 0);
    } else {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, layer.triIbo);
      gl.drawElements(gl.TRIANGLES, layer.triCount, gl.UNSIGNED_SHORT, 0);
    }
  }

  private writeStencilMask(layer: GpuLayer, refValue: number): void {
    const gl = this.gl;
    gl.colorMask(false, false, false, false);
    gl.stencilFunc(gl.ALWAYS, refValue, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.stencilMask(0xff);
    this.drawLayer(layer, 3, 1);
    gl.colorMask(true, true, true, true);
  }

  public drawFrame(pose: RigPose, sec: SecondaryMotionState, cfg: StageDrawConfig): void {
    const gl = this.gl;
    if (!this.rig || !this.prog || this.destroyed || this.contextLost) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(this.cssWidth * dpr));
    const h = Math.max(1, Math.floor(this.cssHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    gl.viewport(0, 0, w, h);
    gl.stencilMask(0xff);
    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    this.computeProjection(w, h, cfg.zoom, cfg.panX, cfg.panY);
    gl.useProgram(this.prog);
    gl.uniformMatrix3fv(this.locProj, false, this.projMat);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Yaw is hard-limited: body twist ±25°, head (incl. body follow) ±35° so single-view front artwork never clips
    const thetaB = (clampVal(pose.torsoYaw, -25, 25) * Math.PI) / 180;
    const cB = Math.cos(thetaB);
    const sB = Math.sin(thetaB);
    const volScaleB = Math.hypot(cB, 0.74 * sB);

    const thetaH = (clampVal(pose.torsoYaw * 0.45 + pose.headYaw, -35, 35) * Math.PI) / 180;
    const cH = Math.cos(thetaH);
    const sH = Math.sin(thetaH);

    // 3D ear & temple horizon visibility within ±35° head turn
    const phiEarR = -Math.PI * 0.5 + thetaH;
    const phiEarL = Math.PI * 0.5 + thetaH;
    const rightEarVis = smoothRange(-0.35, -0.02, Math.cos(phiEarR));
    const leftEarVis = smoothRange(-0.35, -0.02, Math.cos(phiEarL));
    const phiSideR = -1.25 + thetaH;
    const phiSideL = 1.25 + thetaH;

    const visible = (id: string) => cfg.layerVisibility[id] !== false;
    const overlayWeight = Math.max(pose.happyArc, pose.starryEyes, pose.coolSlant);
    const pillAlpha = clampVal(1 - overlayWeight * 1.15, 0, 1);
    const isWink = pose.eyeLeftOpen > 0.7 && pose.eyeRightOpen < 0.25 && pose.happyArc > 0.3;
    const hueRad = (pose.ledHueShift * Math.PI) / 180;

    for (const layer of this.layers) {
      const id = layer.spec.id;
      let op = visible(id) ? 1 : 0;
      let z = layer.spec.zIndex;

      if (op > 0) {
        if (id === 'leg_R' || id === 'leg_L') {
          const legDepth = (id === 'leg_R' ? 1 : -1) * sB;
          z = 3.5 + legDepth * 0.8;
        } else if (id === 'arm_R' || id === 'arm_L') {
          const armDepth = (id === 'arm_R' ? 1 : -1) * sB;
          z = 7.1 + armDepth * 0.2;
        } else if (id === 'ear_R' || id === 'earring_R') {
          op *= rightEarVis;
        } else if (id === 'ear_L') {
          op *= leftEarVis;
        } else if (id === 'hair_side_R') {
          const cosSide = Math.cos(phiSideR);
          op *= smoothRange(-0.32, 0.08, cosSide);
          z = cosSide < 0 ? 15.2 : 26;
        } else if (id === 'hair_side_L') {
          const cosSide = Math.cos(phiSideL);
          op *= smoothRange(-0.32, 0.08, cosSide);
          z = cosSide < 0 ? 15.2 : 27;
        } else if (id === 'visor_glint') {
          op *= 0.42;
        } else if (id === 'led_eye_R') {
          op *= isWink ? 0 : pillAlpha;
        } else if (id === 'led_eye_L') {
          op *= isWink ? 1 : pillAlpha;
        } else if (id === 'led_expr_happy') {
          op *= isWink ? 0 : pose.happyArc;
        } else if (id === 'led_expr_wink_R') {
          op *= isWink ? 1 : 0;
        } else if (id === 'led_expr_starry') {
          op *= pose.starryEyes;
        } else if (id === 'led_expr_tsun') {
          op *= pose.coolSlant;
        } else if (id === 'led_voice_wave') {
          op *= pose.voiceEq;
        }
      }

      layer.frameOpacity = op;
      layer.dynamicZ = z;

      if (op > 0.008) {
        this.updateMeshVertices(layer, pose, sec, cfg, thetaB, cB, sB, volScaleB, thetaH, cH, sH);
      }
    }

    this.sortedDrawList.sort((a, b) => a.dynamicZ - b.dynamicZ);

    for (const layer of this.sortedDrawList) {
      const id = layer.spec.id;
      const op = layer.frameOpacity;
      if (op <= 0.008) continue;

      if (id === 'body_neck') {
        this.drawLayer(layer, 0, op);
        gl.enable(gl.STENCIL_TEST);
        this.writeStencilMask(layer, 4);
        gl.disable(gl.STENCIL_TEST);
        continue;
      }

      if (id === 'neck_shadow') {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.EQUAL, 4, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        gl.stencilMask(0x00);
        this.drawLayer(layer, 0, op * 0.7);
        gl.disable(gl.STENCIL_TEST);
        continue;
      }

      if (id === 'face_base') {
        this.drawLayer(layer, 0, op, 0, 0, pose.blush);
        gl.enable(gl.STENCIL_TEST);
        this.writeStencilMask(layer, 2);

        const bangs = this.byId.get('hair_bangs');
        if (bangs && bangs.frameOpacity > 0.02) {
          gl.stencilFunc(gl.EQUAL, 2, 0xff);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          gl.stencilMask(0x00);
          const sx = sH * 5 + sec.bangsSway * 4;
          const sy = 11 - pitchShadowOffset(pose);
          this.drawLayer(bangs, 2, 0.16 * bangs.frameOpacity, 0, 0, 0, 0, sx, sy);
        }
        gl.disable(gl.STENCIL_TEST);
        continue;
      }

      if (id === 'visor_body') {
        this.drawLayer(layer, 0, op);
        gl.enable(gl.STENCIL_TEST);
        this.writeStencilMask(layer, 1);
        gl.disable(gl.STENCIL_TEST);
        continue;
      }

      if (id === 'visor_glint') {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.EQUAL, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        gl.stencilMask(0x00);
        this.drawLayer(layer, 0, op);
        gl.disable(gl.STENCIL_TEST);
        continue;
      }

      if (id.startsWith('led_')) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.EQUAL, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        gl.stencilMask(0x00);
        const bloom = id === 'led_expr_starry' ? pose.visorBloom * 1.2 : pose.visorBloom;
        const eq = id === 'led_voice_wave' ? cfg.clockSec : 0;
        this.drawLayer(layer, 0, op, bloom, hueRad, 0, eq);
        gl.disable(gl.STENCIL_TEST);
        continue;
      }

      this.drawLayer(layer, 0, op);
    }

    if (cfg.showMesh) {
      gl.disable(gl.STENCIL_TEST);
      for (const layer of this.sortedDrawList) {
        if (layer.frameOpacity <= 0.04) continue;
        this.drawLayer(layer, 1, 0.28);
      }
    }
  }

  private releaseLayers(): void {
    const gl = this.gl;
    for (const l of this.layers) {
      gl.deleteTexture(l.tex);
      gl.deleteBuffer(l.vbo);
      gl.deleteBuffer(l.uvVbo);
      gl.deleteBuffer(l.triIbo);
      gl.deleteBuffer(l.edgeIbo);
    }
    this.layers = [];
    this.sortedDrawList = [];
    this.byId.clear();
  }

  public dispose(): void {
    this.destroyed = true;
    this.resizeObs?.disconnect();
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.releaseLayers();
    if (this.prog) {
      this.gl.deleteProgram(this.prog);
      this.prog = null;
    }
  }
}

function pitchShadowOffset(pose: RigPose): number {
  return ((pose.headPitch + pose.stageTiltY * 0.5) / 30) * 5;
}
