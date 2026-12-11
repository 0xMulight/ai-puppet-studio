/**
 * Zero-Dependency Real-Time Web Audio Microphone Analyzer
 *
 * Drives the Cyber-Visor glowing cyan LED equalizer & lively head rhythm
 * from real human speech energy in the 120Hz - 3400Hz vocal band.
 */
export class MicrophoneVoiceDriver {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private smoothLevel = 0;
  private active = false;

  public isRunning(): boolean {
    return this.active;
  }

  public async start(): Promise<void> {
    if (this.active) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前浏览器环境不支持麦克风采集');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    const ctx = new AudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    source.connect(analyser);

    this.stream = stream;
    this.ctx = ctx;
    this.analyser = analyser;
    this.freqBins = new Uint8Array(analyser.frequencyBinCount);
    this.smoothLevel = 0;
    this.active = true;
  }

  /**
   * Sample normalized speech envelope [0..1] for the current frame.
   */
  public sampleLevel(dt: number): number {
    if (!this.active || !this.analyser || !this.freqBins) return 0;
    this.analyser.getByteFrequencyData(this.freqBins);

    // Focus on vocal fundamental & formants (~150Hz to ~3600Hz)
    let energy = 0;
    const startBin = 2;
    const endBin = Math.min(28, this.freqBins.length);
    for (let i = startBin; i < endBin; i++) {
      energy += this.freqBins[i];
    }
    const avg = energy / Math.max(1, (endBin - startBin) * 255);
    // Noise gate + punchy vocal gain curve
    const gated = avg < 0.045 ? 0 : Math.min(1, Math.pow((avg - 0.045) * 3.1, 0.82));

    // Fast attack, smooth release
    const rate = gated > this.smoothLevel ? 22 : 9;
    this.smoothLevel += (gated - this.smoothLevel) * Math.min(1, dt * rate);
    return this.smoothLevel < 0.01 ? 0 : this.smoothLevel;
  }

  public stop(): void {
    this.active = false;
    this.smoothLevel = 0;
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.analyser = null;
    this.freqBins = null;
  }
}
