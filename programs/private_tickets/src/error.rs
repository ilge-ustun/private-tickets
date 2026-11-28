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
    // Check-in (M4). New codes go at the end so existing ones keep their numbers.
    #[msg("The host hasn't registered a door device for this event")]
    DoorKeyNotSet,
    #[msg("The door code's signature check must come right before check-in")]
    MissingDoorSignature,
    #[msg("The door signature check isn't in the expected form")]
    InvalidDoorSignature,
    #[msg("The door code was signed by a key that isn't this event's door")]
    WrongDoorKey,
    #[msg("The door code is for a different event")]
    WrongDoorEvent,
    #[msg("The door scan is too old, or from the future")]
    DoorCodeExpired,
    // Perks. New codes go at the end so existing ones keep their numbers.
    #[msg("Invalid perk settings")]
    InvalidPerkSettings,
    #[msg("Not the expected token account or mint")]
    InvalidTokenAccount,
    #[msg("The perk's vault holds less than amount × max claims")]
    VaultUnderfunded,
    #[msg("This perk has expired")]
    PerkExpired,
    #[msg("All of this perk has been claimed")]
    PerkExhausted,
    // Door scans the guest (check-in v2).
    #[msg("The door's signature is for a different ticket")]
    WrongDoorTicket,
    #[msg("The guest's ticket code is too old, or from the future")]
    GuestCodeExpired,
    #[msg("The perk ID doesn't match its settings")]
    InvalidPerkId,
    // Group names.
    #[msg("A group name can't be empty, start or end with a space, or contain control characters")]
    InvalidGroupName,
}
