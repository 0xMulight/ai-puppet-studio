import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Film,
  Grid3x3,
  ImageDown,
  Layers,
  Link2,
  Maximize2,
  Mic,
  MicOff,
  MousePointer2,
  Pin,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
  Sun,
  User,
  Wind,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { SecondaryMotionSolver } from './core/verletSolver';
import { CharacterStageRenderer } from './core/stageRenderer';
import { MicrophoneVoiceDriver } from './core/micDriver';
import { StudioSlider } from './components/StudioSlider';
import { MobileDrawer } from './components/MobileDrawer';
import {
  DynamicBackdrop,
  DYNAMIC_SCENES,
  UTILITY_THEMES,
  isDynamicScene,
  type StageTheme,
} from './components/DynamicBackdrop';
import {
  ACTION_PRESETS,
  DEFAULT_SIM_SETTINGS,
  MOOD_PRESETS,
  NEUTRAL_POSE,
  type ActionId,
  type CameraFraming,
  type CharacterRigData,
  type ControlMode,
  type LayerCategory,
  type MoodId,
  type PuppetHandle,
  type RigPose,
  type SimulationSettings,
} from './core/rigTypes';

type PanelTab = 'params' | 'physics' | 'layers';

const DEFAULT_PUPPET_HANDLES: PuppetHandle[] = [
  { id: 'pin_ahoge', label: '头顶呆毛', layerIds: ['ahoge', 'hair_bangs'], anchorX: 410, anchorY: 96, offsetX: 0, offsetY: 0, falloffRadius: 120, accent: '#c084fc' },
  { id: 'pin_crown', label: '涂鸦皇冠', layerIds: ['crown_doodle'], anchorX: 622, anchorY: 98, offsetX: 0, offsetY: 0, falloffRadius: 120, accent: '#fb923c' },
  { id: 'pin_hair_R', label: '右鬓紫发', layerIds: ['hair_side_R', 'back_hair'], anchorX: 215, anchorY: 365, offsetX: 0, offsetY: 0, falloffRadius: 145, accent: '#a855f7' },
  { id: 'pin_hair_L', label: '左鬓紫发', layerIds: ['hair_side_L', 'back_hair'], anchorX: 648, anchorY: 365, offsetX: 0, offsetY: 0, falloffRadius: 145, accent: '#a855f7' },
  { id: 'pin_visor', label: '头部与护目镜', layerIds: [], anchorX: 432, anchorY: 420, offsetX: 0, offsetY: 0, falloffRadius: 210, accent: '#38e8ff' },
  { id: 'pin_arm_R', label: '右手腕', layerIds: ['arm_R'], anchorX: 138, anchorY: 940, offsetX: 0, offsetY: 0, falloffRadius: 215, accent: '#f472b6' },
  { id: 'pin_arm_L', label: '左手腕', layerIds: ['arm_L'], anchorX: 726, anchorY: 940, offsetX: 0, offsetY: 0, falloffRadius: 215, accent: '#f472b6' },
  { id: 'pin_foot_R', label: '右脚潮鞋', layerIds: ['leg_R'], anchorX: 336, anchorY: 1358, offsetX: 0, offsetY: 0, falloffRadius: 175, accent: '#34d399' },
  { id: 'pin_foot_L', label: '左脚潮鞋', layerIds: ['leg_L'], anchorX: 527, anchorY: 1358, offsetX: 0, offsetY: 0, falloffRadius: 175, accent: '#34d399' },
];

const CATEGORY_TITLES: Record<LayerCategory, string> = {
  hair: '紫发图层 (Hair)',
  visor: '护目镜 & LED (Visor)',
  head: '头耳基底 (Head)',
  body: '外套 & 独立双臂 (Body)',
  legs: '工装裤 & 潮鞋 (Legs)',
  accessory: '配饰 & 涂鸦 (Accessory)',
};

const ALL_STAGE_THEMES: { id: StageTheme; label: string }[] = [
  ...DYNAMIC_SCENES.map((s) => ({ id: s.id as StageTheme, label: s.label })),
  ...UTILITY_THEMES,
];

function blend(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const backdropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const backdropParallaxRef = useRef<{ x: number; y: number; energy: number }>({ x: 0, y: 0, energy: 0 });
  const rendererRef = useRef<CharacterStageRenderer | null>(null);
  const solverRef = useRef<SecondaryMotionSolver>(new SecondaryMotionSolver());
  const micRef = useRef<MicrophoneVoiceDriver>(new MicrophoneVoiceDriver());

  const pinNodeMapRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pinRingNodeMapRef = useRef<Map<string, HTMLSpanElement>>(new Map());
  const customPinSeqRef = useRef<number>(1);

  const [brandName, setBrandName] = useState<string>(() => localStorage.getItem('ip_brand_title') || 'CYBER PUPPET // IP');
  const [editingBrand, setEditingBrand] = useState<boolean>(false);

  const [rigData, setRigData] = useState<CharacterRigData | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [fps, setFps] = useState<number>(60);

  const [mode, setMode] = useState<ControlMode>('cursor');
  const [framing, setFraming] = useState<CameraFraming>('full');
  const [stageTheme, setStageTheme] = useState<StageTheme>('starfield');
  const [showMesh, setShowMesh] = useState<boolean>(false);
  const [manualMeshPref, setManualMeshPref] = useState<boolean>(false);
  const [panelTab, setPanelTab] = useState<PanelTab>('params');

  // Left & Right Sidebar Collapsible + Clean OBS Streaming Mode
  const [leftOpen, setLeftOpen] = useState<boolean>(true);
  const [rightOpen, setRightOpen] = useState<boolean>(true);
  const [cleanObsMode, setCleanObsMode] = useState<boolean>(() => new URLSearchParams(window.location.search).get('clean') === '1');

  const [micActive, setMicActive] = useState<boolean>(false);
  const [recordingLeft, setRecordingLeft] = useState<number>(0);

  const [activeMood, setActiveMood] = useState<MoodId>('normal');
  const [activeAction, setActiveAction] = useState<ActionId>('none');

  const [zoom, setZoom] = useState<number>(0.85);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0.06 });

  const [poseView, setPoseView] = useState<RigPose>(NEUTRAL_POSE);
  const [simSettings, setSimSettings] = useState<SimulationSettings>(DEFAULT_SIM_SETTINGS);
  const [layerVisibility, setLayerVisibility] = useState<Record<string, boolean>>({});

  // AE Puppet Pins: default springBack ON & coupledPinning ON so users feel instant elastic snap without clipping!
  const [handles, setHandles] = useState<PuppetHandle[]>(DEFAULT_PUPPET_HANDLES);
  const [springBack, setSpringBack] = useState<boolean>(true);
  const [coupledPinning, setCoupledPinning] = useState<boolean>(true);
  const [activeHandleId, setActiveHandleId] = useState<string | null>(null);
  const [hoveredHandleId, setHoveredHandleId] = useState<string | null>(null);

  const modeRef = useRef<ControlMode>(mode);
  const showMeshRef = useRef<boolean>(showMesh);
  const zoomRef = useRef<number>(zoom);
  const panRef = useRef(pan);
  const simRef = useRef<SimulationSettings>(simSettings);
  const visibilityRef = useRef<Record<string, boolean>>(layerVisibility);
  const handlesRef = useRef<PuppetHandle[]>(handles);
  const springBackRef = useRef<boolean>(springBack);
  const coupledPinRef = useRef<boolean>(coupledPinning);
  const activeHandleRef = useRef<string | null>(activeHandleId);
  const stageThemeRef = useRef<StageTheme>(stageTheme);
  const recorderSessionRef = useRef<{ stop: (abort?: boolean) => void } | null>(null);

  const livePoseRef = useRef<RigPose>({ ...NEUTRAL_POSE });
  const moodGoalRef = useRef<Partial<RigPose>>(MOOD_PRESETS[0].pose);
  const pointerGoalRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const actionRef = useRef<{ id: ActionId; startedAt: number }>({ id: 'none', startedAt: 0 });
  const headPatAtRef = useRef<number>(-10);
  const panDragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({ active: false, sx: 0, sy: 0, ox: 0, oy: 0 });
  const pinchRef = useRef<{ active: boolean; dist: number; startZoom: number; mx: number; my: number; ox: number; oy: number }>({
    active: false, dist: 0, startZoom: 1, mx: 0, my: 0, ox: 0, oy: 0,
  });

  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { showMeshRef.current = showMesh; }, [showMesh]);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  useEffect(() => { panRef.current = pan; }, [pan]);
  useEffect(() => { simRef.current = simSettings; }, [simSettings]);
  useEffect(() => { visibilityRef.current = layerVisibility; }, [layerVisibility]);
  useEffect(() => { handlesRef.current = handles; }, [handles]);
  useEffect(() => { springBackRef.current = springBack; }, [springBack]);
  useEffect(() => { coupledPinRef.current = coupledPinning; }, [coupledPinning]);
  useEffect(() => { activeHandleRef.current = activeHandleId; }, [activeHandleId]);
  useEffect(() => {
    stageThemeRef.current = stageTheme;
    document.documentElement.setAttribute('data-bg', stageTheme);
  }, [stageTheme]);
  useEffect(() => () => { recorderSessionRef.current?.stop(true); }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 2800);
  }, []);

  useEffect(() => {
    const onWinMove = (e: PointerEvent) => {
      if (panDragRef.current.active || pinchRef.current.active || modeRef.current !== 'cursor') return;
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      pointerGoalRef.current = {
        x: Math.max(-1, Math.min(1, (e.clientX / w - 0.5) * 2.1)),
        y: Math.max(-1, Math.min(1, (0.45 - e.clientY / h) * 2.1)),
      };
    };
    window.addEventListener('pointermove', onWinMove, { passive: true });
    return () => window.removeEventListener('pointermove', onWinMove);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.max(0.45, Math.min(2.6, z * (e.deltaY > 0 ? 0.93 : 1.07))));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'g' || e.key === 'G') {
        setShowMesh((prev) => {
          const next = !prev;
          setManualMeshPref(next);
          return next;
        });
      } else if (e.key === 'h' || e.key === 'H') {
        setCleanObsMode((v) => !v);
      } else if (e.key === 'Escape') {
        if (cleanObsMode) setCleanObsMode(false);
        if (showMeshRef.current) {
          setShowMesh(false);
          setManualMeshPref(false);
        }
        if (modeRef.current === 'puppet') setMode('cursor');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cleanObsMode]);

  const handleSwitchMode = useCallback(
    (nextMode: ControlMode) => {
      const prevMode = modeRef.current;
      setMode(nextMode);
      if (nextMode === 'puppet' && prevMode !== 'puppet') {
        setShowMesh(true);
      } else if (prevMode === 'puppet' && nextMode !== 'puppet') {
        setShowMesh(manualMeshPref);
      }
    },
    [manualMeshPref]
  );

  const handleToggleMesh = useCallback(() => {
    setShowMesh((prev) => {
      const next = !prev;
      setManualMeshPref(next);
      return next;
    });
  }, []);

  const handleSwitchFraming = useCallback((target: CameraFraming) => {
    setFraming(target);
    if (target === 'full') {
      setZoom(0.85);
      setPan({ x: 0, y: 0.06 });
    } else {
      setZoom(1.58);
      setPan({ x: 0, y: -0.58 });
    }
  }, []);

  const handleToggleMic = useCallback(async () => {
    const driver = micRef.current;
    if (driver.isRunning()) {
      driver.stop();
      setMicActive(false);
      livePoseRef.current.voiceEq = 0;
      return;
    }
    try {
      await driver.start();
      setMicActive(true);
      showToast('麦克风已连接：说话即可实时驱动护目镜声波屏');
    } catch (err: unknown) {
      setMicActive(false);
      showToast(err instanceof Error ? `麦克风未开启: ${err.message}` : '无法访问麦克风');
    }
  }, [showToast]);

  useEffect(() => {
    const mic = micRef.current;
    return () => mic.stop();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let aborted = false;

    const stage = new CharacterStageRenderer(canvas);
    rendererRef.current = stage;

    fetch(`./model/rig.json?v=${Date.now()}`, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading rig.json`);
        return res.json() as Promise<CharacterRigData>;
      })
      .then(async (data) => {
        if (aborted) return;
        await stage.mountRig(data);
        if (aborted) return;
        setRigData(data);
        const vis: Record<string, boolean> = {};
        for (const p of data.parts) vis[p.id] = p.defaultVisible !== false;
        setLayerVisibility(vis);
        visibilityRef.current = vis;
      })
      .catch((err: unknown) => {
        if (!aborted) setErrorMsg(err instanceof Error ? err.message : String(err));
      });

    return () => {
      aborted = true;
      stage.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Main render + Verlet physics + 360° turntable loop
  useEffect(() => {
    let frameId = 0;
    let prevNow = performance.now();
    let fpsTimer = 0;
    let fpsCount = 0;
    let uiTimer = 0;

    const loop = (now: number) => {
      const dt = Math.min(Math.max((now - prevNow) / 1000, 0.001), 0.05);
      prevNow = now;
      const tSec = now / 1000;

      fpsTimer += dt;
      fpsCount += 1;
      if (fpsTimer >= 0.45) {
        setFps(Math.round(fpsCount / fpsTimer));
        fpsTimer = 0;
        fpsCount = 0;
      }

      const cur = livePoseRef.current;
      const goal = moodGoalRef.current;
      const m = modeRef.current;

      // Main render + Verlet physics loop

      const moodKeys: (keyof RigPose)[] = ['happyArc', 'starryEyes', 'coolSlant', 'blush', 'visorBloom'];
      for (const k of moodKeys) {
        if (typeof goal[k] === 'number' && m !== 'manual') {
          cur[k] = blend(cur[k], goal[k]!, Math.min(1, dt * 8));
        }
      }
      if (m !== 'manual') {
        const lTarget = typeof goal.eyeLeftOpen === 'number' ? goal.eyeLeftOpen : 1;
        const rTarget = typeof goal.eyeRightOpen === 'number' ? goal.eyeRightOpen : 1;
        cur.eyeLeftOpen = blend(cur.eyeLeftOpen, lTarget, Math.min(1, dt * 10));
        cur.eyeRightOpen = blend(cur.eyeRightOpen, rTarget, Math.min(1, dt * 10));
        cur.armRightAngle = blend(cur.armRightAngle, 0, Math.min(1, dt * 5));
        cur.armRightElbow = blend(cur.armRightElbow, 0, Math.min(1, dt * 5));
        cur.armLeftAngle = blend(cur.armLeftAngle, 0, Math.min(1, dt * 5));
        cur.armLeftElbow = blend(cur.armLeftElbow, 0, Math.min(1, dt * 5));
        cur.legRightHip = blend(cur.legRightHip, 0, Math.min(1, dt * 6));
        cur.legRightKnee = blend(cur.legRightKnee, 0, Math.min(1, dt * 6));
        cur.legLeftHip = blend(cur.legLeftHip, 0, Math.min(1, dt * 6));
        cur.legLeftKnee = blend(cur.legLeftKnee, 0, Math.min(1, dt * 6));
      }

      const pose: RigPose = { ...cur };

      if (m === 'cursor') {
        const px = pointerGoalRef.current.x;
        const py = pointerGoalRef.current.y;
        const mYaw = typeof goal.headYaw === 'number' ? goal.headYaw * 0.45 : 0;
        const mPitch = typeof goal.headPitch === 'number' ? goal.headPitch * 0.45 : 0;
        const mRoll = typeof goal.headRoll === 'number' ? goal.headRoll * 0.55 : 0;

        cur.headYaw = blend(cur.headYaw, px * 13 + mYaw, Math.min(1, dt * 6.5));
        cur.headPitch = blend(cur.headPitch, py * 11 + mPitch, Math.min(1, dt * 6.5));
        cur.headRoll = blend(cur.headRoll, px * 6.5 + mRoll, Math.min(1, dt * 5.2));
        cur.gazeX = blend(cur.gazeX, px * 0.72, Math.min(1, dt * 11));
        cur.gazeY = blend(cur.gazeY, py * 0.75, Math.min(1, dt * 11));
        cur.torsoYaw = blend(cur.torsoYaw, px * 5.5, Math.min(1, dt * 4.2));
        cur.torsoTilt = blend(cur.torsoTilt, px * 3.5, Math.min(1, dt * 4.2));
        Object.assign(pose, cur);
      } else if (m === 'demo') {
        cur.headYaw = blend(cur.headYaw, Math.sin(tSec * 0.82) * 18, Math.min(1, dt * 5));
        cur.headPitch = blend(cur.headPitch, Math.sin(tSec * 1.14 + 0.7) * 10, Math.min(1, dt * 5));
        cur.headRoll = blend(cur.headRoll, Math.sin(tSec * 0.64 + 1.4) * 9.5, Math.min(1, dt * 5));
        cur.gazeX = blend(cur.gazeX, Math.sin(tSec * 0.82 + 0.25) * 0.75, Math.min(1, dt * 8));
        cur.gazeY = blend(cur.gazeY, Math.sin(tSec * 1.14 + 0.9) * 0.45, Math.min(1, dt * 8));
        cur.torsoYaw = blend(cur.torsoYaw, Math.sin(tSec * 0.82 - 0.35) * 8.5, Math.min(1, dt * 4));
        cur.torsoTilt = blend(cur.torsoTilt, Math.sin(tSec * 0.64 - 0.3) * 5.0, Math.min(1, dt * 4));
        cur.armRightAngle = blend(cur.armRightAngle, Math.sin(tSec * 1.28) * 8, Math.min(1, dt * 5));
        cur.armLeftAngle = blend(cur.armLeftAngle, -Math.sin(tSec * 1.28) * 8, Math.min(1, dt * 5));
        Object.assign(pose, cur);
      }

      if (micRef.current.isRunning()) {
        const micLvl = micRef.current.sampleLevel(dt);
        pose.voiceEq = Math.max(pose.voiceEq, micLvl);
        if (micLvl > 0.08) {
          pose.headPitch += Math.sin(tSec * 7.2) * 3.8 * micLvl;
          pose.headRoll += Math.sin(tSec * 3.6) * 2.6 * micLvl;
        }
      }

      // Action Choreography
      const act = actionRef.current;
      if (act.id !== 'none') {
        const elapsed = tSec - act.startedAt;
        if (act.id === 'wave') {
          if (elapsed < 2.6) {
            const lift = Math.sin(Math.min(1, elapsed * 3.0) * (Math.PI * 0.5)) * Math.min(1, (2.6 - elapsed) * 3);
            const waveOsc = Math.sin(elapsed * 10.5) * 18 * lift;
            pose.armRightAngle = 42 * lift + waveOsc * 0.22;
            pose.armRightElbow = 88 * lift + waveOsc;
            pose.shoulderShrug = Math.max(pose.shoulderShrug, 0.25 * lift);
            pose.headRoll += -6.5 * lift;
            pose.torsoTilt += -2.5 * lift;
            pose.happyArc = Math.max(pose.happyArc, lift * 0.95);
          } else {
            actionRef.current = { id: 'none', startedAt: 0 };
            setActiveAction('none');
          }
        } else if (act.id === 'nod') {
          if (elapsed < 1.35) {
            pose.headPitch += -Math.sin(elapsed * Math.PI * 3.0) * 16 * Math.exp(-elapsed * 1.1);
            pose.hop += Math.max(0, Math.sin(elapsed * Math.PI * 3.0)) * 0.22 * Math.exp(-elapsed * 1.1);
          } else {
            actionRef.current = { id: 'none', startedAt: 0 };
            setActiveAction('none');
          }
        } else if (act.id === 'tilt') {
          if (elapsed < 2.2) {
            const env = Math.sin((elapsed / 2.2) * Math.PI);
            pose.headRoll += 18 * env;
            pose.headYaw += -8 * env;
            pose.torsoTilt += 5 * env;
          } else {
            actionRef.current = { id: 'none', startedAt: 0 };
            setActiveAction('none');
          }
        } else if (act.id === 'talk') {
          if (elapsed < 4.5) {
            const env = Math.min(1, elapsed * 4) * Math.min(1, (4.5 - elapsed) * 3);
            pose.voiceEq = Math.max(pose.voiceEq, env * (0.65 + 0.35 * Math.sin(elapsed * 14)));
            pose.headPitch += Math.sin(elapsed * 5.2) * 4.5 * env;
            pose.headRoll += Math.sin(elapsed * 2.8) * 4.0 * env;
          } else {
            pose.voiceEq = 0;
            actionRef.current = { id: 'none', startedAt: 0 };
            setActiveAction('none');
          }
        } else if (act.id === 'breeze') {
          if (elapsed < 3.4) {
            const env = Math.sin((elapsed / 3.4) * Math.PI);
            pose.gust = 0.95 * env;
            pose.headRoll += -4 * env;
          } else {
            pose.gust = 0;
            actionRef.current = { id: 'none', startedAt: 0 };
            setActiveAction('none');
          }
        } else if (act.id === 'hop') {
          if (elapsed < 1.35) {
            const phase = Math.sin(elapsed * Math.PI * 2.2);
            const damp = Math.exp(-elapsed * 1.25);
            pose.hop += phase * 0.95 * damp;
            pose.armRightAngle += Math.max(0, phase) * 32 * damp;
            pose.armLeftAngle += Math.max(0, phase) * 32 * damp;
            pose.legRightHip += Math.max(0, phase) * 12 * damp;
            pose.legLeftHip += Math.max(0, phase) * 12 * damp;
            pose.legRightKnee += Math.max(0, -phase) * 28 * damp;
            pose.legLeftKnee += Math.max(0, -phase) * 28 * damp;
            pose.happyArc = Math.max(pose.happyArc, Math.min(1, Math.abs(phase) * 1.4));
          } else {
            actionRef.current = { id: 'none', startedAt: 0 };
            setActiveAction('none');
          }
        }
      }

      const patAge = tSec - headPatAtRef.current;
      if (patAge >= 0 && patAge < 0.75) {
        const env = Math.sin((patAge / 0.75) * Math.PI);
        pose.hop -= env * 0.25;
        pose.happyArc = Math.max(pose.happyArc, env * 0.95);
        pose.blush = Math.max(pose.blush, 0.55 * env);
      }

      if (springBackRef.current) {
        let moving = false;
        let settledThisFrame = false;
        const decayed = handlesRef.current.map((h) => {
          if (h.id === activeHandleRef.current) return h;
          if (Math.abs(h.offsetX) > 0.25 || Math.abs(h.offsetY) > 0.25) {
            moving = true;
            const d = Math.exp(-dt * 9.5);
            return { ...h, offsetX: h.offsetX * d, offsetY: h.offsetY * d };
          }
          if (h.offsetX !== 0 || h.offsetY !== 0) {
            settledThisFrame = true;
            return { ...h, offsetX: 0, offsetY: 0 };
          }
          return h;
        });
        if (moving || settledThisFrame) {
          handlesRef.current = decayed;
          if (settledThisFrame) setHandles(decayed);
        }
      }

      const allowBlink =
        m !== 'manual' &&
        pose.happyArc < 0.5 &&
        pose.starryEyes < 0.5 &&
        pose.eyeLeftOpen > 0.45 &&
        pose.eyeRightOpen > 0.45;
      const { pose: solvedPose, secondary } = solverRef.current.solve(dt, pose, simRef.current, allowBlink);

      // Couple 3D spatial backdrop parallax to head yaw/pitch & cursor + voice/hop energy
      backdropParallaxRef.current.x = Math.max(-1.2, Math.min(1.2, solvedPose.headYaw / 18 + pointerGoalRef.current.x * 0.35));
      backdropParallaxRef.current.y = Math.max(-1.2, Math.min(1.2, solvedPose.headPitch / 16 + pointerGoalRef.current.y * 0.35));
      backdropParallaxRef.current.energy = Math.min(1.4, Math.max(solvedPose.voiceEq, Math.abs(solvedPose.hop) * 0.9));

      const stage = rendererRef.current;
      if (stage) {
        stage.drawFrame(solvedPose, secondary, {
          showMesh: showMeshRef.current,
          zoom: zoomRef.current,
          panX: panRef.current.x,
          panY: panRef.current.y,
          layerVisibility: visibilityRef.current,
          puppetHandles: handlesRef.current,
          coupledPinning: coupledPinRef.current,
          clockSec: tSec,
        });

        if (modeRef.current === 'puppet') {
          const cam = { zoom: zoomRef.current, panX: panRef.current.x, panY: panRef.current.y };
          for (const h of handlesRef.current) {
            const btn = pinNodeMapRef.current.get(h.id);
            if (!btn) continue;
            const pt = stage.projectLiveAnchorToClient(h.anchorX, h.anchorY, h.offsetX, h.offsetY, h.layerIds[0], cam);
            btn.style.transform = `translate3d(${pt.x}px, ${pt.y}px, 0) translate(-50%, -50%)`;
            const ring = pinRingNodeMapRef.current.get(h.id);
            if (ring) {
              const rPx = stage.projectModelRadiusToClientPx(h.falloffRadius, cam.zoom);
              ring.style.width = `${rPx * 2}px`;
              ring.style.height = `${rPx * 2}px`;
            }
          }
        }
      }

      uiTimer += dt;
      if (uiTimer >= 0.066) {
        uiTimer = 0;
        setPoseView({ ...solvedPose });
      }

      frameId = requestAnimationFrame(loop);
    };

    frameId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frameId);
  }, []);

  const handleSelectMood = useCallback((id: MoodId) => {
    setActiveMood(id);
    const preset = MOOD_PRESETS.find((e) => e.id === id);
    if (!preset) return;
    moodGoalRef.current = preset.pose;
    if (modeRef.current === 'manual') {
      livePoseRef.current = {
        ...livePoseRef.current,
        eyeLeftOpen: 1,
        eyeRightOpen: 1,
        happyArc: 0,
        starryEyes: 0,
        coolSlant: 0,
        ...preset.pose,
      };
      setPoseView({ ...livePoseRef.current });
    }
  }, []);

  const handleTriggerAction = useCallback((id: ActionId) => {
    setActiveAction(id);
    actionRef.current = { id, startedAt: performance.now() / 1000 };
  }, []);

  const handlePoseSlider = useCallback((key: keyof RigPose, val: number) => {
    if (modeRef.current !== 'manual') {
      setMode('manual');
      modeRef.current = 'manual';
    }
    livePoseRef.current[key] = val;
    setPoseView((prev) => ({ ...prev, [key]: val }));
  }, []);

  const handleResetAll = useCallback(() => {
    livePoseRef.current = { ...NEUTRAL_POSE };
    moodGoalRef.current = MOOD_PRESETS[0].pose;
    pointerGoalRef.current = { x: 0, y: 0 };
    actionRef.current = { id: 'none', startedAt: 0 };
    solverRef.current.reset();
    setActiveMood('normal');
    setActiveAction('none');
    setFraming('full');
    setZoom(0.85);
    setPan({ x: 0, y: 0.06 });
    setHandles(DEFAULT_PUPPET_HANDLES);
    handlesRef.current = DEFAULT_PUPPET_HANDLES;
    setPoseView({ ...NEUTRAL_POSE });
    setShowMesh(false);
    setManualMeshPref(false);
  }, []);

  const handleResetPins = useCallback(() => {
    setHandles(DEFAULT_PUPPET_HANDLES);
    handlesRef.current = DEFAULT_PUPPET_HANDLES;
  }, []);

  const handleExportPng = useCallback((withBackground: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!withBackground) {
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `ai-puppet-transparent-${Date.now()}.png`;
      a.click();
      showToast('已导出透明背景 PNG 贴纸');
      return;
    }
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    const bgCanvas = backdropCanvasRef.current;
    if (isDynamicScene(stageTheme) && bgCanvas && bgCanvas.width > 0 && bgCanvas.height > 0) {
      ctx.drawImage(bgCanvas, 0, 0, out.width, out.height);
    } else if (stageTheme === 'chroma') {
      ctx.fillStyle = '#00b140';
      ctx.fillRect(0, 0, out.width, out.height);
    } else if (stageTheme === 'light') {
      const g = ctx.createLinearGradient(0, 0, 0, out.height);
      g.addColorStop(0, '#f8fafc');
      g.addColorStop(1, '#e9edf5');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, out.width, out.height);
    } else {
      const g = ctx.createRadialGradient(out.width * 0.5, out.height * 0.38, 20, out.width * 0.5, out.height * 0.5, out.height * 0.7);
      g.addColorStop(0, '#1e1535');
      g.addColorStop(1, '#090b12');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, out.width, out.height);
    }
    ctx.drawImage(canvas, 0, 0);
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `ai-puppet-poster-${Date.now()}.png`;
    a.click();
    showToast('已导出带动态场景海报 PNG');
  }, [stageTheme, showToast]);

  const handleRecordVideo = useCallback(() => {
    if (recorderSessionRef.current) {
      recorderSessionRef.current.stop();
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas || recordingLeft > 0) return;
    if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      showToast('当前浏览器不支持画布视频录制');
      return;
    }

    const RECORD_DURATION_SEC = 60;
    const startedAt = Date.now();

    // H.264 / MP4 encoders require even dimensions; composite dynamic spatial backdrop + WebGL character
    const comp = document.createElement('canvas');
    comp.width = Math.max(2, canvas.width & ~1);
    comp.height = Math.max(2, canvas.height & ~1);
    const compCtx = comp.getContext('2d');
    let recRaf = 0;
    const drawComposite = () => {
      if (!compCtx) return;
      const curTheme = stageThemeRef.current;
      const bgCanvas = backdropCanvasRef.current;
      if (isDynamicScene(curTheme) && bgCanvas && bgCanvas.width > 0 && bgCanvas.height > 0) {
        compCtx.drawImage(bgCanvas, 0, 0, comp.width, comp.height);
      } else if (curTheme === 'chroma') {
        compCtx.fillStyle = '#00b140';
        compCtx.fillRect(0, 0, comp.width, comp.height);
      } else if (curTheme === 'light') {
        compCtx.fillStyle = '#f1f5f9';
        compCtx.fillRect(0, 0, comp.width, comp.height);
      } else {
        compCtx.fillStyle = '#0b0d14';
        compCtx.fillRect(0, 0, comp.width, comp.height);
      }
      compCtx.drawImage(canvas, 0, 0, comp.width, comp.height);
      recRaf = requestAnimationFrame(drawComposite);
    };
    drawComposite();

    const stream = comp.captureStream(60);
    const mimeCandidates = [
      'video/mp4;codecs=avc1.640028',
      'video/mp4;codecs=avc1.4d002a',
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mime = mimeCandidates.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
    const isMp4 = mime.startsWith('video/mp4');
    const ext = isMp4 ? 'mp4' : 'webm';
    const blobType = isMp4 ? 'video/mp4' : 'video/webm';

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(
        stream,
        mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : { videoBitsPerSecond: 6_000_000 },
      );
    } catch {
      cancelAnimationFrame(recRaf);
      stream.getTracks().forEach((t) => t.stop());
      showToast('初始化视频编码器失败，请尝试升级浏览器');
      return;
    }

    const chunks: BlobPart[] = [];
    let timer = 0;
    let aborted = false;

    const stopRecording = (abort = false) => {
      aborted = abort;
      window.clearInterval(timer);
      recorderSessionRef.current = null;
      if (recorder.state !== 'inactive') recorder.stop();
    };

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onerror = () => {
      aborted = true;
      window.clearInterval(timer);
      cancelAnimationFrame(recRaf);
      recorderSessionRef.current = null;
      stream.getTracks().forEach((t) => t.stop());
      setRecordingLeft(0);
      showToast('录制过程中发生编码错误');
    };
    recorder.onstop = () => {
      window.clearInterval(timer);
      cancelAnimationFrame(recRaf);
      recorderSessionRef.current = null;
      stream.getTracks().forEach((t) => t.stop());
      if (aborted) return;
      const blob = new Blob(chunks, { type: blobType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ai-puppet-clip-${Date.now()}.${ext}`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      setRecordingLeft(0);
      const elapsed = Math.max(1, Math.min(RECORD_DURATION_SEC, Math.round((Date.now() - startedAt) / 1000)));
      showToast(
        isMp4
          ? `${elapsed} 秒 60FPS MP4 视频已导出`
          : `${elapsed} 秒 60FPS WebM 视频已导出（当前浏览器不支持原生 MP4）`,
      );
    };

    recorderSessionRef.current = { stop: stopRecording };
    recorder.start(1000);
    setRecordingLeft(RECORD_DURATION_SEC);
    let sec = RECORD_DURATION_SEC;
    timer = window.setInterval(() => {
      sec -= 1;
      if (sec <= 0) {
        stopRecording();
      } else {
        setRecordingLeft(sec);
      }
    }, 1000);
  }, [recordingLeft, showToast]);

  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2) {
      const [t0, t1] = [e.touches[0], e.touches[1]];
      pinchRef.current = {
        active: true,
        dist: Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY),
        startZoom: zoomRef.current,
        mx: (t0.clientX + t1.clientX) * 0.5,
        my: (t0.clientY + t1.clientY) * 0.5,
        ox: panRef.current.x,
        oy: panRef.current.y,
      };
    }
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2 && pinchRef.current.active) {
      const [t0, t1] = [e.touches[0], e.touches[1]];
      const d = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = (t0.clientX + t1.clientX) * 0.5;
      const my = (t0.clientY + t1.clientY) * 0.5;
      const ratio = d / Math.max(12, pinchRef.current.dist);
      setZoom(Math.max(0.45, Math.min(2.6, pinchRef.current.startZoom * ratio)));
      setPan({
        x: Math.max(-1.0, Math.min(1.0, pinchRef.current.ox + ((mx - pinchRef.current.mx) / rect.width) * 2)),
        y: Math.max(-1.0, Math.min(1.0, pinchRef.current.oy - ((my - pinchRef.current.my) / rect.height) * 2)),
      });
    }
  }, []);

  const handleTouchEnd = useCallback(() => {
    pinchRef.current.active = false;
  }, []);

  const handleCanvasMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch' && pinchRef.current.active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;

    if (panDragRef.current.active) {
      const dx = ((e.clientX - panDragRef.current.sx) / rect.width) * 2;
      const dy = -((e.clientY - panDragRef.current.sy) / rect.height) * 2;
      setPan({
        x: Math.max(-1.0, Math.min(1.0, panDragRef.current.ox + dx)),
        y: Math.max(-1.0, Math.min(1.0, panDragRef.current.oy + dy)),
      });
      return;
    }

    if (modeRef.current === 'cursor') {
      pointerGoalRef.current = {
        x: Math.max(-1, Math.min(1, (cx / rect.width - 0.5) * 2.2)),
        y: Math.max(-1, Math.min(1, (0.45 - cy / rect.height) * 2.2)),
      };
    }
  }, []);

  const handleCanvasDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 1 || e.button === 2 || e.shiftKey) {
      e.preventDefault();
      panDragRef.current = {
        active: true,
        sx: e.clientX,
        sy: e.clientY,
        ox: panRef.current.x,
        oy: panRef.current.y,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const stage = rendererRef.current;
    if (!stage) return;
    const pt = stage.unprojectClient(e.clientX - rect.left, e.clientY - rect.top, {
      zoom: zoomRef.current,
      panX: panRef.current.x,
      panY: panRef.current.y,
    });

    if (modeRef.current === 'puppet' && e.button === 0) {
      const hitLayer = stage.hitTestLayerAtModelPoint(pt.x, pt.y, visibilityRef.current);
      if (hitLayer) {
        const seq = customPinSeqRef.current++;
        const isLimb = hitLayer.id.startsWith('arm_') || hitLayer.id.startsWith('leg_');
        const newPin: PuppetHandle = {
          id: `pin_custom_${Date.now()}_${seq}`,
          label: `${hitLayer.label} #${seq}`,
          layerIds: isLimb ? [hitLayer.id] : [],
          anchorX: Math.round(pt.x),
          anchorY: Math.round(pt.y),
          offsetX: 0,
          offsetY: 0,
          falloffRadius: 165,
          accent: '#22d3ee',
          custom: true,
        };
        const next = [...handlesRef.current, newPin];
        handlesRef.current = next;
        setHandles(next);
        showToast(`已在「${hitLayer.label}」扎下新图钉（右键删除，滚轮调节影响范围）`);
      }
      return;
    }

    if (modeRef.current === 'cursor' || modeRef.current === 'demo') {
      if (pt.x > 210 && pt.x < 654 && pt.y > 70 && pt.y < 520) {
        headPatAtRef.current = performance.now() / 1000;
      }
    }
  }, [showToast]);

  const handleCanvasUp = useCallback(() => {
    panDragRef.current.active = false;
  }, []);

  const handlePinDown = useCallback((id: string, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (e.button === 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setActiveHandleId(id);
    activeHandleRef.current = id;
  }, []);

  const handlePinMove = useCallback((id: string, e: React.PointerEvent<HTMLButtonElement>) => {
    if (activeHandleRef.current !== id) return;
    const canvas = canvasRef.current;
    const stage = rendererRef.current;
    if (!canvas || !stage) return;
    const rect = canvas.getBoundingClientRect();
    const modelPt = stage.unprojectClient(e.clientX - rect.left, e.clientY - rect.top, {
      zoom: zoomRef.current,
      panX: panRef.current.x,
      panY: panRef.current.y,
    });
    const next = handlesRef.current.map((h) => {
      if (h.id !== id) return h;
      return {
        ...h,
        offsetX: Math.max(-190, Math.min(190, modelPt.x - h.anchorX)),
        offsetY: Math.max(-190, Math.min(190, modelPt.y - h.anchorY)),
      };
    });
    handlesRef.current = next;
  }, []);

  const handlePinUp = useCallback(() => {
    setActiveHandleId(null);
    activeHandleRef.current = null;
    setHandles([...handlesRef.current]);
  }, []);

  const handlePinRemove = useCallback((id: string, e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const next = handlesRef.current.filter((h) => h.id !== id);
    handlesRef.current = next;
    setHandles(next);
    pinNodeMapRef.current.delete(id);
    pinRingNodeMapRef.current.delete(id);
    showToast('已拔除图钉');
  }, [showToast]);

  const handlePinWheelRadius = useCallback((id: string, e: React.WheelEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const delta = e.deltaY > 0 ? -14 : 14;
    const next = handlesRef.current.map((h) =>
      h.id === id ? { ...h, falloffRadius: Math.max(55, Math.min(340, h.falloffRadius + delta)) } : h
    );
    handlesRef.current = next;
    setHandles(next);
  }, []);

  const groupedLayers = useMemo(() => {
    if (!rigData) return [];
    const order: LayerCategory[] = ['hair', 'visor', 'head', 'body', 'legs', 'accessory'];
    return order.map((cat) => ({
      cat,
      title: CATEGORY_TITLES[cat],
      items: rigData.parts.filter((p) => p.group === cat).sort((a, b) => b.zIndex - a.zIndex),
    }));
  }, [rigData]);

  const stageBgClass = isDynamicScene(stageTheme)
    ? 'bg-[#040612]'
    : stageTheme === 'dark'
      ? 'studio-stage-dark'
      : stageTheme === 'light'
        ? 'studio-stage-light'
        : stageTheme === 'grid'
          ? 'studio-stage-grid'
          : 'studio-stage-chroma';

  const currentThemeLabel = ALL_STAGE_THEMES.find((b) => b.id === stageTheme)?.label ?? '星空';

  return (
    <div className={`relative w-full h-dvh overflow-hidden select-none ${stageBgClass}`}>
      {isDynamicScene(stageTheme) && (
        <DynamicBackdrop
          scene={stageTheme}
          parallaxRef={backdropParallaxRef}
          canvasRef={backdropCanvasRef}
        />
      )}
      <canvas
        ref={canvasRef}
        className={`relative z-[1] w-full h-full block touch-none ${
          mode === 'puppet' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
        onPointerMove={handleCanvasMove}
        onPointerDown={handleCanvasDown}
        onPointerUp={handleCanvasUp}
        onPointerLeave={handleCanvasUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onDoubleClick={() => handleSwitchFraming(framing)}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* Clean OBS Mode Restore Button */}
      {cleanObsMode && (
        <button
          type="button"
          onClick={() => setCleanObsMode(false)}
          className="absolute top-3 right-3 z-40 glass-panel rounded-full px-3 py-1.5 text-xs text-slate-300 opacity-30 hover:opacity-100 transition-opacity cursor-pointer flex items-center gap-1.5"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>显示控制界面 (H)</span>
        </button>
      )}

      {/* AE Puppet Pin Handles */}
      {!cleanObsMode && mode === 'puppet' && rigData && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
          {handles.map((pin) => {
            const dragging = activeHandleId === pin.id;
            const hovered = hoveredHandleId === pin.id;
            const moved = Math.hypot(pin.offsetX, pin.offsetY) > 1.5;
            return (
              <button
                key={pin.id}
                ref={(el) => {
                  if (el) pinNodeMapRef.current.set(pin.id, el);
                  else pinNodeMapRef.current.delete(pin.id);
                }}
                type="button"
                aria-label={`图钉: ${pin.label}`}
                onPointerEnter={() => setHoveredHandleId(pin.id)}
                onPointerLeave={() => setHoveredHandleId((cur) => (cur === pin.id ? null : cur))}
                onPointerDown={(e) => handlePinDown(pin.id, e)}
                onPointerMove={(e) => handlePinMove(pin.id, e)}
                onPointerUp={handlePinUp}
                onPointerCancel={handlePinUp}
                onContextMenu={(e) => handlePinRemove(pin.id, e)}
                onWheel={(e) => handlePinWheelRadius(pin.id, e)}
                style={{
                  left: 0,
                  top: 0,
                  borderColor: pin.accent,
                  boxShadow: dragging
                    ? `0 0 0 6px ${pin.accent}44, 0 0 18px ${pin.accent}`
                    : `0 0 12px ${pin.accent}88`,
                }}
                className="pointer-events-auto absolute w-6 h-6 rounded-full border-2 bg-[#0f1320]/90 flex items-center justify-center cursor-move will-change-transform group"
              >
                <span
                  ref={(el) => {
                    if (el) pinRingNodeMapRef.current.set(pin.id, el);
                    else pinRingNodeMapRef.current.delete(pin.id);
                  }}
                  style={{ borderColor: pin.accent }}
                  className={`pointer-events-none absolute rounded-full border border-dashed transition-opacity ${
                    dragging || hovered ? 'opacity-65' : 'opacity-0'
                  }`}
                />
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: moved ? '#fef08a' : pin.accent }}
                />
                <span className="pointer-events-none absolute left-7 whitespace-nowrap px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#0f1320]/95 text-slate-100 border border-white/15 opacity-0 group-hover:opacity-100 transition-opacity">
                  {pin.label} · 滚轮范围 / 右键删
                </span>
              </button>
            );
          })}
        </div>
      )}

      {toastMsg && (
        <div className="absolute bottom-24 left-1/2 -translate-x-1/2 z-40 pointer-events-none">
          <div className="glass-panel rounded-full px-4 py-1.5 text-xs text-cyan-200 border-cyan-400/35 shadow-lg">
            {toastMsg}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="absolute inset-0 flex items-center justify-center z-50 bg-black/70">
          <div className="glass-panel rounded-2xl p-6 max-w-md text-center">
            <p className="text-rose-400 font-semibold mb-1">模型加载失败</p>
            <p className="text-xs text-[var(--text-secondary)]">{errorMsg}</p>
          </div>
        </div>
      )}

      {!cleanObsMode && (
        <>
          {/* Top Toolbar (single-row flex-nowrap so narrow 800px panes never wrap over left sidebar!) */}
          <header className="absolute top-2.5 left-2.5 right-2.5 z-20 flex items-center justify-between gap-1.5 pointer-events-none">
            <div className="pointer-events-auto glass-panel rounded-xl px-2.5 py-1.5 flex items-center gap-1.5 shrink-0">
              {editingBrand ? (
                <input
                  type="text"
                  autoFocus
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  onBlur={() => {
                    const clean = brandName.trim() || 'CYBER PUPPET // IP';
                    setBrandName(clean);
                    localStorage.setItem('ip_brand_title', clean);
                    setEditingBrand(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  className="bg-white/10 text-xs font-semibold px-2 py-0.5 rounded outline-none border border-purple-400/50 w-32"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingBrand(true)}
                  title="点击自定义你的专属 IP 名称"
                  className="text-xs font-semibold tracking-tight text-[var(--text-primary)] hover:text-purple-300 transition-colors cursor-pointer max-w-[130px] xl:max-w-none truncate"
                >
                  {brandName}
                </button>
              )}
              <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-cyan-400/15 text-cyan-300 border border-cyan-400/25">
                {fps}
              </span>
            </div>

            {/* Center Mode Switcher */}
            <div className="pointer-events-auto glass-panel rounded-xl p-1 flex items-center gap-0.5 shrink-0">
              {(
                [
                  { id: 'cursor', label: '追踪', icon: MousePointer2 },
                  { id: 'demo', label: '演示', icon: Play },
                  { id: 'puppet', label: 'AE 图钉', icon: Pin },
                  { id: 'manual', label: '手动', icon: Sliders },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = mode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSwitchMode(id)}
                    className={`flex items-center gap-1 px-2 xl:px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                      active
                        ? 'bg-gradient-to-r from-fuchsia-500 to-purple-500 text-white shadow-md shadow-purple-500/30'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Right Utility Actions */}
            <div className="pointer-events-auto glass-panel rounded-xl p-1 flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={handleToggleMic}
                className={`p-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  micActive
                    ? 'bg-emerald-400 text-slate-950 font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5'
                }`}
                title="麦克风实时驱动护目镜声波"
              >
                {micActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={handleToggleMesh}
                className={`flex items-center gap-1 px-1.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                  showMesh
                    ? 'bg-cyan-500 text-slate-950 font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5'
                }`}
                title="开关紧致轮廓网格 (G)"
              >
                <Grid3x3 className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">{showMesh ? '网格:开' : '网格'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const idx = ALL_STAGE_THEMES.findIndex((b) => b.id === stageTheme);
                  setStageTheme(ALL_STAGE_THEMES[(idx + 1) % ALL_STAGE_THEMES.length].id);
                }}
                className="p-1.5 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 cursor-pointer"
                title={`切换舞台背景 (当前: ${currentThemeLabel})`}
              >
                <Sun className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setCleanObsMode(true)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-purple-300 hover:bg-white/5 cursor-pointer"
                title="纯净直播/OBS 模式 (隐藏所有 UI，按 H 恢复)"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => handleExportPng(false)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-cyan-300 hover:bg-white/5 cursor-pointer"
                title="导出透明 PNG 贴纸"
              >
                <ImageDown className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => handleExportPng(true)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 cursor-pointer"
                title="导出带背景海报 PNG"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleRecordVideo}
                className={`flex items-center gap-1 px-1.5 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                  recordingLeft > 0 ? 'bg-rose-500 text-white animate-pulse' : 'text-[var(--text-secondary)] hover:text-rose-300 hover:bg-white/5'
                }`}
                title={recordingLeft > 0 ? '点击提前结束并导出视频' : '录制 60 秒 MP4 视频'}
              >
                <Film className="w-3.5 h-3.5" />
                {recordingLeft > 0 && <span className="font-mono">{recordingLeft}s</span>}
              </button>

              <button
                type="button"
                onClick={handleResetAll}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 cursor-pointer"
                title="全部重置"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </header>

          {/* Prominent Top-Center Floating Bar for AE Puppet Pin Spring-Back & Mesh Dismiss! */}
          {(mode === 'puppet' || showMesh) && (
            <div className="absolute top-[52px] left-1/2 -translate-x-1/2 z-20 pointer-events-auto flex flex-wrap items-center justify-center gap-1.5">
              {mode === 'puppet' && (
                <div className="glass-panel rounded-full px-2.5 py-1 flex items-center gap-1.5 border-purple-400/40">
                  <button
                    type="button"
                    onClick={() => setSpringBack((v) => !v)}
                    className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      springBack
                        ? 'bg-purple-500 text-white shadow-sm shadow-purple-500/40'
                        : 'bg-white/10 text-amber-300'
                    }`}
                    title="切换松手弹性回弹 vs 定格造型"
                  >
                    <Zap className="w-3 h-3" />
                    <span>{springBack ? '松手回弹: 开' : '定格造型: 开'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCoupledPinning((v) => !v)}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      coupledPinning ? 'bg-cyan-500/25 text-cyan-200' : 'bg-white/8 text-[var(--text-secondary)]'
                    }`}
                    title="跨层联动权重：拖拽时相邻头发/护目镜/脸部同步平滑形变，防止穿帮撕裂"
                  >
                    <Link2 className="w-3 h-3" />
                    <span>{coupledPinning ? '防穿帮联动' : '单层独立'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleResetPins}
                    className="px-2 py-0.5 rounded-full text-[11px] text-[var(--text-secondary)] hover:text-white hover:bg-white/10 cursor-pointer"
                  >
                    重置图钉
                  </button>
                </div>
              )}

              {showMesh && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMesh(false);
                    setManualMeshPref(false);
                  }}
                  className="glass-panel rounded-full px-3 py-1 flex items-center gap-1.5 text-xs font-medium text-cyan-200 border-cyan-400/40 hover:bg-cyan-500/25 cursor-pointer"
                >
                  <Grid3x3 className="w-3.5 h-3.5 text-cyan-300" />
                  <span>关闭网格 (G)</span>
                  <X className="w-3.5 h-3.5 text-cyan-300" />
                </button>
              )}
            </div>
          )}

          {/* Left Sidebar (visible on >= 640px sm:flex so side-pane browsers keep Left-Right layout!) */}
          <div className="hidden sm:flex absolute left-2.5 top-[54px] bottom-20 z-20 items-start gap-1 pointer-events-none">
            {leftOpen && (
              <aside className="w-[158px] xl:w-[186px] max-h-full studio-scroll flex flex-col gap-2 pointer-events-auto">
                <section className="glass-panel rounded-2xl p-2.5 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[10px] font-semibold tracking-wider uppercase text-[var(--text-muted)]">
                      表情 (Expressions)
                    </h2>
                    <button
                      type="button"
                      onClick={() => setLeftOpen(false)}
                      className="p-0.5 rounded hover:bg-white/10 text-[var(--text-muted)] cursor-pointer"
                      title="收起左侧栏"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-col gap-1">
                    {MOOD_PRESETS.map((mood) => {
                      const active = activeMood === mood.id;
                      return (
                        <button
                          key={mood.id}
                          type="button"
                          onClick={() => handleSelectMood(mood.id)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between transition-all cursor-pointer ${
                            active
                              ? 'bg-gradient-to-r from-pink-500 to-fuchsia-500 text-white shadow-sm shadow-pink-500/35'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/6'
                          }`}
                        >
                          <span>{mood.label}</span>
                          <span className={`text-[10px] hidden xl:inline ${active ? 'text-white/85' : 'text-[var(--text-muted)]'}`}>
                            {mood.tag}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="glass-panel rounded-2xl p-2.5 flex flex-col gap-1.5">
                  <h2 className="text-[10px] font-semibold tracking-wider uppercase text-[var(--text-muted)]">
                    动作 (Motions)
                  </h2>
                  <div className="flex flex-col gap-1">
                    {ACTION_PRESETS.map((act) => {
                      const active = activeAction === act.id;
                      return (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => handleTriggerAction(act.id)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between transition-all cursor-pointer ${
                            active
                              ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/6 border border-transparent'
                          }`}
                        >
                          <span>{act.label}</span>
                          <span className="text-[10px] opacity-65 hidden xl:inline">{act.tag}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </aside>
            )}
            {!leftOpen && (
              <button
                type="button"
                onClick={() => setLeftOpen(true)}
                className="pointer-events-auto glass-panel rounded-xl p-2 text-[var(--text-secondary)] hover:text-white cursor-pointer"
                title="展开表情与动作栏"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Right Inspector Sidebar (visible on >= 640px sm:flex with 32 Rich Rig Parameters!) */}
          <div className="hidden sm:flex absolute right-2.5 top-[54px] bottom-20 z-20 items-start gap-1 pointer-events-none">
            {!rightOpen && (
              <button
                type="button"
                onClick={() => setRightOpen(true)}
                className="pointer-events-auto glass-panel rounded-xl p-2 text-[var(--text-secondary)] hover:text-white cursor-pointer"
                title="展开参数与图层检查器"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            {rightOpen && (
              <aside className="pointer-events-auto w-[236px] xl:w-[288px] h-full flex flex-col glass-panel rounded-2xl overflow-hidden">
                <div className="flex items-center border-b border-[var(--glass-border)] p-1 gap-1">
                  {(
                    [
                      { id: 'params', label: '参数 (32)', icon: Sliders },
                      { id: 'physics', label: '物理', icon: Wind },
                      { id: 'layers', label: `图层 (${rigData?.parts.length ?? 32})`, icon: Layers },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => {
                    const active = panelTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPanelTab(id)}
                        className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-medium transition-all cursor-pointer ${
                          active
                            ? 'bg-white/12 text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5'
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setRightOpen(false)}
                    className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] cursor-pointer"
                    title="收起右侧栏"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex-1 studio-scroll p-3 space-y-3.5">
                  {panelTab === 'params' && (
                    <>
                      {/* Section 1: Stage */}
                      <div className="space-y-1">
                        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/90 mb-1">
                          1. 舞台 (STAGE)
                        </h3>
                        <StudioSlider
                          label="舞台俯仰倾角"
                          value={poseView.stageTiltY}
                          min={-20}
                          max={20}
                          step={0.5}
                          unit="°"
                          tone="purple"
                          onChange={(v) => handlePoseSlider('stageTiltY', v)}
                        />
                      </div>

                      {/* Section 2: Head & Neck */}
                      <div className="space-y-1 pt-2 border-t border-[var(--glass-border)]">
                        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-pink-400/90 mb-1">
                          2. 头颈骨骼 (HEAD & NECK)
                        </h3>
                        <StudioSlider label="头偏航 X (左右转头)" value={poseView.headYaw} min={-35} max={35} step={0.5} unit="°" onChange={(v) => handlePoseSlider('headYaw', v)} />
                        <StudioSlider label="头俯仰 Y (抬头低头)" value={poseView.headPitch} min={-30} max={30} step={0.5} unit="°" onChange={(v) => handlePoseSlider('headPitch', v)} />
                        <StudioSlider label="头歪斜 Z (左右歪头)" value={poseView.headRoll} min={-30} max={30} step={0.5} unit="°" onChange={(v) => handlePoseSlider('headRoll', v)} />
                        <StudioSlider label="颈部伸展 / 缩颈" value={poseView.neckExtend} min={-1} max={1} onChange={(v) => handlePoseSlider('neckExtend', v)} />
                      </div>

                      {/* Section 3: Visor & Neon LEDs */}
                      <div className="space-y-1 pt-2 border-t border-[var(--glass-border)]">
                        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-cyan-400/90 mb-1">
                          3. 护目镜与霓虹眼 (VISOR & LED)
                        </h3>
                        <StudioSlider label="右眼开闭 (左视)" value={poseView.eyeRightOpen} min={0.05} max={1.25} defaultValue={1} tone="cyan" onChange={(v) => handlePoseSlider('eyeRightOpen', v)} />
                        <StudioSlider label="左眼开闭 (右视)" value={poseView.eyeLeftOpen} min={0.05} max={1.25} defaultValue={1} tone="cyan" onChange={(v) => handlePoseSlider('eyeLeftOpen', v)} />
                        <StudioSlider label="眼型缩放大小" value={poseView.eyeScale} min={0.65} max={1.45} defaultValue={1} tone="cyan" onChange={(v) => handlePoseSlider('eyeScale', v)} />
                        <StudioSlider label="双眼间距微调" value={poseView.eyeSpacing} min={-1} max={1} tone="cyan" onChange={(v) => handlePoseSlider('eyeSpacing', v)} />
                        <StudioSlider label="视线 X" value={poseView.gazeX} min={-1} max={1} tone="cyan" onChange={(v) => handlePoseSlider('gazeX', v)} />
                        <StudioSlider label="视线 Y" value={poseView.gazeY} min={-1} max={1} tone="cyan" onChange={(v) => handlePoseSlider('gazeY', v)} />
                        <StudioSlider label="LED 霓虹色相切换" value={poseView.ledHueShift} min={-180} max={180} step={1} unit="°" tone="cyan" onChange={(v) => handlePoseSlider('ledHueShift', v)} />
                        <StudioSlider label="LED 发光强度" value={poseView.visorBloom} min={0.3} max={1.7} defaultValue={1} tone="cyan" onChange={(v) => handlePoseSlider('visorBloom', v)} />
                        <StudioSlider label="开心弧眼 (^ ^)" value={poseView.happyArc} min={0} max={1} tone="cyan" onChange={(v) => handlePoseSlider('happyArc', v)} />
                        <StudioSlider label="星星眼 (✦ ✦)" value={poseView.starryEyes} min={0} max={1} tone="cyan" onChange={(v) => handlePoseSlider('starryEyes', v)} />
                        <StudioSlider label="酷炫斜眼 (> <)" value={poseView.coolSlant} min={0} max={1} tone="cyan" onChange={(v) => handlePoseSlider('coolSlant', v)} />
                        <StudioSlider label="语音声波 (EQ)" value={poseView.voiceEq} min={0} max={1} tone="cyan" onChange={(v) => handlePoseSlider('voiceEq', v)} />
                        <StudioSlider label="害羞腮红浓度" value={poseView.blush} min={0} max={1} defaultValue={0.12} onChange={(v) => handlePoseSlider('blush', v)} />
                        <StudioSlider label="悬浮皇冠高度" value={poseView.crownOffset} min={-1} max={1} onChange={(v) => handlePoseSlider('crownOffset', v)} />
                      </div>

                      {/* Section 4: Torso & Jacket */}
                      <div className="space-y-1 pt-2 border-t border-[var(--glass-border)]">
                        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-purple-400/90 mb-1">
                          4. 躯干与外套 (TORSO)
                        </h3>
                        <StudioSlider label="躯干转身 X" value={poseView.torsoYaw} min={-25} max={25} step={0.5} unit="°" tone="purple" onChange={(v) => handlePoseSlider('torsoYaw', v)} />
                        <StudioSlider label="躯干前倾/后仰 Y" value={poseView.torsoPitch} min={-18} max={18} step={0.5} unit="°" tone="purple" onChange={(v) => handlePoseSlider('torsoPitch', v)} />
                        <StudioSlider label="躯干侧倾 Z" value={poseView.torsoTilt} min={-18} max={18} step={0.5} unit="°" tone="purple" onChange={(v) => handlePoseSlider('torsoTilt', v)} />
                        <StudioSlider label="双肩耸肩 (Shrug)" value={poseView.shoulderShrug} min={-0.5} max={1} tone="purple" onChange={(v) => handlePoseSlider('shoulderShrug', v)} />
                        <StudioSlider label="胸腔呼吸" value={poseView.breath} min={0} max={1} defaultValue={0.35} tone="purple" onChange={(v) => handlePoseSlider('breath', v)} />
                      </div>

                      {/* Section 5: Dual-Joint Limbs */}
                      <div className="space-y-1 pt-2 border-t border-[var(--glass-border)]">
                        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400/90 mb-1">
                          5. 双关节四肢骨骼 (ARMS & LEGS)
                        </h3>
                        <StudioSlider label="右大臂抬起 (肩关节)" value={poseView.armRightAngle} min={-45} max={105} step={1} unit="°" tone="purple" onChange={(v) => handlePoseSlider('armRightAngle', v)} />
                        <StudioSlider label="右小臂弯曲 (肘关节)" value={poseView.armRightElbow} min={-65} max={115} step={1} unit="°" tone="purple" onChange={(v) => handlePoseSlider('armRightElbow', v)} />
                        <StudioSlider label="左大臂抬起 (肩关节)" value={poseView.armLeftAngle} min={-45} max={105} step={1} unit="°" tone="purple" onChange={(v) => handlePoseSlider('armLeftAngle', v)} />
                        <StudioSlider label="左小臂弯曲 (肘关节)" value={poseView.armLeftElbow} min={-65} max={115} step={1} unit="°" tone="purple" onChange={(v) => handlePoseSlider('armLeftElbow', v)} />
                        <StudioSlider label="右大腿迈步 (髋关节)" value={poseView.legRightHip} min={-35} max={45} step={1} unit="°" tone="cyan" onChange={(v) => handlePoseSlider('legRightHip', v)} />
                        <StudioSlider label="右小腿屈膝 (膝关节)" value={poseView.legRightKnee} min={-15} max={65} step={1} unit="°" tone="cyan" onChange={(v) => handlePoseSlider('legRightKnee', v)} />
                        <StudioSlider label="左大腿迈步 (髋关节)" value={poseView.legLeftHip} min={-35} max={45} step={1} unit="°" tone="cyan" onChange={(v) => handlePoseSlider('legLeftHip', v)} />
                        <StudioSlider label="左小腿屈膝 (膝关节)" value={poseView.legLeftKnee} min={-15} max={65} step={1} unit="°" tone="cyan" onChange={(v) => handlePoseSlider('legLeftKnee', v)} />
                        <StudioSlider label="跳跃 / 下蹲高度" value={poseView.hop} min={-0.7} max={1.2} onChange={(v) => handlePoseSlider('hop', v)} />
                      </div>
                    </>
                  )}

                  {panelTab === 'physics' && (
                    <div className="space-y-3">
                      <div className="space-y-2">
                        {(
                          [
                            { key: 'physicsOn', label: 'Verlet 柔性物理链' },
                            { key: 'autoBlink', label: '自然随机眨眼' },
                            { key: 'autoBreath', label: '胸腔起伏呼吸' },
                            { key: 'ledPulse', label: '护目镜 LED 脉动' },
                          ] as const
                        ).map(({ key, label }) => (
                          <label key={key} className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer py-0.5">
                            <span>{label}</span>
                            <input
                              type="checkbox"
                              checked={simSettings[key]}
                              onChange={(e) => setSimSettings((c) => ({ ...c, [key]: e.target.checked }))}
                              className="accent-purple-500 w-3.5 h-3.5"
                            />
                          </label>
                        ))}
                      </div>

                      <div className="pt-2 border-t border-[var(--glass-border)] space-y-1">
                        <StudioSlider label="紫发晃动强度" value={simSettings.hairGain} min={0} max={2} defaultValue={1} tone="purple" onChange={(v) => setSimSettings((c) => ({ ...c, hairGain: v }))} />
                        <StudioSlider label="发丝弹簧刚度" value={simSettings.springTightness} min={0.4} max={1.8} defaultValue={1} tone="purple" onChange={(v) => setSimSettings((c) => ({ ...c, springTightness: v }))} />
                        <StudioSlider label="空气阻尼" value={simSettings.airDrag} min={0.4} max={1.8} defaultValue={1} tone="purple" onChange={(v) => setSimSettings((c) => ({ ...c, airDrag: v }))} />
                        <StudioSlider label="LED 眼果冻弹性" value={simSettings.eyeBounceGain} min={0} max={2} defaultValue={0.9} tone="cyan" onChange={(v) => setSimSettings((c) => ({ ...c, eyeBounceGain: v }))} />
                        <StudioSlider label="外套 / 双臂惯性" value={simSettings.clothGain} min={0} max={2} defaultValue={0.9} onChange={(v) => setSimSettings((c) => ({ ...c, clothGain: v }))} />
                        <StudioSlider label="环境风力 (Wind)" value={simSettings.windForce} min={-1} max={1} defaultValue={0} tone="cyan" onChange={(v) => setSimSettings((c) => ({ ...c, windForce: v }))} />
                      </div>
                    </div>
                  )}

                  {panelTab === 'layers' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-[var(--text-muted)]">独立拆件 · 实时显隐</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (!rigData) return;
                            const all: Record<string, boolean> = {};
                            for (const p of rigData.parts) all[p.id] = true;
                            setLayerVisibility(all);
                          }}
                          className="text-[11px] text-cyan-400 hover:underline cursor-pointer"
                        >
                          全部显示
                        </button>
                      </div>

                      {groupedLayers.map((grp) => (
                        <div key={grp.cat} className="space-y-1 pt-2 border-t border-[var(--glass-border)] first:border-t-0 first:pt-0">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-purple-300/90">
                            {grp.title}
                          </div>
                          {grp.items.map((part) => {
                            const checked = layerVisibility[part.id] !== false;
                            return (
                              <label key={part.id} className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg hover:bg-white/5 cursor-pointer text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => setLayerVisibility((prev) => ({ ...prev, [part.id]: e.target.checked }))}
                                    className="accent-pink-500 w-3.5 h-3.5 shrink-0"
                                  />
                                  <span className={`truncate ${checked ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] line-through'}`}>
                                    {part.label}
                                  </span>
                                </div>
                                <span className="font-mono text-[10px] text-[var(--text-muted)] shrink-0">
                                  {part.meshCols}×{part.meshRows}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </aside>
            )}
          </div>

          {/* Phone-Only Drawer (< 640px) */}
          <MobileDrawer
            activeMood={activeMood}
            activeAction={activeAction}
            poseView={poseView}
            simSettings={simSettings}
            layers={rigData?.parts ?? []}
            layerVisibility={layerVisibility}
            onSelectMood={handleSelectMood}
            onTriggerAction={handleTriggerAction}
            onPoseSlider={handlePoseSlider}
            onSimChange={setSimSettings}
            onToggleLayer={(id, checked) => setLayerVisibility((prev) => ({ ...prev, [id]: checked }))}
          />

          {/* Bottom Dock: Spatial Scene Switcher + Framing & Zoom */}
          <footer className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 max-w-[96vw]">
            {/* 6 Dynamic 3D Parallax Spatial Scenes + 4 Studio Modes */}
            <div className="glass-panel rounded-full px-2 py-1 flex items-center gap-0.5 overflow-x-auto max-w-full whitespace-nowrap">
              {DYNAMIC_SCENES.map((sc) => {
                const active = stageTheme === sc.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setStageTheme(sc.id)}
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition-all cursor-pointer ${
                      active
                        ? 'bg-gradient-to-r from-purple-500 to-cyan-500 text-white shadow-sm shadow-cyan-500/30'
                        : 'text-[var(--text-secondary)] hover:text-white hover:bg-white/10'
                    }`}
                    title={`动态空间背景: ${sc.label} (${sc.tag})`}
                  >
                    {sc.label}
                  </button>
                );
              })}
              <span className="w-px h-3.5 bg-[var(--glass-border)] mx-1 shrink-0" />
              {UTILITY_THEMES.map((ut) => {
                const active = stageTheme === ut.id;
                return (
                  <button
                    key={ut.id}
                    type="button"
                    onClick={() => setStageTheme(ut.id)}
                    className={`px-1.5 py-0.5 rounded-full text-[10px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-white/20 text-white font-semibold'
                        : 'text-[var(--text-muted)] hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {ut.label}
                  </button>
                );
              })}
            </div>

            {/* Camera Framing + Zoom + Wave */}
            <div className="glass-panel rounded-full px-2.5 py-1 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleSwitchFraming(framing === 'full' ? 'bust' : 'full')}
                className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-white/8 hover:bg-white/15 text-cyan-300 transition-colors cursor-pointer"
                title="一键切换全身立绘 / VTuber 半身贴底近景"
              >
                {framing === 'full' ? <Maximize2 className="w-3 h-3" /> : <User className="w-3 h-3" />}
                <span>{framing === 'full' ? '全身景别' : '半身近景'}</span>
              </button>

              <span className="w-px h-3.5 bg-[var(--glass-border)] mx-0.5" />

              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.45, z - 0.12))}
                className="p-1 rounded-full hover:bg-white/10 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                title="缩小"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono tabular-nums min-w-[40px] text-center text-[var(--text-secondary)]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.6, z + 0.12))}
                className="p-1 rounded-full hover:bg-white/10 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                title="放大"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>

              <span className="w-px h-3.5 bg-[var(--glass-border)] mx-0.5" />

              <button
                type="button"
                onClick={() => handleTriggerAction('wave')}
                className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] text-purple-300 hover:bg-purple-500/20 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>挥手</span>
              </button>
            </div>
          </footer>
        </>
      )}
    </div>
  );
}
