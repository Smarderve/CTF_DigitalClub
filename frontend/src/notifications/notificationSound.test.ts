import { afterEach, describe, expect, it, vi } from "vitest";

import {
  playFlagFeedbackSound,
  playLiveAnnouncementSound,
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
    expect(playLiveAnnouncementSound("FIRST_BLOOD")).toBe(false);
  });

  it("plays distinct short tones for First Blood and normal solves only after unlock", async () => {
    vi.stubGlobal("AudioContext", FakeAudioContext as unknown as typeof AudioContext);
    expect(playLiveAnnouncementSound("FIRST_BLOOD")).toBe(false);
    expect(playLiveAnnouncementSound("SOLVE")).toBe(false);
    unlockNotificationAudio();
    await Promise.resolve();
    expect(playLiveAnnouncementSound("FIRST_BLOOD")).toBe(true);
    expect(playLiveAnnouncementSound("SOLVE")).toBe(true);
    expect(playLiveAnnouncementSound("MILESTONE")).toBe(true);
  });

  it("plays distinct flag feedback tones only after audio unlock", async () => {
    vi.stubGlobal("AudioContext", FakeAudioContext as unknown as typeof AudioContext);
    expect(playFlagFeedbackSound("INCORRECT")).toBe(false);
    expect(playFlagFeedbackSound("CORRECT")).toBe(false);
    expect(playFlagFeedbackSound("FIRST_BLOOD")).toBe(false);
    unlockNotificationAudio();
    await Promise.resolve();
    expect(playFlagFeedbackSound("INCORRECT")).toBe(true);
    expect(playFlagFeedbackSound("CORRECT")).toBe(true);
    expect(playFlagFeedbackSound("FIRST_BLOOD")).toBe(true);
  });
});
