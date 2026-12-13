import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "DR AZREN FINANCE", template: "%s · DR AZREN FINANCE" },
  description: "Private financial command center with an AI financial advisor.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#080b0a",
  width: "device-width",
  initialScale: 1,
};

/** Applies the saved theme before first paint so there is no flash. */
const themeScript = `try{var t=localStorage.getItem("daf-theme");if(t==="light")document.documentElement.dataset.theme="light"}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <div className="app-backdrop" aria-hidden />
        <div className="relative z-10">{children}</div>
      </body>
    </html>
  );
}
