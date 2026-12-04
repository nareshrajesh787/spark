import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";
import { securityHeaders } from "./security-headers.mjs";

const nextConfig: NextConfig = {
  headers: securityHeaders,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withWorkflow(nextConfig);
