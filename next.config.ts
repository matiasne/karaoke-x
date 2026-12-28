import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets phones/TVs on the local network load the dev server (e.g. http://192.168.x.x:3000).
  // Only affects `next dev`; production on Vercel ignores it.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "*.local"],
};

export default nextConfig;
