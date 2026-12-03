// The stand-in blob store's contents: files in the development server's memory.
import "./guard";

export type Stored = { bytes: Uint8Array<ArrayBuffer>; contentType: string };

// On `globalThis`, so every route sees the same files across module reloads.
const shared = globalThis as unknown as { harnessBlobs?: Map<string, Stored> };
export const blobs = (shared.harnessBlobs ??= new Map<string, Stored>());
