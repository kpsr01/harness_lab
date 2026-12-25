import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ConvexClientProvider } from "@/components/ConvexClientProvider";
import "./globals.css";

const archivo = localFont({ src: "./fonts/archivo.woff2", variable: "--font-text", weight: "100 900", declarations: [{ prop: "font-stretch", value: "62% 125%" }] });
const mono = localFont({ src: "./fonts/jetbrains-mono.woff2", variable: "--font-code", weight: "100 800" });

const title = "Harness Lab: a wind tunnel for coding agents";
const description = "Two copies of the same coding agent do the same job. One has an extra tool. See what it changed, then run your own test.";
export const metadata: Metadata = {
  metadataBase: new URL("https://harness-lab-plum.vercel.app"),
  title, description,
  openGraph: { title, description, images: ["/demo/gallery.png"] },
  twitter: { card: "summary_large_image", title, description, images: ["/demo/gallery.png"] },
};
export const viewport: Viewport = { themeColor: "#dfe5e0" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${archivo.variable} ${mono.variable}`}>
    <body><ConvexClientProvider>{children}</ConvexClientProvider></body>
  </html>;
}
