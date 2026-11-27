import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "BHRAMA — Personal AI",
  description: "A thoughtful personal AI workspace for engineering, research, and everyday work.",
  applicationName: "BHRAMA",
  appleWebApp: { capable: true, title: "BHRAMA", statusBarStyle: "black-translucent" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
