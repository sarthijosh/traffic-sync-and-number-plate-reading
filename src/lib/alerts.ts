import type { WatchlistListType } from '@/src/types/anpr';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtor();
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Plays a short, crisp non-intrusive Web Audio tone when a watchlist vehicle matches.
 */
export function playWatchlistChime(listType: WatchlistListType): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const tones =
    listType === 'blacklist'
      ? [
          { freq: 880, start: 0, dur: 0.14 },
          { freq: 660, start: 0.17, dur: 0.18 },
        ]
      : listType === 'watch'
        ? [
            { freq: 620, start: 0, dur: 0.12 },
            { freq: 740, start: 0.15, dur: 0.14 },
          ]
        : [{ freq: 523.25, start: 0, dur: 0.14 }];

  for (const t of tones) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = listType === 'blacklist' ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(t.freq, now + t.start);
    gain.gain.setValueAtTime(0.0001, now + t.start);
    gain.gain.exponentialRampToValueAtTime(listType === 'blacklist' ? 0.08 : 0.06, now + t.start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + t.start + t.dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + t.start);
    osc.stop(now + t.start + t.dur + 0.02);
  }
}

/**
 * Formats a duration in milliseconds into concise human-readable dwell time.
 */
export function formatDwellDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) return `${mins}m ${secs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}
