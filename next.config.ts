import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  env: { NEXT_PUBLIC_BASE_PATH: "" },

  output: "standalone",
  serverExternalPackages: ["pdfkit", "xlsx"],
  outputFileTracingIncludes: {
    "/api/admin/imports/[[...path]]": ["./scripts/parse-import.cjs", "./node_modules/xlsx/**/*", "./references/region-codes-bps-2025.csv"],
    "/api/admin/region-entry": ["./scripts/parse-import.cjs", "./node_modules/xlsx/**/*", "./references/region-codes-bps-2025.csv"],
  },
  trailingSlash: true,

  images: {
    unoptimized: true,
  },
};

export default nextConfig;
