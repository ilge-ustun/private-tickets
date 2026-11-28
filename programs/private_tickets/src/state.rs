use anchor_lang::prelude::*;

use crate::{constants::*, error::ErrorCode};

/// One root in the Group's recent-root ring.
#[zero_copy]
#[derive(Default)]
pub struct RootEntry {
    pub root: [u8; 32],
    pub posted_at: i64,
    /// 0 while this root is the current one; set when a newer root replaces it.
    pub superseded_at: i64,
}

/// A community group: every member commitment (Semaphore leaves) plus recent roots.
/// A keypair account (not a PDA): at ~33.6 KB the client must create it at full size,
/// and only an account's own key can sign that creation. Initialized via `#[account(zero)]`.
#[account(zero_copy)]
pub struct Group {
    pub issuer: Pubkey,
    pub current_root: [u8; 32],
    /// Leaves appended so far (removed members stay as zero leaves).
    pub member_count: u32,
    /// Next slot to overwrite in `roots`.
    pub roots_head: u32,
    pub roots: [RootEntry; ROOT_HISTORY],
    pub commitments: [[u8; 32]; GROUP_CAPACITY],
}

impl Group {
    /// Accept the current root, or an older root until ROOT_EXPIRY_SECS after it was replaced.
    pub fn check_root(&self, root: &[u8; 32], now: i64) -> Result<()> {
        require!(*root != [0u8; 32], ErrorCode::UnknownRoot);
        if self.current_root == *root {
            return Ok(());
        }
        for entry in self.roots.iter() {
            if entry.root == *root && entry.superseded_at != 0 {
                require!(now <= entry.superseded_at + ROOT_EXPIRY_SECS, ErrorCode::RootExpired);
                return Ok(());
            }
        }
        err!(ErrorCode::UnknownRoot)
    }

    /// Make `new_root` current; the previous current root starts its expiry countdown.
    /// The root itself is computed off-chain by the issuer (decision #1); anyone can recompute
    /// it from `commitments` and compare.
    pub fn post_root(&mut self, new_root: [u8; 32], now: i64) -> Result<()> {
        require!(is_nonzero_field_element(&new_root), ErrorCode::InvalidFieldElement);
        let old = self.current_root;
        if old != [0u8; 32] {
            for entry in self.roots.iter_mut() {
                if entry.root == old && entry.superseded_at == 0 {
                    entry.superseded_at = now;
                }
            }
        }
        let head = self.roots_head as usize % ROOT_HISTORY;
        self.roots[head] = RootEntry { root: new_root, posted_at: now, superseded_at: 0 };
        self.roots_head = ((head + 1) % ROOT_HISTORY) as u32;
        self.current_root = new_root;
        Ok(())
    }
}

/// A group's public name, shown to members, hosts and sponsors. PDA: ["group_info", group].
/// Only the group's issuer can set or change it. Kept apart from the zero-copy Group so
/// existing groups keep their layout.
#[account]
#[derive(InitSpace)]
pub struct GroupInfo {
    pub group: Pubkey,
    #[max_len(48)]
    pub name: String,
    pub bump: u8,
}

/// An event. PDA: ["event", event_id]. Its address is part of the proof scope.
#[account]
#[derive(InitSpace)]
pub struct Event {
    pub host: Pubkey,
    pub group: Pubkey,
    pub event_id: [u8; 16],
    #[max_len(64)]
    pub title: String,
    /// Optional Luma event ID (`evt-…`), shown as a link. Empty if none.
    #[max_len(32)]
    pub luma_id: String,
    pub capacity: u32,
    pub rsvp_count: u32,
    pub checkin_count: u32,
    pub rsvp_open: i64,
    pub rsvp_close: i64,
    /// Ed25519 key of the door device (default = not set yet).
    pub door_key: Pubkey,
    /// How long a door QR stays valid, in seconds (check-in, M4).
    pub window_secs: u32,
    pub bump: u8,
}

/// Proof that a nullifier was used for an action at an event.
/// PDA: ["nullifier", event, kind, nullifier]. Existing means "used"; the stored fields let
/// anyone (a sponsor) recount markers with getProgramAccounts.
#[account]
#[derive(InitSpace)]
pub struct Marker {
    pub event: Pubkey,
    pub kind: u8,
    pub nullifier: [u8; 32],
    pub created_at: i64,
}

/// A sponsor's perk for the people who checked in to an event: `amount` tokens (e.g. devnet USDC)
/// per claim, paid from a vault the perk owns. PDA: ["perk", perk_id].
#[account]
#[derive(InitSpace)]
pub struct Perk {
    pub sponsor: Pubkey,
    pub event: Pubkey,
    pub perk_id: [u8; 16],
    #[max_len(64)]
    pub title: String,
    pub mint: Pubkey,
    /// The perk PDA's associated token account for `mint`.
    pub vault: Pubkey,
    /// Base units per claim (USDC has 6 decimals: 100_000 = 0.10 USDC).
    pub amount: u64,
    pub max_claims: u32,
    pub claims: u32,
    pub expires_at: i64,
    pub bump: u8,
}

/// One claim per ticket. PDA: ["perk_claim", perk, nullifier]. Existing means claimed; the fields
/// let a sponsor recount claims with getProgramAccounts.
#[account]
#[derive(InitSpace)]
pub struct PerkClaim {
    pub perk: Pubkey,
    pub nullifier: [u8; 32],
    pub recipient: Pubkey,
    pub created_at: i64,
}
