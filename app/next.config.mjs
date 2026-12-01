/** @type {import('next').NextConfig} */
const pages = process.env.GITHUB_PAGES === "true";
const mobile = process.env.CAPACITOR === "true" && !pages;
const basePath = "/NutriVibeAI";

/** GitHub Pages만 /NutriVibeAI basePath를 쓴다. Capacitor 앱은 웹뷰 루트에서 같은 정적 내보내기를 연다. */
const nextConfig = {
  reactStrictMode: true,
  ...(pages || mobile
    ? {
        output: "export",
        trailingSlash: true,
        ...(pages ? { basePath, assetPrefix: basePath } : {}),
      }
    : {}),
};

export default nextConfig;
