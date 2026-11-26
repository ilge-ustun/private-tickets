import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { PROGRAM_ID } from "@ptix/protocol";
import "./globals.css";

export const metadata: Metadata = {
  title: "Private Tickets",
  description: "Anonymous event tickets for community members, verified on Solana.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const program = PROGRAM_ID.toBase58();
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" className="brand">
            🎟 Private Tickets
          </Link>
          <nav>
            <Link href="/join">Join</Link>
            <Link href="/issuer">Issuer</Link>
            <Link href="/host">Host</Link>
            <Link href="/sponsor">Sponsor</Link>
          </nav>
        </header>
        <main>{children}</main>
        <footer>
          Solana devnet · program{" "}
          <a href={`https://explorer.solana.com/address/${program}?cluster=devnet`} target="_blank" rel="noreferrer">
            {program.slice(0, 4)}…{program.slice(-4)}
          </a>{" "}
          · proofs are built in your browser
        </footer>
      </body>
    </html>
  );
}
