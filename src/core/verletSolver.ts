import type {
  PuppetHandle,
  RigPose,
  SecondaryMotionState,
  SimulationSettings,
} from './rigTypes';

/**
 * Clean-Room Position-Based Verlet Strand Solver & Zero-GC RBF Puppet Field
 *
 * Uses pre-allocated scratch registers (zero per-vertex tuple allocations)
 * and coupled Verlet particle strands for hair, crown, arms, knees, and zipper.
 */

interface VerletNode {
  pos: number;
  prev: number;
  restLen: number;
  stiffness: number;
  drag: number;
}

class VerletStrand {
  private nodes: VerletNode[];
  private outputs: Float32Array;

  constructor(specs: { restLen: number; stiffness: number; drag: number }[]) {
    this.nodes = specs.map((s) => ({
      pos: 0,
      prev: 0,
      restLen: s.restLen,
      stiffness: s.stiffness,
      drag: s.drag,
    }));
    this.outputs = new Float32Array(specs.length);
  }

  public clear(): void {
    for (const n of this.nodes) {
      n.pos = 0;
      n.prev = 0;
    }
    this.outputs.fill(0);
  }

  public advance(
    dt: number,
    gravityTarget: number,
    impulse: number,
    tightnessScale: number,
    dragScale: number
  ): Float32Array {
    const dt2 = dt * dt;
    let anchor = gravityTarget;
    let carryImpulse = impulse;

    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      const vel = (node.pos - node.prev) * Math.exp(-node.drag * dragScale * dt);
      node.prev = node.pos;

      const springK = (node.stiffness * tightnessScale) / Math.max(0.4, node.restLen);
      const accel = (anchor - node.pos) * springK + carryImpulse;
      let next = node.pos + vel + accel * dt2;

      next = Math.tanh(next * 0.78) / 0.78;
      node.pos = next;

      const nodeVel = (node.pos - node.prev) / Math.max(0.001, dt);
      carryImpulse = carryImpulse * 0.42 + nodeVel * 0.85;
      anchor = node.pos * 0.88 + gravityTarget * 0.12;
      this.outputs[i] = Math.max(-1.2, Math.min(1.2, node.pos));
    }

    return this.outputs;
  }
}

/** Shared zero-GC 2D output register for samplePuppetField */
export const puppetDeltaReg = new Float32Array(2);

/**
 * Evaluate smooth radial-basis Puppet Pin mesh displacement into `puppetDeltaReg`
 * with zero heap allocations inside the hot vertex loop.
 */
export function writePuppetField(
  rx: number,
  ry: number,
  layerId: string,
  handles: PuppetHandle[],
  coupledPinning = true
): void {
  let dx = 0;
  let dy = 0;
  // Isolate independent limbs so pulling a wrist doesn't pull the hip, while coupling head/visor/hair seamlessly!
  const isLimbLayer = layerId.startsWith('arm_') || layerId.startsWith('leg_');

  for (let i = 0; i < handles.length; i++) {
    const h = handles[i];
    if (Math.abs(h.offsetX) < 0.02 && Math.abs(h.offsetY) < 0.02) continue;

    if (!coupledPinning) {
      if (h.layerIds.length > 0 && !h.layerIds.includes(layerId)) continue;
    } else {
      const pinTargetsLimb =
        h.layerIds.length === 1 &&
        (h.layerIds[0].startsWith('arm_') || h.layerIds[0].startsWith('leg_'));
      if (pinTargetsLimb) {
        if (layerId !== h.layerIds[0]) continue;
      } else if (isLimbLayer && !h.layerIds.includes(layerId)) {
        continue;
      }
    }

    const vx = rx - h.anchorX;
    const vy = ry - h.anchorY;
    const sigma2 = h.falloffRadius * h.falloffRadius * 0.44;
    const weight = Math.exp(-(vx * vx + vy * vy) / (2 * sigma2));
    if (weight > 0.002) {
      dx += h.offsetX * weight;
      dy += h.offsetY * weight;
    }
  }
  puppetDeltaReg[0] = dx;
  puppetDeltaReg[1] = dy;
}

export function hermiteCurve(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export class SecondaryMotionSolver {
  private bangs = new VerletStrand([{ restLen: 0.75, stiffness: 52, drag: 6.2 }]);
  private sideHair = new VerletStrand([
    { restLen: 0.9, stiffness: 46, drag: 5.2 },
    { restLen: 1.25, stiffness: 35, drag: 4.1 },
  ]);
  private backHair = new VerletStrand([
    { restLen: 1.08, stiffness: 38, drag: 4.9 },
    { restLen: 1.38, stiffness: 30, drag: 3.9 },
  ]);
  private ahoge = new VerletStrand([{ restLen: 0.62, stiffness: 66, drag: 3.4 }]);
  private crown = new VerletStrand([{ restLen: 0.86, stiffness: 42, drag: 3.2 }]);
  private eyeX = new VerletStrand([{ restLen: 0.52, stiffness: 96, drag: 4.6 }]);
  private eyeY = new VerletStrand([{ restLen: 0.52, stiffness: 100, drag: 4.4 }]);
  private zipper = new VerletStrand([{ restLen: 0.66, stiffness: 60, drag: 3.9 }]);
  private jacket = new VerletStrand([{ restLen: 1.32, stiffness: 34, drag: 4.6 }]);
  private armFollowR = new VerletStrand([{ restLen: 0.95, stiffness: 42, drag: 4.5 }]);
  private armFollowL = new VerletStrand([{ restLen: 0.95, stiffness: 42, drag: 4.5 }]);
  private kneeSpring = new VerletStrand([{ restLen: 0.72, stiffness: 58, drag: 5.0 }]);

  private lastYaw = 0;
  private lastPitch = 0;
  private lastRoll = 0;
  private lastTorsoYaw = 0;
  private lastTorsoTilt = 0;
  private lastGazeX = 0;
  private lastGazeY = 0;
  private lastEyeOpen = 1;
  private lastHop = 0;

  private clock = 0;
  private nextBlinkIn = 2.4;
  private blinkProgress = -1;

  private secOut: SecondaryMotionState = {
    bangsSway: 0,
    sideMid: 0,
    sideTip: 0,
    backMid: 0,
    backTip: 0,
    ahogeSway: 0,
    crownFloat: 0,
    eyeBounceX: 0,
    eyeBounceY: 0,
    zipperSwing: 0,
    jacketSway: 0,
    armFollowR: 0,
    armFollowL: 0,
    kneeSpring: 0,
  };

  public reset(): void {
    this.bangs.clear();
    this.sideHair.clear();
    this.backHair.clear();
    this.ahoge.clear();
    this.crown.clear();
    this.eyeX.clear();
    this.eyeY.clear();
    this.zipper.clear();
    this.jacket.clear();
    this.armFollowR.clear();
    this.armFollowL.clear();
    this.kneeSpring.clear();
    this.blinkProgress = -1;
    this.nextBlinkIn = 2.2;
  }

  public solve(
    rawDt: number,
    inputPose: RigPose,
    settings: SimulationSettings,
    canAutoBlink: boolean
  ): { pose: RigPose; secondary: SecondaryMotionState } {
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.clock += dt;

    const pose: RigPose = { ...inputPose };

    if (settings.autoBreath) {
      const wave = 0.5 + 0.5 * Math.sin(this.clock * 1.85 * settings.breathRate);
      pose.breath = Math.max(0, Math.min(1, wave * Math.min(1.35, settings.breathDepth)));
    }

    if (settings.ledPulse) {
      const shimmer = 0.075 * Math.sin(this.clock * 2.75) + 0.025 * Math.sin(this.clock * 5.9);
      pose.visorBloom = Math.max(0.25, Math.min(1.65, pose.visorBloom + shimmer));
    }

    if (settings.autoBlink && canAutoBlink) {
      if (this.blinkProgress < 0) {
        this.nextBlinkIn -= dt;
        if (this.nextBlinkIn <= 0) {
          this.blinkProgress = 0;
          const doubleBlink = Math.random() < 0.17;
          this.nextBlinkIn = doubleBlink
            ? 0.27
            : Math.max(1.2, settings.blinkCadence * (0.65 + Math.random() * 0.7));
        }
      } else {
        this.blinkProgress += dt / 0.17;
        if (this.blinkProgress >= 1) {
          this.blinkProgress = -1;
        } else {
          const p = this.blinkProgress;
          const shut =
            p < 0.38
              ? Math.sin((p / 0.38) * (Math.PI / 2))
              : Math.cos(((p - 0.38) / 0.62) * (Math.PI / 2));
          const openness = Math.max(0.06, 1 - shut * 0.94);
          pose.eyeLeftOpen *= openness;
          pose.eyeRightOpen *= openness;
        }
      }
    }

    const sec = this.secOut;
    if (!settings.physicsOn) {
      sec.bangsSway = 0;
      sec.sideMid = 0;
      sec.sideTip = 0;
      sec.backMid = 0;
      sec.backTip = 0;
      sec.ahogeSway = 0;
      sec.crownFloat = 0;
      sec.eyeBounceX = 0;
      sec.eyeBounceY = 0;
      sec.zipperSwing = 0;
      sec.jacketSway = 0;
      sec.armFollowR = 0;
      sec.armFollowL = 0;
      sec.kneeSpring = 0;
    } else {
      const vYaw = (pose.headYaw - this.lastYaw) / dt;
      const vPitch = (pose.headPitch - this.lastPitch) / dt;
      const vRoll = (pose.headRoll - this.lastRoll) / dt;
      const vTorsoYaw = (pose.torsoYaw - this.lastTorsoYaw) / dt;
      const vTorsoTilt = (pose.torsoTilt - this.lastTorsoTilt) / dt;
      const vGazeX = (pose.gazeX - this.lastGazeX) / dt;
      const vGazeY = (pose.gazeY - this.lastGazeY) / dt;
      const avgOpen = (pose.eyeLeftOpen + pose.eyeRightOpen) * 0.5;
      const vOpen = (avgOpen - this.lastEyeOpen) / dt;
      const vHop = (pose.hop - this.lastHop) / dt;

      const windBase = (settings.windForce + pose.gust) * 0.65;
      const windWave =
        windBase * (0.76 + 0.32 * Math.sin(this.clock * 3.1) + 0.16 * Math.sin(this.clock * 6.5));
      const breezeA = Math.sin(this.clock * 1.4) * 0.045 + windWave;
      const breezeB = Math.sin(this.clock * 1.15 + 0.85) * 0.055 + windWave * 1.12;

      const headGrav = (-pose.headRoll / 30) * 0.72 + (-pose.torsoTilt / 15) * 0.32;
      const hairKick =
        (-vYaw * 0.017 - vRoll * 0.025 - vTorsoTilt * 0.03 + vHop * 0.06) * 15 * settings.hairGain;

      sec.bangsSway = this.bangs.advance(
        dt,
        (headGrav * 0.66 + breezeA * 0.8) * settings.hairGain,
        hairKick * 0.85,
        settings.springTightness,
        settings.airDrag
      )[0];

      const sOut = this.sideHair.advance(
        dt,
        (headGrav + breezeA) * settings.hairGain,
        hairKick * 1.15,
        settings.springTightness,
        settings.airDrag
      );
      sec.sideMid = sOut[0];
      sec.sideTip = sOut[1];

      const bOut = this.backHair.advance(
        dt,
        (headGrav * 0.9 - (pose.headYaw / 30) * 0.22 + breezeB) * settings.hairGain,
        hairKick * 0.95,
        settings.springTightness,
        settings.airDrag
      );
      sec.backMid = bOut[0];
      sec.backTip = bOut[1];

      sec.ahogeSway = this.ahoge.advance(
        dt,
        (headGrav * 0.84 + breezeA * 1.6 + pose.happyArc * 0.22) * settings.hairGain,
        (-vYaw * 0.024 - vRoll * 0.038 + vPitch * 0.022 + vHop * 0.18) * 17 * settings.hairGain,
        settings.springTightness,
        settings.airDrag
      )[0];

      sec.crownFloat = this.crown.advance(
        dt,
        Math.sin(this.clock * 2.25) * 0.36 + pose.happyArc * 0.24,
        (-vPitch * 0.03 - vYaw * 0.014 - vHop * 0.28) * 17,
        0.95,
        0.9
      )[0];

      sec.eyeBounceX = this.eyeX.advance(
        dt,
        0,
        (-vGazeX * 0.82 - vYaw * 0.015 - vRoll * 0.017) * 16 * settings.eyeBounceGain,
        1.0,
        0.9
      )[0];
      sec.eyeBounceY = this.eyeY.advance(
        dt,
        0,
        (-vGazeY * 0.82 + vPitch * 0.017 + vOpen * 0.42 - vHop * 0.15) * 16 * settings.eyeBounceGain,
        1.0,
        0.9
      )[0];

      const bodyGrav = (-pose.torsoTilt / 12) * 0.82 + (-pose.torsoYaw / 15) * 0.25;
      const clothKick = (-vTorsoYaw * 0.04 - vTorsoTilt * 0.05 - vYaw * 0.008) * 17 * settings.clothGain;

      sec.zipperSwing = this.zipper.advance(
        dt,
        (bodyGrav * 1.18 + breezeA * 0.9) * settings.clothGain,
        clothKick * 1.2,
        settings.springTightness,
        settings.airDrag * 0.9
      )[0];

      sec.jacketSway = this.jacket.advance(
        dt,
        (bodyGrav + breezeB * 0.55) * settings.clothGain,
        clothKick,
        settings.springTightness * 0.9,
        settings.airDrag
      )[0];

      // Independent right & left arm inertial follow-through
      sec.armFollowR = this.armFollowR.advance(
        dt,
        bodyGrav * 0.6 + (pose.breath - 0.35) * 0.22,
        (clothKick - vHop * 3.5) * 0.85,
        settings.springTightness,
        settings.airDrag
      )[0];

      sec.armFollowL = this.armFollowL.advance(
        dt,
        bodyGrav * 0.6 - (pose.breath - 0.35) * 0.22,
        (clothKick + vHop * 3.5) * 0.85,
        settings.springTightness,
        settings.airDrag
      )[0];

      // Knee landing cushion spring on jumps/hops
      sec.kneeSpring = this.kneeSpring.advance(
        dt,
        0,
        -vHop * 6.5,
        1.1,
        0.95
      )[0];
    }

    this.lastYaw = pose.headYaw;
    this.lastPitch = pose.headPitch;
    this.lastRoll = pose.headRoll;
    this.lastTorsoYaw = pose.torsoYaw;
    this.lastTorsoTilt = pose.torsoTilt;
    this.lastGazeX = pose.gazeX;
    this.lastGazeY = pose.gazeY;
    this.lastEyeOpen = (pose.eyeLeftOpen + pose.eyeRightOpen) * 0.5;
    this.lastHop = pose.hop;

    return { pose, secondary: sec };
  }
}
