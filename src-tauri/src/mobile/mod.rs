//! The phone-access service, one concern per file: `server` (HTTPS listener and assets), `api` (the
//! authenticated routes), `bootstrap` (guided setup page, embedded from `setup/`), `certificates`,
//! `devices` (pairing and grants), `copy` (a whole profile for the phone app), `version` (whether it has
//! changed), `discovery` and `secrets`. The Tauri command adapters over these
//! stay in `mobile_commands.rs`.

pub(crate) mod admission;
pub(crate) mod api;
pub(crate) mod bootstrap;
pub(crate) mod certificates;
/// Used by the phone build; desktop builds compile it only to test it against the real server.
#[cfg(any(mobile, test))]
pub(crate) mod client;
pub(crate) mod copy;
pub(crate) mod devices;
pub(crate) mod discovery;
#[cfg(any(mobile, test))]
pub(crate) mod install;
#[cfg(any(mobile, test))]
pub(crate) mod pairing;
#[cfg(any(mobile, test))]
pub(crate) mod phone_sync;
#[cfg(debug_assertions)]
pub(crate) mod race;
pub(crate) mod secrets;
pub(crate) mod server;
pub(crate) mod sync;
pub(crate) mod version;
