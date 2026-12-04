// Writes `sample-take.mp3`: ten seconds of silence, as bare MPEG-1 Layer III
// frames (32 kbit/s, 44.1 kHz, mono) whose side info and data are all zero.
// Needs no encoder: `node e2e/fixtures/make-sample-take.mjs`.
import { writeFile } from "node:fs/promises";

const frame = Buffer.alloc(104);
frame.set([0xff, 0xfb, 0x10, 0xc4]);
const frames = Math.ceil((10 * 44100) / 1152) + 2;
await writeFile(
  new URL("sample-take.mp3", import.meta.url),
  Buffer.concat(Array(frames).fill(frame)),
);
