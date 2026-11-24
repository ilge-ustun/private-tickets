//! Semaphore V4 proof verification with groth16-solana (alt_bn128 syscalls on-chain).
//!
//! Proof bytes (256) come from the client in Semaphore's packed order:
//! A (64, x‖y) ‖ B (128, x.c1‖x.c0‖y.c1‖y.c0) ‖ C (64), all big-endian, A NOT negated.
//! The program negates A itself and always uses `verify()`, which rejects public inputs
//! that are not canonical field elements (so `nullifier + r` can't pose as a new nullifier).

use anchor_lang::prelude::*;
use groth16_solana::groth16::{negate_g1_be, Groth16Verifier};

use crate::error::ErrorCode;

#[allow(clippy::all)]
mod vk {
    include!(concat!(env!("OUT_DIR"), "/semaphore_vk10.rs"));
}

pub use vk::VERIFYINGKEY;

/// Number of Semaphore V4 public inputs: [merkleRoot, nullifier, hash(message), hash(scope)].
pub const NR_PUBLIC_INPUTS: usize = 4;

/// Verify a Semaphore proof against the depth-10 verifying key.
pub fn verify_semaphore_proof(
    proof: &[u8; 256],
    public_inputs: &[[u8; 32]; NR_PUBLIC_INPUTS],
) -> Result<()> {
    let mut a = [0u8; 64];
    let mut b = [0u8; 128];
    let mut c = [0u8; 64];
    a.copy_from_slice(&proof[0..64]);
    b.copy_from_slice(&proof[64..192]);
    c.copy_from_slice(&proof[192..256]);
    let neg_a = negate_g1_be(&a);

    let mut verifier =
        Groth16Verifier::<NR_PUBLIC_INPUTS>::new(&neg_a, &b, &c, public_inputs, &VERIFYINGKEY)
            .map_err(|_| error!(ErrorCode::InvalidProof))?;
    verifier.verify().map_err(|_| error!(ErrorCode::InvalidProof))
}
