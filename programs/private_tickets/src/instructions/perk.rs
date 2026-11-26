//! Perks: a sponsor funds a vault with tokens (e.g. devnet USDC), and each person who checked in to
//! the event claims `amount` once, to a wallet they name, without saying who they are.
//! The sponsor may fund the vault first (e.g. from a Pollar wallet, which can pay but can't sign
//! program instructions) and let anyone, normally the relayer, write the perk record afterwards:
//! the perk's ID is a hash of all its settings, so a funded vault can only ever belong to exactly
//! the settings the sponsor paid for. Nobody can front-run the record with other ones.
//! The proof uses the event's scope (so its nullifier is the person's ticket) and the message
//! keccak("ptix:perk:v1" ‖ perk ‖ recipient), so a relayer can't redirect the payout.
use anchor_lang::{
    prelude::*,
    solana_program::{
        instruction::{AccountMeta, Instruction},
        program::invoke_signed,
    },
};

use crate::{
    constants::*,
    error::ErrorCode,
    state::{Event, Group, Marker, Perk, PerkClaim},
    zk,
};

// SPL Token account layouts (classic program): Mint is 82 bytes, Account is 165 bytes.
const MINT_LEN: usize = 82;
const MINT_INITIALIZED_AT: usize = 45;
const TOKEN_ACCOUNT_LEN: usize = 165;
const TOKEN_STATE_AT: usize = 108; // 1 = initialized, 2 = frozen
const SPL_TRANSFER: u8 = 3;

pub const DOMAIN_PERK_ID: &[u8] = b"ptix:perk-id:v1";

/// keccak("ptix:perk-id:v1" ‖ event ‖ sponsor ‖ mint ‖ amount (u64 LE) ‖ max_claims (u32 LE) ‖
/// expires_at (i64 LE) ‖ title)[..16]: the perk's ID, committing to every setting.
pub fn perk_id_for(
    event: &Pubkey,
    sponsor: &Pubkey,
    mint: &Pubkey,
    amount: u64,
    max_claims: u32,
    expires_at: i64,
    title: &str,
) -> [u8; 16] {
    let h = zk::keccak(&[
        DOMAIN_PERK_ID,
        event.as_ref(),
        sponsor.as_ref(),
        mint.as_ref(),
        &amount.to_le_bytes(),
        &max_claims.to_le_bytes(),
        &expires_at.to_le_bytes(),
        title.as_bytes(),
    ]);
    let mut id = [0u8; 16];
    id.copy_from_slice(&h[..16]);
    id
}

struct TokenAccount {
    mint: Pubkey,
    owner: Pubkey,
    amount: u64,
}

/// Read a classic SPL token account (initialized, not frozen) without extra crates.
fn read_token_account(acc: &AccountInfo) -> Result<TokenAccount> {
    require_keys_eq!(*acc.owner, TOKEN_PROGRAM_ID, ErrorCode::InvalidTokenAccount);
    let data = acc.try_borrow_data()?;
    require!(data.len() == TOKEN_ACCOUNT_LEN && data[TOKEN_STATE_AT] == 1, ErrorCode::InvalidTokenAccount);
    Ok(TokenAccount {
        mint: Pubkey::try_from(&data[0..32]).unwrap(),
        owner: Pubkey::try_from(&data[32..64]).unwrap(),
        amount: u64::from_le_bytes(data[64..72].try_into().unwrap()),
    })
}

fn associated_token_address(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[owner.as_ref(), TOKEN_PROGRAM_ID.as_ref(), mint.as_ref()], &ATA_PROGRAM_ID).0
}

/// Create a perk for the event's attendees. The vault (the perk's associated token account) must
/// already hold `amount × max_claims`. Anyone may pay for the record (the sponsor, or the relayer
/// after the sponsor funded the vault); `sponsor` is recorded, and the ID must match the settings.
#[derive(Accounts)]
#[instruction(perk_id: [u8; 16])]
pub struct CreatePerk<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub event: Box<Account<'info, Event>>,
    #[account(
        init,
        payer = payer,
        space = 8 + Perk::INIT_SPACE,
        seeds = [PERK_SEED, perk_id.as_ref()],
        bump,
    )]
    pub perk: Box<Account<'info, Perk>>,
    /// CHECK: a classic SPL Token mint (owner and layout checked in the handler).
    pub mint: UncheckedAccount<'info>,
    /// CHECK: must be the perk's associated token account for `mint` (checked in the handler).
    pub vault: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_perk(
    ctx: Context<CreatePerk>,
    perk_id: [u8; 16],
    title: String,
    amount: u64,
    max_claims: u32,
    expires_at: i64,
    sponsor: Pubkey,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(title.len() <= MAX_TITLE_LEN, ErrorCode::TextTooLong);
    let event_key = ctx.accounts.event.key();
    let mint_key = ctx.accounts.mint.key();
    require!(
        perk_id == perk_id_for(&event_key, &sponsor, &mint_key, amount, max_claims, expires_at, &title),
        ErrorCode::InvalidPerkId
    );
    require!(amount > 0 && max_claims > 0 && expires_at > now, ErrorCode::InvalidPerkSettings);
    let total = amount.checked_mul(max_claims as u64).ok_or(ErrorCode::InvalidPerkSettings)?;

    let mint = &ctx.accounts.mint;
    require_keys_eq!(*mint.owner, TOKEN_PROGRAM_ID, ErrorCode::InvalidTokenAccount);
    {
        let data = mint.try_borrow_data()?;
        require!(data.len() == MINT_LEN && data[MINT_INITIALIZED_AT] == 1, ErrorCode::InvalidTokenAccount);
    }

    let perk_key = ctx.accounts.perk.key();
    let vault = &ctx.accounts.vault;
    require_keys_eq!(vault.key(), associated_token_address(&perk_key, &mint.key()), ErrorCode::InvalidTokenAccount);
    let v = read_token_account(vault)?;
    require!(v.mint == mint.key() && v.owner == perk_key, ErrorCode::InvalidTokenAccount);
    require!(v.amount >= total, ErrorCode::VaultUnderfunded);

    let perk = &mut ctx.accounts.perk;
    perk.sponsor = sponsor;
    perk.event = event_key;
    perk.perk_id = perk_id;
    perk.title = title;
    perk.mint = mint.key();
    perk.vault = vault.key();
    perk.amount = amount;
    perk.max_claims = max_claims;
    perk.claims = 0;
    perk.expires_at = expires_at;
    perk.bump = ctx.bumps.perk;
    Ok(())
}

/// Anyone (normally the relayer) claims a perk for an attendee. The recipient's token account
/// must exist (the relayer creates it in the same transaction, before this instruction).
#[derive(Accounts)]
#[instruction(proof: [u8; 256], root: [u8; 32], nullifier: [u8; 32])]
pub struct ClaimPerk<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub group: AccountLoader<'info, Group>,
    #[account(has_one = group)]
    pub event: Box<Account<'info, Event>>,
    #[account(mut, has_one = event, has_one = vault)]
    pub perk: Box<Account<'info, Perk>>,
    /// Only people who checked in: fails with AccountNotInitialized if this ticket didn't.
    #[account(
        seeds = [NULLIFIER_SEED, event.key().as_ref(), &[KIND_CHECKIN], nullifier.as_ref()],
        bump,
    )]
    pub checkin_marker: Account<'info, Marker>,
    /// One claim per ticket: `init` fails if this nullifier already claimed this perk.
    #[account(
        init,
        payer = payer,
        space = 8 + PerkClaim::INIT_SPACE,
        seeds = [PERK_CLAIM_SEED, perk.key().as_ref(), nullifier.as_ref()],
        bump,
    )]
    pub claim: Account<'info, PerkClaim>,
    /// CHECK: the perk's vault (has_one above); the token program checks the transfer.
    #[account(mut)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: a token account of `perk.mint` owned by `recipient` (checked in the handler).
    #[account(mut)]
    pub recipient_token: UncheckedAccount<'info>,
    /// CHECK: the SPL Token program, pinned by address.
    #[account(address = TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_claim_perk(
    ctx: Context<ClaimPerk>,
    proof: [u8; 256],
    root: [u8; 32],
    nullifier: [u8; 32],
    recipient: Pubkey,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let perk_key = ctx.accounts.perk.key();
    let event_key = ctx.accounts.event.key();
    let perk = &mut ctx.accounts.perk;
    require!(now <= perk.expires_at, ErrorCode::PerkExpired);
    require!(perk.claims < perk.max_claims, ErrorCode::PerkExhausted);

    let dest = read_token_account(&ctx.accounts.recipient_token)?;
    require!(dest.mint == perk.mint && dest.owner == recipient, ErrorCode::InvalidTokenAccount);

    ctx.accounts.group.load()?.check_root(&root, now)?;
    // The event's scope (the attendee's ticket nullifier); the message names this perk and the
    // recipient, so the proof can't be replayed for another perk or redirected to another wallet.
    let inputs = zk::public_inputs(&root, &nullifier, &zk::msg_perk_raw(&perk_key, &recipient), &zk::scope_raw(&event_key));
    zk::verify_semaphore_proof(&proof, &inputs)?;

    // Pay out: SPL Token Transfer from the vault, signed by the perk PDA.
    let mut data = vec![SPL_TRANSFER];
    data.extend_from_slice(&perk.amount.to_le_bytes());
    let transfer = Instruction {
        program_id: TOKEN_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(ctx.accounts.vault.key(), false),
            AccountMeta::new(ctx.accounts.recipient_token.key(), false),
            AccountMeta::new_readonly(perk_key, true),
        ],
        data,
    };
    invoke_signed(
        &transfer,
        &[
            ctx.accounts.vault.to_account_info(),
            ctx.accounts.recipient_token.to_account_info(),
            perk.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
        ],
        &[&[PERK_SEED, perk.perk_id.as_ref(), &[perk.bump]]],
    )?;

    let claim = &mut ctx.accounts.claim;
    claim.perk = perk_key;
    claim.nullifier = nullifier;
    claim.recipient = recipient;
    claim.created_at = now;
    perk.claims += 1;
    Ok(())
}
