import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "CEBU MEGASTRESS POST-TENSIONING, INC.",
    template: "%s | CEBU MEGASTRESS POST-TENSIONING, INC.",
  },
  description: "Payroll, attendance, and site records for the construction crew.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Megastress", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#11212d",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en-PH"
      className={`${inter.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
