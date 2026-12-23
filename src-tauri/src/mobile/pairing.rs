//! Pairing the phone app with a computer. The device token is saved with the computer's identity in
//! protected storage and never handed to a screen.
use crate::mobile::{
    certificates::local_hostname,
    client::{ClientError, Computer, PairingText, Reply, Route, Token, send},
    secrets::SecretStore,
    sync::{Reply as Changes, Upload},
};
use budget_core::store::sync::{SyncChoice, SyncEntry};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Saved {
    installation_id: String,
    ipv4: std::net::Ipv4Addr,
    port: u16,
    fingerprint: [u8; 32],
    token: String,
    /// The computer's profile this phone has a copy of, as the computer names it to this phone.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    profile: Option<String>,
}

/// The profile open on the computer, and what's needed to ask about it.
pub struct Open {
    computer: Computer,
    token: String,
    pub id: String,
    /// Changes when the profile's data does. Older computers don't send it.
    pub version: Option<String>,
    csrf: Option<String>,
}

/// `Busy` means the computer handed out a copy a moment ago.
#[derive(Debug, PartialEq, Eq)]
pub enum FetchError {
    Busy,
    Other(String),
}
impl std::fmt::Display for FetchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::Busy => "Your computer sent a copy a moment ago. Wait half a minute, then try again.",
            Self::Other(message) => message,
        })
    }
}
impl From<String> for FetchError {
    fn from(message: String) -> Self {
        Self::Other(message)
    }
}

/// Asks the local network where the computer's `.local` name is now.
fn find_on_network(host: &str, port: u16) -> Option<std::net::Ipv4Addr> {
    use std::net::{SocketAddr, ToSocketAddrs};
    (host, port).to_socket_addrs().ok()?.find_map(|address| match address {
        SocketAddr::V4(v4) if v4.ip().is_private() => Some(*v4.ip()),
        _ => None,
    })
}
pub type Finder = fn(&str, u16) -> Option<std::net::Ipv4Addr>;

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Progress {
    Waiting,
    Paired,
}

/// Why changes couldn't be sent. `NotAdmitted` means the computer can never take these ones.
#[derive(Debug, PartialEq, Eq)]
pub enum SendError {
    NotAdmitted,
    Other(String),
}
impl std::fmt::Display for SendError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::NotAdmitted => "Your computer can't accept these changes. They are still saved on this phone.",
            Self::Other(message) => message,
        })
    }
}
impl From<String> for SendError {
    fn from(message: String) -> Self {
        Self::Other(message)
    }
}
impl From<&str> for SendError {
    fn from(message: &str) -> Self {
        Self::Other(message.into())
    }
}

pub struct Phone {
    store: Arc<dyn SecretStore>,
    /// The request the computer has not approved yet. Kept in memory only.
    pending: Mutex<Option<(Computer, String)>>,
    finder: Finder,
}

const NOT_SAVED: &str = "This phone couldn't save the pairing. Try again.";

fn message(error: ClientError) -> String {
    match error {
        ClientError::PairingText => "That isn't a Vault Spend pairing code. Copy a new one from your computer.",
        ClientError::OldComputer => "Update Vault Spend on your computer, then pair again.",
        ClientError::WrongComputer => "This isn't the computer in the pairing code. Get a new code from your computer.",
        _ => "Your computer couldn't be reached. Keep Vault Spend open on the same Wi-Fi network and try again.",
    }
    .into()
}

fn refused() -> String {
    "The pairing code expired or was refused. Get a new one from your computer.".into()
}

fn field(reply: &Reply, name: &str) -> Option<String> {
    serde_json::from_slice::<serde_json::Value>(&reply.body).ok()?[name]
        .as_str()
        .map(str::to_owned)
}

impl Phone {
    pub fn new(store: Arc<dyn SecretStore>) -> Self {
        Self {
            store,
            pending: Mutex::new(None),
            finder: find_on_network,
        }
    }

    #[cfg(test)]
    pub fn with_finder(mut self, finder: Finder) -> Self {
        self.finder = finder;
        self
    }

    fn pending(&self) -> std::sync::MutexGuard<'_, Option<(Computer, String)>> {
        self.pending.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Asks the computer for access. Someone then has to approve it there.
    pub async fn begin(&self, pairing: PairingText, label: &str) -> Result<(), String> {
        *self.pending() = None;
        let body = serde_json::json!({"code": pairing.code, "label": label.trim()}).to_string();
        let reply = send(&pairing.computer, None, Route::Redeem { body }).await.map_err(message)?;
        let claim = field(&reply, "claim").filter(|_| reply.status == 202).ok_or_else(refused)?;
        *self.pending() = Some((pairing.computer, claim));
        Ok(())
    }

    pub async fn check(&self) -> Result<Progress, String> {
        let (computer, claim) = self.pending().clone().ok_or_else(refused)?;
        let body = serde_json::json!({"claim": claim}).to_string();
        let reply = send(&computer, None, Route::Complete { body }).await.map_err(message)?;
        match (reply.status, &reply.token) {
            (409, _) => Ok(Progress::Waiting),
            (200, Token::Set(token)) => {
                let saved = Saved {
                    installation_id: computer.installation_id,
                    ipv4: computer.ipv4,
                    port: computer.port,
                    fingerprint: computer.fingerprint,
                    token: token.clone(),
                    profile: None,
                };
                self.save(&saved)?;
                *self.pending() = None;
                Ok(Progress::Paired)
            }
            _ => {
                *self.pending() = None;
                Err(refused())
            }
        }
    }

    fn read_saved(&self) -> Result<Option<Saved>, String> {
        let Some(bytes) = self.store.read()?.filter(|bytes| !bytes.is_empty()) else {
            return Ok(None);
        };
        Ok(Some(
            serde_json::from_slice(&bytes).map_err(|_| "The saved pairing couldn't be read. Pair again.")?,
        ))
    }

    fn save(&self, saved: &Saved) -> Result<(), String> {
        let bytes = zeroize::Zeroizing::new(serde_json::to_vec(saved).map_err(|_| NOT_SAVED)?);
        self.store.write(&bytes).map_err(|_| NOT_SAVED.into())
    }

    fn saved(&self) -> Result<Option<(Computer, String)>, String> {
        Ok(self.read_saved()?.map(|saved| {
            let computer = Computer {
                installation_id: saved.installation_id,
                ipv4: saved.ipv4,
                port: saved.port,
                fingerprint: saved.fingerprint,
            };
            (computer, saved.token)
        }))
    }

    pub fn paired(&self) -> Result<bool, String> {
        Ok(self.saved()?.is_some())
    }

    pub fn profile(&self) -> Result<Option<String>, String> {
        Ok(self.read_saved()?.and_then(|saved| saved.profile))
    }

    pub fn remember_profile(&self, id: &str) -> Result<(), String> {
        let Some(mut saved) = self.read_saved()? else { return Ok(()) };
        if saved.profile.as_deref() == Some(id) {
            return Ok(());
        }
        saved.profile = Some(id.into());
        self.save(&saved)
    }

    /// Asks the computer for its status. A computer that has moved to another address on the network
    /// is looked for by name; the certificate check is the same wherever it answers from.
    async fn status(&self) -> Result<(Computer, String, Reply), String> {
        let (computer, token) = self.saved()?.ok_or("Pair with your computer first.")?;
        let failed = match send(&computer, Some(&token), Route::Status).await {
            Ok(reply) => return Ok((computer, token, reply)),
            Err(failed) => failed,
        };
        if failed != ClientError::Unreachable {
            return Err(message(failed));
        }
        let (finder, host, port) = (self.finder, local_hostname(&computer.installation_id), computer.port);
        let found = tokio::task::spawn_blocking(move || finder(&host, port)).await.ok().flatten();
        let Some(ipv4) = found.filter(|ipv4| *ipv4 != computer.ipv4) else {
            return Err(message(failed));
        };
        let moved = Computer { ipv4, ..computer };
        let reply = send(&moved, Some(&token), Route::Status).await.map_err(message)?;
        if let Some(mut saved) = self.read_saved()? {
            saved.ipv4 = ipv4;
            self.save(&saved)?;
        }
        Ok((moved, token, reply))
    }

    /// The profile that is open on the computer.
    pub async fn look(&self) -> Result<Open, String> {
        let (computer, token, status) = self.status().await?;
        if status.status == 401 {
            return Err("Your computer no longer recognizes this phone. Pair again.".into());
        }
        let body: serde_json::Value = serde_json::from_slice(&status.body).unwrap_or_default();
        let open = body["profiles"]
            .as_array()
            .and_then(|profiles| profiles.iter().find(|p| p["refreshable"] == true))
            .ok_or("Open and unlock your profile on your computer, then try again.")?;
        Ok(Open {
            computer,
            token,
            id: open["id"].as_str().ok_or("Your computer's answer couldn't be read. Try again.")?.into(),
            version: open["version"].as_str().map(str::to_owned),
            csrf: body["csrf"].as_str().map(str::to_owned),
        })
    }

    /// Downloads that profile. `held` names the copy this phone has now.
    pub async fn fetch_copy(&self, open: &Open, held: Option<String>) -> Result<crate::mobile::copy::Copy, FetchError> {
        let mut route = Route::parse(&format!("/api/copy/{}", open.id), None, None).map_err(message)?;
        if let Route::Copy { held: slot, .. } = &mut route {
            *slot = held;
        }
        let reply = send(&open.computer, Some(&open.token), route).await.map_err(message)?;
        match reply.status {
            200 => Ok(crate::mobile::copy::decode(&reply.body)?),
            429 => Err(FetchError::Busy),
            _ => Err(FetchError::Other(
                "Your computer didn't send the copy. Keep your profile open there and try again.".into(),
            )),
        }
    }

    /// Sends changes made on this phone, and any decisions about held ones, and returns what the
    /// computer did with each.
    pub async fn send_changes(&self, open: &Open, entries: Vec<SyncEntry>, choices: Vec<SyncChoice>) -> Result<Changes, SendError> {
        let body = serde_json::to_string(&Upload { entries, choices }).map_err(|_| SendError::from("This phone couldn't prepare its changes."))?;
        let route = Route::Changes {
            id: open.id.clone(),
            body,
            csrf: open.csrf.clone().ok_or_else(refused)?,
        };
        let reply = send(&open.computer, Some(&open.token), route).await.map_err(message)?;
        if reply.status == 200 {
            return serde_json::from_slice(&reply.body).map_err(|_| "Your computer's answer couldn't be read. Try again.".into());
        }
        Err(match field(&reply, "error").as_deref() {
            Some("sync_not_admitted") => SendError::NotAdmitted,
            Some("sync_not_allowed") => "Your computer isn't accepting changes from this phone.".into(),
            Some("sync_update_needed") => "Update Vault Spend on both devices, then sync again.".into(),
            Some("sync_backup_failed") => "Your computer couldn't make a backup first, so nothing was changed.".into(),
            _ => "Your computer couldn't apply the changes. They are still saved on this phone.".into(),
        })
    }

    /// Removes the pairing from this phone first, then tells the computer if it can be reached.
    /// Returns whether the computer was told.
    pub async fn forget(&self) -> Result<bool, String> {
        *self.pending() = None;
        let saved = self.saved();
        self.store.write(&[]).map_err(|_| "The pairing couldn't be removed from this phone.")?;
        let Ok(Some((computer, token))) = saved else {
            return Ok(false);
        };
        let Ok(status) = send(&computer, Some(&token), Route::Status).await else {
            return Ok(false);
        };
        let Some(csrf) = field(&status, "csrf") else {
            return Ok(false);
        };
        let reply = send(&computer, Some(&token), Route::Logout { csrf }).await;
        Ok(reply.is_ok_and(|reply| reply.status == 200))
    }
}
