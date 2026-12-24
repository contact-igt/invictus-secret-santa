import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import Music from "@/components/Music";
import "./globals.css";

const manrope = Manrope({ variable: "--font-manrope", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Invictus Secret Santa", template: "%s · Invictus Secret Santa" },
  description: "One name, one thoughtful gift. Reveal on Saturday 26 December, 10:30 AM IST.",
  openGraph: {
    title: "Invictus Secret Santa",
    description: "One name, one thoughtful gift. Reveal on Saturday 26 December, 10:30 AM IST.",
    siteName: "Invictus Secret Santa",
    locale: "en_IN",
    type: "website",
  },
  twitter: { card: "summary_large_image" },
  robots: { index: false, follow: false, nocache: true },
};
export const viewport: Viewport = { themeColor: "#00543F" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={manrope.variable}>
      <body>{children}<Music /></body>
    </html>
  );
}
