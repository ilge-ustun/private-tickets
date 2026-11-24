import type { NextConfig } from "next";

const config: NextConfig = {
  // @ptix/protocol ships TypeScript source from packages/protocol.
  transpilePackages: ["@ptix/protocol"],
  poweredByHeader: false,
};

export default config;
