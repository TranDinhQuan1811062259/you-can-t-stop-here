/**
 * Lightweight Web Audio API calming sound synthesizer for EmergencyCalmModal (SOS).
 * Generates 3 zero-latency soothing atmospheres offline:
 *   - 'rain': Mưa rơi nhẹ (warm filtered pink noise)
 *   - 'ocean': Sóng biển (slow 0.11Hz ocean wave modulation)
 *   - 'brown': Brown Noise (deep grounding warm rumble)
 */

export const SOS_SOUND_PRESETS = Object.freeze([
  {
    id: 'rain',
    label: 'Mưa rơi nhẹ',
    icon: '🌧️',
    hint: 'Tiếng mưa dịu êm vỗ về nhịp tim',
  },
  {
    id: 'ocean',
    label: 'Sóng biển',
    icon: '🌊',
    hint: 'Nhịp sóng lên xuống đều đặn',
  },
  {
    id: 'brown',
    label: 'Brown Noise',
    icon: '🎧',
    hint: 'Âm trầm sâu giúp giảm choáng ngợp',
  },
]);

const createNoiseBuffer = (ctx, mode = 'pink', durationSeconds = 4) => {
  const sampleRate = ctx.sampleRate || 44100;
  const frameCount = Math.floor(sampleRate * durationSeconds);
  const buffer = ctx.createBuffer(1, frameCount, sampleRate);
  const output = buffer.getChannelData(0);

  if (mode === 'brown') {
    let lastOut = 0;
    for (let i = 0; i < frameCount; i += 1) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      output[i] = lastOut * 2.8;
    }
    return buffer;
  }

  // Paul Kellet's refined pink noise filter
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < frameCount; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  return buffer;
};

export class SosCalmingAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.activeNodes = [];
    this.stopCallbacks = [];
    this.activePreset = null;
    this.volume = 0.55;
  }

  ensureContext() {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    this.ctx = new AudioCtx();
    return this.ctx;
  }

  stop() {
    this.stopCallbacks.forEach((fn) => {
      try {
        fn();
      } catch (_) {}
    });
    this.stopCallbacks = [];

    this.activeNodes.forEach((node) => {
      try {
        if (typeof node.stop === 'function') node.stop();
      } catch (_) {}
      try {
        if (typeof node.disconnect === 'function') node.disconnect();
      } catch (_) {}
    });
    this.activeNodes = [];
    this.masterGain = null;
    this.activePreset = null;
  }

  dispose() {
    this.stop();
    if (this.ctx) {
      const targetCtx = this.ctx;
      this.ctx = null;
      if (targetCtx.state !== 'closed' && typeof targetCtx.close === 'function') {
        targetCtx.close().catch(() => {});
      }
    }
  }

  setVolume(nextVolume) {
    const clamped = Math.max(0, Math.min(1, Number(nextVolume) || 0));
    this.volume = clamped;
    if (this.ctx && this.masterGain) {
      const scaled = clamped * 0.48;
      try {
        this.masterGain.gain.setTargetAtTime(scaled, this.ctx.currentTime, 0.06);
      } catch (_) {
        this.masterGain.gain.value = scaled;
      }
    }
  }

  async play(presetId, nextVolume = this.volume) {
    const ctx = this.ensureContext();
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ Web Audio API.');
    }

    this.stop();
    this.volume = Math.max(0, Math.min(1, Number(nextVolume) || 0));

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const masterGain = ctx.createGain();
    const targetGain = Math.max(0.0001, this.volume * 0.48);
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(targetGain, ctx.currentTime + 0.35);
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;
    this.activeNodes.push(masterGain);

    const source = ctx.createBufferSource();
    source.buffer = createNoiseBuffer(ctx, presetId === 'brown' ? 'brown' : 'pink', 4);
    source.loop = true;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';

    if (presetId === 'rain') {
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 180;
      lowpass.frequency.value = 1250;

      const modGain = ctx.createGain();
      modGain.gain.value = 0.82;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.22;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.14;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(modGain);
      modGain.connect(masterGain);

      lfo.connect(lfoDepth);
      lfoDepth.connect(modGain.gain);

      source.start();
      lfo.start();
      this.activeNodes.push(source, highpass, lowpass, modGain, lfo, lfoDepth);
    } else if (presetId === 'ocean') {
      lowpass.frequency.value = 420;
      const swellGain = ctx.createGain();
      swellGain.gain.value = 0.55;

      const waveLfo = ctx.createOscillator();
      waveLfo.type = 'sine';
      waveLfo.frequency.value = 0.11; // ~9s mỗi nhịp sóng vỗ

      const freqDepth = ctx.createGain();
      freqDepth.gain.value = 220;

      const ampDepth = ctx.createGain();
      ampDepth.gain.value = 0.32;

      source.connect(lowpass);
      lowpass.connect(swellGain);
      swellGain.connect(masterGain);

      waveLfo.connect(freqDepth);
      freqDepth.connect(lowpass.frequency);

      waveLfo.connect(ampDepth);
      ampDepth.connect(swellGain.gain);

      source.start();
      waveLfo.start();
      this.activeNodes.push(source, lowpass, swellGain, waveLfo, freqDepth, ampDepth);
    } else {
      // 'brown'
      lowpass.frequency.value = 260;
      source.connect(lowpass);
      lowpass.connect(masterGain);
      source.start();
      this.activeNodes.push(source, lowpass);
    }

    this.activePreset = presetId;
  }
}
