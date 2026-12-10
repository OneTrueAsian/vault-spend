//! Pairing the phone app with a computer. The device token is saved with the computer's identity in
//! protected storage and never handed to a screen.
use crate::mobile::{
    client::{send, ClientError, Computer, PairingText, Reply, Route, Token},
    secrets::SecretStore,
};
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
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Progress {
    Waiting,
    Paired,
}

pub struct Phone {
    store: Arc<dyn SecretStore>,
    /// The request the computer has not approved yet. Kept in memory only.
    pending: Mutex<Option<(Computer, String)>>,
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
        }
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
                };
                let bytes = zeroize::Zeroizing::new(serde_json::to_vec(&saved).map_err(|_| NOT_SAVED)?);
                self.store.write(&bytes).map_err(|_| NOT_SAVED)?;
                *self.pending() = None;
                Ok(Progress::Paired)
            }
            _ => {
                *self.pending() = None;
                Err(refused())
            }
        }
    }

    fn saved(&self) -> Result<Option<(Computer, String)>, String> {
        let Some(bytes) = self.store.read()?.filter(|bytes| !bytes.is_empty()) else {
            return Ok(None);
        };
        let saved: Saved = serde_json::from_slice(&bytes).map_err(|_| "The saved pairing couldn't be read. Pair again.")?;
        let computer = Computer {
            installation_id: saved.installation_id,
            ipv4: saved.ipv4,
            port: saved.port,
            fingerprint: saved.fingerprint,
        };
        Ok(Some((computer, saved.token)))
    }

    pub fn paired(&self) -> Result<bool, String> {
        Ok(self.saved()?.is_some())
    }

    /// Downloads the profile that is open on the computer.
    pub async fn fetch_copy(&self) -> Result<crate::mobile::copy::Copy, String> {
        let (computer, token) = self.saved()?.ok_or("Pair with your computer first.")?;
        let status = send(&computer, Some(&token), Route::Status).await.map_err(message)?;
        if status.status == 401 {
            return Err("Your computer no longer recognizes this phone. Pair again.".into());
        }
        let body: serde_json::Value = serde_json::from_slice(&status.body).unwrap_or_default();
        let open = body["profiles"]
            .as_array()
            .and_then(|profiles| profiles.iter().find(|p| p["refreshable"] == true))
            .and_then(|p| p["id"].as_str())
            .ok_or("Open and unlock your profile on your computer, then try again.")?;
        let route = Route::parse(&format!("/api/copy/{open}"), None, None).map_err(message)?;
        let reply = send(&computer, Some(&token), route).await.map_err(message)?;
        if reply.status != 200 {
            return Err("Your computer didn't send the copy. Keep your profile open there and try again.".into());
        }
        crate::mobile::copy::decode(&reply.body)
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
