import type { NextConfig } from "next";

const config: NextConfig = {
  // Files read at runtime by the check runner must be bundled with every function that starts checks.
  outputFileTracingIncludes: {
    "/api/mcp": ["./sandbox/**/*", "./fixtures-dist/**/*"],
    // The public demo's server action (app/actions.ts) runs checks from the home page.
    "/": ["./sandbox/**/*", "./fixtures-dist/**/*"],
  },
};
export default config;
