import { describe, expect, it } from "vitest";
import { pickRecordingMimeType, uploadMimeType } from "./mime";

const supporting =
  (...types: string[]) =>
  (type: string) =>
    types.includes(type);

describe("pickRecordingMimeType", () => {
  it("prefers webm opus", () => {
    expect(pickRecordingMimeType(() => true)).toBe("audio/webm;codecs=opus");
  });

  it("picks audio/mp4 when webm unsupported", () => {
    expect(
      pickRecordingMimeType(supporting("audio/mp4", "audio/ogg;codecs=opus")),
    ).toBe("audio/mp4");
  });

  it("falls back in order to plain webm, then ogg opus", () => {
    expect(pickRecordingMimeType(supporting("audio/webm", "audio/mp4"))).toBe(
      "audio/webm",
    );
    expect(pickRecordingMimeType(supporting("audio/ogg;codecs=opus"))).toBe(
      "audio/ogg;codecs=opus",
    );
  });

  it("returns null when nothing supported", () => {
    expect(pickRecordingMimeType(() => false)).toBeNull();
  });
});

describe("uploadMimeType", () => {
  it.each([
    ["audio/webm", "a.webm", "audio/webm"],
    ["video/webm", "a.webm", "audio/webm"],
    ["audio/mp3", "a.mp3", "audio/mpeg"],
    ["audio/x-wav", "a.wav", "audio/wav"],
    ["audio/x-m4a", "a.m4a", "audio/x-m4a"],
    ["audio/ogg; codecs=opus", "a.ogg", "audio/ogg"],
    ["", "Talk.M4A", "audio/mp4"],
    ["", "a.aac", "audio/aac"],
  ])("maps type %j of %s to %s", (type, name, expected) => {
    expect(uploadMimeType({ type, name })).toBe(expected);
  });

  it.each([
    ["video/mp4", "a.mp4"],
    ["audio/flac", "a.flac"],
    ["text/plain", "a.mp3"],
    ["", "notes"],
  ])("rejects type %j of %s", (type, name) => {
    expect(uploadMimeType({ type, name })).toBeNull();
  });
});
