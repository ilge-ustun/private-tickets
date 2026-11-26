import Link from "next/link";

export default function Home() {
  return (
    <>
      <section className="hero">
        <span className="pill live">Private event tickets on Solana</span>
        <h1>
          Show up.
          <br />
          <span>Stay anonymous.</span>
        </h1>
        <p className="lead">
          Members of a community get one anonymous ticket per event. A zero-knowledge proof, built in your browser, shows
          you belong without saying who you are. The door checks it, and sponsors still get real attendance numbers,
          straight from the chain.
        </p>
        <div className="row">
          <Link href="/join" className="button">
            Join a group
          </Link>
          <Link href="/sponsor" className="button secondary">
            Sponsor view
          </Link>
        </div>
      </section>

      <div className="roles">
        <section className="card role">
          <span className="eyebrow">Member</span>
          <h2>Get a ticket</h2>
          <p className="muted">Create an identity in this browser, redeem an invite, RSVP with one tap. No wallet, no SOL.</p>
          <Link href="/join">Join a group →</Link>
        </section>
        <section className="card role">
          <span className="eyebrow">Issuer</span>
          <h2>Run the group</h2>
          <p className="muted">Create a community group, send invite links, admit members. You see fingerprints, never RSVPs.</p>
          <Link href="/issuer">Manage groups →</Link>
        </section>
        <section className="card role">
          <span className="eyebrow">Host</span>
          <h2>Open the doors</h2>
          <p className="muted">Create an event with a capacity, then turn a phone into the door that scans tickets.</p>
          <Link href="/host">Create an event →</Link>
        </section>
        <section className="card role">
          <span className="eyebrow">Sponsor</span>
          <h2>Count who came</h2>
          <p className="muted">Recount every ticket from the chain yourself, and reward the people who showed up.</p>
          <Link href="/sponsor">Open the sponsor view →</Link>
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
            yields a <em>nullifier</em>, your ticket number: the same every time for this event, so a second RSVP is
            refused, and different for every event, so your events can&apos;t be linked.
          </li>
          <li>
            At the door you show a fresh ticket code; the door scans it and signs it. The program checks both, and a ticket
            gets in once.
          </li>
          <li>
            A relayer submits every proof and pays the fee. It can refuse to send, but it can&apos;t forge or change a
            proof.
          </li>
        </ol>
      </section>
    </>
  );
}
