import { afterEach, describe, expect, it, vi } from "vitest";

import {
  playNotificationSound,
  resetNotificationAudioForTests,
  unlockNotificationAudio,
} from "./notificationSound";

class FakeAudioContext {
  state = "suspended";
  currentTime = 0;
  destination = {};
  oscillators: Array<{ frequency: { setValueAtTime: ReturnType<typeof vi.fn> }; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }> = [];
  resume = vi.fn(async () => {
    this.state = "running";
  });
  createGain() {
    return {
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    };
  }
  createOscillator() {
    const oscillator = {
      type: "sine",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    this.oscillators.push(oscillator);
    return oscillator;
  }
}

afterEach(() => {
  resetNotificationAudioForTests();
  vi.unstubAllGlobals();
});

describe("notification sound autoplay handling", () => {
  it("does not play or retry failed playback before a user interaction", () => {
    vi.stubGlobal("AudioContext", FakeAudioContext as unknown as typeof AudioContext);
    expect(playNotificationSound()).toBe(false);
    expect(playNotificationSound()).toBe(false);
  });

  it("plays a short chime after audio is unlocked by user interaction", async () => {
    vi.stubGlobal("AudioContext", FakeAudioContext as unknown as typeof AudioContext);
    unlockNotificationAudio();
    await Promise.resolve();
    expect(playNotificationSound()).toBe(true);
    expect(playNotificationSound()).toBe(true);
  });

  it("returns false without throwing when audio is unsupported", () => {
    vi.stubGlobal("AudioContext", undefined);
    vi.stubGlobal("webkitAudioContext", undefined);
    expect(() => unlockNotificationAudio()).not.toThrow();
    expect(playNotificationSound()).toBe(false);
  });
});
