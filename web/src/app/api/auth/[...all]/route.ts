import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/auth/auth";

// A function, so auth is only initialised when a request arrives.
export const { GET, POST } = toNextJsHandler((request: Request) =>
  getAuth().handler(request),
);
