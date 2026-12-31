// Playable preset alarm sounds synthesized with the Web Audio
// API (sw146). Each of the four TimerPage sound options gets a
// distinct pattern:
//
// - Radar: classic urgent digital ping-ping-ping pulse
//   (four short 1568 Hz pings).
// - iPhone Round N Round: upbeat ascending marimba/bell
//   arpeggio (C major climb, decaying bell tones).
// - Alerts: clean two-tone chime, C5 -> G5.
// - Timeless: warm Fmaj7 pad swell (F3 A3 C4 E4 triangle
//   voices, slow attack/release).
//
// previewAlarmSound plays ~2 seconds (selector tap feedback);
// startAlarmSoundLoop repeats the pattern until
// stopAlarmSound. 'None' (and anything unknown) is silent.
// A single shared AudioContext is created lazily and unlocked
// on the first touch/click (iOS requires a user gesture).

const FREQ = {
  C5: 523.25,
  G5: 783.99,
  G6: 1567.98,
  // Fmaj7 pad.
  F3: 174.61,
  A3: 220.0,
  C4: 261.63,
  E4: 329.63,
  // Round N Round arpeggio (C major, ascending).
  ARP: [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0],
};

let audioCtx = null;
let session = null; // { gain, loopTimer, stopTimer }

export function getAlarmAudioContext() {
  const AC =
    typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  if (!AC) return null;
  try {
    audioCtx = audioCtx || new AC();
    if (audioCtx.state !== 'running') audioCtx.resume?.catch?.(() => {});
  } catch (e) {
    return null;
  }
  return audioCtx;
}

// iOS only lets audio start from a user gesture, so unlock the
// context on taps well before any alarm is due.
if (typeof window !== 'undefined' && window.addEventListener) {
  const unlock = () => {
    try {
      getAlarmAudioContext();
    } catch (e) {}
  };
  window.addEventListener('touchend', unlock, true);
  window.addEventListener('click', unlock, true);
}

function normalizeSoundName(name) {
  if (name == null) return null;
  const key = String(name).trim().toLowerCase().replace(/\s+/g, ' ');
  if (key === '' || key === 'none') return 'none';
  if (key.includes('round')) return 'round';
  if (key === 'radar') return 'radar';
  if (key === 'alerts') return 'alerts';
  if (key === 'timeless') return 'timeless';
  return 'unknown';
}

// One enveloped tone into dest (the session master gain).
function tone(ctx, dest, { freq, type = 'sine', at, dur, peak = 0.25, attack = 0.015 }) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const t = at;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.05);
  return osc;
}

// Bell/marimba tone: fundamental plus a quiet 4x partial that
// decays faster, for a woody strike.
function bellTone(ctx, dest, freq, at, peak = 0.26) {
  tone(ctx, dest, { freq, type: 'sine', at, dur: 0.34, peak, attack: 0.005 });
  tone(ctx, dest, { freq: freq * 4, type: 'sine', at, dur: 0.1, peak: peak * 0.25, attack: 0.005 });
}

const PATTERNS = {
  radar: {
    loopMs: 1800,
    play(ctx, dest, t0) {
      // ping-ping-ping-ping, then a breath before the loop.
      [0, 0.16, 0.32, 0.48].forEach((off) => {
        tone(ctx, dest, { freq: FREQ.G6, type: 'triangle', at: t0 + off, dur: 0.13, peak: 0.3, attack: 0.008 });
        tone(ctx, dest, { freq: FREQ.G6 * 2, type: 'sine', at: t0 + off, dur: 0.08, peak: 0.08, attack: 0.008 });
      });
    },
  },
  round: {
    loopMs: 2000,
    play(ctx, dest, t0) {
      // Ascending marimba arpeggio, eighth-note climb.
      FREQ.ARP.forEach((freq, i) => {
        bellTone(ctx, dest, freq, t0 + i * 0.13, 0.26);
      });
    },
  },
  alerts: {
    loopMs: 2200,
    play(ctx, dest, t0) {
      // Clean two-tone chime: C5 -> G5, gently overlapped.
      tone(ctx, dest, { freq: FREQ.C5, type: 'sine', at: t0, dur: 0.42, peak: 0.27, attack: 0.02 });
      tone(ctx, dest, { freq: FREQ.G5, type: 'sine', at: t0 + 0.28, dur: 0.75, peak: 0.27, attack: 0.02 });
    },
  },
  timeless: {
    loopMs: 4200,
    play(ctx, dest, t0) {
      // Warm Fmaj7 pad swell: slow attack, soft release.
      [FREQ.F3, FREQ.A3, FREQ.C4, FREQ.E4].forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.13, t0 + 0.9);
        gain.gain.setValueAtTime(0.13, t0 + 2.6);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 3.9);
        osc.connect(gain);
        gain.connect(dest);
        osc.start(t0);
        osc.stop(t0 + 4.0);
      });
    },
  },
};

function stopSession(fadeMs = 90) {
  if (!session) return;
  const s = session;
  session = null;
  if (s.loopTimer) clearInterval(s.loopTimer);
  if (s.stopTimer) clearTimeout(s.stopTimer);
  try {
    const t = audioCtx ? audioCtx.currentTime : 0;
    s.gain.gain.cancelScheduledValues?.(t);
    s.gain.gain.setValueAtTime(Math.max(0.0001, s.gain.gain.value || 0.0001), t);
    s.gain.gain.exponentialRampToValueAtTime(0.0001, t + fadeMs / 1000);
    setTimeout(() => {
      try {
        s.gain.disconnect();
      } catch (e) {}
    }, fadeMs + 40);
  } catch (e) {}
}

function beginSession(ctx) {
  stopSession(30);
  const gain = ctx.createGain();
  gain.gain.value = 1;
  gain.connect(ctx.destination);
  session = { gain, loopTimer: null, stopTimer: null };
  return gain;
}

/**
 * Play ~2 seconds of a preset (defaults to 2000ms) from a user
 * gesture. Returns true when a sound was actually queued.
 */
export function previewAlarmSound(soundName, { durationMs = 2000 } = {}) {
  const key = normalizeSoundName(soundName);
  const pattern = key ? PATTERNS[key] : null;
  if (!pattern) return false;
  try {
    const ctx = getAlarmAudioContext();
    if (!ctx) return false;
    const dest = beginSession(ctx);
    pattern.play(ctx, dest, ctx.currentTime + 0.02);
    session.stopTimer = setTimeout(() => stopSession(160), Math.max(50, durationMs));
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Loop a preset until stopAlarmSound(). Unknown names fall
 * back to Radar; an explicit 'None' stays silent. Returns
 * true when a sound was actually queued.
 */
export function startAlarmSoundLoop(soundName) {
  const key = soundName == null ? 'radar' : normalizeSoundName(soundName);
  if (key === 'none') {
    stopSession();
    return false;
  }
  const pattern = PATTERNS[key] || PATTERNS.radar;
  try {
    const ctx = getAlarmAudioContext();
    if (!ctx) return false;
    const dest = beginSession(ctx);
    const playOnce = () => pattern.play(ctx, dest, ctx.currentTime + 0.02);
    playOnce();
    session.loopTimer = setInterval(playOnce, pattern.loopMs);
    return true;
  } catch (e) {
    return false;
  }
}

export function stopAlarmSound() {
  stopSession();
}
