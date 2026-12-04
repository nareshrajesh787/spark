// Takes the browser's direct upload in place of the blob store's API. Exists
// only in the harness's copy of the app.
import { blobs } from "../../../blobs";

export async function PUT(request: Request): Promise<Response> {
  const pathname = new URL(request.url).searchParams.get("pathname");
  const contentType = request.headers.get("x-content-type");
  if (!pathname || !contentType) return new Response(null, { status: 400 });
  blobs.set(pathname, {
    bytes: new Uint8Array(await request.arrayBuffer()),
    contentType,
  });
  const url = `https://harness.private.blob.vercel-storage.com/${pathname}`;
  return Response.json({
    pathname,
    contentType,
    url,
    downloadUrl: url,
    contentDisposition: "inline",
    etag: "harness",
  });
}
