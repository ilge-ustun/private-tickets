use anchor_lang::prelude::*;

/// Maximum members in a group: a Semaphore tree of depth 10.
pub const GROUP_CAPACITY: usize = 1024;

/// How many recent roots the Group keeps.
pub const ROOT_HISTORY: usize = 16;

/// An old root stays valid this long after it was replaced (decision #2). The current root
/// never expires. This is also how long a removed member can still prove.
#[constant]
pub const ROOT_EXPIRY_SECS: i64 = 15 * 60;

#[constant]
pub const EVENT_SEED: &[u8] = b"event";

#[constant]
pub const NULLIFIER_SEED: &[u8] = b"nullifier";

/// Marker kinds (the `kind` seed of a nullifier marker).
#[constant]
pub const KIND_RSVP: u8 = 1;
#[constant]
pub const KIND_CHECKIN: u8 = 2;

/// How far the door device's clock may differ from the chain's, in seconds. A door code is valid
/// from `skew` before its time until `window_secs + skew` after it.
#[constant]
pub const DOOR_CLOCK_SKEW_SECS: i64 = 60;

/// A group's public name lives in its own small account: PDA ["group_info", group].
#[constant]
pub const GROUP_INFO_SEED: &[u8] = b"group_info";

/// Longest group name, in bytes (UTF-8).
pub const MAX_GROUP_NAME_LEN: usize = 48;

#[constant]
pub const PERK_SEED: &[u8] = b"perk";

#[constant]
pub const PERK_CLAIM_SEED: &[u8] = b"perk_claim";

/// SPL Token (classic) and Associated Token Account programs. Perks pay out classic SPL tokens
/// such as devnet USDC; the vault is the perk PDA's associated token account.
pub const TOKEN_PROGRAM_ID: Pubkey = Pubkey::from_str_const("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const ATA_PROGRAM_ID: Pubkey = Pubkey::from_str_const("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

pub const MAX_TITLE_LEN: usize = 64;
pub const MAX_LUMA_ID_LEN: usize = 32;

/// BN254 scalar field modulus r, big-endian. Commitments and roots must be below it.
pub const BN254_R_BE: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];

/// True if `x` (big-endian) is a canonical, non-zero BN254 field element.
pub fn is_nonzero_field_element(x: &[u8; 32]) -> bool {
    *x != [0u8; 32] && x.as_slice() < BN254_R_BE.as_slice()
}
