import { handleUpload } from "@vercel/blob/client";
import { z } from "zod";
import { logSafely } from "@/auth/log";
import { currentUser } from "@/auth/session";
import {
  MAX_TAKE_BYTES,
  TAKE_EXTENSIONS,
  TAKE_MIME_TYPES,
  UPLOAD_TOKEN_LIFETIME_MS,
} from "@/takes/limits";
import { isTakeId, isUnderUserPrefix, userPrefix } from "@/takes/paths";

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

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status });

/** Issues a token that lets the browser upload one take to the private store. */
export async function POST(request: Request): Promise<Response> {
  try {
    const user = await currentUser(request.headers);
    if (!user) return refuse(401, "Sign in to upload.");

    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return refuse(400, "Unsupported request.");
    const { pathname } = body.data.payload;
    if (!isUnderUserPrefix(user.id, pathname)) {
      return refuse(403, "You can't upload there.");
    }
    if (!isTakeFile(pathname.slice(userPrefix(user.id).length))) {
      return refuse(400, "That isn't an audio file Spark accepts.");
    }

    return Response.json(
      await handleUpload({
        request,
        body: body.data,
        onBeforeGenerateToken: async () => ({
          allowedContentTypes: [...TAKE_MIME_TYPES],
          maximumSizeInBytes: MAX_TAKE_BYTES,
          // Long enough to start an upload; a leaked token is soon useless.
          validUntil: Date.now() + UPLOAD_TOKEN_LIFETIME_MS,
          addRandomSuffix: false,
          allowOverwrite: false,
        }),
      }),
    );
  } catch (error) {
    logSafely("error", "Upload token failed", error);
    return refuse(500, "Uploading isn't available right now.");
  }
}
