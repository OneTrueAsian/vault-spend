//! Installation-local secrets. No plaintext fallback and no financial database dependency.
use std::path::PathBuf;
use zeroize::Zeroizing;

pub trait SecretStore: Send + Sync {
    fn lock(&self) -> Option<std::sync::MutexGuard<'_, ()>> {
        None
    }
    fn read(&self) -> Result<Option<Zeroizing<Vec<u8>>>, String>;
    fn write(&self, bytes: &[u8]) -> Result<(), String>;
}
/// Holds what the system store last gave. macOS can ask for the login password on every Keychain
/// read, and these keys are read on every phone request and status check, so one answer per run is kept.
#[cfg(any(target_os = "macos", test))]
type Answer = Result<Option<Zeroizing<Vec<u8>>>, String>;
#[cfg(any(target_os = "macos", test))]
#[derive(Default)]
struct Remembered(std::sync::Mutex<Option<Answer>>);
#[cfg(any(target_os = "macos", test))]
impl Remembered {
    /// A refusal is kept too, so that saying no is not followed by the same question again.
    fn read(&self, load: impl FnOnce() -> Result<Option<Zeroizing<Vec<u8>>>, String>) -> Result<Option<Zeroizing<Vec<u8>>>, String> {
        self.0.lock().unwrap_or_else(|p| p.into_inner()).get_or_insert_with(load).clone()
    }
    fn write(&self, bytes: &[u8], save: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
        let mut kept = self.0.lock().unwrap_or_else(|p| p.into_inner());
        let saved = save();
        // After a failed save the system may hold either value, so it is asked again.
        *kept = saved.is_ok().then(|| Ok(Some(Zeroizing::new(bytes.to_vec()))));
        saved
    }
}

#[derive(Clone)]
pub struct OsSecrets {
    path: PathBuf,
    #[cfg(target_os = "macos")]
    remembered: std::sync::Arc<Remembered>,
    lock: std::sync::Arc<std::sync::Mutex<()>>,
}
impl OsSecrets {
    fn marker(&self) -> PathBuf {
        self.path.with_extension("identity-created")
    }
    fn mark_created(&self) -> Result<(), String> {
        if !self.marker().exists() {
            budget_core::fsutil::write_atomic(&self.marker(), b"1").map_err(|_| FAILURE.to_string())?;
        }
        Ok(())
    }
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            #[cfg(target_os = "macos")]
            remembered: Default::default(),
            lock: std::sync::Arc::new(std::sync::Mutex::new(())),
        }
    }
}
/// The phone app's own saved pairing, in the iPhone Keychain and never copied to another device.
#[cfg(target_os = "ios")]
fn keychain_account(path: &std::path::Path) -> String {
    // The app's folder moves between installs, so only the file name identifies the item.
    path.file_name().unwrap_or_default().to_string_lossy().into_owned()
}
#[cfg(target_os = "ios")]
const KEYCHAIN_SERVICE: &str = "com.joeyf.vaultspend.phone";
const FAILURE: &str = "Mobile certificate protection is unavailable. Saved keys were not replaced; mobile access remains stopped.";

#[cfg(windows)]
fn dpapi(bytes: &[u8], protect: bool) -> Result<Zeroizing<Vec<u8>>, String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len().try_into().map_err(|_| FAILURE)?,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let entropy = b"Vault Spend mobile certificate bundle v1";
    let entropy = CRYPT_INTEGER_BLOB {
        cbData: entropy.len() as u32,
        pbData: entropy.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // Input slices remain alive; Windows allocates the output with LocalAlloc. Never use
    // CRYPTPROTECT_LOCAL_MACHINE: protection belongs to the current OS account.
    unsafe {
        let result = if protect {
            CryptProtectData(
                &input,
                windows::core::PCWSTR::null(),
                Some(&entropy),
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(&input, None, Some(&entropy), None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output)
        };
        result.map_err(|_| FAILURE.to_string())?;
        let slice = std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize);
        let value = Zeroizing::new(slice.to_vec());
        use zeroize::Zeroize;
        slice.zeroize();
        let _ = LocalFree(Some(HLOCAL(output.pbData.cast())));
        Ok(value)
    }
}
impl SecretStore for OsSecrets {
    fn lock(&self) -> Option<std::sync::MutexGuard<'_, ()>> {
        Some(self.lock.lock().unwrap_or_else(|p| p.into_inner()))
    }
    fn read(&self) -> Result<Option<Zeroizing<Vec<u8>>>, String> {
        #[cfg(windows)]
        {
            let file = match std::fs::File::open(&self.path) {
                Ok(file) => file,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return if self.marker().exists() { Err(FAILURE.into()) } else { Ok(None) },
                Err(_) => return Err(FAILURE.into()),
            };
            use std::io::Read;
            let mut bytes = Vec::new();
            file.take(65537).read_to_end(&mut bytes).map_err(|_| FAILURE)?;
            if bytes.len() > 65536 {
                return Err(FAILURE.into());
            }
            let plain = dpapi(&bytes, false)?;
            self.mark_created()?;
            Ok(Some(plain))
        }
        #[cfg(target_os = "macos")]
        {
            self.remembered.read(|| {
                use sha2::{Digest, Sha256};
                let name = format!("{:x}", Sha256::digest(self.path.to_string_lossy().as_bytes()));
                let entry = keyring::Entry::new("com.joeyf.vaultspend.mobile", &name).map_err(|_| FAILURE)?;
                match entry.get_secret() {
                    Ok(bytes) if bytes.len() <= 65536 => {
                        self.mark_created()?;
                        Ok(Some(Zeroizing::new(bytes)))
                    }
                    Err(keyring::Error::NoEntry) => {
                        if self.marker().exists() {
                            Err(FAILURE.into())
                        } else {
                            Ok(None)
                        }
                    }
                    _ => Err(FAILURE.into()),
                }
            })
        }
        #[cfg(target_os = "ios")]
        {
            use security_framework::passwords::get_generic_password;
            // errSecItemNotFound
            match get_generic_password(KEYCHAIN_SERVICE, &keychain_account(&self.path)) {
                Ok(bytes) if bytes.len() <= 65536 => Ok(Some(Zeroizing::new(bytes))),
                Err(error) if error.code() == -25300 => Ok(None),
                _ => Err(FAILURE.into()),
            }
        }
        #[cfg(not(any(windows, target_os = "macos", target_os = "ios")))]
        {
            let _ = &self.path;
            Err(FAILURE.into())
        }
    }
    fn write(&self, bytes: &[u8]) -> Result<(), String> {
        if bytes.len() > 65536 {
            return Err(FAILURE.into());
        }
        #[cfg(windows)]
        {
            let protected = dpapi(bytes, true)?;
            self.mark_created()?;
            budget_core::fsutil::write_atomic(&self.path, &protected).map_err(|_| FAILURE.to_string())
        }
        #[cfg(target_os = "macos")]
        {
            use sha2::{Digest, Sha256};
            let name = format!("{:x}", Sha256::digest(self.path.to_string_lossy().as_bytes()));
            self.mark_created()?;
            self.remembered.write(bytes, || {
                keyring::Entry::new("com.joeyf.vaultspend.mobile", &name)
                    .and_then(|entry| entry.set_secret(bytes))
                    .map_err(|_| FAILURE.to_string())
            })
        }
        #[cfg(target_os = "ios")]
        {
            use security_framework::{
                access_control::{ProtectionMode, SecAccessControl},
                passwords::{delete_generic_password, set_generic_password_options},
                passwords_options::PasswordOptions,
            };
            let account = keychain_account(&self.path);
            // Replace rather than update, so the protection class below always applies.
            match delete_generic_password(KEYCHAIN_SERVICE, &account) {
                Err(error) if error.code() != -25300 => return Err(FAILURE.into()),
                _ => {}
            }
            let mut options = PasswordOptions::new_generic_password(KEYCHAIN_SERVICE, &account);
            let access =
                SecAccessControl::create_with_protection(Some(ProtectionMode::AccessibleWhenUnlockedThisDeviceOnly), 0).map_err(|_| FAILURE)?;
            options.set_access_control(access);
            set_generic_password_options(bytes, options).map_err(|_| FAILURE.to_string())
        }
        #[cfg(not(any(windows, target_os = "macos", target_os = "ios")))]
        {
            Err(FAILURE.into())
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    fn native_current_user_protection_roundtrips_and_detects_corruption() {
        let value = b"synthetic certificate private key";
        let protected = dpapi(value, true).unwrap();
        assert!(!protected.windows(value.len()).any(|w| w == value));
        assert_eq!(dpapi(&protected, false).unwrap().as_slice(), value);
        let mut corrupt = protected.to_vec();
        corrupt[20] ^= 1;
        assert!(dpapi(&corrupt, false).is_err());
    }
}

#[cfg(test)]
mod remembered_tests {
    use super::*;
    use std::cell::Cell;

    fn kept(bytes: &[u8]) -> Result<Option<Zeroizing<Vec<u8>>>, String> {
        Ok(Some(Zeroizing::new(bytes.to_vec())))
    }

    #[test]
    fn the_system_is_asked_only_once_for_a_saved_key() {
        let asked = Cell::new(0);
        let memory = Remembered::default();
        for _ in 0..3 {
            let value = memory.read(|| {
                asked.set(asked.get() + 1);
                kept(b"key")
            });
            assert_eq!(value, kept(b"key"));
        }
        assert_eq!(asked.get(), 1);
    }

    #[test]
    fn a_refusal_is_not_asked_about_again_until_the_app_restarts() {
        let asked = Cell::new(0);
        let memory = Remembered::default();
        for _ in 0..3 {
            let value = memory.read(|| {
                asked.set(asked.get() + 1);
                Err("refused".into())
            });
            assert_eq!(value, Err("refused".to_string()));
        }
        assert_eq!(asked.get(), 1);
    }

    #[test]
    fn a_saved_change_is_what_is_read_next() {
        let memory = Remembered::default();
        assert_eq!(memory.read(|| kept(b"old")), kept(b"old"));
        memory.write(b"new", || Ok(())).unwrap();
        assert_eq!(memory.read(|| panic!("already known")), kept(b"new"));
    }

    #[test]
    fn a_failed_save_is_checked_against_the_system_again() {
        let memory = Remembered::default();
        assert_eq!(memory.read(|| kept(b"old")), kept(b"old"));
        assert!(memory.write(b"new", || Err("full".into())).is_err());
        assert_eq!(memory.read(|| kept(b"old, still")), kept(b"old, still"));
    }
}
