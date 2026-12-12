import type { Metadata, Viewport } from "next";
import { PlayerAuthProvider } from "@/components/player-auth";
import { PwaServiceWorker } from "@/components/pwa-service-worker";
import { siteUrl } from "@/lib/games";
import "./globals.css";
import "./partners.css";
import "./affiliates.css";
import "./admin-control-panel.css";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "PlayThox — Free online games for your next break",
    template: "%s | PlayThox",
  },
  description:
    "Find your next favourite free browser game. Play quick arcade, puzzle, racing and casual games on PlayThox — no downloads, just press play.",
  applicationName: "PlayThox",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "PlayThox", statusBarStyle: "default" },
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: "PlayThox",
    title: "Good games. Great breaks. — PlayThox",
    description:
      "A little arcade for the in-between. Find and play free browser games on any screen.",
    url: "/",
    images: [{ url: "/og-cover.svg", width: 1200, height: 630, alt: "PlayThox — Good games. Great breaks." }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Good games. Great breaks. — PlayThox",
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
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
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
      <body>
        <PwaServiceWorker />
        <PlayerAuthProvider>{children}</PlayerAuthProvider>
      </body>
    </html>
  );
}
