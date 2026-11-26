import type { NextConfig } from "next";
import { resolve } from "node:path";

if (process.env.NODE_ENV !== "development") {
  throw new Error("La prévisualisation est réservée au développement.");
}

const config: NextConfig = {
  images: { unoptimized: true },
  webpack(config) {
    config.resolve.alias["./ExecutiveOverview$"] = resolve(__dirname, "app/Overview.tsx");
    return config;
  },
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default config;
