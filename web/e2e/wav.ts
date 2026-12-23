/**
 * A silent WAV as long as the stand-ins' take, so that their moments are in it:
 * 8 kHz, 8-bit, mono.
 */
export function minuteOfSilence(seconds = 66) {
  const samples = seconds * 8_000;
  const wav = Buffer.alloc(44 + samples, 0x80);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8_000, 24);
  wav.writeUInt32LE(8_000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples, 40);
  return { name: "minute.wav", mimeType: "audio/wav", buffer: wav };
}
