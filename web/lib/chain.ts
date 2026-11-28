// Reading and writing the program's accounts on devnet.
import { Connection, Keypair, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { Group } from "@semaphore-protocol/group";
import {
  bigIntToBytes32,
  bytesToBigInt,
  DISC,
  GROUP_ACCOUNT_SIZE,
  associatedTokenAddress,
  MARKER_ACCOUNT_SIZE,
  parseEvent,
  parseGroup,
  parseMarker,
  parsePerk,
  parsePerkClaim,
  PERK_CLAIM_ACCOUNT_SIZE,
  tokenAccountAmount,
  USDC_DEVNET_MINT,
  PROGRAM_ID,
  toHex,
  type EventAccount,
  type GroupAccount,
  type MarkerAccount,
  type PerkAccount,
  type PerkClaimAccount,
  groupInfoPda,
  parseGroupInfo,
} from "@ptix/protocol";
import { Buffer } from "buffer";
import { RPC_URL } from "./config";

let conn: Connection | null = null;
export const connection = () => (conn ??= new Connection(RPC_URL, "confirmed"));

/** The program's own error text from simulation logs (e.g. "Unknown group root"), if any. */
function programError(logs: readonly string[] | null | undefined, err: unknown): string {
  const anchor = logs?.find((l) => l.includes("Error Message:"));
  if (anchor) return anchor.split("Error Message:")[1].trim();
  if (logs?.some((l) => /insufficient lamports/i.test(l)) || err === "AccountNotFound") {
    return "this key doesn't have enough devnet SOL — fund it first";
  }
  return typeof err === "string" ? err : JSON.stringify(err);
}

/** Simulate first (readable errors, no fee on failure), then send and confirm. */
export async function sendTx(ixs: TransactionInstruction[], payer: Keypair, extraSigners: Keypair[] = []): Promise<string> {
  const c = connection();
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  tx.sign(payer, ...extraSigners);
  const sim = await c.simulateTransaction(tx);
  if (sim.value.err) throw new Error(programError(sim.value.logs, sim.value.err));
  const sig = await c.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  await confirmByPolling(sig, lastValidBlockHeight);
  return sig;
}

/**
 * Poll the signature status instead of web3.js's websocket subscription: the public devnet RPC
 * rate-limits websocket handshakes (429), and one HTTP request per second is gentler.
 */
async function confirmByPolling(sig: string, lastValidBlockHeight: number) {
  const c = connection();
  for (let i = 0; ; i++) {
    await new Promise((r) => setTimeout(r, i === 0 ? 500 : 1000));
    const { value } = await c.getSignatureStatuses([sig]);
    const s = value[0];
    if (s?.err) throw new Error(`transaction failed: ${JSON.stringify(s.err)}`);
    if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return;
    if (i % 5 === 4 && (await c.getBlockHeight("confirmed")) > lastValidBlockHeight) {
      throw new Error("the transaction expired before it was confirmed; try again");
    }
  }
}

export async function fetchGroup(pk: PublicKey): Promise<GroupAccount> {
  const acc = await connection().getAccountInfo(pk);
  if (!acc || !acc.owner.equals(PROGRAM_ID)) throw new Error("no group at this address");
  return parseGroup(acc.data);
}

export async function fetchEvent(pk: PublicKey): Promise<EventAccount> {
  const acc = await connection().getAccountInfo(pk);
  if (!acc || !acc.owner.equals(PROGRAM_ID)) throw new Error("no event at this address");
  return parseEvent(acc.data);
}

/** Each group's public name (null if its issuer hasn't named it yet), from its GroupInfo account. */
export async function groupNames(groups: PublicKey[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (!groups.length) return out;
  const infos = await connection().getMultipleAccountsInfo(groups.map((g) => groupInfoPda(g)));
  groups.forEach((g, i) => {
    let name: string | null = null;
    const acc = infos[i];
    if (acc && acc.owner.equals(PROGRAM_ID)) {
      try {
        const info = parseGroupInfo(acc.data);
        if (info.group.equals(g)) name = info.name;
      } catch {
        /* not a GroupInfo account: no name */
      }
    }
    out.set(g.toBase58(), name);
  });
  return out;
}

export async function groupName(group: PublicKey): Promise<string | null> {
  return (await groupNames([group])).get(group.toBase58()) ?? null;
}

/** Groups whose issuer is `issuer` (issuer is at byte 8 of the account). */
export async function groupsByIssuer(issuer: PublicKey): Promise<PublicKey[]> {
  const accs = await connection().getProgramAccounts(PROGRAM_ID, {
    dataSlice: { offset: 0, length: 0 },
    filters: [{ dataSize: GROUP_ACCOUNT_SIZE }, { memcmp: { offset: 8, bytes: issuer.toBase58() } }],
  });
  return accs.map((a) => a.pubkey);
}

/** Events whose host is `host` (Event discriminator, then host at byte 8). */
export async function eventsByHost(host: PublicKey): Promise<{ pubkey: PublicKey; event: EventAccount }[]> {
  const accs = await connection().getProgramAccounts(PROGRAM_ID, {
    filters: [
      { memcmp: { offset: 0, bytes: Buffer.from(DISC.account.Event).toString("base64"), encoding: "base64" } },
      { memcmp: { offset: 8, bytes: host.toBase58() } },
    ],
  });
  return accs.map((a) => ({ pubkey: a.pubkey, event: parseEvent(a.account.data) }));
}

/**
 * Every RSVP and check-in marker of `event`, straight from the chain (Marker discriminator, then
 * the event at byte 8). The program creates one only after verifying a membership proof.
 */
export async function markersByEvent(event: PublicKey): Promise<(MarkerAccount & { address: PublicKey })[]> {
  const accs = await connection().getProgramAccounts(PROGRAM_ID, {
    filters: [
      { dataSize: MARKER_ACCOUNT_SIZE },
      { memcmp: { offset: 0, bytes: Buffer.from(DISC.account.Marker).toString("base64"), encoding: "base64" } },
      { memcmp: { offset: 8, bytes: event.toBase58() } },
    ],
  });
  return accs.map((a) => ({ address: a.pubkey, ...parseMarker(a.account.data) }));
}

const discFilter = (disc: readonly number[]) => ({
  memcmp: { offset: 0, bytes: Buffer.from(disc).toString("base64"), encoding: "base64" as const },
});

/** Perks for `event` (Perk discriminator, then sponsor, then the event at byte 40). */
export async function perksByEvent(event: PublicKey): Promise<(PerkAccount & { address: PublicKey })[]> {
  const accs = await connection().getProgramAccounts(PROGRAM_ID, {
    filters: [discFilter(DISC.account.Perk), { memcmp: { offset: 40, bytes: event.toBase58() } }],
  });
  return accs.map((a) => ({ address: a.pubkey, ...parsePerk(a.account.data) }));
}

/** Every claim of `perk`, straight from the chain (the perk is at byte 8). */
export async function claimsByPerk(perk: PublicKey): Promise<(PerkClaimAccount & { address: PublicKey })[]> {
  const accs = await connection().getProgramAccounts(PROGRAM_ID, {
    filters: [
      { dataSize: PERK_CLAIM_ACCOUNT_SIZE },
      discFilter(DISC.account.PerkClaim),
      { memcmp: { offset: 8, bytes: perk.toBase58() } },
    ],
  });
  return accs.map((a) => ({ address: a.pubkey, ...parsePerkClaim(a.account.data) }));
}

/** Token balance (base units) of `owner`'s associated account for `mint`; 0 if it has none. */
export async function tokenBalance(owner: PublicKey, mint: PublicKey = USDC_DEVNET_MINT): Promise<bigint> {
  const acc = await connection().getAccountInfo(associatedTokenAddress(owner, mint));
  return tokenAccountAmount(acc?.data);
}

/** USDC amount for display: 100000n → "0.10". */
export const usdc = (base: bigint) => {
  const s = (Number(base) / 1e6).toFixed(6).replace(/0+$/, "");
  return s.endsWith(".") ? s + "00" : s.split(".")[1].length === 1 ? s + "0" : s;
};

const UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

/**
 * Who can replace the program's code (null = nobody, it's frozen), and the slot of the last deploy.
 * Program account: u32 tag 2 + programdata address. ProgramData: u32 tag 3 + u64 slot + Option<Pubkey>.
 */
export async function programUpgradeInfo(): Promise<{ authority: PublicKey | null; slot: number } | null> {
  const prog = await connection().getAccountInfo(PROGRAM_ID);
  if (!prog || !prog.owner.equals(UPGRADEABLE_LOADER) || prog.data.readUInt32LE(0) !== 2) return null;
  const programData = new PublicKey(prog.data.subarray(4, 36));
  const pd = await connection().getAccountInfo(programData, { dataSlice: { offset: 0, length: 45 } });
  if (!pd || pd.data.readUInt32LE(0) !== 3) return null;
  const slot = Number(pd.data.readBigUInt64LE(4));
  const authority = pd.data[12] === 1 ? new PublicKey(pd.data.subarray(13, 45)) : null;
  return { authority, slot };
}

/** The Semaphore group rebuilt from the on-chain leaves (removed members are zero leaves). */
export const semaphoreGroup = (leaves: bigint[]) => new Group(leaves);
export const leavesOf = (g: GroupAccount) => g.commitments.map(bytesToBigInt);

/** Root of `leaves` as 32 bytes (all zero for an empty group). */
export function rootOf(leaves: bigint[]): Uint8Array {
  if (leaves.length === 0) return new Uint8Array(32);
  return bigIntToBytes32(semaphoreGroup(leaves).root);
}

/** Does the root the issuer posted match the root of the commitments stored next to it? */
export const rootMatches = (g: GroupAccount) => toHex(rootOf(leavesOf(g))) === toHex(g.currentRoot);
