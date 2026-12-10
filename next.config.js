/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Static export: the app is fully client-side, so npm run build writes a static site to out/.
  output: 'export',
  images: { unoptimized: true },
  // Write solve/index.html rather than solve.html, so /solve and /solve/ both resolve on static hosts.
  trailingSlash: true,
};

module.exports = nextConfig;
