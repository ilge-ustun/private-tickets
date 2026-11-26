//! The door's signature on a scanned ticket (design decision #4, revised: the door scans).
//!
//! The guest shows a ticket QR (a proof made in their browser); the door device scans it and
//! signs `"ptix:door:v2" ‖ event (32) ‖ the ticket's nullifier (32) ‖ unix time (i64 LE)` with its
//! door key: "this door accepted this ticket now". At check-in the relayer puts one of Solana's
//! Ed25519 verification instructions right before `check_in`. The runtime verifies that
//! signature; `check_in` then reads the instruction through the Instructions sysvar to learn
//! *what* was verified.
//!
//! Reading another instruction sloppily is a known bug class (a fake sysvar account, or offsets
//! that make the runtime verify different bytes than the program reads). So this accepts exactly
//! one layout: one signature, every offset pointing inside the Ed25519 instruction itself, at the
//! positions Solana's own builders use (solana-ed25519-program, web3.js `Ed25519Program`), and no
//! extra bytes. Anything else is rejected.

use anchor_lang::prelude::*;

use crate::error::ErrorCode;

pub const DOMAIN_DOOR: &[u8] = b"ptix:door:v2";

/// Door message: domain (12) ‖ event (32) ‖ nullifier (32) ‖ unix time (8) = 84 bytes.
pub const DOOR_MESSAGE_LEN: usize = DOMAIN_DOOR.len() + 32 + 32 + 8;

const PUBKEY_AT: usize = 16;
const SIGNATURE_AT: usize = PUBKEY_AT + 32; // 48
const MESSAGE_AT: usize = SIGNATURE_AT + 64; // 112

/// Total data length of the only Ed25519 instruction we accept.
pub const ED25519_IX_LEN: usize = MESSAGE_AT + DOOR_MESSAGE_LEN; // 196

/// "In this same instruction" in the Ed25519 offsets.
const THIS_IX: u16 = u16::MAX;

/// The first 16 bytes of the instruction data: num_signatures (1), padding (0), then the
/// `Ed25519SignatureOffsets` struct as 7 little-endian u16 values.
pub const EXPECTED_HEADER: [u8; 16] = {
    let fields: [u16; 7] = [
        SIGNATURE_AT as u16,     // signature_offset
        THIS_IX,                 // signature_instruction_index
        PUBKEY_AT as u16,        // public_key_offset
        THIS_IX,                 // public_key_instruction_index
        MESSAGE_AT as u16,       // message_data_offset
        DOOR_MESSAGE_LEN as u16, // message_data_size
        THIS_IX,                 // message_instruction_index
    ];
    let mut h = [0u8; 16];
    h[0] = 1;
    let mut i = 0;
    while i < 7 {
        let b = fields[i].to_le_bytes();
        h[2 + 2 * i] = b[0];
        h[3 + 2 * i] = b[1];
        i += 1;
    }
    h
};

/// What the runtime verified: `signer` signed `"ptix:door:v2" ‖ event ‖ nullifier ‖ unix_time`.
pub struct DoorCode {
    pub signer: Pubkey,
    pub signature: [u8; 64],
    pub event: Pubkey,
    pub nullifier: [u8; 32],
    pub unix_time: i64,
}

/// Parse an Ed25519 verification instruction's data, accepting only the canonical layout.
pub fn parse_ed25519_door_ix(data: &[u8]) -> Result<DoorCode> {
    require!(
        data.len() == ED25519_IX_LEN && data[..16] == EXPECTED_HEADER,
        ErrorCode::InvalidDoorSignature
    );
    let message = &data[MESSAGE_AT..];
    require!(message.starts_with(DOMAIN_DOOR), ErrorCode::InvalidDoorSignature);
    let event_at = DOMAIN_DOOR.len();

    let mut signer = [0u8; 32];
    signer.copy_from_slice(&data[PUBKEY_AT..SIGNATURE_AT]);
    let mut signature = [0u8; 64];
    signature.copy_from_slice(&data[SIGNATURE_AT..MESSAGE_AT]);
    let mut event = [0u8; 32];
    event.copy_from_slice(&message[event_at..event_at + 32]);
    let mut nullifier = [0u8; 32];
    nullifier.copy_from_slice(&message[event_at + 32..event_at + 64]);
    let mut ts = [0u8; 8];
    ts.copy_from_slice(&message[event_at + 64..]);

    Ok(DoorCode {
        signer: Pubkey::new_from_array(signer),
        signature,
        event: Pubkey::new_from_array(event),
        nullifier,
        unix_time: i64::from_le_bytes(ts),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn canonical(msg_time: i64) -> Vec<u8> {
        let mut d = EXPECTED_HEADER.to_vec();
        d.extend_from_slice(&[7u8; 32]); // signer
        d.extend_from_slice(&[9u8; 64]); // signature
        d.extend_from_slice(DOMAIN_DOOR);
        d.extend_from_slice(&[5u8; 32]); // event
        d.extend_from_slice(&[6u8; 32]); // nullifier
        d.extend_from_slice(&msg_time.to_le_bytes());
        d
    }

    #[test]
    fn header_matches_solana_builders() {
        // Same bytes as solana_ed25519_program::new_ed25519_instruction_with_signature and
        // web3.js Ed25519Program.createInstructionWithPublicKey for an 84-byte message.
        assert_eq!(EXPECTED_HEADER, [1, 0, 48, 0, 255, 255, 16, 0, 255, 255, 112, 0, 84, 0, 255, 255]);
    }

    #[test]
    fn parses_canonical_layout() {
        let d = parse_ed25519_door_ix(&canonical(1_800_000_000)).unwrap();
        assert_eq!(d.signer, Pubkey::new_from_array([7u8; 32]));
        assert_eq!(d.signature, [9u8; 64]);
        assert_eq!(d.event, Pubkey::new_from_array([5u8; 32]));
        assert_eq!(d.nullifier, [6u8; 32]);
        assert_eq!(d.unix_time, 1_800_000_000);
    }

    #[test]
    fn rejects_other_layouts() {
        let good = canonical(1);
        let mut longer = good.clone();
        longer.push(0);
        assert!(parse_ed25519_door_ix(&longer).is_err(), "extra bytes");
        assert!(parse_ed25519_door_ix(&good[..good.len() - 1]).is_err(), "short");
        for (byte, label) in [(0, "two signatures"), (1, "padding"), (2, "signature offset"), (4, "instruction index")] {
            let mut d = good.clone();
            d[byte] ^= 1;
            assert!(parse_ed25519_door_ix(&d).is_err(), "{label}");
        }
        let mut d = good.clone();
        d[MESSAGE_AT] ^= 1;
        assert!(parse_ed25519_door_ix(&d).is_err(), "wrong domain");
    }
}
