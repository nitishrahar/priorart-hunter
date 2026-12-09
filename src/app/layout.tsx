import type { Metadata } from "next";

import { DocketRail } from "@/components/DocketRail";
import { TopNav } from "@/components/TopNav";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "PriorArt-Hunter Pro — Cross-Lingual Patent & Wayback NPL Invalidity Engine",
    template: "%s · PriorArt-Hunter Pro",
  },
  description:
    "PATROLL bounty radar, statutory date engine (Pre-AIA / AIA / EPC-UPC), cross-lingual CJK/DE prior-art hunting, Wayback time-machine auditing and Pearl-ready claim charts with zero-tolerance verbatim verification.",
  keywords: [
    "prior art",
    "PATROLL",
    "Pearl claim chart",
    "35 U.S.C. 102",
    "EPC Article 54",
    "UPC revocation",
    "Wayback Machine",
    "invalidity search",
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-canvas text-ink antialiased">
        <DocketRail />
        <div className="pl-0 md:pl-[52px]">
          <TopNav />
          {children}
        </div>
      </body>
    </html>
  );
}
