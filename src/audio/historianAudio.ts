import {
  HISTORIAN_TOUR_CHAPTERS,
  HISTORIAN_TOUR_TOTAL_SEC,
  findChapterForFeature,
} from '../navigation/droneFlightPath.ts';
import { useIasosStore } from '../state/useIasosStore.ts';

function pickFemaleVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const preferred = [
    'sonia',
    'libby',
    'serena',
    'hazel',
    'zira',
    'aria',
    'jenny',
    'samantha',
    'victoria',
    'kate',
    'female',
  ];
  for (const name of preferred) {
    const match = voices.find(
      (v) => v.lang.toLowerCase().startsWith('en') && v.name.toLowerCase().includes(name)
    );
    if (match) return match;
  }
  return voices.find((v) => v.lang.toLowerCase().startsWith('en')) ?? voices[0] ?? null;
}

/**
 * Subtle Web Audio API Aegean soundscape: soft low-pass pink-noise surf swell (0.11 Hz LFO)
 * + whisper-soft warm antique harmonic fifth pad (D3/A3/E4), gently ducked while narrating.
 */
class AegeanAmbientBed {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private active = false;
  private ducked = false;
  private muted = false;

  private ensureGraph(): boolean {
    if (typeof window === 'undefined') return false;
    if (this.ctx) return true;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);

      // 4-second looping pink noise buffer for gentle Aegean surf
      const sampleRate = ctx.sampleRate;
      const len = sampleRate * 4;
      const buf = ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
        b6 = white * 0.115926;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      filter.Q.value = 0.7;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.11;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 140;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const surfGain = ctx.createGain();
      surfGain.gain.value = 0.18;
      noise.connect(filter);
      filter.connect(surfGain);
      surfGain.connect(master);

      // Soft warm antique harmonic fifth pad (D3 = 146.83 Hz, A3 = 220 Hz, E4 = 329.63 Hz)
      const padGain = ctx.createGain();
      padGain.gain.value = 0.018;
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 520;
      padFilter.connect(padGain);
      padGain.connect(master);

      for (const freq of [146.83, 220.0, 329.63]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(padFilter);
        osc.start();
      }

      noise.start();
      lfo.start();
      this.ctx = ctx;
      this.masterGain = master;
      return true;
    } catch {
      return false;
    }
  }

  private applyGain() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = !this.active || this.muted ? 0 : this.ducked ? 0.42 : 0.78;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.35);
  }

  start() {
    if (!this.ensureGraph() || !this.ctx) return;
    this.active = true;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // will unlock on user gesture
      });
    }
    this.applyGain();
  }

  setDucked(ducked: boolean) {
    this.ducked = ducked;
    this.applyGain();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.applyGain();
  }

  stop() {
    this.active = false;
    this.applyGain();
  }
}

class HistorianAudioController {
  private audio: HTMLAudioElement | null = null;
  private preloadAudio: HTMLAudioElement | null = null;
  private ambient = new AegeanAmbientBed();
  private mode: 'idle' | 'tour' | 'feature' = 'idle';
  private chapterIdx = 0;
  private paused = false;
  private muted = false;
  private blocked = false;
  private gapTimer: number | null = null;
  private wallStartMs = 0;
  private pausedElapsedSec = 0;
  private inGap = false;
  private gapStartMs = 0;
  private gapFromSec = 0;
  private gapToSec = 0;
  private maxElapsedSec = 0;
  private smoothClockSec = 0;
  private smoothClockLastMs = 0;
  private smoothClockActive = false;
  private unlockListenersBound = false;
  private speechActive = false;

  private audioUrl(file: string): string {
    const base =
      typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
        ? import.meta.env.BASE_URL
        : './';
    return `${base}audio/tour/${file}`;
  }

  private clearTimers() {
    if (this.gapTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.gapTimer);
      this.gapTimer = null;
    }
  }

  private stopElements() {
    if (this.audio) {
      this.audio.onended = null;
      this.audio.onerror = null;
      this.audio.pause();
      this.audio.src = '';
      this.audio = null;
    }
    if (this.speechActive && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      this.speechActive = false;
    }
  }

  private bindUnlockListeners() {
    if (this.unlockListenersBound || typeof window === 'undefined') return;
    this.unlockListenersBound = true;
    const onGesture = () => {
      this.unbindUnlockListeners();
      if (this.blocked && this.mode === 'tour' && !this.paused) {
        this.unlockAudio();
      }
    };
    window.addEventListener('pointerdown', onGesture, { once: true, passive: true });
    window.addEventListener('keydown', onGesture, { once: true, passive: true });
    this._onGesture = onGesture;
  }

  private _onGesture: (() => void) | null = null;

  private unbindUnlockListeners() {
    if (!this.unlockListenersBound || typeof window === 'undefined') return;
    this.unlockListenersBound = false;
    if (this._onGesture) {
      window.removeEventListener('pointerdown', this._onGesture);
      window.removeEventListener('keydown', this._onGesture);
      this._onGesture = null;
    }
  }

  private preloadNextChapter(idx: number) {
    if (typeof Audio === 'undefined') return;
    const next = HISTORIAN_TOUR_CHAPTERS[idx + 1];
    if (!next) return;
    try {
      const a = new Audio();
      a.preload = 'auto';
      a.src = this.audioUrl(next.audioFile);
      this.preloadAudio = a;
    } catch {
      this.preloadAudio = null;
    }
  }

  private playCurrentChapter(startOffsetSec = 0) {
    const ch = HISTORIAN_TOUR_CHAPTERS[this.chapterIdx];
    if (!ch || typeof Audio === 'undefined') return;

    this.clearTimers();
    this.stopElements();
    this.smoothClockActive = false;
    this.wallStartMs =
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
      startOffsetSec * 1000;
    this.pausedElapsedSec = ch.startSec + startOffsetSec;

    useIasosStore.getState().setHistorianChapterIndex(this.chapterIdx);
    this.preloadNextChapter(this.chapterIdx);

    const a = new Audio(this.audioUrl(ch.audioFile));
    a.muted = this.muted;
    a.preload = 'auto';
    if (startOffsetSec > 0.2 && startOffsetSec < ch.durationSec - 0.5) {
      a.currentTime = startOffsetSec;
    }

    a.onended = () => {
      if (this.mode !== 'tour' || this.paused) return;
      this.advanceToNextChapter();
    };
    a.onerror = () => {
      if (this.mode !== 'tour' || this.paused) return;
      this.fallbackSpeakChapter(ch.narrationText, ch.durationSec);
    };

    this.audio = a;
    this.ambient.start();
    this.ambient.setMuted(this.muted);
    this.ambient.setDucked(true);

    const playPromise = a.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          this.blocked = false;
          useIasosStore.getState().setHistorianAudioBlocked(false);
        })
        .catch((err: unknown) => {
          const name = (err as { name?: string })?.name ?? '';
          if (name === 'NotAllowedError') {
            this.blocked = true;
            useIasosStore.getState().setHistorianAudioBlocked(true);
            this.bindUnlockListeners();
          } else {
            this.fallbackSpeakChapter(ch.narrationText, ch.durationSec);
          }
        });
    }
  }

  private fallbackSpeakChapter(text: string, durationSec: number) {
    if (this.mode === 'tour' && typeof window !== 'undefined') {
      if ('speechSynthesis' in window && !this.muted) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(text);
          const v = pickFemaleVoice();
          if (v) u.voice = v;
          u.rate = 0.94;
          u.onend = () => {
            if (this.mode === 'tour' && !this.paused) this.advanceToNextChapter();
          };
          this.speechActive = true;
          window.speechSynthesis.speak(u);
          return;
        } catch {
          // silent timer below
        }
      }
      this.gapTimer = window.setTimeout(() => {
        if (this.mode === 'tour' && !this.paused) this.advanceToNextChapter();
      }, Math.max(2500, durationSec * 1000));
    }
  }

  private advanceToNextChapter() {
    const nextIdx = this.chapterIdx + 1;
    if (nextIdx >= HISTORIAN_TOUR_CHAPTERS.length) {
      this.ambient.setDucked(false);
      this.stopElements();
      this.mode = 'idle';
      this.paused = false;
      this.blocked = false;
      useIasosStore.getState().setHistorianAudioBlocked(false);
      useIasosStore.getState().setHistorianTourActive(false);
      useIasosStore.getState().setDroneFlightProgress(1);
      useIasosStore.getState().setDroneFlightStatus('finished');
      this.ambient.stop();
      return;
    }

    this.ambient.setDucked(false);
    const prevCh = HISTORIAN_TOUR_CHAPTERS[this.chapterIdx];
    const nextCh = HISTORIAN_TOUR_CHAPTERS[nextIdx];
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.smoothClockActive = false;
    this.inGap = true;
    this.gapStartMs = nowMs;
    this.gapFromSec = prevCh ? prevCh.endSec : this.maxElapsedSec;
    this.gapToSec = nextCh.startSec;
    this.chapterIdx = nextIdx;
    useIasosStore.getState().setHistorianChapterIndex(nextIdx);
    this.wallStartMs = nowMs;

    if (typeof window !== 'undefined') {
      this.gapTimer = window.setTimeout(() => {
        if (this.mode !== 'tour' || this.paused) return;
        this.inGap = false;
        this.playCurrentChapter(0);
      }, 550);
    }
  }

  startTour(chapterIndex = 0) {
    if (HISTORIAN_TOUR_CHAPTERS.length === 0) return;
    this.clearTimers();
    this.stopElements();
    this.mode = 'tour';
    this.paused = false;
    this.chapterIdx = Math.max(0, Math.min(HISTORIAN_TOUR_CHAPTERS.length - 1, chapterIndex));
    this.inGap = false;
    this.smoothClockActive = false;
    this.maxElapsedSec = HISTORIAN_TOUR_CHAPTERS[this.chapterIdx].startSec;
    this.muted = useIasosStore.getState().historianMuted;
    useIasosStore.getState().setHistorianFeatureAudioId(null);
    useIasosStore.getState().setHistorianTourActive(true);
    useIasosStore.getState().setHistorianChapterIndex(this.chapterIdx);
    this.playCurrentChapter(0);
  }

  isTourPaused(): boolean {
    return this.mode === 'tour' && this.paused;
  }

  pauseTour() {
    if (this.mode !== 'tour' || this.paused) return;
    this.pausedElapsedSec = this.getTourElapsedSec();
    this.paused = true;
    this.smoothClockActive = false;
    this.clearTimers();
    if (this.audio) this.audio.pause();
    if (this.speechActive && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.pause();
      } catch {
        // ignore
      }
    }
    this.ambient.setDucked(false);
    useIasosStore.getState().setHistorianTourActive(false);
  }

  resumeTour() {
    if (this.mode !== 'tour' || !this.paused) return;
    this.paused = false;
    this.smoothClockActive = false;
    useIasosStore.getState().setHistorianTourActive(true);
    useIasosStore.getState().setHistorianChapterIndex(this.chapterIdx);
    if (this.inGap) {
      this.inGap = false;
      this.playCurrentChapter(0);
      return;
    }
    const ch = HISTORIAN_TOUR_CHAPTERS[this.chapterIdx];
    const offset = ch ? Math.max(0, this.pausedElapsedSec - ch.startSec) : 0;
    this.wallStartMs =
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - offset * 1000;
    this.ambient.start();
    this.ambient.setMuted(this.muted);
    this.ambient.setDucked(true);
    if (this.audio && this.audio.src && !this.audio.ended) {
      const p = this.audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          this.blocked = true;
          useIasosStore.getState().setHistorianAudioBlocked(true);
          this.bindUnlockListeners();
        });
      }
    } else if (this.speechActive && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.resume();
      } catch {
        // ignore
      }
    } else {
      this.playCurrentChapter(offset);
    }
  }

  jumpToChapter(index: number) {
    if (HISTORIAN_TOUR_CHAPTERS.length === 0) return;
    const clamped = Math.max(0, Math.min(HISTORIAN_TOUR_CHAPTERS.length - 1, index));
    if (this.mode !== 'tour') {
      this.startTour(clamped);
      return;
    }
    this.chapterIdx = clamped;
    this.paused = false;
    this.inGap = false;
    this.smoothClockActive = false;
    this.maxElapsedSec = HISTORIAN_TOUR_CHAPTERS[clamped].startSec;
    useIasosStore.getState().setDroneFlightStatus('playing');
    this.playCurrentChapter(0);
  }

  unlockAudio() {
    this.unbindUnlockListeners();
    this.blocked = false;
    useIasosStore.getState().setHistorianAudioBlocked(false);
    this.ambient.start();
    this.ambient.setMuted(this.muted);
    if (this.mode === 'tour' && !this.paused) {
      const ch = HISTORIAN_TOUR_CHAPTERS[this.chapterIdx];
      const elapsedInCh = ch ? Math.max(0, this.getTourElapsedSec() - ch.startSec) : 0;
      this.playCurrentChapter(elapsedInCh);
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.audio) this.audio.muted = muted;
    this.ambient.setMuted(muted);
    if (muted && this.speechActive && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      this.speechActive = false;
    }
    useIasosStore.getState().setHistorianMuted(muted);
  }

  /** Continuous strictly monotonic tour clock in seconds synchronized with the active chapter audio. */
  getTourElapsedSec(): number {
    const ch = HISTORIAN_TOUR_CHAPTERS[this.chapterIdx];
    if (!ch) return 0;
    if (this.paused || this.mode !== 'tour') return this.pausedElapsedSec;

    if (this.inGap) {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const frac = Math.max(0, Math.min(1, (nowMs - this.gapStartMs) / 550));
      let t = this.gapFromSec + (this.gapToSec - this.gapFromSec) * frac;
      t = Math.max(this.maxElapsedSec, t);
      this.maxElapsedSec = t;
      this.pausedElapsedSec = t;
      return t;
    }

    if (this.audio && !this.audio.paused && !this.blocked && Number.isFinite(this.audio.currentTime)) {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const audioTarget = Math.min(ch.endSec, ch.startSec + this.audio.currentTime);
      if (!this.smoothClockActive) {
        this.smoothClockSec = Math.max(this.maxElapsedSec, audioTarget);
        this.smoothClockLastMs = nowMs;
        this.smoothClockActive = true;
      } else {
        const frameDt = Math.max(0, Math.min(0.1, (nowMs - this.smoothClockLastMs) / 1000));
        this.smoothClockLastMs = nowMs;
        let next = this.smoothClockSec + frameDt;
        const err = audioTarget - next;
        if (Math.abs(err) > 0.35) {
          next = audioTarget;
        } else {
          next += err * Math.min(1, frameDt * 3.0);
        }
        this.smoothClockSec = Math.min(ch.endSec, Math.max(this.maxElapsedSec, next));
      }
      this.maxElapsedSec = this.smoothClockSec;
      this.pausedElapsedSec = this.smoothClockSec;
      return this.smoothClockSec;
    }

    // Wall-clock fallback while autoplay is blocked
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = Math.max(0, (nowMs - this.wallStartMs) / 1000);
    if (this.blocked && dt >= ch.durationSec + 0.55) {
      this.chapterIdx = Math.min(HISTORIAN_TOUR_CHAPTERS.length - 1, this.chapterIdx + 1);
      useIasosStore.getState().setHistorianChapterIndex(this.chapterIdx);
      this.wallStartMs = nowMs;
      if (this.chapterIdx === HISTORIAN_TOUR_CHAPTERS.length - 1 && ch.index === this.chapterIdx) {
        this.maxElapsedSec = HISTORIAN_TOUR_TOTAL_SEC;
        this.pausedElapsedSec = HISTORIAN_TOUR_TOTAL_SEC;
        return HISTORIAN_TOUR_TOTAL_SEC;
      }
    }
    const curCh = HISTORIAN_TOUR_CHAPTERS[this.chapterIdx] ?? ch;
    let t = Math.min(curCh.endSec, curCh.startSec + Math.max(0, (nowMs - this.wallStartMs) / 1000));
    t = Math.max(this.maxElapsedSec, t);
    this.maxElapsedSec = t;
    this.pausedElapsedSec = t;
    return t;
  }

  playFeatureNarration(featureId: string, fallbackText?: string) {
    this.clearTimers();
    this.stopElements();
    this.unbindUnlockListeners();
    this.mode = 'feature';
    this.paused = false;
    this.blocked = false;
    this.muted = useIasosStore.getState().historianMuted;

    useIasosStore.getState().setHistorianTourActive(false);
    useIasosStore.getState().setHistorianAudioBlocked(false);
    useIasosStore.getState().setHistorianFeatureAudioId(featureId);

    const ch = findChapterForFeature(featureId);
    if (ch && typeof Audio !== 'undefined') {
      useIasosStore.getState().setHistorianChapterIndex(ch.index);
      const a = new Audio(this.audioUrl(ch.audioFile));
      a.muted = this.muted;
      a.onended = () => {
        if (this.mode === 'feature') this.stopFeatureNarration();
      };
      a.onerror = () => {
        if (fallbackText) this.speakFeatureFallback(fallbackText);
        else this.stopFeatureNarration();
      };
      this.audio = a;
      this.ambient.start();
      this.ambient.setMuted(this.muted);
      this.ambient.setDucked(true);
      a.play().catch(() => {
        if (fallbackText) this.speakFeatureFallback(fallbackText);
      });
      return;
    }

    if (fallbackText) {
      this.speakFeatureFallback(fallbackText);
    }
  }

  private speakFeatureFallback(text: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || this.muted) {
      this.stopFeatureNarration();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = pickFemaleVoice();
      if (v) u.voice = v;
      u.rate = 0.94;
      u.onend = () => {
        if (this.mode === 'feature') this.stopFeatureNarration();
      };
      this.speechActive = true;
      window.speechSynthesis.speak(u);
    } catch {
      this.stopFeatureNarration();
    }
  }

  stopFeatureNarration() {
    if (this.mode !== 'feature') return;
    this.stopElements();
    this.ambient.stop();
    this.mode = 'idle';
    useIasosStore.getState().setHistorianFeatureAudioId(null);
  }

  stopAll() {
    this.clearTimers();
    this.stopElements();
    this.unbindUnlockListeners();
    this.ambient.stop();
    this.mode = 'idle';
    this.paused = false;
    this.blocked = false;
    this.smoothClockActive = false;
    useIasosStore.getState().setHistorianAudioBlocked(false);
    useIasosStore.getState().setHistorianTourActive(false);
    useIasosStore.getState().setHistorianFeatureAudioId(null);
    if (this.preloadAudio) {
      this.preloadAudio.src = '';
      this.preloadAudio = null;
    }
  }
}

export const historianAudio = new HistorianAudioController();
