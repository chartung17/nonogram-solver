import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

const nextConfig: NextConfig = {
  output: "export",
  basePath: isProd ? "/nonogram-solver" : "",
  assetPrefix: isProd ? "/nonogram-solver/" : "",
};

export default nextConfig;
