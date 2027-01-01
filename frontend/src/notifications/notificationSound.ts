// Short, subtle notification chimes. Audio is created only after a user gesture
// so browser autoplay policies are respected. No retry loop is used when blocked.

let audioContext: AudioContext | null = null;
const activeOscillators = new Set<OscillatorNode>();

type AudioContextConstructor = typeof AudioContext;
export type LiveAnnouncementTone = "FIRST_BLOOD" | "SOLVE" | "MILESTONE";
export type NotificationTone = "CHIME" | "SOFT" | "BELL";

export const NOTIFICATION_TONES: Array<{ value: NotificationTone; label: string }> = [
  { value: "CHIME", label: "Classic chime" },
  { value: "SOFT", label: "Soft pulse" },
  { value: "BELL", label: "Clear bell" },
];

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === "undefined") return null;
  const candidate =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
  return candidate ?? null;
}

export function unlockNotificationAudio(): void {
  const Constructor = getAudioContextConstructor();
  if (!Constructor) return;
  try {
    if (!audioContext) audioContext = new Constructor();
    if (audioContext.state === "suspended") {
      void audioContext.resume().catch(() => undefined);
    }
  } catch {
    // Audio is optional; the visual notification still works.
  }
}

export function notificationAudioReady(): boolean {
  return Boolean(audioContext && audioContext.state === "running");
}

function stopActiveSounds(): void {
  for (const oscillator of activeOscillators) {
    try {
      oscillator.stop();
    } catch {
      // The oscillator may already have ended.
    }
  }
  activeOscillators.clear();
}

function playTone(
  context: AudioContext,
  {
    frequency,
    offset,
    duration,
    peakGain,
    type = "sine",
  }: { frequency: number; offset: number; duration: number; peakGain: number; type?: OscillatorType },
): void {
  const now = context.currentTime + offset;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  gain.connect(context.destination);

  const oscillator = context.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, now);
  oscillator.connect(gain);
  oscillator.start(now);
  oscillator.stop(now + duration + 0.02);
  activeOscillators.add(oscillator);
  oscillator.addEventListener?.("ended", () => activeOscillators.delete(oscillator));
}

export function playNotificationSound(tone: NotificationTone = "CHIME"): boolean {
  if (!audioContext || audioContext.state !== "running") return false;
  try {
    // Stop any previous chime so rapid notifications never overlap.
    stopActiveSounds();
    if (tone === "SOFT") {
      playTone(audioContext, { frequency: 587.33, offset: 0, duration: 0.16, peakGain: 0.045 });
      playTone(audioContext, { frequency: 698.46, offset: 0.09, duration: 0.22, peakGain: 0.035 });
      return true;
    }
    if (tone === "BELL") {
      playTone(audioContext, { frequency: 987.77, offset: 0, duration: 0.22, peakGain: 0.06, type: "triangle" });
      playTone(audioContext, { frequency: 1318.51, offset: 0.11, duration: 0.28, peakGain: 0.04, type: "triangle" });
      return true;
    }
    playTone(audioContext, { frequency: 880, offset: 0, duration: 0.18, peakGain: 0.075 });
    playTone(audioContext, { frequency: 1174.66, offset: 0.1, duration: 0.26, peakGain: 0.05 });
    return true;
  } catch {
    return false;
  }
}

export function playLiveAnnouncementSound(tone: LiveAnnouncementTone = "SOLVE"): boolean {
  if (!audioContext || audioContext.state !== "running") return false;
  try {
    stopActiveSounds();
    if (tone === "FIRST_BLOOD") {
      playTone(audioContext, { frequency: 659.25, offset: 0, duration: 0.13, peakGain: 0.07, type: "triangle" });
      playTone(audioContext, { frequency: 880, offset: 0.09, duration: 0.13, peakGain: 0.07, type: "triangle" });
      playTone(audioContext, { frequency: 1318.51, offset: 0.18, duration: 0.2, peakGain: 0.065, type: "triangle" });
      return true;
    }
    if (tone === "MILESTONE") {
      playTone(audioContext, { frequency: 523.25, offset: 0, duration: 0.11, peakGain: 0.055 });
      playTone(audioContext, { frequency: 659.25, offset: 0.08, duration: 0.11, peakGain: 0.055 });
      playTone(audioContext, { frequency: 783.99, offset: 0.16, duration: 0.18, peakGain: 0.05 });
      return true;
    }
    playTone(audioContext, { frequency: 783.99, offset: 0, duration: 0.11, peakGain: 0.05 });
    playTone(audioContext, { frequency: 987.77, offset: 0.07, duration: 0.16, peakGain: 0.045 });
    return true;
  } catch {
    return false;
  }
}

export type FlagFeedbackTone = "INCORRECT" | "CORRECT" | "FIRST_BLOOD";

export function playFlagFeedbackSound(tone: FlagFeedbackTone): boolean {
  if (!audioContext || audioContext.state !== "running") return false;
  try {
    stopActiveSounds();
    if (tone === "FIRST_BLOOD") {
      playTone(audioContext, { frequency: 659.25, offset: 0, duration: 0.12, peakGain: 0.06, type: "triangle" });
      playTone(audioContext, { frequency: 880, offset: 0.1, duration: 0.13, peakGain: 0.065, type: "triangle" });
      playTone(audioContext, { frequency: 1108.73, offset: 0.22, duration: 0.14, peakGain: 0.06, type: "triangle" });
      playTone(audioContext, { frequency: 1318.51, offset: 0.35, duration: 0.24, peakGain: 0.06, type: "triangle" });
      return true;
    }
    if (tone === "CORRECT") {
      playTone(audioContext, { frequency: 783.99, offset: 0, duration: 0.11, peakGain: 0.05 });
      playTone(audioContext, { frequency: 987.77, offset: 0.08, duration: 0.13, peakGain: 0.05 });
      playTone(audioContext, { frequency: 1174.66, offset: 0.17, duration: 0.2, peakGain: 0.045 });
      return true;
    }
    // Very soft, short descending interval for a confirmed incorrect flag.
    playTone(audioContext, { frequency: 293.66, offset: 0, duration: 0.1, peakGain: 0.028, type: "sine" });
    playTone(audioContext, { frequency: 220, offset: 0.08, duration: 0.16, peakGain: 0.025, type: "sine" });
    return true;
  } catch {
    return false;
  }
}

export function resetNotificationAudioForTests(): void {
  activeOscillators.clear();
  audioContext = null;
}
