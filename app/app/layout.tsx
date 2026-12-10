import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./golden-ratio.css";
import "./globals.css";
import SiteChrome from "@/components/SiteChrome";
import { UiProvider } from "@/components/UiProvider";
import { BOOT_SCRIPT } from "@/i18n/theme";

/* Title fonts, self-hosted (no CDN). Both are SIL OFL 1.1, see app/fonts/OFL-*.txt.
   Nunito: Latin subset, ExtraBold. Jua: Hangul used by the Korean UI strings. */
const titleLatin = localFont({
  src: "./fonts/nv-title-latin.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-nv-latin",
});
const titleKo = localFont({
  src: "./fonts/nv-title-ko.woff2",
  weight: "100 900",
  display: "swap",
  preload: false,
  variable: "--font-nv-ko",
});

export const metadata: Metadata = {
  title: "NutriVibe AI",
  description: "생성형 AI 기반 개인 맞춤 식단 기획 및 쇼핑리스트 웹 애플리케이션",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko" className={`${titleLatin.variable} ${titleKo.variable}`} suppressHydrationWarning>
      <body className="nv-page min-h-screen antialiased">
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
        <UiProvider>
          <SiteChrome>{children}</SiteChrome>
        </UiProvider>
      </body>
    </html>
  );
}
