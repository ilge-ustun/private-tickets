"use client";
// The paper ticket: ADMIT ONE, stamped, with the anonymous ticket number as its serial.
import { toHex } from "@ptix/protocol";
import { explorerTx } from "@/lib/config";
import { barcodeBars } from "@/lib/ticket";
import { short } from "@/components/ui";

export function Ticket({
  ticketId,
  stamp,
  proofSecs,
  rsvpSig,
}: {
  ticketId: Uint8Array | null;
  stamp: string;
  proofSecs?: string | null;
  rsvpSig?: string | null;
}) {
  const hex = ticketId ? toHex(ticketId) : "";
  return (
    <section className="ticket" aria-label="Your ticket">
      <div className="ticket-main">
        <div className="ticket-top">
          <div>
            <div className="ticket-label">Your ticket</div>
            <div className="ticket-title">Admit one</div>
          </div>
          <div className="ticket-stamp">{stamp}</div>
        </div>
        <div className="ticket-fields">
          <div>
            <div className="ticket-label">Holder</div>
            <b>Anonymous</b>
          </div>
          <div>
            <div className="ticket-label">Proof</div>
            <b>{proofSecs ? `${proofSecs} s · on-chain` : "on-chain"}</b>
          </div>
        </div>
      </div>
      <div className="ticket-tear" aria-hidden="true" />
      <div className="ticket-stub">
        {ticketId && (
          <div className="barcode" aria-hidden="true">
            {barcodeBars(ticketId).map((b, i) => (
              <span key={i} style={{ width: b.w, height: b.h }} />
            ))}
          </div>
        )}
        <div className="ticket-serial">
          <span className="mono" title={hex}>
            № {hex ? short(hex, 6) : "…"}
          </span>
          {rsvpSig && rsvpSig !== "already" && (
            <a href={explorerTx(rsvpSig)} target="_blank" rel="noreferrer">
              Your RSVP on Explorer ↗
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
