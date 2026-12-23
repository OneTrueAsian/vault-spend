//! The phone app's side of keeping in step: send what changed here, then get the computer's copy when
//! there is something new. The app runs this on a timer while it is open, and from Sync now.
use crate::mobile::{
    copy::Copy,
    pairing::{FetchError, Phone, SendError},
    sync::Reply,
};
use budget_core::store::sync::{SyncBatchItem, SyncChoice, SyncEntry, SyncUnsent};

/// What this phone holds now, read before anything is asked of the computer.
pub struct Held {
    pub entries: Vec<SyncEntry>,
    pub copy_id: Option<String>,
}

/// The copy on this phone.
pub trait Local: Sync {
    fn held(&self) -> Result<Held, String>;
    /// Marks what the computer applied. Returns what it held and what is still to send.
    fn acknowledge(&self, reply: &Reply) -> Result<(Vec<SyncBatchItem>, Vec<SyncEntry>), String>;
    fn unsent(&self) -> Result<Vec<SyncUnsent>, String>;
    fn replace(&self, copy: &Copy) -> Result<(), String>;
}

#[derive(Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Synced {
    /// A new copy is in place, so the page has to start again.
    pub replaced: bool,
    /// A new copy has arrived and waits until the person isn't in the middle of something.
    pub ready: bool,
    /// Changes held for a decision, and those waiting behind them.
    pub waiting: Vec<SyncBatchItem>,
    /// Changes the computer can never take, so the person can read them before giving them up.
    pub unsent: Vec<SyncUnsent>,
    /// Something to tell the person who asked for this sync.
    pub note: Option<&'static str>,
}

/// What earlier runs learned. Kept only while the app runs.
#[derive(Default)]
pub struct Memory {
    /// The computer's marker for the copy now on this phone.
    applied: Option<String>,
    /// A copy that has arrived, with the marker and profile it came from.
    staged: Option<(String, String, Copy)>,
    /// The last run that couldn't send everything, so the same changes aren't sent over and over.
    stuck: Option<Stuck>,
    /// The marker of a copy that couldn't be put in place, so it isn't downloaded over and over.
    unusable: Option<String>,
}
struct Stuck {
    version: String,
    changes: Vec<String>,
    answer: Synced,
}

fn ids(entries: &[SyncEntry]) -> Vec<String> {
    entries.iter().map(|e| e.operation_id.clone()).collect()
}

/// `automatic` is the timer: it stays with the profile this phone already has a copy of, only
/// downloads when something changed, and leaves the copy to be put in place by `apply`.
pub async fn run(local: &dyn Local, phone: &Phone, memory: &mut Memory, automatic: bool, choices: Vec<SyncChoice>) -> Result<Synced, String> {
    let mut now = local.held()?;
    let mut open = phone.look().await?;
    let ours = phone.profile()?;
    let elsewhere = |id: &str| automatic && ours.as_deref().is_some_and(|ours| ours != id);
    if elsewhere(&open.id) {
        return Ok(Synced::default());
    }
    let changes = ids(&now.entries);
    let version = open.version.clone().unwrap_or_default();
    if let Some(stuck) = &memory.stuck {
        if automatic && stuck.version == version && stuck.changes == changes {
            return Ok(stuck.answer.clone());
        }
    }
    memory.stuck = None;
    let sent = !now.entries.is_empty();
    if sent {
        // Whatever was on its way predates these changes.
        (memory.applied, memory.staged) = (None, None);
    }
    while !now.entries.is_empty() {
        let changes = ids(&now.entries);
        let answer = match phone.send_changes(&open, std::mem::take(&mut now.entries), choices.clone()).await {
            Ok(reply) => {
                if reply.answers.is_empty() {
                    return Err("Your computer didn't answer for these changes. They are still saved on this phone.".into());
                }
                let (waiting, left) = local.acknowledge(&reply)?;
                // Send again only while that gets somewhere; what is held stays until the person decides.
                if waiting.len() < reply.answers.len() {
                    now.entries = left;
                    continue;
                }
                Synced {
                    waiting,
                    ..Synced::default()
                }
            }
            Err(SendError::NotAdmitted) => Synced {
                unsent: local.unsent()?,
                ..Synced::default()
            },
            Err(SendError::Other(message)) => return Err(message),
        };
        memory.stuck = Some(Stuck {
            version,
            changes,
            answer: answer.clone(),
        });
        return Ok(answer);
    }
    if sent {
        // The changes just sent moved the computer's marker on.
        open = phone.look().await?;
        if elsewhere(&open.id) {
            return Ok(Synced::default());
        }
    }
    let version = open.version.clone().unwrap_or_default();
    if automatic {
        if memory.applied.as_deref() == Some(&version) || memory.unusable.as_deref() == Some(&version) {
            memory.staged = None;
            return Ok(Synced::default());
        }
        if memory.staged.as_ref().is_none_or(|(staged, ..)| *staged != version) {
            let copy = match phone.fetch_copy(&open, now.copy_id).await {
                Ok(copy) => copy,
                // The computer limits how often it hands out copies; the next run asks again.
                Err(FetchError::Busy) => return Ok(Synced::default()),
                Err(FetchError::Other(message)) => return Err(message),
            };
            memory.staged = Some((version, open.id.clone(), copy));
        }
        return Ok(Synced {
            ready: true,
            ..Synced::default()
        });
    }
    if memory.staged.as_ref().is_some_and(|(staged, ..)| *staged == version) {
        return apply(local, phone, memory);
    }
    let note = |note| Synced {
        note: Some(note),
        ..Synced::default()
    };
    if !sent && memory.applied.as_deref() == Some(&version) {
        return Ok(note("This phone is up to date."));
    }
    match phone.fetch_copy(&open, now.copy_id).await {
        Ok(copy) => {
            memory.staged = Some((version, open.id.clone(), copy));
            apply(local, phone, memory)
        }
        // What was sent or decided is saved on the computer, so this is no failure.
        Err(FetchError::Busy) if sent => Ok(note("Your changes were sent. The newest copy arrives in a moment.")),
        Err(error) => Err(error.to_string()),
    }
}

/// Puts a copy that has arrived in place. It refuses, and the copy is dropped, if the person has made
/// changes meanwhile; the next run sends those first.
pub fn apply(local: &dyn Local, phone: &Phone, memory: &mut Memory) -> Result<Synced, String> {
    let Some((version, profile, copy)) = memory.staged.take() else {
        return Ok(Synced::default());
    };
    if let Err(error) = local.replace(&copy) {
        memory.unusable = Some(version);
        return Err(error);
    }
    phone.remember_profile(&profile)?;
    memory.applied = Some(version);
    Ok(Synced {
        replaced: true,
        ..Synced::default()
    })
}
