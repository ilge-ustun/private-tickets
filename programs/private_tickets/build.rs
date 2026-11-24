//! Build script: turns the Semaphore V4 depth-10 verifying key (snarkjs JSON from the
//! 2024 trusted-setup ceremony, artifacts 4.13.0) into a Rust constant.
//!
//! Runs on the host only. `groth16-solana`'s `circom-vk` feature is a build-dependency,
//! so its std/serde code never reaches the on-chain program.

use std::{env, fs, path::PathBuf};

use groth16_solana::vk::{
    circom::generate_vk_file,
    setup::{ProvingKeySource, SetupKind},
};

fn main() {
    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let vk_json = manifest.join("vk/semaphore-10.json");
    let zkey_sha = manifest.join("vk/zkey.sha256");
    println!("cargo:rerun-if-changed={}", vk_json.display());
    println!("cargo:rerun-if-changed={}", zkey_sha.display());

    // SHA-256 of semaphore-10.zkey (the proving key this vk belongs to), pinned in the repo.
    let hex = fs::read_to_string(&zkey_sha).expect("read vk/zkey.sha256");
    let hex = hex.trim();
    assert_eq!(hex.len(), 64, "vk/zkey.sha256 must hold 64 hex characters");
    let mut sha = [0u8; 32];
    for (i, byte) in sha.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).expect("hex digit");
    }

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));
    // Production: keys from a multi-party ceremony (delta != gamma); the generator refuses
    // a key that never had a phase-2 contribution.
    generate_vk_file(
        &vk_json,
        &out_dir,
        "semaphore_vk10.rs",
        SetupKind::Production,
        ProvingKeySource::Sha256(sha),
    )
    .expect("generate verifying key");
}
