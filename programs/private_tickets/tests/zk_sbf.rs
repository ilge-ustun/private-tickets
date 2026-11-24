//! M1: the JS-generated vector proof verifies inside the compiled SBF program (LiteSVM),
//! using the alt_bn128 syscalls, and a tampered proof is rejected. Logs compute units.
//! Uses the temporary `verify_stub` instruction (removed in M2).

use {
    anchor_lang::{prelude::Pubkey, InstructionData, ToAccountMetas},
    litesvm::LiteSVM,
    private_tickets::zk,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

const VECTORS: &str = include_str!("../../../fixtures/vectors.json");

fn hex<const N: usize>(s: &str) -> [u8; N] {
    let mut out = [0u8; N];
    for (i, b) in out.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap();
    }
    out
}

fn send(svm: &mut LiteSVM, payer: &Keypair, proof: [u8; 256], inputs: [[u8; 32]; 4]) -> Result<u64, String> {
    let ix = anchor_lang::solana_program::instruction::Instruction::new_with_bytes(
        private_tickets::id(),
        &private_tickets::instruction::VerifyStub { proof, public_inputs: inputs }.data(),
        private_tickets::accounts::VerifyStub {}.to_account_metas(None),
    );
    let msg = Message::new_with_blockhash(&[ix], Some(&payer.pubkey()), &svm.latest_blockhash());
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &[payer]).unwrap();
    svm.send_transaction(tx)
        .map(|meta| meta.compute_units_consumed)
        .map_err(|e| format!("{:?}", e.err))
}

#[test]
fn vector_proof_verifies_on_sbf() {
    let v: serde_json::Value = serde_json::from_str(VECTORS).unwrap();
    let proof = hex::<256>(v["proof"]["bytes"].as_str().unwrap());
    let root = hex::<32>(v["proof"]["merkleTreeRoot"].as_str().unwrap());
    let nullifier = hex::<32>(v["proof"]["nullifier"].as_str().unwrap());
    let event = Pubkey::new_from_array(hex::<32>(v["event"].as_str().unwrap()));
    let inputs = zk::public_inputs(&root, &nullifier, &zk::msg_rsvp_raw(), &zk::scope_raw(&event));

    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/private_tickets.so"));
    svm.add_program(private_tickets::id(), bytes).unwrap();
    let payer = Keypair::new();
    svm.airdrop(&payer.pubkey(), 1_000_000_000).unwrap();

    let cu = send(&mut svm, &payer, proof, inputs).expect("valid proof must verify on-chain");
    println!("verify_stub (Groth16, 4 inputs) used {cu} compute units");

    let mut bad = proof;
    bad[100] ^= 1;
    assert!(send(&mut svm, &payer, bad, inputs).is_err(), "tampered proof must fail");
}
