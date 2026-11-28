//! Program tests on LiteSVM (the compiled SBF program, real Semaphore proofs from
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
        state::{Event, GroupInfo, Marker},
        BN254_R_BE, DOOR_CLOCK_SKEW_SECS, EVENT_SEED, GROUP_INFO_SEED, KIND_CHECKIN, KIND_RSVP, NULLIFIER_SEED, ROOT_EXPIRY_SECS,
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
        self.marker_pda_kind(ev, KIND_RSVP, nullifier)
    }

    fn marker_pda_kind(&self, ev: &str, kind: u8, nullifier: &[u8; 32]) -> Pubkey {
        Pubkey::find_program_address(
            &[NULLIFIER_SEED, self.event_pda(ev).as_ref(), &[kind], nullifier],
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

    // ---------- check-in ----------

    fn door<const N: usize>(&self, field: &str) -> [u8; N] {
        hex::<N>(self.cases["door"][field].as_str().unwrap())
    }

    fn door_t0(&self) -> i64 {
        self.cases["door"]["t0"].as_i64().unwrap()
    }

    /// The host registers the fixtures' door key for event `ev`.
    fn set_door(&mut self, ev: &str) {
        let host = self.host.insecure_clone();
        let ix = self.ix_set_door_key(&host.pubkey(), ev, Pubkey::new_from_array(self.door::<32>("pubkey")));
        self.send(&[ix], &host, &[&host]).expect("set door key");
    }

    /// "ptix:door:v2" ‖ event ‖ nullifier ‖ unix time (i64 LE): what the door signs when it scans.
    fn door_msg(&self, ev: &str, nullifier: &[u8; 32], ts: i64) -> Vec<u8> {
        let mut m = b"ptix:door:v2".to_vec();
        m.extend_from_slice(self.event_pda(ev).as_ref());
        m.extend_from_slice(nullifier);
        m.extend_from_slice(&ts.to_le_bytes());
        m
    }

    fn ix_check_in(&self, ev: &str, p: &Proof, guest_time: i64, instructions: Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            private_tickets::id(),
            &private_tickets::instruction::CheckIn { proof: p.bytes, root: p.root, nullifier: p.nullifier, guest_time }.data(),
            private_tickets::accounts::CheckIn {
                payer: self.relayer.pubkey(),
                group: self.group.pubkey(),
                event: self.event_pda(ev),
                rsvp_marker: self.marker_pda_kind(ev, KIND_RSVP, &p.nullifier),
                checkin_marker: self.marker_pda_kind(ev, KIND_CHECKIN, &p.nullifier),
                instructions,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    fn send_as_relayer(&mut self, ixs: &[Instruction]) -> TxResult {
        let relayer = self.relayer.insecure_clone();
        self.send(ixs, &relayer, &[&relayer])
    }

    /// The normal check-in transaction: [Ed25519 check of the door's scan, check_in].
    #[allow(clippy::too_many_arguments)]
    fn check_in(&mut self, ev: &str, p: &Proof, guest_time: i64, door_pubkey: [u8; 32], sig: [u8; 64], msg: &[u8]) -> TxResult {
        let ixs = [ed25519_ix(&door_pubkey, &sig, msg), self.ix_check_in(ev, p, guest_time, solana_instructions_sysvar::ID)];
        self.send_as_relayer(&ixs)
    }

    /// `who` (who RSVP'd to A) shows a ticket code made at T0; the door scans it at `scan_at`
    /// with the fixtures' signature `scan`.
    fn scan_in(&mut self, who: &str, proof: &str, guest_time: i64, scan: &str, scan_at: i64) -> TxResult {
        let nullifier = self.proof(&format!("{who}_A")).nullifier;
        let msg = self.door_msg("A", &nullifier, scan_at);
        let (pk, sig) = (self.door::<32>("pubkey"), self.door::<64>(scan));
        self.check_in("A", &self.proof(proof), guest_time, pk, sig, &msg)
    }

    /// Alice's ticket code from T0, scanned by the door at T0.
    fn alice_checks_in(&mut self) -> TxResult {
        let t0 = self.door_t0();
        self.scan_in("alice", "alice_A_checkin", t0, "scan_alice_A_t0", t0)
    }

    fn group_info_pda(&self) -> Pubkey {
        Pubkey::find_program_address(&[GROUP_INFO_SEED, self.group.pubkey().as_ref()], &private_tickets::id()).0
    }

    fn ix_set_group_name(&self, signer: &Pubkey, name: &str) -> Instruction {
        Instruction::new_with_bytes(
            private_tickets::id(),
            &private_tickets::instruction::SetGroupName { name: name.to_string() }.data(),
            private_tickets::accounts::SetGroupName {
                issuer: *signer,
                group: self.group.pubkey(),
                group_info: self.group_info_pda(),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    fn set_group_name(&mut self, who: &Keypair, name: &str) -> TxResult {
        let ix = self.ix_set_group_name(&who.pubkey(), name);
        self.send(&[ix], who, &[who])
    }

    fn group_name(&self) -> String {
        let acc = self.svm.get_account(&self.group_info_pda()).unwrap();
        let info = GroupInfo::try_deserialize(&mut acc.data.as_slice()).unwrap();
        assert_eq!(info.group, self.group.pubkey());
        info.name
    }

    fn event(&self, ev: &str) -> Event {
        let acc = self.svm.get_account(&self.event_pda(ev)).unwrap();
        Event::try_deserialize(&mut acc.data.as_slice()).unwrap()
    }
}

/// Ed25519 verification instruction in the canonical layout (as solana-ed25519-program and
/// web3.js build it): header, public key at 16, signature at 48, message at 112.
fn ed25519_ix(pubkey: &[u8; 32], sig: &[u8; 64], msg: &[u8]) -> Instruction {
    let mut data = ed25519_header(16, 48, 112, msg.len() as u16);
    data.extend_from_slice(pubkey);
    data.extend_from_slice(sig);
    data.extend_from_slice(msg);
    Instruction::new_with_bytes(solana_sdk_ids::ed25519_program::ID, &data, vec![])
}

fn ed25519_header(pubkey_at: u16, sig_at: u16, msg_at: u16, msg_len: u16) -> Vec<u8> {
    let mut h = vec![1u8, 0];
    for v in [sig_at, u16::MAX, pubkey_at, u16::MAX, msg_at, msg_len, u16::MAX] {
        h.extend_from_slice(&v.to_le_bytes());
    }
    h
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

// ---------- group names ----------

#[test]
fn issuer_names_the_group_and_can_rename_it() {
    let mut env = Env::new(10);
    let issuer = env.issuer.insecure_clone();
    env.set_group_name(&issuer, "Solana builders").expect("name the group");
    assert_eq!(env.group_name(), "Solana builders");
    env.set_group_name(&issuer, "Solana builders · Lisbon 🇵🇹").expect("rename the group");
    assert_eq!(env.group_name(), "Solana builders · Lisbon 🇵🇹");
}

#[test]
fn only_the_issuer_can_name_the_group() {
    let mut env = Env::new(10);
    let host = env.host.insecure_clone();
    expect_err(env.set_group_name(&host, "Not my group"), "Unauthorized");
    let issuer = env.issuer.insecure_clone();
    env.set_group_name(&issuer, "Real name").expect("issuer names it");
    expect_err(env.set_group_name(&host, "Hijacked"), "Unauthorized");
    assert_eq!(env.group_name(), "Real name");
}

#[test]
fn group_names_must_be_short_and_clean() {
    let mut env = Env::new(10);
    let issuer = env.issuer.insecure_clone();
    for bad in ["", "   ", " leading space", "trailing space ", "two\nlines"] {
        expect_err(env.set_group_name(&issuer, bad), "InvalidGroupName");
    }
    expect_err(env.set_group_name(&issuer, &"x".repeat(49)), "TextTooLong");
    env.set_group_name(&issuer, &"x".repeat(48)).expect("48 bytes is the limit");
}

// ---------- check-in: the door scans the guest's ticket code ----------

#[test]
fn check_in_valid_records_marker() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    env.set_door("A");
    let t0 = env.door_t0();
    env.set_time(t0 + 5);
    let p = env.proof("alice_A_checkin");

    let ixs = [
        ed25519_ix(&env.door::<32>("pubkey"), &env.door::<64>("scan_alice_A_t0"), &env.door_msg("A", &p.nullifier, t0)),
        env.ix_check_in("A", &p, t0, solana_instructions_sysvar::ID),
    ];
    let msg = Message::new(&ixs, Some(&env.relayer.pubkey()));
    println!("check-in transaction: {} bytes (limit 1232)", 1 + 64 + msg.serialize().len());
    let meta = env.send_as_relayer(&ixs).expect("valid check-in");
    println!("check-in used {} compute units", meta.compute_units_consumed);

    let ev = env.event("A");
    assert_eq!((ev.rsvp_count, ev.checkin_count), (1, 1));
    let acc = env.svm.get_account(&env.marker_pda_kind("A", KIND_CHECKIN, &p.nullifier)).unwrap();
    let marker = Marker::try_deserialize(&mut acc.data.as_slice()).unwrap();
    assert_eq!((marker.event, marker.kind, marker.nullifier), (env.event_pda("A"), KIND_CHECKIN, p.nullifier));
    // Same nullifier as the RSVP: that's how the program finds the ticket.
    assert_eq!(p.nullifier, env.proof("alice_A").nullifier);
}

#[test]
fn check_in_without_rsvp_fails() {
    let mut env = Env::new(10);
    env.set_door("A");
    let t0 = env.door_t0();
    // Carol is a member with a valid ticket code and a genuine door scan, but never RSVP'd.
    expect_err(env.scan_in("carol", "carol_A_checkin", t0, "scan_carol_A_t0", t0), "AccountNotInitialized");
}

#[test]
fn second_check_in_fails_even_with_a_fresh_code_and_scan() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    env.set_door("A");
    env.alice_checks_in().expect("first entry");
    let t15 = env.door_t0() + 15;
    env.set_time(t15);
    expect_err(env.scan_in("alice", "alice_A_checkin_t15", t15, "scan_alice_A_t15", t15), "already in use");
    assert_eq!(env.event("A").checkin_count, 1);
}

#[test]
fn door_scan_signed_by_another_key_fails() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    env.set_door("A");
    let t0 = env.door_t0();
    let p = env.proof("alice_A_checkin");
    let msg = env.door_msg("A", &p.nullifier, t0);
    let (pk, sig) = (env.door::<32>("other_pubkey"), env.door::<64>("other_scan_alice_A_t0"));
    expect_err(env.check_in("A", &p, t0, pk, sig, &msg), "WrongDoorKey");
}

#[test]
fn door_scan_for_another_event_fails() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    env.set_door("A");
    let t0 = env.door_t0();
    let p = env.proof("alice_A_checkin");
    let msg = env.door_msg("B", &p.nullifier, t0);
    let (pk, sig) = (env.door::<32>("pubkey"), env.door::<64>("scan_alice_B_t0"));
    expect_err(env.check_in("A", &p, t0, pk, sig, &msg), "WrongDoorEvent");
}

#[test]
fn door_scan_of_another_ticket_fails() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    env.set_door("A");
    let t0 = env.door_t0();
    // The door scanned carol's ticket; the transaction carries alice's proof.
    let carol = env.proof("carol_A").nullifier;
    let msg = env.door_msg("A", &carol, t0);
    let (pk, sig) = (env.door::<32>("pubkey"), env.door::<64>("scan_carol_A_t0"));
    expect_err(env.check_in("A", &env.proof("alice_A_checkin"), t0, pk, sig, &msg), "WrongDoorTicket");
}

#[test]
fn door_scan_outside_the_clock_skew_fails() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    env.set_door("A");
    let t0 = env.door_t0();
    env.set_time(t0 + DOOR_CLOCK_SKEW_SECS + 1);
    expect_err(env.alice_checks_in(), "DoorCodeExpired");
    env.set_time(t0 - DOOR_CLOCK_SKEW_SECS - 1);
    expect_err(env.alice_checks_in(), "DoorCodeExpired");
    env.set_time(t0 + DOOR_CLOCK_SKEW_SECS);
    env.alice_checks_in().expect("last second of the skew");
}

#[test]
fn old_ticket_code_fails_at_the_edge_of_its_window() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    env.set_door("A");
    let t0 = env.door_t0();
    let window = 30; // the test events' window_secs
    // A screenshot from long ago, scanned now.
    expect_err(env.scan_in("alice", "alice_A_checkin_old", t0 - 200, "scan_alice_A_t0", t0), "GuestCodeExpired");
    // The code made at T0 is good for window + skew seconds, not one more.
    assert_eq!(window + DOOR_CLOCK_SKEW_SECS, 90);
    env.set_time(t0 + 91);
    expect_err(env.scan_in("alice", "alice_A_checkin", t0, "scan_alice_A_t91", t0 + 91), "GuestCodeExpired");
    env.set_time(t0 + 90);
    env.scan_in("alice", "alice_A_checkin", t0, "scan_alice_A_t90", t0 + 90).expect("last second of the window");
}

#[test]
fn ticket_code_must_carry_the_time_its_proof_was_made_for() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    env.set_door("A");
    let t0 = env.door_t0();
    // The proof was made for T0 + 15; the code claims T0 (to look fresher, say).
    expect_err(env.scan_in("alice", "alice_A_checkin_t15", t0, "scan_alice_A_t0", t0), "InvalidProof");
}

#[test]
fn check_in_without_the_ed25519_instruction_right_before_fails() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    env.set_door("A");
    let t0 = env.door_t0();
    let p = env.proof("alice_A_checkin");
    let check_in = env.ix_check_in("A", &p, t0, solana_instructions_sysvar::ID);
    expect_err(env.send_as_relayer(&[check_in.clone()]), "MissingDoorSignature");

    // Present, but not immediately before check_in.
    let ed = ed25519_ix(&env.door::<32>("pubkey"), &env.door::<64>("scan_alice_A_t0"), &env.door_msg("A", &p.nullifier, t0));
    let relayer = env.relayer.pubkey();
    let filler = system_instruction::transfer(&relayer, &relayer, 0);
    expect_err(env.send_as_relayer(&[ed, filler, check_in]), "MissingDoorSignature");
}

#[test]
fn ed25519_offsets_pointing_at_other_data_fail() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    env.set_door("A");
    let t0 = env.door_t0();
    let p = env.proof("alice_A_checkin");
    // The attack: the bytes at the usual places look like a door scan (door key, a made-up
    // "signature", the door message), but the offsets send the runtime to verify the attacker's
    // own key and signature appended after them.
    let attacker = Keypair::new();
    let attacker_msg = b"signed by the attacker";
    let attacker_sig = attacker.sign_message(attacker_msg);
    let door_msg = env.door_msg("A", &p.nullifier, t0);
    let base = (16 + 32 + 64 + door_msg.len()) as u16;
    let mut data = ed25519_header(base, base + 32, base + 96, attacker_msg.len() as u16);
    data.extend_from_slice(&env.door::<32>("pubkey"));
    data.extend_from_slice(&env.door::<64>("fake_sig"));
    data.extend_from_slice(&door_msg);
    data.extend_from_slice(attacker.pubkey().as_ref());
    data.extend_from_slice(attacker_sig.as_ref());
    data.extend_from_slice(attacker_msg);
    let ed = Instruction::new_with_bytes(solana_sdk_ids::ed25519_program::ID, &data, vec![]);
    let check_in = env.ix_check_in("A", &p, t0, solana_instructions_sysvar::ID);

    let res = env.send_as_relayer(&[ed, check_in]);
    // The runtime accepted the attacker's signature (instruction 0 passed); the program refused.
    match &res {
        Err(f) => assert!(format!("{:?}", f.err).contains("InstructionError(1"), "failed in the wrong place: {:?}", f.err),
        Ok(_) => panic!("attack succeeded"),
    }
    expect_err(res, "InvalidDoorSignature");
}

#[test]
fn check_in_with_a_fake_instructions_sysvar_fails() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    env.set_door("A");
    let t0 = env.door_t0();
    let p = env.proof("alice_A_checkin");
    let fake = Keypair::new().pubkey();
    let ixs = [
        ed25519_ix(&env.door::<32>("pubkey"), &env.door::<64>("scan_alice_A_t0"), &env.door_msg("A", &p.nullifier, t0)),
        env.ix_check_in("A", &p, t0, fake),
    ];
    expect_err(env.send_as_relayer(&ixs), "ConstraintAddress");
}

#[test]
fn check_in_before_the_host_sets_a_door_key_fails() {
    let mut env = Env::new(10);
    env.rsvp("A", &env.proof("alice_A")).expect("RSVP");
    expect_err(env.alice_checks_in(), "DoorKeyNotSet");
}

// ---------- perks ----------
// Token mints and accounts are placed directly in classic SPL Token layouts; the real SPL Token
// program (loaded by LiteSVM) runs the payout transfer.

use private_tickets::{
    instructions::perk::perk_id_for,
    state::{Perk, PerkClaim},
    ATA_PROGRAM_ID, PERK_CLAIM_SEED, PERK_SEED, TOKEN_PROGRAM_ID,
};

const PERK_AMOUNT: u64 = 100_000; // 0.10 of a 6-decimal token

fn mint_data() -> Vec<u8> {
    let mut d = vec![0u8; 82];
    d[36..44].copy_from_slice(&1_000_000_000_000u64.to_le_bytes()); // supply
    d[44] = 6; // decimals
    d[45] = 1; // initialized
    d
}

fn token_account_data(mint: &Pubkey, owner: &Pubkey, amount: u64) -> Vec<u8> {
    let mut d = vec![0u8; 165];
    d[0..32].copy_from_slice(mint.as_ref());
    d[32..64].copy_from_slice(owner.as_ref());
    d[64..72].copy_from_slice(&amount.to_le_bytes());
    d[108] = 1; // initialized
    d
}

fn ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[owner.as_ref(), TOKEN_PROGRAM_ID.as_ref(), mint.as_ref()], &ATA_PROGRAM_ID).0
}

/// One of the fixtures' perks ("P3": 3 claims, "P1": 1 claim) with its vault in place.
struct PerkSetup {
    name: &'static str,
    payer: Keypair,
    sponsor: Pubkey,
    mint: Pubkey,
    perk: Pubkey,
    vault: Pubkey,
    max_claims: u32,
}

impl Env {
    fn put_token_account(&mut self, address: Pubkey, data: Vec<u8>) {
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        self.svm
            .set_account(address, solana_account::Account { lamports, data, owner: TOKEN_PROGRAM_ID, executable: false, rent_epoch: 0 })
            .unwrap();
    }

    fn token_balance(&self, address: &Pubkey) -> u64 {
        let d = self.svm.get_account(address).unwrap().data;
        u64::from_le_bytes(d[64..72].try_into().unwrap())
    }

    fn perk_field(&self, field: &str) -> &serde_json::Value {
        &self.cases["perk"][field]
    }

    fn perk_expires_at(&self) -> i64 {
        self.perk_field("expires_at").as_i64().unwrap()
    }

    fn recipient(&self, name: &str) -> Pubkey {
        Pubkey::new_from_array(hex::<32>(self.cases["perk"]["recipients"][name].as_str().unwrap()))
    }

    /// The fixtures' perk `name`: its settings rebuilt here, its ID and address checked against JS,
    /// a mint, and the perk's vault holding `funded` tokens (the record not created yet).
    fn perk_tokens(&mut self, name: &'static str, funded: u64) -> PerkSetup {
        let def = &self.cases["perk"]["perks"][name];
        let max_claims = def["max_claims"].as_u64().unwrap() as u32;
        let sponsor = Pubkey::new_from_array(hex::<32>(self.perk_field("sponsor").as_str().unwrap()));
        let mint = Pubkey::new_from_array(hex::<32>(self.perk_field("mint").as_str().unwrap()));
        let id = perk_id_for(
            &self.event_pda("A"),
            &sponsor,
            &mint,
            PERK_AMOUNT,
            max_claims,
            self.perk_expires_at(),
            self.perk_field("title").as_str().unwrap(),
        );
        assert_eq!(id, hex::<16>(def["id"].as_str().unwrap()), "perk ID mismatch JS/Rust");
        let perk = Pubkey::find_program_address(&[PERK_SEED, &id], &private_tickets::id()).0;
        assert_eq!(perk.to_string(), def["pda"].as_str().unwrap(), "perk PDA mismatch JS/Rust");
        // Anyone pays for the record: here a fresh key, not the sponsor (as the relayer does).
        let payer = Keypair::new();
        self.svm.airdrop(&payer.pubkey(), 1_000_000_000).unwrap();
        self.put_token_account(mint, mint_data());
        let vault = ata(&perk, &mint);
        self.put_token_account(vault, token_account_data(&mint, &perk, funded));
        PerkSetup { name, payer, sponsor, mint, perk, vault, max_claims }
    }

    /// `create_perk` with the perk's own settings, except where a test overrides one.
    fn ix_create_perk(&self, s: &PerkSetup, vault: Pubkey, max_claims: u32) -> Instruction {
        let def = &self.cases["perk"]["perks"][s.name];
        Instruction::new_with_bytes(
            private_tickets::id(),
            &private_tickets::instruction::CreatePerk {
                perk_id: hex::<16>(def["id"].as_str().unwrap()),
                title: self.perk_field("title").as_str().unwrap().into(),
                amount: PERK_AMOUNT,
                max_claims,
                expires_at: self.perk_expires_at(),
                sponsor: s.sponsor,
            }
            .data(),
            private_tickets::accounts::CreatePerk {
                payer: s.payer.pubkey(),
                event: self.event_pda("A"),
                perk: s.perk,
                mint: s.mint,
                vault,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    /// Perk `name` on event A, its vault funded for all its claims.
    fn create_perk(&mut self, name: &'static str) -> PerkSetup {
        let max = self.cases["perk"]["perks"][name]["max_claims"].as_u64().unwrap();
        let s = self.perk_tokens(name, PERK_AMOUNT * max);
        let ix = self.ix_create_perk(&s, s.vault, s.max_claims);
        let payer = s.payer.insecure_clone();
        self.send(&[ix], &payer, &[&payer]).expect("create perk");
        s
    }

    /// A token account of the perk's mint owned by `owner` (what the relayer creates before claiming).
    fn token_account_for(&mut self, s: &PerkSetup, owner: &Pubkey) -> Pubkey {
        let address = ata(owner, &s.mint);
        self.put_token_account(address, token_account_data(&s.mint, owner, 0));
        address
    }

    fn ix_claim(&self, s: &PerkSetup, p: &Proof, recipient: Pubkey, recipient_token: Pubkey, vault: Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            private_tickets::id(),
            &private_tickets::instruction::ClaimPerk { proof: p.bytes, root: p.root, nullifier: p.nullifier, recipient }.data(),
            private_tickets::accounts::ClaimPerk {
                payer: self.relayer.pubkey(),
                group: self.group.pubkey(),
                event: self.event_pda("A"),
                perk: s.perk,
                checkin_marker: self.marker_pda_kind("A", KIND_CHECKIN, &p.nullifier),
                claim: Pubkey::find_program_address(&[PERK_CLAIM_SEED, s.perk.as_ref(), &p.nullifier], &private_tickets::id()).0,
                vault,
                recipient_token,
                token_program: TOKEN_PROGRAM_ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    fn claim(&mut self, s: &PerkSetup, proof: &str, recipient: &str) -> TxResult {
        let p = self.proof(proof);
        let to = self.recipient(recipient);
        let token = self.token_account_for(s, &to);
        let ix = self.ix_claim(s, &p, to, token, s.vault);
        self.send_as_relayer(&[ix])
    }

    /// `who` RSVPs to A and the door scans their ticket code (both at T0).
    fn rsvp_and_check_in(&mut self, who: &str) {
        self.rsvp("A", &self.proof(&format!("{who}_A"))).expect("RSVP");
        let t0 = self.door_t0();
        self.scan_in(who, &format!("{who}_A_checkin"), t0, &format!("scan_{who}_A_t0"), t0).expect("check-in");
    }

    /// Door set, clock at the door code's time, alice checked in.
    fn alice_at_the_party(&mut self) {
        self.set_door("A");
        self.set_time(self.door_t0() + 5);
        self.rsvp_and_check_in("alice");
    }
}

#[test]
fn perk_claim_pays_the_recipient_named_in_the_proof() {
    let mut env = Env::new(10);
    env.alice_at_the_party();
    let s = env.create_perk("P3");
    let meta = env.claim(&s, "alice_perk_R", "R").expect("claim");
    println!("claim_perk used {} compute units", meta.compute_units_consumed);

    let r = env.recipient("R");
    assert_eq!(env.token_balance(&ata(&r, &s.mint)), PERK_AMOUNT);
    assert_eq!(env.token_balance(&s.vault), 2 * PERK_AMOUNT);
    let perk = Perk::try_deserialize(&mut env.svm.get_account(&s.perk).unwrap().data.as_slice()).unwrap();
    assert_eq!((perk.claims, perk.max_claims, perk.event), (1, 3, env.event_pda("A")));
    // The sponsor recorded is the one in the settings, not whoever paid for the record.
    assert_eq!(perk.sponsor, s.sponsor);
    assert_ne!(perk.sponsor, s.payer.pubkey());
    let p = env.proof("alice_perk_R");
    let claim_pda = Pubkey::find_program_address(&[PERK_CLAIM_SEED, s.perk.as_ref(), &p.nullifier], &private_tickets::id()).0;
    let claim = PerkClaim::try_deserialize(&mut env.svm.get_account(&claim_pda).unwrap().data.as_slice()).unwrap();
    assert_eq!((claim.perk, claim.nullifier, claim.recipient), (s.perk, p.nullifier, r));
    // The claim's nullifier is the ticket: the same one as alice's RSVP and check-in.
    assert_eq!(p.nullifier, env.proof("alice_A").nullifier);
}

#[test]
fn second_claim_with_the_same_ticket_fails_even_to_another_wallet() {
    let mut env = Env::new(10);
    env.alice_at_the_party();
    let s = env.create_perk("P3");
    env.claim(&s, "alice_perk_R", "R").expect("first claim");
    expect_err(env.claim(&s, "alice_perk_R2", "R2"), "already in use");
}

#[test]
fn claim_without_check_in_fails() {
    let mut env = Env::new(10);
    env.alice_at_the_party();
    env.rsvp("A", &env.proof("carol_A")).expect("carol RSVPs but never comes");
    let s = env.create_perk("P3");
    expect_err(env.claim(&s, "carol_perk_R", "R"), "AccountNotInitialized");
}

#[test]
fn relayer_cannot_redirect_the_payout() {
    let mut env = Env::new(10);
    env.alice_at_the_party();
    let s = env.create_perk("P3");
    // alice's proof names R; the relayer submits it with its own wallet X as recipient.
    let p = env.proof("alice_perk_R");
    let x = env.recipient("X");
    let x_token = env.token_account_for(&s, &x);
    let ix = env.ix_claim(&s, &p, x, x_token, s.vault);
    expect_err(env.send_as_relayer(&[ix]), "InvalidProof");
}

#[test]
fn payout_to_a_token_account_the_recipient_does_not_own_fails() {
    let mut env = Env::new(10);
    env.alice_at_the_party();
    let s = env.create_perk("P3");
    let p = env.proof("alice_perk_R");
    let x_token = env.token_account_for(&s, &env.recipient("X"));
    let ix = env.ix_claim(&s, &p, env.recipient("R"), x_token, s.vault);
    expect_err(env.send_as_relayer(&[ix]), "InvalidTokenAccount");
}

#[test]
fn claim_from_another_vault_fails() {
    let mut env = Env::new(10);
    env.alice_at_the_party();
    let s = env.create_perk("P3");
    let other_vault = Pubkey::new_unique();
    env.put_token_account(other_vault, token_account_data(&s.mint, &s.perk, 10 * PERK_AMOUNT));
    let p = env.proof("alice_perk_R");
    let r = env.recipient("R");
    let r_token = env.token_account_for(&s, &r);
    let ix = env.ix_claim(&s, &p, r, r_token, other_vault);
    expect_err(env.send_as_relayer(&[ix]), "ConstraintHasOne");
}

#[test]
fn claim_after_expiry_fails() {
    let mut env = Env::new(10);
    env.alice_at_the_party();
    let s = env.create_perk("P3");
    env.set_time(env.perk_expires_at() + 1);
    expect_err(env.claim(&s, "alice_perk_R", "R"), "PerkExpired");
}

#[test]
fn claim_when_all_are_taken_fails() {
    let mut env = Env::new(10);
    env.alice_at_the_party();
    env.rsvp_and_check_in("carol");
    let s = env.create_perk("P1");
    env.claim(&s, "alice_perk1_R", "R").expect("the only claim");
    expect_err(env.claim(&s, "carol_perk1_R", "R"), "PerkExhausted");
}

#[test]
fn create_perk_with_an_underfunded_vault_fails() {
    let mut env = Env::new(10);
    let s = env.perk_tokens("P3", PERK_AMOUNT * 3 - 1);
    let ix = env.ix_create_perk(&s, s.vault, 3);
    let payer = s.payer.insecure_clone();
    expect_err(env.send(&[ix], &payer, &[&payer]), "VaultUnderfunded");
}

#[test]
fn create_perk_with_a_vault_that_is_not_the_perks_fails() {
    let mut env = Env::new(10);
    let s = env.perk_tokens("P3", 0);
    // Funded, but owned by someone else instead of the perk: they could take it back.
    let other = Keypair::new().pubkey();
    let other_vault = ata(&other, &s.mint);
    env.put_token_account(other_vault, token_account_data(&s.mint, &other, 10 * PERK_AMOUNT));
    let ix = env.ix_create_perk(&s, other_vault, 3);
    let payer = s.payer.insecure_clone();
    expect_err(env.send(&[ix], &payer, &[&payer]), "InvalidTokenAccount");
}

#[test]
fn create_perk_with_settings_that_dont_match_its_id_fails() {
    let mut env = Env::new(10);
    // The sponsor funded P3's vault for 3 claims; a front-runner tries to write the record with
    // other settings (5 claims) under the same ID: refused.
    let s = env.perk_tokens("P3", PERK_AMOUNT * 5);
    let ix = env.ix_create_perk(&s, s.vault, 5);
    let payer = s.payer.insecure_clone();
    expect_err(env.send(&[ix], &payer, &[&payer]), "InvalidPerkId");
}
