//! One profile on its way to the phone: a short description followed by the database file.
use budget_core::store::{sync::SyncCopyIdentity, Store};
use sha2::{Digest, Sha256};
use std::path::Path;

const MARK: &[u8; 4] = b"VSC1";
/// Largest database that is sent. The phone refuses a longer reply.
pub const LIMIT: usize = 64 * 1024 * 1024;

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Description {
    profile_name: String,
    schema_version: i64,
    /// A protected profile's key file, which the phone needs to unlock it with the same password.
    key_file: Option<Vec<u8>>,
    length: usize,
    sha256: [u8; 32],
    /// The phone may change this copy and send the changes back.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    editable: bool,
}

#[cfg(any(mobile, test))]
pub struct Copy {
    pub profile_name: String,
    pub schema_version: i64,
    pub key_file: Option<Vec<u8>>,
    pub database: Vec<u8>,
    pub editable: bool,
}

pub fn encode(profile_name: &str, schema_version: i64, key_file: Option<&[u8]>, database: &[u8], editable: bool) -> Vec<u8> {
    let description = serde_json::to_vec(&Description {
        profile_name: profile_name.into(),
        schema_version,
        key_file: key_file.map(<[u8]>::to_vec),
        length: database.len(),
        sha256: Sha256::digest(database).into(),
        editable,
    })
    .expect("typed JSON");
    [MARK, &(description.len() as u32).to_be_bytes()[..], &description, database].concat()
}

#[cfg(any(mobile, test))]
pub fn decode(bytes: &[u8]) -> Result<Copy, String> {
    let damaged = || "The copy from your computer arrived damaged. Try again.".to_string();
    let rest = bytes.strip_prefix(MARK).ok_or_else(damaged)?;
    let (length, rest) = rest.split_first_chunk::<4>().ok_or_else(damaged)?;
    let (description, database) = rest.split_at_checked(u32::from_be_bytes(*length) as usize).ok_or_else(damaged)?;
    let description: Description = serde_json::from_slice(description).map_err(|_| damaged())?;
    if database.len() != description.length || <[u8; 32]>::from(Sha256::digest(database)) != description.sha256 {
        return Err(damaged());
    }
    Ok(Copy {
        profile_name: description.profile_name,
        schema_version: description.schema_version,
        key_file: description.key_file,
        database: database.to_vec(),
        editable: description.editable,
    })
}

/// Makes the copy beside the live file, reads it and removes it again.
pub fn build(store: &Store, profile_name: &str, db_path: &Path, sync: Option<SyncCopyIdentity>) -> Result<Vec<u8>, String> {
    struct Remove(std::path::PathBuf);
    impl Drop for Remove {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }
    let file = Remove(db_path.with_extension("phone-copy"));
    let _ = std::fs::remove_file(&file.0); // left behind only if the app was stopped mid-copy
                                           // A scope is only issued to a phone that may make changes.
    let editable = sync.is_some();
    match sync {
        Some(identity) => {
            store.export_sync_copy(&file.0, identity, editable)?;
        }
        None => store.export_phone_copy(&file.0)?,
    }
    let database = std::fs::read(&file.0).map_err(|e| e.to_string())?;
    if database.len() > LIMIT {
        return Err("the database is too large to send".into());
    }
    let key_file = if store.is_encrypted() {
        let path = budget_core::protection::keyfile::key_file_path_for(db_path);
        Some(std::fs::read(path).map_err(|e| e.to_string())?)
    } else {
        None
    };
    let schema = store.schema_user_version().map_err(|e| e.to_string())?;
    Ok(encode(profile_name, schema, key_file.as_deref(), &database, editable))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_copy_arrives_as_it_was_sent_and_damage_is_refused() {
        let bytes = encode("Main", 12, Some(b"key file"), b"database bytes", false);
        let copy = decode(&bytes).unwrap();
        assert_eq!((copy.profile_name.as_str(), copy.schema_version), ("Main", 12));
        assert_eq!(copy.key_file.as_deref(), Some(&b"key file"[..]));
        assert_eq!(copy.database, b"database bytes");

        let mut changed = bytes.clone();
        *changed.last_mut().unwrap() ^= 1;
        assert!(decode(&changed).is_err(), "a changed database");
        assert!(decode(&bytes[..bytes.len() - 1]).is_err(), "a cut-off download");
        assert!(decode(b"{\"error\":\"x\"}").is_err());
        assert!(decode(b"VSC1\xff\xff\xff\xff").is_err(), "a description longer than the download");
    }

    #[test]
    fn building_one_leaves_no_file_behind() {
        let dir = std::env::temp_dir().join(format!("copy-build-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("vaultspend.db");
        let store = Store::open(&path).unwrap();
        let before = std::fs::read_dir(&dir).unwrap().count();

        let copy = decode(&build(&store, "Main", &path, None).unwrap()).unwrap();
        assert!(copy.key_file.is_none());
        assert!(copy.database.starts_with(b"SQLite format 3"));
        assert_eq!(copy.schema_version, store.schema_user_version().unwrap());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), before);
    }

    /// Phone editing ships in every build: a copy issued for a phone that may make changes accepts them.
    #[test]
    fn a_copy_issued_for_a_phone_that_may_make_changes_can_be_edited() {
        let pair = crate::mobile::sync::tests::Pair::new("copy-editable");
        let identity = pair.phone.issued_sync_scope().unwrap().unwrap().identity;
        assert!(decode(&build(&pair.mac, "Home", &pair.db, Some(identity)).unwrap()).unwrap().editable);
    }
}
