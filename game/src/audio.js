// TIDEBOUND harbour sounds, synthesised in the browser: gull-soft
// chimes, brass clunks, gate rumbles and a wash of tide. No audio
// files, nothing loaded over the network.

export class HarbourAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ambientStarted = false;
  }

  ensure() {
    if (!this.ctx) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return false;
      this.ctx = new AudioCtor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (!this.ambientStarted) this.startAmbient();
    return true;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  tone(freq, seconds, type = 'sine', gain = 0.16, when = 0, slideTo = null) {
    if (!this.ensure() || this.muted) return;
    const start = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + seconds);
    amp.gain.setValueAtTime(0, start);
    amp.gain.linearRampToValueAtTime(gain, start + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    osc.connect(amp).connect(this.master);
    osc.start(start);
    osc.stop(start + seconds + 0.05);
  }

  noise(seconds, gain = 0.12, filterFreq = 700, when = 0) {
    if (!this.ensure() || this.muted) return;
    const start = this.ctx.currentTime + when;
    const length = Math.max(1, Math.floor(this.ctx.sampleRate * seconds));
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(gain, start);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    source.connect(filter).connect(amp).connect(this.master);
    source.start(start);
  }

  startAmbient() {
    if (!this.ctx || this.ambientStarted) return;
    this.ambientStarted = true;
    const length = this.ctx.sampleRate * 4;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let level = 0;
    for (let i = 0; i < length; i++) {
      level = level * 0.985 + (Math.random() * 2 - 1) * 0.035;
      data[i] = level * (0.65 + 0.35 * Math.sin((i / length) * Math.PI * 4));
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    const amp = this.ctx.createGain();
    amp.gain.value = 0.16;
    source.connect(filter).connect(amp).connect(this.master);
    source.start();
  }

  step() { this.noise(0.05, 0.035, 900); }
  bump() { this.tone(110, 0.09, 'triangle', 0.1); }
  pearl() { this.tone(1175, 0.22, 'sine', 0.15); this.tone(1568, 0.3, 'sine', 0.11, 0.07); }
  switchOn() {
    this.tone(196, 0.16, 'square', 0.08);
    this.noise(0.55, 0.13, 320, 0.08);
    this.tone(392, 0.35, 'triangle', 0.13, 0.32);
  }
  sluice() { this.noise(0.8, 0.15, 650); this.tone(523, 0.4, 'sine', 0.1, 0.25); }
  slide() { this.noise(0.32, 0.1, 1400); this.tone(740, 0.28, 'sine', 0.06, 0, 1180); }
  crystal() {
    for (const [i, freq] of [880, 1109, 1319, 1760].entries()) {
      this.tone(freq, 0.42, 'sine', 0.13, i * 0.09);
    }
  }
  caught() { this.tone(330, 0.35, 'sawtooth', 0.1, 0, 165); this.noise(0.3, 0.1, 500); }
  bell() { this.tone(659, 0.7, 'sine', 0.12); this.tone(988, 0.55, 'sine', 0.07, 0.02); }
  win() {
    for (const [i, freq] of [523, 659, 784, 1047].entries()) {
      this.tone(freq, 0.55, 'triangle', 0.15, i * 0.13);
    }
    this.bell();
  }
  lose() { this.tone(392, 0.6, 'triangle', 0.13, 0, 262); this.noise(0.9, 0.1, 420, 0.1); }
}
