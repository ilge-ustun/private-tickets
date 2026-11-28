use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::ErrorCode,
    state::{Group, GroupInfo},
};

/// The client creates the group account at full size in the same transaction
/// (SystemProgram.createAccount, owner = this program); `zero` checks it's still blank.
#[derive(Accounts)]
pub struct CreateGroup<'info> {
    pub issuer: Signer<'info>,
    #[account(zero)]
    pub group: AccountLoader<'info, Group>,
}

pub fn handle_create_group(ctx: Context<CreateGroup>) -> Result<()> {
    let mut group = ctx.accounts.group.load_init()?;
    group.issuer = ctx.accounts.issuer.key();
    Ok(())
}

/// The issuer sets or changes the group's name. The first call creates the name account
/// (the issuer pays its rent); later calls overwrite the name.
#[derive(Accounts)]
pub struct SetGroupName<'info> {
    #[account(mut)]
    pub issuer: Signer<'info>,
    #[account(has_one = issuer @ ErrorCode::Unauthorized)]
    pub group: AccountLoader<'info, Group>,
    #[account(
        init_if_needed,
        payer = issuer,
        space = 8 + GroupInfo::INIT_SPACE,
        seeds = [GROUP_INFO_SEED, group.key().as_ref()],
        bump,
    )]
    pub group_info: Account<'info, GroupInfo>,
    pub system_program: Program<'info, System>,
}

pub fn handle_set_group_name(ctx: Context<SetGroupName>, name: String) -> Result<()> {
    require!(name.len() <= MAX_GROUP_NAME_LEN, ErrorCode::TextTooLong);
    require!(
        !name.trim().is_empty() && name.trim().len() == name.len() && !name.chars().any(char::is_control),
        ErrorCode::InvalidGroupName
    );
    let info = &mut ctx.accounts.group_info;
    info.group = ctx.accounts.group.key();
    info.name = name;
    info.bump = ctx.bumps.group_info;
    Ok(())
}

#[derive(Accounts)]
pub struct UpdateMembers<'info> {
    pub issuer: Signer<'info>,
    #[account(mut, has_one = issuer @ ErrorCode::Unauthorized)]
    pub group: AccountLoader<'info, Group>,
}

/// Append commitments and post the new root (computed off-chain with @semaphore-protocol/group).
pub fn handle_add_members(
    ctx: Context<UpdateMembers>,
    commitments: Vec<[u8; 32]>,
    new_root: [u8; 32],
) -> Result<()> {
    require!(!commitments.is_empty(), ErrorCode::NoCommitments);
    let now = Clock::get()?.unix_timestamp;
    let mut group = ctx.accounts.group.load_mut()?;
    let start = group.member_count as usize;
    require!(start + commitments.len() <= GROUP_CAPACITY, ErrorCode::GroupFull);
    for (i, c) in commitments.iter().enumerate() {
        require!(is_nonzero_field_element(c), ErrorCode::InvalidFieldElement);
        group.commitments[start + i] = *c;
    }
    group.member_count = (start + commitments.len()) as u32;
    group.post_root(new_root, now)
}

/// Remove a member by setting its leaf to zero (as Semaphore's Group.removeMember does) and post
/// the new root. Their old proofs keep working only until the old root expires.
pub fn handle_remove_member(
    ctx: Context<UpdateMembers>,
    index: u32,
    new_root: [u8; 32],
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let mut group = ctx.accounts.group.load_mut()?;
    let i = index as usize;
    require!(i < group.member_count as usize, ErrorCode::NoSuchMember);
    require!(group.commitments[i] != [0u8; 32], ErrorCode::NoSuchMember);
    group.commitments[i] = [0u8; 32];
    group.post_root(new_root, now)
}
