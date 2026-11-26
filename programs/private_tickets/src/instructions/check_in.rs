use anchor_lang::prelude::*;
use solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked};

use crate::{
    constants::*,
    door,
    error::ErrorCode,
    state::{Event, Group, Marker},
    zk,
};

/// Anyone may pay (normally the relayer). The transaction must be
/// `[…, Ed25519 verification of the door's signature on this ticket, check_in]`.
#[derive(Accounts)]
#[instruction(proof: [u8; 256], root: [u8; 32], nullifier: [u8; 32])]
pub struct CheckIn<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub group: AccountLoader<'info, Group>,
    #[account(mut, has_one = group)]
    pub event: Box<Account<'info, Event>>,
    /// The member's RSVP: the check-in proof uses the event's scope, so its nullifier is the
    /// RSVP's nullifier. Fails with AccountNotInitialized if this nullifier never RSVP'd.
    #[account(
        seeds = [NULLIFIER_SEED, event.key().as_ref(), &[KIND_RSVP], nullifier.as_ref()],
        bump,
    )]
    pub rsvp_marker: Account<'info, Marker>,
    /// One entry per ticket: `init` fails if this nullifier already checked in.
    #[account(
        init,
        payer = payer,
        space = 8 + Marker::INIT_SPACE,
        seeds = [NULLIFIER_SEED, event.key().as_ref(), &[KIND_CHECKIN], nullifier.as_ref()],
        bump,
    )]
    pub checkin_marker: Account<'info, Marker>,
    /// CHECK: the Instructions sysvar, pinned by address (a look-alike account is rejected here,
    /// and the sysvar loaders check the address again).
    #[account(address = solana_instructions_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_check_in(
    ctx: Context<CheckIn>,
    proof: [u8; 256],
    root: [u8; 32],
    nullifier: [u8; 32],
    guest_time: i64,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let event_key = ctx.accounts.event.key();
    let event = &mut ctx.accounts.event;
    require!(event.door_key != Pubkey::default(), ErrorCode::DoorKeyNotSet);

    // The instruction right before this one must be the Ed25519 check of the door's signature.
    // If it's there, the runtime has already verified the signature (or the transaction failed).
    let ixs = ctx.accounts.instructions.to_account_info();
    let current = load_current_index_checked(&ixs)? as usize;
    require!(current > 0, ErrorCode::MissingDoorSignature);
    let prev = load_instruction_at_checked(current - 1, &ixs)?;
    require!(
        prev.program_id == solana_sdk_ids::ed25519_program::ID,
        ErrorCode::MissingDoorSignature
    );
    let scan = door::parse_ed25519_door_ix(&prev.data)?;
    require!(scan.signer == event.door_key, ErrorCode::WrongDoorKey);
    require!(scan.event == event_key, ErrorCode::WrongDoorEvent);
    require!(scan.nullifier == nullifier, ErrorCode::WrongDoorTicket);

    // The door signs when it scans, so its time is "now", give or take clock drift.
    let door_age = now.saturating_sub(scan.unix_time);
    require!(
        door_age <= DOOR_CLOCK_SKEW_SECS && -door_age <= DOOR_CLOCK_SKEW_SECS,
        ErrorCode::DoorCodeExpired
    );
    // The guest's ticket code lives `window_secs` (plus drift), so a screenshot goes stale.
    let guest_age = now.saturating_sub(guest_time);
    require!(
        guest_age <= event.window_secs as i64 + DOOR_CLOCK_SKEW_SECS && -guest_age <= DOOR_CLOCK_SKEW_SECS,
        ErrorCode::GuestCodeExpired
    );

    ctx.accounts.group.load()?.check_root(&root, now)?;

    // Same scope as the RSVP (so the same nullifier: the ticket); the message is the time the
    // guest made the proof, checked for freshness above.
    let inputs = zk::public_inputs(&root, &nullifier, &zk::msg_checkin_raw(guest_time), &zk::scope_raw(&event_key));
    zk::verify_semaphore_proof(&proof, &inputs)?;

    let marker = &mut ctx.accounts.checkin_marker;
    marker.event = event_key;
    marker.kind = KIND_CHECKIN;
    marker.nullifier = nullifier;
    marker.created_at = now;
    event.checkin_count += 1;
    Ok(())
}
