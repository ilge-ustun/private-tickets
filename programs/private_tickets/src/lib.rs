pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;
pub mod zk;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("8NTpuydV31kcWpyJLej6GbGbSbvfekEyUtjb7ievEtw5");

#[program]
pub mod private_tickets {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        crate::instructions::initialize::handle_initialize(ctx)
    }

    pub fn increment(ctx: Context<Increment>) -> Result<()> {
        crate::instructions::increment::handle_increment(ctx)
    }

    /// M0 compile gate only (removed in M2): proves groth16-solana links into the SBF program.
    pub fn verify_stub(
        _ctx: Context<VerifyStub>,
        proof: [u8; 256],
        public_inputs: [[u8; 32]; 4],
    ) -> Result<()> {
        crate::zk::verify_semaphore_proof(&proof, &public_inputs)
    }
}

#[derive(Accounts)]
pub struct VerifyStub {}
