import { upload } from "@vercel/blob/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { discardUpload, saveTake, uploadAllowance } from "./actions";
import { MAX_TAKE_BYTES } from "./limits";
import { pendingTake, saveRecording, tooLargeMessage } from "./save-recording";

vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }));
vi.mock("./actions", () => ({
  saveTake: vi.fn(),
  discardUpload: vi.fn(),
  uploadAllowance: vi.fn(),
}));

const file = {
  blob: new Blob(["sound"], { type: "audio/mp4" }),
  mimeType: "audio/mp4",
  durationMs: 4000,
};
const target = { userId: "u1", talkId: "talk-1" };
const sized = (size: number) => ({ size }) as Blob;
const savedInputs = () =>
  vi.mocked(saveTake).mock.calls.map(([input]) => input);

describe("saveRecording", () => {
  beforeEach(() => {
    vi.mocked(discardUpload).mockReset().mockResolvedValue();
    vi.mocked(uploadAllowance).mockReset().mockResolvedValue({ message: null });
    vi.mocked(upload)
      .mockReset()
      .mockResolvedValue({} as never);
    vi.mocked(saveTake)
      .mockReset()
      .mockResolvedValue({ ok: true, takeId: "x" });
  });

  it("saves a practice answer as one, on every try", async () => {
    vi.mocked(saveTake).mockRejectedValueOnce(new Error("down"));
    const first = await saveRecording(pendingTake(file, "practice"), target);
    if (first.ok) throw new Error("expected a failure");
    await saveRecording(first.next, target);

    expect(savedInputs().map((input) => input.kind)).toEqual([
      "practice",
      "practice",
    ]);
  });

  it("uploads to the user's folder with the recording's type, then saves", async () => {
    const take = pendingTake(file);

    expect(await saveRecording(take, target)).toEqual({ ok: true });

    const pathname = `users/u1/takes/${take.takeId}.mp4`;
    expect(upload).toHaveBeenCalledWith(
      pathname,
      file.blob,
      expect.objectContaining({
        access: "private",
        contentType: "audio/mp4",
        handleUploadUrl: "/api/takes/upload",
        clientPayload: JSON.stringify({ bytes: file.blob.size }),
      }),
    );
    expect(savedInputs()).toEqual([
      {
        takeId: take.takeId,
        talkId: "talk-1",
        kind: "talk",
        blobPathname: pathname,
        mimeType: "audio/mp4",
        durationMs: 4000,
      },
    ]);
  });

  it("refuses an oversize recording without uploading it", async () => {
    const take = pendingTake({ ...file, blob: sized(MAX_TAKE_BYTES + 1) });

    const outcome = await saveRecording(take, target);

    expect(outcome).toMatchObject({
      ok: false,
      error: expect.stringMatching(/limit is 100 MB/),
    });
    expect(upload).not.toHaveBeenCalled();
    expect(tooLargeMessage(sized(MAX_TAKE_BYTES))).toBeNull();
  });

  it("retries only the save when the upload succeeded", async () => {
    vi.mocked(saveTake).mockRejectedValueOnce(new Error("down"));
    const first = await saveRecording(pendingTake(file), target);
    if (first.ok) throw new Error("expected a failure");
    expect(first.error).toMatch(/uploaded.*try again/i);
    expect(first.next.blob).toBe(file.blob);

    expect(await saveRecording(first.next, target)).toEqual({ ok: true });
    expect(upload).toHaveBeenCalledOnce();
    expect(savedInputs()[1]).toEqual(savedInputs()[0]);
  });

  it("uploads again under a new id after the server refuses the take", async () => {
    vi.mocked(saveTake).mockResolvedValueOnce({
      ok: false,
      error: "That recording couldn't be saved.",
    });
    const take = pendingTake(file);
    const first = await saveRecording(take, target);
    if (first.ok) throw new Error("expected a failure");
    expect(first.error).toContain("That recording couldn't be saved.");
    expect(first.next.takeId).not.toBe(take.takeId);
    // The old name is never used again, so nothing may be left under it.
    expect(discardUpload).toHaveBeenCalledWith(take.takeId, "audio/mp4");

    expect(await saveRecording(first.next, target)).toEqual({ ok: true });
    expect(upload).toHaveBeenCalledTimes(2);
  });

  describe("after an upload that failed", () => {
    const notThere = {
      ok: false as const,
      error: "The upload didn't arrive. Please try again.",
    };
    const failed = async () => {
      vi.mocked(upload).mockRejectedValueOnce(new Error("offline"));
      vi.mocked(saveTake).mockResolvedValueOnce(notThere);
      const take = pendingTake(file);
      const outcome = await saveRecording(take, target);
      if (outcome.ok) throw new Error("expected a failure");
      expect(outcome.error).toMatch(/upload didn’t finish/i);
      expect(outcome.next).toMatchObject({
        takeId: take.takeId,
        stage: "unsure",
      });
      return { take, next: outcome.next };
    };

    it("is done if it had arrived after all", async () => {
      vi.mocked(upload).mockRejectedValueOnce(new Error("lost reply"));

      expect(await saveRecording(pendingTake(file), target)).toEqual({
        ok: true,
      });
    });

    it("checks again before uploading again", async () => {
      const { take, next } = await failed();

      expect(await saveRecording(next, target)).toEqual({ ok: true });
      expect(upload).toHaveBeenCalledOnce();
      expect(savedInputs()[1]!.takeId).toBe(take.takeId);
    });

    it("uploads again under a new id when it didn't arrive", async () => {
      const { take, next } = await failed();
      vi.mocked(saveTake).mockResolvedValueOnce(notThere);

      expect(await saveRecording(next, target)).toEqual({ ok: true });
      expect(upload).toHaveBeenCalledTimes(2);
      expect(savedInputs()[2]!.takeId).not.toBe(take.takeId);
      expect(discardUpload).toHaveBeenCalledWith(take.takeId, "audio/mp4");
    });

    it("stays unsure while the server can't be reached", async () => {
      const { next } = await failed();
      vi.mocked(saveTake).mockRejectedValueOnce(new Error("offline"));

      const outcome = await saveRecording(next, target);

      expect(outcome).toMatchObject({ ok: false, next });
      expect(upload).toHaveBeenCalledOnce();
    });
  });

  describe("when the upload is refused", () => {
    beforeEach(() => {
      vi.mocked(upload).mockRejectedValueOnce(new Error("429"));
      vi.mocked(saveTake).mockResolvedValueOnce({
        ok: false,
        error: "The upload didn't arrive. Please try again.",
      });
    });

    it("shows the server's reason and keeps the take", async () => {
      const message =
        "You’ve reached today’s limit of 20 uploads. Try again tomorrow.";
      vi.mocked(uploadAllowance).mockResolvedValue({ message });
      const take = pendingTake(file);

      expect(await saveRecording(take, target)).toEqual({
        ok: false,
        error: message,
        next: { ...take, stage: "unsure" },
      });
      expect(uploadAllowance).toHaveBeenCalledWith(file.blob.size);
      expect(discardUpload).not.toHaveBeenCalled();
    });

    it("blames the upload if the server can't be asked", async () => {
      vi.mocked(uploadAllowance).mockRejectedValue(new Error("offline"));

      expect(await saveRecording(pendingTake(file), target)).toMatchObject({
        ok: false,
        error: expect.stringMatching(/upload didn’t finish/i),
      });
    });
  });

  describe("once signed out", () => {
    const signedOut = {
      ok: false as const,
      signedOut: true as const,
      error: "You’ve been signed out. Sign in in another tab, then try again.",
    };

    it.each([
      [
        "the upload is refused",
        "unsure",
        () => vi.mocked(upload).mockRejectedValueOnce(new Error("401")),
      ],
      ["only the save is refused", "uploaded", () => {}],
    ])("says so and keeps the take when %s", async (_, stage, arrange) => {
      arrange();
      vi.mocked(saveTake).mockResolvedValueOnce(signedOut);
      const take = pendingTake(file);

      const outcome = await saveRecording(take, target);

      expect(outcome).toEqual({
        ok: false,
        signedOut: true,
        error: signedOut.error,
        next: { ...take, stage },
      });
      expect(discardUpload).not.toHaveBeenCalled();

      // Signed in again in another tab.
      expect(
        await saveRecording({ ...take, stage: stage as never }, target),
      ).toEqual({ ok: true });
    });

    it("keeps an unsure take as it is on a later try", async () => {
      vi.mocked(saveTake).mockResolvedValueOnce(signedOut);
      const take = { ...pendingTake(file), stage: "unsure" as const };

      expect(await saveRecording(take, target)).toMatchObject({
        signedOut: true,
        next: take,
      });
      expect(upload).not.toHaveBeenCalled();
    });
  });

  it("doesn't save a take whose upload was abandoned", async () => {
    const controller = new AbortController();
    vi.mocked(upload).mockImplementation(async () => {
      controller.abort();
      return {} as never;
    });

    const outcome = await saveRecording(pendingTake(file), {
      ...target,
      signal: controller.signal,
    });

    expect(outcome.ok).toBe(false);
    expect(saveTake).not.toHaveBeenCalled();
  });
});
