/** In order of preference; Safari (including iOS) only offers audio/mp4. */
const RECORDING_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

export function pickRecordingMimeType(
  isSupported: (type: string) => boolean,
): string | null {
  return RECORDING_TYPES.find(isSupported) ?? null;
}

/** `audio/webm;codecs=opus` → `audio/webm`. */
export function baseMimeType(type: string): string {
  return type.split(";")[0].trim().toLowerCase();
}

/** Browser-reported file types, mapped to the types Spark stores. */
const UPLOAD_TYPES: Record<string, string> = {
  "audio/webm": "audio/webm",
  // Browsers label any .webm file as video.
  "video/webm": "audio/webm",
  "audio/mp4": "audio/mp4",
  "audio/m4a": "audio/x-m4a",
  "audio/x-m4a": "audio/x-m4a",
  "audio/mpeg": "audio/mpeg",
  "audio/mp3": "audio/mpeg",
  "audio/ogg": "audio/ogg",
  "audio/wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/aac": "audio/aac",
  "audio/x-aac": "audio/aac",
};

/** Used only when the browser reports no type at all. */
const TYPES_BY_EXTENSION: Record<string, string> = {
  webm: "audio/webm",
  mp4: "audio/mp4",
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
  aac: "audio/aac",
};

/** The type to store a chosen file as, or `null` if Spark can't take it. */
export function uploadMimeType(file: {
  type: string;
  name: string;
}): string | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const type = baseMimeType(file.type);
  const found = type ? UPLOAD_TYPES[type] : TYPES_BY_EXTENSION[extension];
  return found ?? null;
}
