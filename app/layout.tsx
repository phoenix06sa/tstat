import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tournament Tracker · 2026–27",
  description: "Live volleyball tournament tracker — pool standings, bracket play, scores & schedules",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "T-Stat",
  },
  openGraph: {
    title: "Tournament Tracker · 2026–27",
    description: "Live volleyball tournament tracker — pool standings, bracket play, scores & schedules",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#080e1c",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="bg-[#060b16]">
      <body className="antialiased overflow-x-hidden bg-[#060b16] text-slate-100 selection:bg-sky-500/30">
        {children}
      </body>
    </html>
  );
}
