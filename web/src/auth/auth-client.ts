import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import type { Auth } from "./auth";

/** Browser-side calls to `/api/auth`. Imports only types from the server. */
export const authClient = createAuthClient({
  plugins: [inferAdditionalFields<Auth>()],
});
