/** Background sounds made on the spot from filtered noise, so nothing is downloaded. */
export const SOUNDS: [string, string][] = [
  ['none', 'Silence'],
  ['rain', 'Rain'],
  ['waves', 'Waves'],
  ['deep', 'Deep hum'],
  ['wind', 'Wind'],
  ['fire', 'Fireplace'],
  ['tick', 'Clock'],
];
let ctx: AudioContext | null = null;
let stopNow: (() => void) | null = null;
let playing = 'none';

function hiss(c: AudioContext, brown: boolean) {
  const buffer = c.createBuffer(1, c.sampleRate * 6, c.sampleRate);
  const d = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i += 1) {
    const w = Math.random() * 2 - 1;
    last = brown ? (last + 0.02 * w) / 1.02 : w;
    d[i] = brown ? last * 3.2 : w * 0.5;
  }
  const s = c.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  return s;
}
export function play(name: string) {
  if (name === playing) {
    void ctx?.resume();
    return;
  }
  stopNow?.();
  stopNow = null;
  playing = name;
  if (name === 'none') return;
  ctx ??= new AudioContext();
  const c = ctx;
  void c.resume();
  const out = c.createGain();
  out.gain.setValueAtTime(0.0001, c.currentTime);
  out.gain.exponentialRampToValueAtTime(name === 'tick' ? 0.25 : 0.5, c.currentTime + 1);
  out.connect(c.destination);
  const nodes: AudioScheduledSourceNode[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;
  const pass = (type: BiquadFilterType, f: number, q = 0.7) => {
    const b = c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  };
  const sway = (to: AudioParam, rate: number, depth: number) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.value = rate;
    g.gain.value = depth;
    o.connect(g).connect(to);
    o.start();
    nodes.push(o);
  };
  const click = (f: number, length: number, loud: number) => {
    const o = c.createOscillator();
    const g = c.createGain();
    const t = c.currentTime;
    o.type = 'triangle';
    o.frequency.value = f;
    g.gain.setValueAtTime(loud, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + length);
  };
  if (name === 'tick') {
    let n = 0;
    timer = setInterval(() => click((n += 1) % 2 ? 1900 : 1500, 0.04, 0.5), 1000);
  } else {
    const s = hiss(c, name !== 'rain');
    const level = c.createGain();
    if (name === 'rain') {
      level.gain.value = 0.35;
      s.connect(pass('highpass', 900)).connect(pass('lowpass', 7000)).connect(level);
    }
    if (name === 'deep') {
      level.gain.value = 0.9;
      s.connect(pass('lowpass', 420)).connect(level);
    }
    if (name === 'waves') {
      level.gain.value = 0.55;
      s.connect(pass('lowpass', 900)).connect(level);
      sway(level.gain, 0.11, 0.42);
    }
    if (name === 'wind') {
      const f = pass('bandpass', 480, 1.4);
      level.gain.value = 1.1;
      s.connect(f).connect(level);
      sway(f.frequency, 0.07, 260);
      sway(level.gain, 0.05, 0.5);
    }
    if (name === 'fire') {
      level.gain.value = 0.5;
      s.connect(pass('lowpass', 300)).connect(level);
      timer = setInterval(() => {
        if (Math.random() < 0.55) click(900 + Math.random() * 2600, 0.025, 0.12 + Math.random() * 0.3);
      }, 130);
    }
    level.connect(out);
    s.start();
    nodes.push(s);
  }
  stopNow = () => {
    clearInterval(timer);
    out.gain.setTargetAtTime(0, c.currentTime, 0.2);
    setTimeout(() => {
      nodes.forEach((n) => n.stop());
      out.disconnect();
    }, 900);
  };
}
