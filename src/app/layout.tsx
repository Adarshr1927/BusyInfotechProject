import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CivicLedger — Grant Application Review",
  description: "Grant lifecycle, peer review, conflict tracking, and funding analytics.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="bg-stone-50 text-stone-900 antialiased">{children}</body>
    </html>
  );
}
