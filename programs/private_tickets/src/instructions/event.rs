use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::ErrorCode,
    state::{Event, Group},
};

#[derive(Accounts)]
#[instruction(event_id: [u8; 16])]
pub struct CreateEvent<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    pub group: AccountLoader<'info, Group>,
    #[account(
        init,
        payer = host,
        space = 8 + Event::INIT_SPACE,
        seeds = [EVENT_SEED, event_id.as_ref()],
        bump,
    )]
    pub event: Account<'info, Event>,
    pub system_program: Program<'info, System>,
}

#[allow(clippy::too_many_arguments)]
pub fn handle_create_event(
    ctx: Context<CreateEvent>,
    event_id: [u8; 16],
    title: String,
    luma_id: String,
    capacity: u32,
    rsvp_open: i64,
    rsvp_close: i64,
    window_secs: u32,
) -> Result<()> {
    require!(title.len() <= MAX_TITLE_LEN, ErrorCode::TextTooLong);
    require!(luma_id.len() <= MAX_LUMA_ID_LEN, ErrorCode::TextTooLong);
    require!(capacity > 0, ErrorCode::InvalidEventSettings);
    require!(rsvp_open < rsvp_close, ErrorCode::InvalidEventSettings);
    require!(window_secs > 0, ErrorCode::InvalidEventSettings);
    // Fails if the account isn't an initialized Group of this program.
    ctx.accounts.group.load()?;

    let event = &mut ctx.accounts.event;
    event.host = ctx.accounts.host.key();
    event.group = ctx.accounts.group.key();
    event.event_id = event_id;
    event.title = title;
    event.luma_id = luma_id;
    event.capacity = capacity;
    event.rsvp_count = 0;
    event.checkin_count = 0;
    event.rsvp_open = rsvp_open;
    event.rsvp_close = rsvp_close;
    event.door_key = Pubkey::default();
    event.window_secs = window_secs;
    event.bump = ctx.bumps.event;
    Ok(())
}

#[derive(Accounts)]
pub struct SetDoorKey<'info> {
    pub host: Signer<'info>,
    #[account(mut, has_one = host @ ErrorCode::Unauthorized)]
    pub event: Account<'info, Event>,
}

/// Name (or replace, e.g. after losing the door laptop) the door device's Ed25519 key.
pub fn handle_set_door_key(ctx: Context<SetDoorKey>, door_key: Pubkey) -> Result<()> {
    ctx.accounts.event.door_key = door_key;
    Ok(())
}
