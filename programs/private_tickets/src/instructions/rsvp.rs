use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::ErrorCode,
    state::{Event, Group, Marker},
    zk,
};

/// Anyone may pay (normally the relayer): the proof, not the signer, carries the authority.
#[derive(Accounts)]
#[instruction(proof: [u8; 256], root: [u8; 32], nullifier: [u8; 32])]
pub struct Rsvp<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub group: AccountLoader<'info, Group>,
    #[account(mut, has_one = group)]
    pub event: Box<Account<'info, Event>>,
    /// One per member per event: `init` fails if this nullifier already RSVP'd.
    #[account(
        init,
        payer = payer,
        space = 8 + Marker::INIT_SPACE,
        seeds = [NULLIFIER_SEED, event.key().as_ref(), &[KIND_RSVP], nullifier.as_ref()],
        bump,
    )]
    pub marker: Account<'info, Marker>,
    pub system_program: Program<'info, System>,
}

pub fn handle_rsvp(
    ctx: Context<Rsvp>,
    proof: [u8; 256],
    root: [u8; 32],
    nullifier: [u8; 32],
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let event_key = ctx.accounts.event.key();
    let event = &mut ctx.accounts.event;
    require!(
        now >= event.rsvp_open && now <= event.rsvp_close,
        ErrorCode::RegistrationClosed
    );
    require!(event.rsvp_count < event.capacity, ErrorCode::EventFull);

    ctx.accounts.group.load()?.check_root(&root, now)?;

    // The program builds message and scope itself: the proof must be for an RSVP to THIS event.
    let inputs = zk::public_inputs(&root, &nullifier, &zk::msg_rsvp_raw(), &zk::scope_raw(&event_key));
    zk::verify_semaphore_proof(&proof, &inputs)?;

    let marker = &mut ctx.accounts.marker;
    marker.event = event_key;
    marker.kind = KIND_RSVP;
    marker.nullifier = nullifier;
    marker.created_at = now;
    event.rsvp_count += 1;
    Ok(())
}
