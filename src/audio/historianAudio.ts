import {
  HISTORIAN_TOUR_CHAPTERS,
  findChapterForFeature,
  getChapterIndexAtTime,
  getSpokenChapterIndexAtTime,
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
 * Single reusable HTMLAudioElement narration controller:
 *   - Landmark-arrival synchronized against the finalized 35-WP Grand Tour flight clock
 *   - Strict user-gesture unlock gate (desktop & mobile iOS/Android autoplay safe)
 *   - Single decoded element reused across chapters (zero media-decoder leaks)
 *   - Responsible lazy preloading (idle metadata warm of ch00 only after worldReady + 2.5 s;
 *     next chapter metadata/auto warmed only inside the final 8 s of the active clip)
 *   - Instant clean cancellation on Pause, WP click/skip, Restart, Audio Off, or feature switch
 */
class HistorianAudioController {
  private audio: HTMLAudioElement | null = null;
  private warmNextEl: HTMLAudioElement | null = null;
  private warmNextIdx = -1;
  private warmTimer: number | null = null;
  private mode: 'idle' | 'tour' | 'feature' = 'idle';
  private chapterIdx = 0;
  private activeClipChapterIdx = -1;
  private loadedSrc = '';
  private paused = false;
  private muted = false;
  private blocked = false;
  private userUnlocked = false;
  private maxElapsedSec = 0;
  private lastKnownElapsedSec = 0;
  private speechActive = false;
  private playGen = 0;
  private boundGesture = false;
  private lastResyncAt = 0;

  private audioUrl(file: string): string {
    const base =
      typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
        ? import.meta.env.BASE_URL
        : './';
    return `${base}audio/tour/${file}`;
  }

  private ensureElement(): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.audio) {
      const a = new Audio();
      a.preload = 'metadata';
      (a as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      a.crossOrigin = 'anonymous';
      this.audio = a;
    }
    return this.audio;
  }

  private clearWarmTimer() {
    if (this.warmTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.warmTimer);
      this.warmTimer = null;
    }
  }

  private releaseWarmNext() {
    if (this.warmNextEl) {
      this.warmNextEl.removeAttribute('src');
      this.warmNextEl = null;
      this.warmNextIdx = -1;
    }
  }

  private stopActiveClip(clearSrc = false) {
    this.playGen += 1;
    if (this.audio) {
      this.audio.onended = null;
      this.audio.onerror = null;
      try {
        this.audio.pause();
      } catch {
        // ignore
      }
      if (clearSrc) {
        this.audio.removeAttribute('src');
        this.loadedSrc = '';
      }
    }
    this.activeClipChapterIdx = -1;
    if (this.speechActive && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      this.speechActive = false;
    }
  }

  private onFirstGesture = (ev?: Event) => {
    // Let dedicated audio/tour buttons handle unlocking synchronously in their own onClick handlers
    if (
      typeof Element !== 'undefined' &&
      ev?.target instanceof Element &&
      ev.target.closest('.hud-audio-btn, .hud-fly-btn, .hud-restart-btn, .enable-narration-btn')
    ) {
      return;
    }
    this.unbindGestureListeners();
    this.userUnlocked = true;
    const wasBlocked = this.blocked;
    this.blocked = false;
    useIasosStore.getState().setHistorianAudioBlocked(false);
    this.muted = useIasosStore.getState().historianMuted;
    if (wasBlocked && !this.muted && this.mode === 'tour' && !this.paused) {
      this.resumeSpokenChapterIfActive();
    }
  };

  private bindGestureListeners() {
    if (this.boundGesture || typeof window === 'undefined') return;
    this.boundGesture = true;
    window.addEventListener('pointerdown', this.onFirstGesture, { passive: true });
    window.addEventListener('click', this.onFirstGesture, { passive: true });
    window.addEventListener('touchstart', this.onFirstGesture, { passive: true });
    window.addEventListener('keydown', this.onFirstGesture, { passive: true });
  }

  private unbindGestureListeners() {
    if (!this.boundGesture || typeof window === 'undefined') return;
    this.boundGesture = false;
    window.removeEventListener('pointerdown', this.onFirstGesture);
    window.removeEventListener('click', this.onFirstGesture);
    window.removeEventListener('touchstart', this.onFirstGesture);
    window.removeEventListener('keydown', this.onFirstGesture);
  }

  private resumeSpokenChapterIfActive() {
    const spokenIdx = getSpokenChapterIndexAtTime(this.lastKnownElapsedSec);
    if (spokenIdx < 0) return;
    this.chapterIdx = spokenIdx;
    this.playChapter(spokenIdx, this.getChapterOffsetSec(spokenIdx));
  }

  private getChapterOffsetSec(idx: number): number {
    const ch = HISTORIAN_TOUR_CHAPTERS[idx];
    if (!ch) return 0;
    const raw = this.lastKnownElapsedSec - ch.startSec;
    if (raw <= 0.35 || raw >= ch.durationSec - 1.2) return 0;
    return raw;
  }

  /**
   * Called once after worldReady settles. Warms ONLY chapter 0's metadata on idle
   * (never fetches full audio clips into memory and never triggers autoplay).
   */
  warmMetadata() {
    this.clearWarmTimer();
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    const first = HISTORIAN_TOUR_CHAPTERS[0];
    if (!first) return;
    this.warmTimer = window.setTimeout(() => {
      this.warmTimer = null;
      if (this.mode !== 'idle') return;
      const a = this.ensureElement();
      if (!a || this.loadedSrc) return;
      const url = this.audioUrl(first.audioFile);
      a.preload = 'metadata';
      a.src = url;
      this.loadedSrc = url;
    }, 2500);
  }

  private preloadNextChapterMetadata(idx: number, aggressive: boolean) {
    if (typeof Audio === 'undefined') return;
    const next = HISTORIAN_TOUR_CHAPTERS[idx + 1];
    if (!next) return;
    if (this.warmNextIdx === idx + 1 && this.warmNextEl) {
      if (aggressive && this.warmNextEl.preload !== 'auto') {
        this.warmNextEl.preload = 'auto';
      }
      return;
    }
    this.releaseWarmNext();
    try {
      const a = new Audio();
      a.preload = aggressive ? 'auto' : 'metadata';
      a.src = this.audioUrl(next.audioFile);
      this.warmNextEl = a;
      this.warmNextIdx = idx + 1;
    } catch {
      this.releaseWarmNext();
    }
  }

  private playChapter(idx: number, startOffsetSec = 0) {
    const ch = HISTORIAN_TOUR_CHAPTERS[idx];
    if (!ch) return;

    this.chapterIdx = idx;
    useIasosStore.getState().setHistorianChapterIndex(idx);
    this.muted = useIasosStore.getState().historianMuted;

    if (this.muted) {
      this.stopActiveClip(false);
      this.blocked = false;
      useIasosStore.getState().setHistorianAudioBlocked(false);
      return;
    }

    const a = this.ensureElement();
    if (!a) return;

    this.stopActiveClip(false);
    const myGen = this.playGen;
    const url = this.audioUrl(ch.audioFile);
    this.activeClipChapterIdx = idx;

    if (this.loadedSrc !== url) {
      a.src = url;
      this.loadedSrc = url;
    }
    a.muted = false;
    a.preload = 'auto';

    if (startOffsetSec > 0.25 && startOffsetSec < ch.durationSec - 0.8) {
      try {
        a.currentTime = startOffsetSec;
      } catch {
        // metadata not ready yet; seek safely on loadedmetadata
        const targetOffset = startOffsetSec;
        a.onloadedmetadata = () => {
          if (this.playGen !== myGen) return;
          a.onloadedmetadata = null;
          try {
            a.currentTime = Math.min(targetOffset, Math.max(0, (a.duration || ch.durationSec) - 0.5));
          } catch {
            // ignore
          }
        };
      }
    } else {
      try {
        a.currentTime = 0;
      } catch {
        // ignore
      }
    }

    a.onended = () => {
      if (this.playGen !== myGen) return;
      this.activeClipChapterIdx = -1;
      // Camera spline owns chapter advancement so narration never cuts sentences or drifts landmarks
    };
    a.onerror = () => {
      if (this.playGen !== myGen || this.mode !== 'tour' || this.paused) return;
      this.activeClipChapterIdx = -1;
      this.fallbackSpeakChapter(ch.narrationText);
    };

    const p = a.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (this.playGen !== myGen) return;
        this.userUnlocked = true;
        this.blocked = false;
        useIasosStore.getState().setHistorianAudioBlocked(false);
      }).catch((err: unknown) => {
        if (this.playGen !== myGen) return;
        const name = (err as { name?: string })?.name ?? '';
        if (name === 'NotAllowedError') {
          this.blocked = true;
          this.userUnlocked = false;
          this.activeClipChapterIdx = -1;
          useIasosStore.getState().setHistorianAudioBlocked(true);
          this.bindGestureListeners();
        } else {
          this.activeClipChapterIdx = -1;
          this.fallbackSpeakChapter(ch.narrationText);
        }
      });
    }
  }

  private fallbackSpeakChapter(text: string) {
    if (this.mode !== 'tour' || this.paused || this.muted) return;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        const v = pickFemaleVoice();
        if (v) u.voice = v;
        u.rate = 0.94;
        u.onend = () => {
          this.speechActive = false;
        };
        this.speechActive = true;
        window.speechSynthesis.speak(u);
      } catch {
        // silent fallback
      }
    }
  }

  /** Returns true if playback was blocked by browser autoplay policy (not muted). */
  isBlocked(): boolean {
    return this.blocked;
  }

  /** Must be called synchronously inside a user click/tap/keydown handler. */
  unlockFromUserGesture() {
    this.unbindGestureListeners();
    this.userUnlocked = true;
    this.blocked = false;
    useIasosStore.getState().setHistorianAudioBlocked(false);
    this.muted = useIasosStore.getState().historianMuted;
    const a = this.ensureElement();
    if (!a || this.muted) return;
    if (this.mode === 'tour' && !this.paused) {
      this.resumeSpokenChapterIfActive();
    } else if (this.mode === 'idle') {
      // Unlock HTMLAudioElement silently on gesture without starting unwanted narration
      const ch0 = HISTORIAN_TOUR_CHAPTERS[0];
      if (ch0 && !this.loadedSrc) {
        const url = this.audioUrl(ch0.audioFile);
        a.preload = 'metadata';
        a.src = url;
        this.loadedSrc = url;
      }
    }
  }

  startTour(chapterIndex = 0, fromUserGesture = false) {
    if (HISTORIAN_TOUR_CHAPTERS.length === 0) return;
    this.clearWarmTimer();
    this.stopActiveClip(false);
    if (fromUserGesture) {
      this.userUnlocked = true;
      this.unbindGestureListeners();
    }
    this.mode = 'tour';
    this.paused = false;
    this.chapterIdx = Math.max(0, Math.min(HISTORIAN_TOUR_CHAPTERS.length - 1, chapterIndex));
    const ch = HISTORIAN_TOUR_CHAPTERS[this.chapterIdx];
    this.lastKnownElapsedSec = ch.startSec;
    this.maxElapsedSec = ch.startSec;
    this.muted = useIasosStore.getState().historianMuted;
    useIasosStore.getState().setHistorianFeatureAudioId(null);
    useIasosStore.getState().setHistorianTourActive(true);
    useIasosStore.getState().setHistorianChapterIndex(this.chapterIdx);
    this.playChapter(this.chapterIdx, 0);
  }

  /**
   * Synchronizes the reusable audio clip against the live monotonic Tour flight clock
   * (single sync source): corrects loading-latency drift, cuts stale clips during silent
   * transits/seeks, supports speed scaling, and preloads upcoming chapters early.
   */
  syncTourPlayback(elapsedSec: number, isPlaying: boolean, speedScale = 1) {
    if (HISTORIAN_TOUR_CHAPTERS.length === 0) return;
    this.lastKnownElapsedSec = Math.max(0, elapsedSec);
    this.maxElapsedSec = Math.max(this.maxElapsedSec, this.lastKnownElapsedSec);

    if (!isPlaying) {
      if (this.mode === 'tour' && !this.paused) {
        this.pauseTour();
      }
      return;
    }

    this.muted = useIasosStore.getState().historianMuted;
    if (this.mode !== 'tour') {
      this.mode = 'tour';
    }
    this.paused = false;

    const spokenIdx = getSpokenChapterIndexAtTime(elapsedSec);
    if (spokenIdx === -1) {
      // Stop any stale clip that outran its chapter end during a silent scenic transit / seek
      if (this.activeClipChapterIdx >= 0) {
        const activeCh = HISTORIAN_TOUR_CHAPTERS[this.activeClipChapterIdx];
        if (activeCh && (elapsedSec > activeCh.endSec + 0.35 || elapsedSec < activeCh.startSec - 0.35)) {
          this.stopActiveClip(false);
        }
      }
      // Silent scenic transit between distant landmarks: never trigger narration early, warm upcoming clip
      const upcomingIdx = getChapterIndexAtTime(elapsedSec);
      const upcoming = HISTORIAN_TOUR_CHAPTERS[upcomingIdx];
      if (upcoming) {
        const untilStart = upcoming.startSec - elapsedSec;
        if (untilStart > 0 && untilStart < 12.0) {
          this.preloadNextChapterMetadata(upcomingIdx - 1, untilStart < 6.0);
        }
      }
      return;
    }

    const ch = HISTORIAN_TOUR_CHAPTERS[spokenIdx];
    if (!ch) return;

    // Warm next chapter metadata (12 s out) -> auto (6 s out) to eliminate boundary buffering latency
    const remainingSec = ch.endSec - elapsedSec;
    if (remainingSec < 12.0) {
      this.preloadNextChapterMetadata(spokenIdx, remainingSec < 6.0);
    }

    if (spokenIdx !== this.chapterIdx) {
      this.chapterIdx = spokenIdx;
      useIasosStore.getState().setHistorianChapterIndex(spokenIdx);
      if (!this.blocked) {
        this.playChapter(spokenIdx, Math.max(0, elapsedSec - ch.startSec));
      }
      return;
    }

    // Attempt playback immediately on Tour launch or chapter entry (never require manual mute toggle)
    if (
      !this.muted &&
      !this.blocked &&
      this.activeClipChapterIdx !== spokenIdx &&
      elapsedSec >= ch.startSec &&
      elapsedSec < ch.endSec - 1.5
    ) {
      const offset = elapsedSec - ch.startSec;
      // Do not replay a clip that already ended normally during its breath gap
      if (this.audio && this.audio.ended && this.loadedSrc === this.audioUrl(ch.audioFile)) {
        return;
      }
      this.playChapter(spokenIdx, offset < 1.2 ? 0 : offset);
      return;
    }

    // Keep actively playing audio locked to the tour timeline (handles buffering stalls, seeks & speed changes)
    if (
      !this.muted &&
      !this.blocked &&
      this.audio &&
      this.activeClipChapterIdx === spokenIdx &&
      !this.audio.paused &&
      !this.audio.ended
    ) {
      const clampedRate = Math.max(0.85, Math.min(1.25, speedScale));
      if (Math.abs(this.audio.playbackRate - clampedRate) > 0.01) {
        try {
          this.audio.playbackRate = clampedRate;
        } catch {
          // ignore
        }
      }
      if (this.audio.readyState >= 2) {
        const expectedOffset = elapsedSec - ch.startSec;
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (
          expectedOffset >= 0 &&
          expectedOffset < ch.durationSec - 0.6 &&
          Math.abs(this.audio.currentTime - expectedOffset) > 0.85 &&
          nowMs - this.lastResyncAt > 2000
        ) {
          try {
            this.audio.currentTime = expectedOffset;
            this.lastResyncAt = nowMs;
          } catch {
            // ignore
          }
        }
      }
    }
  }

  isTourPaused(): boolean {
    return this.mode === 'tour' && this.paused;
  }

  pauseTour() {
    if (this.mode !== 'tour') return;
    this.paused = true;
    if (this.audio) {
      try {
        this.audio.pause();
      } catch {
        // ignore
      }
    }
    if (this.speechActive && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.pause();
      } catch {
        // ignore
      }
    }
    useIasosStore.getState().setHistorianTourActive(false);
  }

  resumeTour(fromUserGesture = false) {
    if (fromUserGesture) {
      this.userUnlocked = true;
      this.unbindGestureListeners();
    }
    if (this.mode !== 'tour') {
      this.startTour(this.chapterIdx, fromUserGesture);
      return;
    }
    this.paused = false;
    this.muted = useIasosStore.getState().historianMuted;
    useIasosStore.getState().setHistorianTourActive(true);
    useIasosStore.getState().setHistorianChapterIndex(this.chapterIdx);
    if (this.muted) return;

    const ch = HISTORIAN_TOUR_CHAPTERS[this.chapterIdx];
    const url = ch ? this.audioUrl(ch.audioFile) : '';
    if (
      this.audio &&
      this.loadedSrc === url &&
      this.activeClipChapterIdx === this.chapterIdx &&
      !this.audio.ended
    ) {
      const p = this.audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          this.blocked = true;
          useIasosStore.getState().setHistorianAudioBlocked(true);
          this.bindGestureListeners();
        });
      }
    } else if (this.speechActive && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.resume();
      } catch {
        // ignore
      }
    } else {
      this.playChapter(this.chapterIdx, this.getChapterOffsetSec(this.chapterIdx));
    }
  }

  /** Stops any active clip immediately when user clicks/skips to a waypoint, aligning chapter state. */
  stopForWaypointJump(targetChapterIdx: number) {
    const clamped = Math.max(0, Math.min(HISTORIAN_TOUR_CHAPTERS.length - 1, targetChapterIdx));
    this.stopActiveClip(false);
    this.mode = 'tour';
    this.paused = true;
    this.chapterIdx = clamped;
    const ch = HISTORIAN_TOUR_CHAPTERS[clamped];
    if (ch) {
      this.lastKnownElapsedSec = ch.startSec;
      this.maxElapsedSec = ch.startSec;
    }
    useIasosStore.getState().setHistorianChapterIndex(clamped);
    useIasosStore.getState().setHistorianTourActive(false);
  }

  jumpToChapter(index: number, fromUserGesture = false) {
    if (HISTORIAN_TOUR_CHAPTERS.length === 0) return;
    const clamped = Math.max(0, Math.min(HISTORIAN_TOUR_CHAPTERS.length - 1, index));
    this.startTour(clamped, fromUserGesture);
    useIasosStore.getState().setDroneFlightStatus('playing');
  }

  unlockAudio() {
    this.unlockFromUserGesture();
  }

  /** Single race-free handler for the HUD Audio button (reads live controller state, never stale React closures). */
  toggleAudioFromButton() {
    if (this.muted || useIasosStore.getState().historianMuted) {
      this.setMuted(false, true);
    } else if (this.blocked || !this.userUnlocked) {
      this.unlockFromUserGesture();
    } else {
      this.setMuted(true, true);
    }
  }

  setMuted(muted: boolean, fromUserGesture = false) {
    this.muted = muted;
    useIasosStore.getState().setHistorianMuted(muted);
    if (muted) {
      if (this.audio) {
        this.audio.muted = true;
        try {
          this.audio.pause();
        } catch {
          // ignore
        }
      }
      if (this.speechActive && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        this.speechActive = false;
      }
      this.blocked = false;
      useIasosStore.getState().setHistorianAudioBlocked(false);
      return;
    }

    if (fromUserGesture) {
      this.userUnlocked = true;
      this.blocked = false;
      useIasosStore.getState().setHistorianAudioBlocked(false);
      this.unbindGestureListeners();
    }
    if (this.audio) this.audio.muted = false;
    if (this.mode === 'tour' && !this.paused && (this.userUnlocked || !this.blocked)) {
      this.resumeSpokenChapterIfActive();
    }
  }

  getTourElapsedSec(): number {
    return this.lastKnownElapsedSec;
  }

  getActiveChapterIndex(): number {
    return this.chapterIdx;
  }

  playFeatureNarration(featureId: string, fallbackText?: string) {
    this.clearWarmTimer();
    this.stopActiveClip(false);
    this.unbindGestureListeners();
    this.userUnlocked = true;
    this.mode = 'feature';
    this.paused = false;
    this.blocked = false;
    this.muted = useIasosStore.getState().historianMuted;

    useIasosStore.getState().setHistorianTourActive(false);
    useIasosStore.getState().setHistorianAudioBlocked(false);
    useIasosStore.getState().setHistorianFeatureAudioId(featureId);

    const ch = findChapterForFeature(featureId);
    if (this.muted) return;

    if (ch) {
      const a = this.ensureElement();
      if (a) {
        const myGen = this.playGen;
        const url = this.audioUrl(ch.audioFile);
        useIasosStore.getState().setHistorianChapterIndex(ch.index);
        if (this.loadedSrc !== url) {
          a.src = url;
          this.loadedSrc = url;
        }
        a.muted = false;
        try {
          a.currentTime = 0;
        } catch {
          // ignore
        }
        a.onended = () => {
          if (this.playGen === myGen && this.mode === 'feature') this.stopFeatureNarration();
        };
        a.onerror = () => {
          if (this.playGen !== myGen) return;
          if (fallbackText) this.speakFeatureFallback(fallbackText);
          else this.stopFeatureNarration();
        };
        a.play().catch(() => {
          if (this.playGen !== myGen) return;
          if (fallbackText) this.speakFeatureFallback(fallbackText);
        });
        return;
      }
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
    this.stopActiveClip(false);
    this.mode = 'idle';
    useIasosStore.getState().setHistorianFeatureAudioId(null);
  }

  stopAll() {
    this.clearWarmTimer();
    this.stopActiveClip(false);
    this.releaseWarmNext();
    this.unbindGestureListeners();
    this.mode = 'idle';
    this.paused = false;
    this.blocked = false;
    useIasosStore.getState().setHistorianAudioBlocked(false);
    useIasosStore.getState().setHistorianTourActive(false);
    useIasosStore.getState().setHistorianFeatureAudioId(null);
  }
}

export const historianAudio = new HistorianAudioController();
