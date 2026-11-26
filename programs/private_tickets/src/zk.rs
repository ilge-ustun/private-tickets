//! Semaphore V4 proof verification with groth16-solana (alt_bn128 syscalls on-chain),
//! plus the protocol's scope/message rules. Mirrors packages/protocol/src/index.ts;
//! fixtures/vectors.json checks that both sides produce the same bytes.
//!
//! Proof bytes (256) come from the client in Semaphore's packed order:
//! A (64, x‖y) ‖ B (128, x.c1‖x.c0‖y.c1‖y.c0) ‖ C (64), all big-endian, A NOT negated.
//! The program negates A itself and always uses `verify()`, which rejects public inputs
//! that are not canonical field elements (so `nullifier + r` can't pose as a new nullifier).
//!
//! Public inputs, in the circuit's order: [merkleRoot, nullifier, hash(message), hash(scope)].
//! The program builds them itself: the client supplies only the root and the nullifier.

use anchor_lang::prelude::*;
use groth16_solana::groth16::{negate_g1_be, Groth16Verifier};

use crate::error::ErrorCode;

#[allow(clippy::all)]
mod vk {
    include!(concat!(env!("OUT_DIR"), "/semaphore_vk10.rs"));
}

pub use vk::VERIFYINGKEY;

/// Number of Semaphore V4 public inputs.
pub const NR_PUBLIC_INPUTS: usize = 4;

pub const DOMAIN_SCOPE: &[u8] = b"ptix:scope:v1";
pub const DOMAIN_RSVP: &[u8] = b"ptix:rsvp:v1";
pub const DOMAIN_CHECKIN: &[u8] = b"ptix:checkin:v2";
pub const DOMAIN_PERK: &[u8] = b"ptix:perk:v1";
pub const DOMAIN_PERK_SCOPE: &[u8] = b"ptix:perk-scope:v1";

pub fn keccak(parts: &[&[u8]]) -> [u8; 32] {
    solana_keccak_hasher::hashv(parts).to_bytes()
}

/// Semaphore's hash: keccak256 of the 32-byte value, shifted right by 8 bits
/// (drop the last byte, prepend a zero), so the result always fits the BN254 field.
pub fn sem_hash(x: &[u8; 32]) -> [u8; 32] {
    let h = keccak(&[x]);
    let mut out = [0u8; 32];
    out[1..].copy_from_slice(&h[..31]);
    out
}

/// Event scope: keccak("ptix:scope:v1" ‖ event). Shared by RSVP, check-in and attendee perks.
pub fn scope_raw(event: &Pubkey) -> [u8; 32] {
    keccak(&[DOMAIN_SCOPE, event.as_ref()])
}

/// RSVP message: keccak("ptix:rsvp:v1"), a constant.
pub fn msg_rsvp_raw() -> [u8; 32] {
    keccak(&[DOMAIN_RSVP])
}

/// Check-in message: keccak("ptix:checkin:v2" ‖ the time the guest made the proof, i64 LE).
/// The program accepts it only while that time is fresh, so an old ticket QR (a screenshot)
/// stops working.
pub fn msg_checkin_raw(guest_time: i64) -> [u8; 32] {
    keccak(&[DOMAIN_CHECKIN, &guest_time.to_le_bytes()])
}

/// Perk message: keccak("ptix:perk:v1" ‖ perk ‖ recipient). Binds the recipient wallet.
pub fn msg_perk_raw(perk: &Pubkey, recipient: &Pubkey) -> [u8; 32] {
    keccak(&[DOMAIN_PERK, perk.as_ref(), recipient.as_ref()])
}

/// Member-perk scope: keccak("ptix:perk-scope:v1" ‖ perk).
pub fn perk_scope_raw(perk: &Pubkey) -> [u8; 32] {
    keccak(&[DOMAIN_PERK_SCOPE, perk.as_ref()])
}

/// The circuit's public inputs, rebuilt by the program from the raw message and scope.
pub fn public_inputs(
    root: &[u8; 32],
    nullifier: &[u8; 32],
    message_raw: &[u8; 32],
    scope_raw: &[u8; 32],
) -> [[u8; 32]; NR_PUBLIC_INPUTS] {
    [*root, *nullifier, sem_hash(message_raw), sem_hash(scope_raw)]
}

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

#[cfg(test)]
mod tests {
    use super::*;

    const VECTORS: &str = include_str!("../../../fixtures/vectors.json");

    fn hex<const N: usize>(s: &str) -> [u8; N] {
        assert_eq!(s.len(), 2 * N, "hex length");
        let mut out = [0u8; N];
        for (i, b) in out.iter_mut().enumerate() {
            *b = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap();
        }
        out
    }

    fn v() -> serde_json::Value {
        serde_json::from_str(VECTORS).unwrap()
    }

    fn proof_bytes(v: &serde_json::Value) -> [u8; 256] {
        hex::<256>(v["proof"]["bytes"].as_str().unwrap())
    }

    fn event(v: &serde_json::Value) -> Pubkey {
        Pubkey::new_from_array(hex::<32>(v["event"].as_str().unwrap()))
    }

    /// Inputs the program would build for the vector proof (RSVP to the vector event).
    fn rsvp_inputs(v: &serde_json::Value) -> [[u8; 32]; 4] {
        let root = hex::<32>(v["proof"]["merkleTreeRoot"].as_str().unwrap());
        let nullifier = hex::<32>(v["proof"]["nullifier"].as_str().unwrap());
        public_inputs(&root, &nullifier, &msg_rsvp_raw(), &scope_raw(&event(v)))
    }

    #[test]
    fn sem_hash_matches_vectors() {
        let v = v();
        for c in v["semaphoreHash"].as_array().unwrap() {
            let input = hex::<32>(c["in"].as_str().unwrap());
            let out = hex::<32>(c["out"].as_str().unwrap());
            assert_eq!(sem_hash(&input), out);
        }
    }

    #[test]
    fn constants_match_vectors() {
        let v = v();
        assert_eq!(scope_raw(&event(&v)), hex::<32>(v["constants"]["scopeRaw"].as_str().unwrap()));
        assert_eq!(msg_rsvp_raw(), hex::<32>(v["constants"]["msgRsvpRaw"].as_str().unwrap()));
    }

    #[test]
    fn public_inputs_match_vectors() {
        let v = v();
        let expected: Vec<[u8; 32]> = v["proof"]["publicInputs"]
            .as_array()
            .unwrap()
            .iter()
            .map(|h| hex::<32>(h.as_str().unwrap()))
            .collect();
        assert_eq!(rsvp_inputs(&v).to_vec(), expected);
    }

    #[test]
    fn js_proof_verifies_in_rust() {
        let v = v();
        assert!(verify_semaphore_proof(&proof_bytes(&v), &rsvp_inputs(&v)).is_ok());
    }

    #[test]
    fn flipped_bit_fails() {
        let v = v();
        let mut proof = proof_bytes(&v);
        proof[100] ^= 1;
        assert!(verify_semaphore_proof(&proof, &rsvp_inputs(&v)).is_err());
    }

    #[test]
    fn wrong_event_scope_fails() {
        let v = v();
        let root = hex::<32>(v["proof"]["merkleTreeRoot"].as_str().unwrap());
        let nullifier = hex::<32>(v["proof"]["nullifier"].as_str().unwrap());
        let other = Pubkey::new_from_array([8u8; 32]);
        let inputs = public_inputs(&root, &nullifier, &msg_rsvp_raw(), &scope_raw(&other));
        assert!(verify_semaphore_proof(&proof_bytes(&v), &inputs).is_err());
    }

    #[test]
    fn wrong_message_fails() {
        let v = v();
        let root = hex::<32>(v["proof"]["merkleTreeRoot"].as_str().unwrap());
        let nullifier = hex::<32>(v["proof"]["nullifier"].as_str().unwrap());
        let inputs = public_inputs(&root, &nullifier, &msg_checkin_raw(1_800_000_000), &scope_raw(&event(&v)));
        assert!(verify_semaphore_proof(&proof_bytes(&v), &inputs).is_err());
    }

    #[test]
    fn wrong_root_fails() {
        let v = v();
        let mut inputs = rsvp_inputs(&v);
        inputs[0][31] ^= 1;
        assert!(verify_semaphore_proof(&proof_bytes(&v), &inputs).is_err());
    }

    /// nullifier + r is the same number modulo the field; verify() must reject it as
    /// non-canonical, or a second (different-looking) nullifier would allow a second RSVP.
    #[test]
    fn nullifier_plus_field_modulus_fails() {
        const R: [u8; 32] = [
            0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81,
            0x58, 0x5d, 0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93,
            0xf0, 0x00, 0x00, 0x01,
        ];
        let v = v();
        let mut inputs = rsvp_inputs(&v);
        let mut carry = 0u16;
        for i in (0..32).rev() {
            let s = inputs[1][i] as u16 + R[i] as u16 + carry;
            inputs[1][i] = s as u8;
            carry = s >> 8;
        }
        assert_eq!(carry, 0, "nullifier + r must still fit in 32 bytes for this test");
        assert!(verify_semaphore_proof(&proof_bytes(&v), &inputs).is_err());
    }
}
