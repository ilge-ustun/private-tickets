"use client";
// Entry point for sponsors: paste an event link (or address) to open its sponsor view.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PublicKey } from "@solana/web3.js";
import { Card } from "@/components/ui";

/** Accepts an event address, or any of our links that contain one (/e/…, /sponsor/…, /door/…). */
function eventFrom(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/(?:e|sponsor|door)\/([1-9A-HJ-NP-Za-km-z]{32,44})/);
  const candidate = m ? m[1] : s;
  try {
    return new PublicKey(candidate).toBase58();
  } catch {
    return null;
  }
}

export default function SponsorIndex() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const open = (e: React.FormEvent) => {
    e.preventDefault();
    const id = eventFrom(value);
    if (!id) return setError("That isn't an event link or address.");
    router.push(`/sponsor/${id}`);
  };
  return (
    <>
      <h1>Sponsor view</h1>
      <p className="lead">
        See how many members RSVP&apos;d to an event and how many showed up, and check those numbers yourself on
        Solana. No account needed.
      </p>
      <Card title="Open an event">
        <form onSubmit={open} className="row">
          <input
            aria-label="Event link or address"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError("");
            }}
            placeholder="Paste the event link or address"
            style={{ flex: 1, minWidth: 220 }}
          />
          <button type="submit" disabled={!value.trim()}>
            Open
          </button>
        </form>
        {error && <p className="status error">{error}</p>}
      </Card>
    </>
  );
}
