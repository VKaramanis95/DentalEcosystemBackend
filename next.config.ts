import type { NextConfig } from "next";

// API-only project: no UI pages, no images, no browser bundles.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  // The Prisma client and pg driver must run as normal Node packages, not be bundled.
  serverExternalPackages: ["@prisma/client", "@prisma/adapter-pg", "pg"],
};

export default nextConfig;
