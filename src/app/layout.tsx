import type { Metadata, Viewport } from "next";
import { Toaster } from "@/components/ui/client";
import "./globals.css";

const description =
  "ClaimBot auctions help wanted issues to the contributor most likely to finish, checks in every day, and puts silent holders back on the board.";

export const metadata: Metadata = {
  title: { default: "ClaimBot · Assigned GitHub issues that ship", template: "%s · ClaimBot" },
  description,
  applicationName: "ClaimBot",
  openGraph: { title: "ClaimBot · Assigned GitHub issues that ship", description, type: "website", siteName: "ClaimBot" },
  twitter: { card: "summary_large_image", title: "ClaimBot", description },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0d1117" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
};

// Before first paint: pick the saved theme, else the system's, and mark that JS runs
// (scroll reveals only hide content when JS is there to show it again).
const BOOT = `(function(){var d=document.documentElement;d.classList.add('js');var t;try{t=localStorage.getItem('claimbot-theme')}catch(e){}if(t!=='light'&&t!=='dark'){t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}d.dataset.theme=t})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT }} />
        {/* Geist (SIL OFL), the one typeface; Geist Mono only for code and numbers. Loaded by the
            browser rather than at build time, so a blocked build proxy cannot break the build.
            If the font cannot load, the system UI font takes its place. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- one family, loaded once by the root layout for every page */}
        <link
          href="https://fonts.googleapis.com/css2?family=Geist:wght@400..700&family=Geist+Mono:wght@400..600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
