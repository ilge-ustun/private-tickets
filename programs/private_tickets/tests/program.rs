//! M2 program tests on LiteSVM (the compiled SBF program, real Semaphore proofs from
//! fixtures/program-cases.json). Each negative test from the design doc lives here.
//! Run: anchor build && cargo test -p private_tickets --test program -- --nocapture

use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{clock::Clock, instruction::Instruction, system_instruction, system_program},
        AccountDeserialize, InstructionData, ToAccountMetas,
    },
    litesvm::{
        types::{FailedTransactionMetadata, TransactionMetadata},
        LiteSVM,
    },
    private_tickets::{
        state::{Event, Marker},
        BN254_R_BE, EVENT_SEED, KIND_RSVP, NULLIFIER_SEED, ROOT_EXPIRY_SECS,
    },
    serde_json::Value,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

const CASES: &str = include_str!("../../../fixtures/program-cases.json");
const GROUP_SIZE: usize = 8 + 32 + 32 + 4 + 4 + 16 * 48 + 1024 * 32;
const T0: i64 = 1_800_000_000;
const WEEK: i64 = 7 * 24 * 3600;

type TxResult = Result<TransactionMetadata, FailedTransactionMetadata>;

fn hex<const N: usize>(s: &str) -> [u8; N] {
    assert_eq!(s.len(), 2 * N);
    let mut out = [0u8; N];
    for (i, b) in out.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap();
    }
    out
}

struct Proof {
    bytes: [u8; 256],
    root: [u8; 32],
    nullifier: [u8; 32],
}

struct Env {
    svm: LiteSVM,
    cases: Value,
    issuer: Keypair,
    host: Keypair,
    relayer: Keypair,
    group: Keypair,
}

impl Env {
    /// Group with alice, bob, carol (root1); events A and B open from T0-60 for a week.
    fn new(capacity: u32) -> Self {
        let mut svm = LiteSVM::new();
        let so = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/private_tickets.so"));
        svm.add_program(private_tickets::id(), so).unwrap();
        let (issuer, host, relayer, group) = (Keypair::new(), Keypair::new(), Keypair::new(), Keypair::new());
        for k in [&issuer, &host, &relayer] {
            svm.airdrop(&k.pubkey(), 10_000_000_000).unwrap();
        }
        let mut env = Env { svm, cases: serde_json::from_str(CASES).unwrap(), issuer, host, relayer, group };
        env.set_time(T0);

        let rent = env.svm.minimum_balance_for_rent_exemption(GROUP_SIZE);
        let create = system_instruction::create_account(
            &env.issuer.pubkey(),
            &env.group.pubkey(),
            rent,
            GROUP_SIZE as u64,
            &private_tickets::id(),
        );
        let init = env.ix_create_group();
        let (issuer, group) = (env.issuer.insecure_clone(), env.group.insecure_clone());
        env.send(&[create, init], &issuer, &[&issuer, &group]).expect("create group");

        let commitments: Vec<[u8; 32]> = env.cases["commitments"]
            .as_array()
            .unwrap()
            .iter()
            .map(|c| hex::<32>(c.as_str().unwrap()))
            .collect();
        let root1 = hex::<32>(env.cases["root1"].as_str().unwrap());
        let ix = env.ix_add_members(&env.issuer.pubkey(), commitments, root1);
        env.send(&[ix], &issuer, &[&issuer]).expect("add members");

        let host = env.host.insecure_clone();
        for ev in ["A", "B"] {
            let ix = env.ix_create_event(ev, capacity, T0 - 60, T0 + WEEK);
            env.send(&[ix], &host, &[&host]).expect("create event");
        }
        env
    }

    fn set_time(&mut self, unix: i64) {
        let mut clock: Clock = self.svm.get_sysvar();
        clock.unix_timestamp = unix;
        self.svm.set_sysvar(&clock);
    }

    fn send(&mut self, ixs: &[Instruction], payer: &Keypair, signers: &[&Keypair]) -> TxResult {
        self.svm.expire_blockhash(); // a fresh blockhash, so a resent tx isn't a duplicate signature
        let msg = Message::new_with_blockhash(ixs, Some(&payer.pubkey()), &self.svm.latest_blockhash());
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
        self.svm.send_transaction(tx)
    }

    fn event_pda(&self, ev: &str) -> Pubkey {
        let id = hex::<16>(self.cases["events"][ev]["id"].as_str().unwrap());
        let pda = Pubkey::find_program_address(&[EVENT_SEED, &id], &private_tickets::id()).0;
        assert_eq!(pda.to_string(), self.cases["events"][ev]["pda"].as_str().unwrap(), "PDA mismatch JS/Rust");
        pda
    }

    fn proof(&self, name: &str) -> Proof {
        let p = &self.cases["proofs"][name];
        Proof {
            bytes: hex::<256>(p["bytes"].as_str().unwrap()),
            root: hex::<32>(p["root"].as_str().unwrap()),
            nullifier: hex::<32>(p["nullifier"].as_str().unwrap()),
        }
    }

    fn ix_create_group(&self) -> Instruction {
        Instruction::new_with_bytes(
            private_tickets::id(),
            &private_tickets::instruction::CreateGroup {}.data(),
            private_tickets::accounts::CreateGroup { issuer: self.issuer.pubkey(), group: self.group.pubkey() }
                .to_account_metas(None),
        )
    }

    fn ix_add_members(&self, signer: &Pubkey, commitments: Vec<[u8; 32]>, new_root: [u8; 32]) -> Instruction {
        Instruction::new_with_bytes(
            private_tickets::id(),
            &private_tickets::instruction::AddMembers { commitments, new_root }.data(),
            private_tickets::accounts::UpdateMembers { issuer: *signer, group: self.group.pubkey() }
                .to_account_metas(None),
        )
    }

    fn ix_remove_member(&self, signer: &Pubkey, index: u32, new_root: [u8; 32]) -> Instruction {
        Instruction::new_with_bytes(
            private_tickets::id(),
            &private_tickets::instruction::RemoveMember { index, new_root }.data(),
            private_tickets::accounts::UpdateMembers { issuer: *signer, group: self.group.pubkey() }
                .to_account_metas(None),
        )
    }

    fn ix_create_event(&self, ev: &str, capacity: u32, open: i64, close: i64) -> Instruction {
        let event_id = hex::<16>(self.cases["events"][ev]["id"].as_str().unwrap());
        Instruction::new_with_bytes(
            private_tickets::id(),
            &private_tickets::instruction::CreateEvent {
                event_id,
                title: format!("Test event {ev}"),
                luma_id: String::new(),
                capacity,
                rsvp_open: open,
                rsvp_close: close,
                window_secs: 30,
            }
            .data(),
            private_tickets::accounts::CreateEvent {
                host: self.host.pubkey(),
                group: self.group.pubkey(),
                event: self.event_pda(ev),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    fn ix_set_door_key(&self, signer: &Pubkey, ev: &str, door_key: Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            private_tickets::id(),
            &private_tickets::instruction::SetDoorKey { door_key }.data(),
            private_tickets::accounts::SetDoorKey { host: *signer, event: self.event_pda(ev) }.to_account_metas(None),
        )
    }

    fn marker_pda(&self, ev: &str, nullifier: &[u8; 32]) -> Pubkey {
        Pubkey::find_program_address(
            &[NULLIFIER_SEED, self.event_pda(ev).as_ref(), &[KIND_RSVP], nullifier],
            &private_tickets::id(),
        )
        .0
    }

    fn ix_rsvp(&self, ev: &str, p: &Proof) -> Instruction {
        Instruction::new_with_bytes(
            private_tickets::id(),
            &private_tickets::instruction::Rsvp { proof: p.bytes, root: p.root, nullifier: p.nullifier }.data(),
            private_tickets::accounts::Rsvp {
                payer: self.relayer.pubkey(),
                group: self.group.pubkey(),
                event: self.event_pda(ev),
                marker: self.marker_pda(ev, &p.nullifier),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    fn rsvp(&mut self, ev: &str, p: &Proof) -> TxResult {
        let ix = self.ix_rsvp(ev, p);
        let relayer = self.relayer.insecure_clone();
        self.send(&[ix], &relayer, &[&relayer])
    }

    fn event(&self, ev: &str) -> Event {
        let acc = self.svm.get_account(&self.event_pda(ev)).unwrap();
        Event::try_deserialize(&mut acc.data.as_slice()).unwrap()
    }
}

fn expect_err(res: TxResult, needle: &str) {
    match res {
        Ok(_) => panic!("expected failure containing {needle:?}, but the transaction succeeded"),
        Err(f) => {
            let logs = f.meta.logs.join("\n");
            assert!(logs.contains(needle), "expected {needle:?} in logs, got {:?}\n{logs}", f.err);
        }
    }
}

#[test]
fn rsvp_valid_records_marker() {
    let mut env = Env::new(10);
    let p = env.proof("alice_A");
    let meta = env.rsvp("A", &p).expect("valid RSVP");
    println!("rsvp used {} compute units", meta.compute_units_consumed);
    assert_eq!(env.event("A").rsvp_count, 1);
    let acc = env.svm.get_account(&env.marker_pda("A", &p.nullifier)).unwrap();
    let marker = Marker::try_deserialize(&mut acc.data.as_slice()).unwrap();
    assert_eq!(marker.event, env.event_pda("A"));
    assert_eq!(marker.kind, KIND_RSVP);
    assert_eq!(marker.nullifier, p.nullifier);
    assert_eq!(marker.created_at, T0);
}

#[test]
fn rsvp_replay_fails() {
    let mut env = Env::new(10);
    let p = env.proof("alice_A");
    env.rsvp("A", &p).expect("first RSVP");
    expect_err(env.rsvp("A", &p), "already in use");
    assert_eq!(env.event("A").rsvp_count, 1);
}

#[test]
fn rsvp_unknown_root_fails() {
    let mut env = Env::new(10);
    let mut p = env.proof("alice_A");
    p.root[31] ^= 1;
    expect_err(env.rsvp("A", &p), "UnknownRoot");
}

#[test]
fn rsvp_proof_for_other_event_fails() {
    let mut env = Env::new(10);
    let p = env.proof("alice_B");
    expect_err(env.rsvp("A", &p), "InvalidProof");
}

#[test]
fn rsvp_wrong_message_fails() {
    let mut env = Env::new(10);
    let p = env.proof("alice_A_wrong_message");
    expect_err(env.rsvp("A", &p), "InvalidProof");
}

#[test]
fn rsvp_flipped_bit_fails() {
    let mut env = Env::new(10);
    let mut p = env.proof("alice_A");
    p.bytes[100] ^= 1;
    expect_err(env.rsvp("A", &p), "InvalidProof");
}

#[test]
fn rsvp_event_full() {
    let mut env = Env::new(2);
    env.rsvp("A", &env.proof("alice_A")).expect("alice");
    env.rsvp("A", &env.proof("bob_A")).expect("bob");
    expect_err(env.rsvp("A", &env.proof("carol_A")), "EventFull");
}

#[test]
fn rsvp_outside_registration_window_fails() {
    let mut env = Env::new(10);
    env.set_time(T0 + WEEK + 1);
    expect_err(env.rsvp("A", &env.proof("alice_A")), "RegistrationClosed");
    env.set_time(T0 - 3600);
    expect_err(env.rsvp("A", &env.proof("alice_A")), "RegistrationClosed");
}

#[test]
fn current_root_never_expires() {
    let mut env = Env::new(10);
    env.set_time(T0 + 5 * 24 * 3600);
    env.rsvp("A", &env.proof("alice_A")).expect("current root is valid days later");
}

#[test]
fn removed_member_keeps_access_only_until_old_root_expires() {
    let root2 = hex::<32>(serde_json::from_str::<Value>(CASES).unwrap()["root2_bob_removed"].as_str().unwrap());

    // Within the grace period: bob's proof against the old root still works.
    let mut env = Env::new(10);
    let issuer = env.issuer.insecure_clone();
    let ix = env.ix_remove_member(&issuer.pubkey(), 1, root2);
    env.send(&[ix], &issuer, &[&issuer]).expect("remove bob");
    env.set_time(T0 + 60);
    env.rsvp("A", &env.proof("bob_A")).expect("old root within grace period");

    // After expiry: rejected.
    let mut env = Env::new(10);
    let ix = env.ix_remove_member(&env.issuer.pubkey(), 1, root2);
    let issuer = env.issuer.insecure_clone();
    env.send(&[ix], &issuer, &[&issuer]).expect("remove bob");
    env.set_time(T0 + ROOT_EXPIRY_SECS + 1);
    expect_err(env.rsvp("A", &env.proof("bob_A")), "RootExpired");
}

#[test]
fn only_issuer_can_change_members() {
    let mut env = Env::new(10);
    let host = env.host.insecure_clone();
    let root2 = hex::<32>(env.cases["root2_bob_removed"].as_str().unwrap());
    let ix = env.ix_remove_member(&host.pubkey(), 1, root2);
    expect_err(env.send(&[ix], &host, &[&host]), "Unauthorized");
    let ix = env.ix_add_members(&host.pubkey(), vec![[1u8; 32]], root2);
    expect_err(env.send(&[ix], &host, &[&host]), "Unauthorized");
}

#[test]
fn add_members_rejects_non_field_elements() {
    let mut env = Env::new(10);
    let issuer = env.issuer.insecure_clone();
    let root2 = hex::<32>(env.cases["root2_bob_removed"].as_str().unwrap());
    let ix = env.ix_add_members(&issuer.pubkey(), vec![BN254_R_BE], root2);
    expect_err(env.send(&[ix], &issuer, &[&issuer]), "InvalidFieldElement");
    let ix = env.ix_add_members(&issuer.pubkey(), vec![[0u8; 32]], root2);
    expect_err(env.send(&[ix], &issuer, &[&issuer]), "InvalidFieldElement");
}

#[test]
fn only_host_can_set_door_key() {
    let mut env = Env::new(10);
    let issuer = env.issuer.insecure_clone();
    let door = Keypair::new().pubkey();
    let ix = env.ix_set_door_key(&issuer.pubkey(), "A", door);
    expect_err(env.send(&[ix], &issuer, &[&issuer]), "Unauthorized");
    let host = env.host.insecure_clone();
    let ix = env.ix_set_door_key(&host.pubkey(), "A", door);
    env.send(&[ix], &host, &[&host]).expect("host sets door key");
    assert_eq!(env.event("A").door_key, door);
}

#[test]
fn group_cannot_be_initialized_twice() {
    let mut env = Env::new(10);
    let ix = env.ix_create_group();
    let issuer = env.issuer.insecure_clone();
    assert!(env.send(&[ix], &issuer, &[&issuer]).is_err());
}
