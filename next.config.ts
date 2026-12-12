import type { NextConfig } from "next";

const config: NextConfig = {
  // Files read at runtime by the check runner must be bundled with the MCP function.
  outputFileTracingIncludes: {
    "/api/mcp": ["./sandbox/**/*", "./fixtures-dist/**/*"],
  },
};
export default config;
