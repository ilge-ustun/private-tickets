//! Private Tickets: members of a community group get one anonymous ticket per event,
//! proven with Semaphore V4 zero-knowledge proofs and verified on-chain.
//! How it works: README.md ("How the data moves" and "Under the hood").

pub mod constants;
pub mod door;
pub mod error;
pub mod instructions;
pub mod state;
pub mod zk;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("8NTpuydV31kcWpyJLej6GbGbSbvfekEyUtjb7ievEtw5");

// Where to report a vulnerability: read by Solana Explorer and security tools from the binary.
#[cfg(not(feature = "no-entrypoint"))]
solana_security_txt::security_txt! {
    name: "Admit One (private_tickets)",
    project_url: "https://github.com/ilge-ustun/private-tickets",
    contacts: "link:https://github.com/ilge-ustun/private-tickets/security/advisories/new",
    policy: "https://github.com/ilge-ustun/private-tickets/blob/main/SECURITY.md",
    preferred_languages: "en",
    source_code: "https://github.com/ilge-ustun/private-tickets",
    auditors: "None (hackathon project, devnet only)"
}

#[program]
pub mod private_tickets {
    use super::*;

    /// Initialize a group account the client created at full size in the same transaction.
    pub fn create_group(ctx: Context<CreateGroup>) -> Result<()> {
        instructions::group::handle_create_group(ctx)
    }

    /// Issuer: set or change the group's public name (shown to members, hosts and sponsors).
    pub fn set_group_name(ctx: Context<SetGroupName>, name: String) -> Result<()> {
        instructions::group::handle_set_group_name(ctx, name)
    }

    /// Issuer: add member commitments and post the new group root.
    pub fn add_members(
        ctx: Context<UpdateMembers>,
        commitments: Vec<[u8; 32]>,
        new_root: [u8; 32],
    ) -> Result<()> {
        instructions::group::handle_add_members(ctx, commitments, new_root)
    }

    /// Issuer: remove a member (leaf set to zero) and post the new group root.
    pub fn remove_member(ctx: Context<UpdateMembers>, index: u32, new_root: [u8; 32]) -> Result<()> {
        instructions::group::handle_remove_member(ctx, index, new_root)
    }

    /// Host: create an event for a group.
    #[allow(clippy::too_many_arguments)]
    pub fn create_event(
        ctx: Context<CreateEvent>,
        event_id: [u8; 16],
        title: String,
        luma_id: String,
        capacity: u32,
        rsvp_open: i64,
        rsvp_close: i64,
        window_secs: u32,
    ) -> Result<()> {
        instructions::event::handle_create_event(
            ctx, event_id, title, luma_id, capacity, rsvp_open, rsvp_close, window_secs,
        )
    }

    /// Host: name or replace the door device's key.
    pub fn set_door_key(ctx: Context<SetDoorKey>, door_key: Pubkey) -> Result<()> {
        instructions::event::handle_set_door_key(ctx, door_key)
    }

    /// Anyone (normally the relayer) submits a member's proof: one RSVP per member per event.
    pub fn rsvp(ctx: Context<Rsvp>, proof: [u8; 256], root: [u8; 32], nullifier: [u8; 32]) -> Result<()> {
        instructions::rsvp::handle_rsvp(ctx, proof, root, nullifier)
    }

    /// Anyone (normally the relayer) checks a member in at the door: needs their RSVP, the door's
    /// fresh signature on this ticket (the Ed25519 instruction just before this one), and the
    /// guest's proof made at `guest_time` (still fresh).
    pub fn check_in(
        ctx: Context<CheckIn>,
        proof: [u8; 256],
        root: [u8; 32],
        nullifier: [u8; 32],
        guest_time: i64,
    ) -> Result<()> {
        instructions::check_in::handle_check_in(ctx, proof, root, nullifier, guest_time)
    }

    /// A perk for the people who checked in to an event, paid from a vault the sponsor funded.
    /// Anyone may pay for the record; the perk ID must be the hash of its settings.
    #[allow(clippy::too_many_arguments)]
    pub fn create_perk(
        ctx: Context<CreatePerk>,
        perk_id: [u8; 16],
        title: String,
        amount: u64,
        max_claims: u32,
        expires_at: i64,
        sponsor: Pubkey,
    ) -> Result<()> {
        instructions::perk::handle_create_perk(ctx, perk_id, title, amount, max_claims, expires_at, sponsor)
    }

    /// Anyone (normally the relayer) claims a perk for an attendee, to the recipient named in the proof.
    pub fn claim_perk(
        ctx: Context<ClaimPerk>,
        proof: [u8; 256],
        root: [u8; 32],
        nullifier: [u8; 32],
        recipient: Pubkey,
    ) -> Result<()> {
        instructions::perk::handle_claim_perk(ctx, proof, root, nullifier, recipient)
    }
}
