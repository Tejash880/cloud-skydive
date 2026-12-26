import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cloud Skydive — Zero-Local-Workload Browser Terminal",
  description:
    "Split-brain Hyderabad-to-Singapore cloud desktop agent with transparent Canvas HUD, 3-layer hybrid control plane, and 4-tier safety cascade.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#070b14] text-slate-100 antialiased">{children}</body>
    </html>
  );
}
