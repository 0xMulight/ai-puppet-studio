export type LayerCategory = 'hair' | 'head' | 'visor' | 'body' | 'legs' | 'accessory';

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RigLayerSpec {
  id: string;
  label: string;
  group: LayerCategory;
  src: string;
  zIndex: number;
  bounds: RectBox;
  pivot: { x: number; y: number };
  meshCols: number;
  meshRows: number;
  defaultVisible?: boolean;
}

export interface CharacterRigData {
  name: string;
  version: string;
  canvas: { width: number; height: number };
  anchors: {
    headPivot: { x: number; y: number };
    neckPivot: { x: number; y: number };
    torsoPivot: { x: number; y: number };
    visorCenter: { x: number; y: number; w: number; h: number };
    shoulderR: { x: number; y: number };
    shoulderL: { x: number; y: number };
    hipR: { x: number; y: number };
    hipL: { x: number; y: number };
  };
  parts: RigLayerSpec[];
}

/**
 * 31-Parameter Pro 2D Rig Pose State
 */
export interface RigPose {
  // 1. Stage Pitch (1)
  stageTiltY: number;     // -20..20 (overall camera pitch)

  // 2. Head & Neck (4)
  headYaw: number;        // -35..35
  headPitch: number;      // -30..30
  headRoll: number;       // -30..30
  neckExtend: number;     // -1..1 (tuck/extend neck height)

  // 3. Visor, LED Eyes & Face (13)
  eyeRightOpen: number;   // 0.05..1.25 (viewer left)
  eyeLeftOpen: number;    // 0.05..1.25 (viewer right)
  eyeScale: number;       // 0.6..1.45 (eye glyph size)
  eyeSpacing: number;     // -1..1 (narrow/wide LED eye spacing)
  gazeX: number;          // -1..1
  gazeY: number;          // -1..1
  happyArc: number;       // 0..1 (^ ^)
  starryEyes: number;     // 0..1 (✦ ✦)
  coolSlant: number;      // 0..1 (> <)
  voiceEq: number;        // 0..1
  ledHueShift: number;    // -180..180 deg (Cyan -> Purple -> Pink -> Gold -> Lime!)
  visorBloom: number;     // 0.3..1.7
  blush: number;          // 0..1
  crownOffset: number;    // -1..1 (crown hover height)

  // 4. Torso & Jacket (5)
  torsoYaw: number;       // -25..25
  torsoPitch: number;     // -18..18 (lean forward/back)
  torsoTilt: number;      // -18..18 (side bend)
  shoulderShrug: number;  // -0.5..1.0
  breath: number;         // 0..1

  // 5. Dual-Joint Articulated Arms & Legs (9)
  armRightAngle: number;  // -45..105 deg (shoulder lift)
  armRightElbow: number;  // -65..115 deg (forearm elbow bend!)
  armLeftAngle: number;   // -45..105 deg (shoulder lift)
  armLeftElbow: number;   // -65..115 deg (forearm elbow bend!)
  legRightHip: number;    // -35..45 deg (thigh swing/splay)
  legRightKnee: number;   // -15..65 deg (knee bend!)
  legLeftHip: number;     // -35..45 deg (thigh swing/splay)
  legLeftKnee: number;    // -15..65 deg (knee bend!)
  hop: number;            // -0.7..1.2 (squat / jump)
  gust: number;           // -1..1
}

export const NEUTRAL_POSE: RigPose = {
  stageTiltY: 0,
  headYaw: 0,
  headPitch: 0,
  headRoll: 0,
  neckExtend: 0,
  eyeRightOpen: 1,
  eyeLeftOpen: 1,
  eyeScale: 1,
  eyeSpacing: 0,
  gazeX: 0,
  gazeY: 0,
  happyArc: 0,
  starryEyes: 0,
  coolSlant: 0,
  voiceEq: 0,
  ledHueShift: 0,
  visorBloom: 1.0,
  blush: 0.12,
  crownOffset: 0,
  torsoYaw: 0,
  torsoPitch: 0,
  torsoTilt: 0,
  shoulderShrug: 0,
  breath: 0.35,
  armRightAngle: 0,
  armRightElbow: 0,
  armLeftAngle: 0,
  armLeftElbow: 0,
  legRightHip: 0,
  legRightKnee: 0,
  legLeftHip: 0,
  legLeftKnee: 0,
  hop: 0,
  gust: 0,
};

export interface SecondaryMotionState {
  bangsSway: number;
  sideMid: number;
  sideTip: number;
  backMid: number;
  backTip: number;
  ahogeSway: number;
  crownFloat: number;
  eyeBounceX: number;
  eyeBounceY: number;
  zipperSwing: number;
  jacketSway: number;
  armFollowR: number;
  armFollowL: number;
  kneeSpring: number;
}

export interface SimulationSettings {
  physicsOn: boolean;
  autoBlink: boolean;
  autoBreath: boolean;
  ledPulse: boolean;
  breathRate: number;
  breathDepth: number;
  hairGain: number;
  springTightness: number;
  airDrag: number;
  eyeBounceGain: number;
  clothGain: number;
  windForce: number;
  blinkCadence: number;
}

export const DEFAULT_SIM_SETTINGS: SimulationSettings = {
  physicsOn: true,
  autoBlink: true,
  autoBreath: true,
  ledPulse: true,
  breathRate: 1.0,
  breathDepth: 0.85,
  hairGain: 1.0,
  springTightness: 1.0,
  airDrag: 1.0,
  eyeBounceGain: 0.9,
  clothGain: 0.9,
  windForce: 0.0,
  blinkCadence: 3.4,
};

export type ControlMode = 'cursor' | 'demo' | 'puppet' | 'manual';
export type CameraFraming = 'full' | 'bust';
export type MoodId = 'normal' | 'happy' | 'cool' | 'shy' | 'wink' | 'starry' | 'sleep';
export type ActionId = 'none' | 'wave' | 'nod' | 'tilt' | 'talk' | 'breeze' | 'hop';

export interface PuppetHandle {
  id: string;
  label: string;
  /** Empty array = continuous global elastic field across overlapping layers (zero tear!) */
  layerIds: string[];
  anchorX: number;
  anchorY: number;
  offsetX: number;
  offsetY: number;
  falloffRadius: number;
  accent: string;
  custom?: boolean;
}

export interface StageDrawConfig {
  showMesh: boolean;
  zoom: number;
  panX: number;
  panY: number;
  layerVisibility: Record<string, boolean>;
  puppetHandles: PuppetHandle[];
  coupledPinning: boolean;
  clockSec: number;
}

export interface MoodPreset {
  id: MoodId;
  label: string;
  tag: string;
  pose: Partial<RigPose>;
}

export const MOOD_PRESETS: MoodPreset[] = [
  { id: 'normal', label: '通常', tag: 'Normal', pose: { eyeLeftOpen: 1, eyeRightOpen: 1, happyArc: 0, starryEyes: 0, coolSlant: 0, blush: 0.12, visorBloom: 1.0 } },
  { id: 'happy', label: '开心', tag: 'Happy', pose: { eyeLeftOpen: 1, eyeRightOpen: 1, happyArc: 1, starryEyes: 0, coolSlant: 0, blush: 0.58, visorBloom: 1.25 } },
  { id: 'cool', label: '酷 / 傲娇', tag: 'Cool', pose: { eyeLeftOpen: 0.85, eyeRightOpen: 0.85, happyArc: 0, starryEyes: 0, coolSlant: 1, blush: 0.24, visorBloom: 1.15, headYaw: -10, headRoll: 6 } },
  { id: 'shy', label: '害羞', tag: 'Shy', pose: { eyeLeftOpen: 0.92, eyeRightOpen: 0.92, happyArc: 0.35, starryEyes: 0, coolSlant: 0, blush: 0.95, visorBloom: 1.1, headPitch: -8, headRoll: -7 } },
  { id: 'wink', label: '眨眼', tag: 'Wink', pose: { eyeLeftOpen: 1, eyeRightOpen: 0.08, happyArc: 0.55, starryEyes: 0, coolSlant: 0, blush: 0.45, visorBloom: 1.2, headRoll: 8 } },
  { id: 'starry', label: '星星眼', tag: 'Starry', pose: { eyeLeftOpen: 1.18, eyeRightOpen: 1.18, happyArc: 0, starryEyes: 1, coolSlant: 0, blush: 0.38, visorBloom: 1.45, headPitch: 6 } },
  { id: 'sleep', label: '休眠', tag: 'Standby', pose: { eyeLeftOpen: 0.05, eyeRightOpen: 0.05, happyArc: 0, starryEyes: 0, coolSlant: 0, blush: 0.08, visorBloom: 0.55, headPitch: -10, headRoll: -5 } },
];

export interface ActionPreset {
  id: ActionId;
  label: string;
  tag: string;
}

export const ACTION_PRESETS: ActionPreset[] = [
  { id: 'wave', label: '挥手招呼', tag: 'Wave Hi' },
  { id: 'nod', label: '点头', tag: 'Nod' },
  { id: 'tilt', label: '歪头', tag: 'Head Tilt' },
  { id: 'talk', label: '语音播报', tag: 'Voice EQ' },
  { id: 'breeze', label: '微风拂发', tag: 'Breeze' },
  { id: 'hop', label: '开心蹦跳', tag: 'Jump' },
];
