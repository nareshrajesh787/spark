import { handleUpload } from "@vercel/blob/client";
import { z } from "zod";
import { logSafely } from "@/auth/log";
import { currentUser } from "@/auth/session";
import { hasConsented } from "@/consent/repo";
import { CONSENT_NEEDED } from "@/consent/version";
import { getDb } from "@/db/client";
import {
  isUploadSize,
  TAKE_EXTENSIONS,
  TAKE_MIME_TYPES,
  UPLOAD_TOKEN_LIFETIME_MS,
} from "@/takes/limits";
import { isTakeId, isUnderUserPrefix, userPrefix } from "@/takes/paths";
import { cancelReservation, reserveUpload } from "@/takes/quota";

// The only message accepted. There is no upload-completed callback: the browser
// saves the take with `saveTake`, which checks the stored file.
const bodySchema = z.object({
  type: z.literal("blob.generate-client-token"),
  payload: z.object({
    pathname: z.string(),
    clientPayload: z.string().nullable(),
    multipart: z.boolean(),
  }),
});

const EXTENSIONS: string[] = Object.values(TAKE_EXTENSIONS);

/** `takes/{id}.{extension}`, within a user's folder. */
function isTakeFile(path: string) {
  const [folder, file = "", ...rest] = path.split("/");
  const [id = "", extension = "", ...more] = file.split(".");
  return (
    folder === "takes" &&
    rest.length === 0 &&
    more.length === 0 &&
    isTakeId(id) &&
    EXTENSIONS.includes(extension)
  );
}

/** The size in `{"bytes":n}`, or null if it isn't one an upload could have. */
function uploadSize(clientPayload: string | null): number | null {
  try {
    const { bytes } = JSON.parse(clientPayload ?? "") ?? {};
    return isUploadSize(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status });

/**
 * Issues a token that lets the browser upload one take to the private store, if
 * the storage and daily limits allow a file of the size it reports.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const user = await currentUser(request.headers);
    if (!user) return refuse(401, "Sign in to upload.");
    if (!(await hasConsented(getDb(), user.id))) {
      return refuse(403, CONSENT_NEEDED);
    }

    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return refuse(400, "Unsupported request.");
    const { pathname, clientPayload } = body.data.payload;
    if (!isUnderUserPrefix(user.id, pathname)) {
      return refuse(403, "You can't upload there.");
    }
    if (!isTakeFile(pathname.slice(userPrefix(user.id).length))) {
      return refuse(400, "That isn't an audio file Spark accepts.");
    }
    const bytes = uploadSize(clientPayload);
    if (bytes === null) return refuse(400, "Unsupported request.");
    const reserved = await reserveUpload(getDb(), user.id, pathname, bytes);
    if (!reserved.ok) return refuse(429, reserved.message);

    try {
      return Response.json(
        await handleUpload({
          request,
          body: body.data,
          onBeforeGenerateToken: async () => ({
            allowedContentTypes: [...TAKE_MIME_TYPES],
            // No larger than the space set aside for it.
            maximumSizeInBytes: bytes,
            // Long enough to start an upload; a leaked token is soon useless.
            validUntil: Date.now() + UPLOAD_TOKEN_LIFETIME_MS,
            addRandomSuffix: false,
            allowOverwrite: false,
          }),
        }),
      );
    } catch (error) {
      // No token was issued, so no space need be held.
      await cancelReservation(getDb(), user.id, pathname).catch((failure) =>
        logSafely("error", "Cancelling a reservation failed", failure),
      );
      throw error;
    }
  } catch (error) {
    logSafely("error", "Upload token failed", error);
    return refuse(500, "Uploading isn't available right now.");
  }
}
