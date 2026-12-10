import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Inter } from "next/font/google";
import "./globals.css";

const display = Barlow_Condensed({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const body = Inter({
  variable: "--font-body",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Tournament Tracker · 2026–27",
  description: "Live volleyball tournament tracker — pool standings, bracket play, scores & schedules",
  openGraph: {
    title: "Tournament Tracker · 2026–27",
    description: "Live volleyball tournament tracker — pool standings, bracket play, scores & schedules",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#f6f8fb",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} antialiased`}>
      <body className="overflow-x-clip bg-ink text-fg selection:bg-accent/15">
        {children}
      </body>
    </html>
  );
}
