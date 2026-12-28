import type { Metadata, Viewport } from "next";
import { Anton, Barlow } from "next/font/google";
import { Backdrop } from "@/components/Backdrop";
import "./globals.css";

const displayFont = Anton({ weight: "400", subsets: ["latin"], variable: "--font-display" });
const bodyFont = Barlow({ weight: ["400", "500", "600", "700"], subsets: ["latin"], variable: "--font-body" });

export const metadata: Metadata = {
  title: "Karaoke X",
  description: "Karaoke with live judges: enough X's and you're out.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#050508",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${displayFont.variable} ${bodyFont.variable}`}>
      <body>
        <Backdrop />
        {children}
      </body>
    </html>
  );
}
