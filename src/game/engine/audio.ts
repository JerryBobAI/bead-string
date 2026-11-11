/**
 * 音频播放：Web Audio 解码 ${BASE_URL}assets/sfx/*.ogg + 合成木琴音阶 + BGM 循环。
 * 文件缺失静默容错（原型音效可后补，不阻塞游戏）；
 * 同一音效允许重叠播放（快速连点）。
 * BGM 在首次用户交互（开始穿珠）后启动，规避浏览器自动播放限制。
 */
const BASE = import.meta.env.BASE_URL; // dev: '/', build: './'（itch.io/CrazyGames 子目录托管）

const FILES = {
  pick: `${BASE}assets/sfx/pick.ogg`,
  needle: `${BASE}assets/sfx/needle.ogg`,
  string: `${BASE}assets/sfx/string.ogg`,
  twist: `${BASE}assets/sfx/twist.ogg`,
  hang: `${BASE}assets/sfx/hang.ogg`,
  failed: `${BASE}assets/sfx/fail.ogg`,
} as const;

export type SfxName = keyof typeof FILES;

/** 五声音阶（C 大调宫商角徵羽跨两个八度）：穿珠按进度上行，完成时刚好走完一段旋律 */
const SCALE_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 784.0, 880.0, 1046.5];

export class SfxPlayer {
  private buffers = new Map<SfxName, AudioBuffer>();
  private ctx: AudioContext | null = null;
  private bgm: HTMLAudioElement | null = null;
  private master: GainNode | null = null;
  private _bgmMuted = false;
  private _sfxMuted = false;

  get bgmMuted(): boolean {
    return this._bgmMuted;
  }

  get sfxMuted(): boolean {
    return this._sfxMuted;
  }

  /** 恢复存档里的音频偏好（不触发保存） */
  setBgmMuted(v: boolean): void {
    this._bgmMuted = v;
    if (this.bgm) this.bgm.volume = v ? 0 : 0.2;
  }

  setSfxMuted(v: boolean): void {
    this._sfxMuted = v;
  }

  async preload(): Promise<void> {
    for (const [name, url] of Object.entries(FILES) as [SfxName, string][]) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const buf = await res.arrayBuffer();
        this.buffers.set(name, await this.ensureCtx().decodeAudioData(buf));
      } catch {
        // 音效缺失/解码失败不阻塞游戏
      }
    }
  }

  private ensureCtx(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  play(name: SfxName): void {
    if (this._sfxMuted) return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    try {
      const ctx = this.ensureCtx();
      if (ctx.state === 'suspended') void ctx.resume();
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.master!);
      src.start();
    } catch {
      // 自动播放限制等场景静默失败
    }
  }

  /** 合成木琴音：第 step 颗上绳时上行音阶（正弦 + 八度泛音，短包络） */
  playScaleStep(step: number): void {
    if (this._sfxMuted) return;
    try {
      const ctx = this.ensureCtx();
      if (ctx.state === 'suspended') void ctx.resume();
      const hz = SCALE_HZ[Math.min(step, SCALE_HZ.length - 1)];
      const t = ctx.currentTime;
      for (const [mult, gain] of [[1, 0.18], [2, 0.05]] as const) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = hz * mult;
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(gain, t + 0.015);
        env.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
        osc.connect(env).connect(this.master!);
        osc.start(t);
        osc.stop(t + 0.75);
      }
    } catch {
      // 静默失败
    }
  }

  /** 合成升级琶音：上行四连音（同名手串合并升级的「叮叮叮✨」），木琴音色与音阶统一 */
  playMerge(): void {
    try {
      const ctx = this.ensureCtx();
      if (ctx.state === 'suspended') void ctx.resume();
      const notes = [523.25, 659.25, 784.0, 1046.5]; // C5 E5 G5 C6
      notes.forEach((hz, i) => {
        const t = ctx.currentTime + i * 0.09;
        for (const [mult, gain] of [[1, 0.16], [2, 0.04]] as const) {
          const osc = ctx.createOscillator();
          const env = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = hz * mult;
          env.gain.setValueAtTime(0, t);
          env.gain.linearRampToValueAtTime(gain, t + 0.015);
          env.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
          osc.connect(env).connect(this.master!);
          osc.start(t);
          osc.stop(t + 0.55);
        }
      });
    } catch {
      // 静默失败
    }
  }

  /** BGM 循环（首次用户交互后调用）；静音开关只影响 BGM，不套用到音效 */
  startBgm(): void {
    if (this.bgm) {
      void this.bgm.play().catch(() => {});
      return;
    }
    this.bgm = new Audio(`${BASE}assets/sfx/bgm.ogg`);
    this.bgm.loop = true;
    this.bgm.volume = this._bgmMuted ? 0 : 0.2;
    void this.bgm.play().catch(() => {});
  }

  toggleBgm(): boolean {
    this._bgmMuted = !this._bgmMuted;
    if (this.bgm) this.bgm.volume = this._bgmMuted ? 0 : 0.2;
    return this._bgmMuted;
  }
}
