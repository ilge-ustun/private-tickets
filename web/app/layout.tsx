import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Archivo, Inter, JetBrains_Mono } from "next/font/google";
import { PROGRAM_ID } from "@ptix/protocol";
import { MainNav, TicketGlyph } from "@/components/nav";
import "./globals.css";

// Self-hosted by next/font at build time (no request to Google from the browser; the CSP stays 'self').
const display = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-display", display: "swap" });
const body = Inter({ subsets: ["latin"], variable: "--font-body", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Admit One · Show up. Stay unlisted.",
  description: "One anonymous ticket per member per event: a zero-knowledge proof checked on Solana, a door that can't be fooled, and attendance numbers without names.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0f0e13" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const program = PROGRAM_ID.toBase58();
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <body>
        <header className="top">
          <Link href="/" className="brand" aria-label="Admit One, home">
            <TicketGlyph />
            <span className="brand-name">Admit One</span>
            <span className="brand-chain">on Solana</span>
          </Link>
          <MainNav />
        </header>
        <main>{children}</main>
        <footer>
          <span className="built">Built on Solana</span>
          <span>devnet · program</span>
          <a href={`https://explorer.solana.com/address/${program}?cluster=devnet`} target="_blank" rel="noreferrer">
            {program.slice(0, 4)}…{program.slice(-4)}
          </a>
          <span>· proofs are built in your browser</span>
        </footer>
      </body>
    </html>
  );
}
