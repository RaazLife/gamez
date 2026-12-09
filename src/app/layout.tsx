import type { Metadata, Viewport } from "next";
import { PlayerAuthProvider } from "@/components/player-auth";
import { siteUrl } from "@/lib/games";
import "./globals.css";
import "./partners.css";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Gamez — Free online games for your next break",
    template: "%s | Gamez",
  },
  description:
    "Find your next favourite free browser game. Play quick arcade, puzzle, racing and casual games on Gamez — no downloads, just press play.",
  applicationName: "Gamez",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: "Gamez",
    title: "Good games. Great breaks. — Gamez",
    description:
      "A little arcade for the in-between. Find and play free browser games on any screen.",
    url: "/",
    images: [{ url: "/og-cover.svg", width: 1200, height: 630, alt: "Gamez — Good games. Great breaks." }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Good games. Great breaks. — Gamez",
    description: "A little arcade for the in-between. Play free browser games on any screen.",
    images: ["/og-cover.svg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  icons: { icon: "/favicon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f4f4ee",
  colorScheme: "light",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body><PlayerAuthProvider>{children}</PlayerAuthProvider></body>
    </html>
  );
}
