use anchor_lang::prelude::*;

#[error_code]
pub enum ErrorCode {
    #[msg("Only the authorized key can do this")]
    Unauthorized,
    #[msg("The zero-knowledge proof is invalid")]
    InvalidProof,
    #[msg("The proof's group root is not the current root or a recent one")]
    UnknownRoot,
    #[msg("The proof's group root was replaced too long ago")]
    RootExpired,
    #[msg("Commitment or root is not a non-zero field element")]
    InvalidFieldElement,
    #[msg("No commitments given")]
    NoCommitments,
    #[msg("The group is full")]
    GroupFull,
    #[msg("No member at this index")]
    NoSuchMember,
    #[msg("Registration for this event is not open")]
    RegistrationClosed,
    #[msg("The event is full")]
    EventFull,
    #[msg("Invalid event settings")]
    InvalidEventSettings,
    #[msg("Title or Luma ID too long")]
    TextTooLong,
}
