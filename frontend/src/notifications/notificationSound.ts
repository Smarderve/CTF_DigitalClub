// Short, subtle notification chime. Audio is created only after a user gesture so
// browser autoplay policies are respected. No retry loop is used when blocked.

let audioContext: AudioContext | null = null;

type AudioContextConstructor = typeof AudioContext;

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

export function playNotificationSound(): boolean {
  if (!audioContext || audioContext.state !== "running") return false;
  try {
    const now = audioContext.currentTime;
    const master = audioContext.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.075, now + 0.02);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    master.connect(audioContext.destination);

    const first = audioContext.createOscillator();
    first.type = "sine";
    first.frequency.setValueAtTime(880, now);
    first.connect(master);
    first.start(now);
    first.stop(now + 0.16);

    const second = audioContext.createOscillator();
    second.type = "sine";
    second.frequency.setValueAtTime(1174.66, now + 0.1);
    const secondGain = audioContext.createGain();
    secondGain.gain.setValueAtTime(0.0001, now + 0.1);
    secondGain.gain.exponentialRampToValueAtTime(0.05, now + 0.13);
    secondGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
    second.connect(secondGain);
    secondGain.connect(audioContext.destination);
    second.start(now + 0.1);
    second.stop(now + 0.38);
    return true;
  } catch {
    return false;
  }
}

export function resetNotificationAudioForTests(): void {
  audioContext = null;
}
