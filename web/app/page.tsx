import Link from "next/link";

export default function Home() {
  return (
    <>
      <h1>Go to events without handing over your name.</h1>
      <p className="lead">
        Members of a community get one anonymous ticket per event. The Solana program checks a zero-knowledge proof that
        you belong to the group, and that you haven&apos;t RSVP&apos;d already, without learning which member you are.
        Sponsors still get real attendance numbers, straight from the chain.
      </p>

      <div className="grid2">
        <section className="card">
          <h2>Member</h2>
          <p className="muted">Create an anonymous identity in this browser and redeem an invite link.</p>
          <Link href="/join">Join a group →</Link>
        </section>
        <section className="card">
          <h2>Issuer</h2>
          <p className="muted">Create a community group, send invite links, admit members.</p>
          <Link href="/issuer">Manage groups →</Link>
        </section>
        <section className="card">
          <h2>Host</h2>
          <p className="muted">Create an event for a group, with a capacity and an RSVP window.</p>
          <Link href="/host">Create an event →</Link>
        </section>
      </div>

      <section className="card">
        <h2>What goes where</h2>
        <ol className="steps">
          <li>
            Your identity&apos;s <strong>secret stays in this browser</strong>. The issuer only ever sees its public
            commitment.
          </li>
          <li>
            To RSVP, your browser builds a proof: &quot;one of this group&apos;s members, for this event&quot;. It also
            yields a <em>nullifier</em> that is the same every time you RSVP to the same event, so a second RSVP is
            refused, and different for every event, so your events can&apos;t be linked.
          </li>
          <li>
            A relayer submits the proof and pays the fee, so you need no wallet and no SOL. It can refuse to send, but
            it can&apos;t forge or change a proof.
          </li>
        </ol>
      </section>
    </>
  );
}
