//! The phone app's side of the connection. It trusts only the root whose fingerprint was in the
//! pairing code, and can request only the six phone routes, never an address of the caller's choosing.
use crate::mobile::{certificates::local_hostname, devices::COOKIE};
use rustls::{
    client::{
        danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier},
        WebPkiServerVerifier,
    },
    crypto::CryptoProvider,
    pki_types::{CertificateDer, ServerName, UnixTime},
    DigitallySignedStruct, SignatureScheme,
};
use sha2::{Digest, Sha256};
use std::{
    net::Ipv4Addr,
    sync::{Arc, Mutex},
    time::Duration,
};

const PREFIX: &str = "vault-spend-app:1?";

#[derive(Debug, PartialEq, Eq)]
pub enum ClientError {
    PairingText,
    RouteNotAllowed,
    /// The computer did not send its root, so it is older than the phone app.
    OldComputer,
    /// The computer's certificate is not the one this phone paired with.
    WrongComputer,
    Unreachable,
    ResponseTooLarge,
}

/// What the phone remembers about the computer it paired with.
#[derive(Clone, Debug)]
pub struct Computer {
    pub installation_id: String,
    pub ipv4: Ipv4Addr,
    pub port: u16,
    pub fingerprint: [u8; 32],
}

#[derive(Debug)]
pub struct PairingText {
    pub computer: Computer,
    pub code: String,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Route {
    Redeem { body: String },
    Complete { body: String },
    Status,
    Snapshot { id: String },
    Copy { id: String, held: Option<String> },
    Changes { id: String, body: String, csrf: String },
    Logout { csrf: String },
}

/// What happened to the device token. It stays in the app's native side.
#[derive(Debug, PartialEq, Eq)]
pub enum Token {
    Unchanged,
    Set(String),
    Cleared,
}

#[derive(Debug)]
pub struct Reply {
    pub status: u16,
    pub body: Vec<u8>,
    pub token: Token,
}

fn hex(value: &str, length: usize) -> bool {
    value.len() == length && value.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

impl PairingText {
    pub fn parse(text: &str) -> Result<Self, ClientError> {
        let bad = || ClientError::PairingText;
        let mut fields = std::collections::BTreeMap::new();
        for pair in text.trim().strip_prefix(PREFIX).ok_or_else(bad)?.split('&') {
            let (name, value) = pair.split_once('=').ok_or_else(bad)?;
            if fields.insert(name, value).is_some() {
                return Err(bad());
            }
        }
        let mut take = |name| fields.remove(name).ok_or_else(bad);
        let (id, address, port, root, code) = (take("i")?, take("a")?, take("p")?, take("f")?, take("c")?);
        let ipv4: Ipv4Addr = address.parse().map_err(|_| bad())?;
        let port: u16 = port.parse().map_err(|_| bad())?;
        if !fields.is_empty() || !hex(id, 32) || !hex(root, 64) || !hex(code, 64) || !ipv4.is_private() || port < 1024 {
            return Err(bad());
        }
        let mut fingerprint = [0u8; 32];
        for (i, byte) in fingerprint.iter_mut().enumerate() {
            *byte = u8::from_str_radix(&root[i * 2..i * 2 + 2], 16).map_err(|_| bad())?;
        }
        Ok(Self {
            computer: Computer {
                installation_id: id.into(),
                ipv4,
                port,
                fingerprint,
            },
            code: code.into(),
        })
    }
}

impl Route {
    pub fn parse(path: &str, body: Option<String>, csrf: Option<String>) -> Result<Self, ClientError> {
        let route = match (path, body, csrf) {
            ("/api/pair/redeem", Some(body), None) => Self::Redeem { body },
            ("/api/pair/complete", Some(body), None) => Self::Complete { body },
            ("/api/status", None, None) => Self::Status,
            ("/api/logout", Some(body), Some(csrf)) if body == "{}" && hex(&csrf, 64) => Self::Logout { csrf },
            (path, None, None) => match (path.strip_prefix("/api/snapshot/"), path.strip_prefix("/api/copy/")) {
                (Some(id), _) if hex(id, 64) => Self::Snapshot { id: id.into() },
                (_, Some(id)) if hex(id, 64) => Self::Copy { id: id.into(), held: None },
                _ => return Err(ClientError::RouteNotAllowed),
            },
            _ => return Err(ClientError::RouteNotAllowed),
        };
        Ok(route)
    }

    fn path(&self) -> String {
        match self {
            Self::Redeem { .. } => "/api/pair/redeem".into(),
            Self::Complete { .. } => "/api/pair/complete".into(),
            Self::Status => "/api/status".into(),
            Self::Snapshot { id } => format!("/api/snapshot/{id}"),
            Self::Copy { id, .. } => format!("/api/copy/{id}"),
            Self::Changes { id, .. } => format!("/api/sync/{id}"),
            Self::Logout { .. } => "/api/logout".into(),
        }
    }

    /// Largest successful reply, matching the browser viewer's limits.
    fn limit(&self) -> usize {
        match self {
            Self::Status => 65_536,
            Self::Snapshot { .. } => 16 * 1024 * 1024,
            // The database plus its short description.
            Self::Copy { .. } => crate::mobile::copy::LIMIT + 65_536,
            Self::Changes { .. } => crate::mobile::sync::MAX_UPLOAD,
            _ => 4096,
        }
    }
}

fn token_change<'a>(set_cookie: impl Iterator<Item = &'a str>) -> Token {
    for header in set_cookie {
        let value = header
            .strip_prefix(COOKIE)
            .and_then(|rest| rest.strip_prefix('='))
            .and_then(|rest| rest.split(';').next());
        match value {
            Some("") => return Token::Cleared,
            Some(token) if hex(token, 64) => return Token::Set(token.into()),
            _ => {}
        }
    }
    Token::Unchanged
}

/// The standard certificate check, with the paired root as the only trusted one. It still checks the
/// signature, dates, name and the root's name limits.
#[derive(Debug)]
struct Pinned {
    fingerprint: [u8; 32],
    provider: Arc<CryptoProvider>,
    refused: Mutex<Option<ClientError>>,
}

impl Pinned {
    fn refuse(&self, reason: ClientError) -> rustls::Error {
        *self.refused.lock().unwrap_or_else(|p| p.into_inner()) = Some(reason);
        rustls::Error::General("The computer's certificate was refused.".into())
    }
}

impl ServerCertVerifier for Pinned {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        server_name: &ServerName<'_>,
        ocsp: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        if intermediates.is_empty() {
            return Err(self.refuse(ClientError::OldComputer));
        }
        let wrong = || self.refuse(ClientError::WrongComputer);
        let root = intermediates
            .iter()
            .find(|c| <[u8; 32]>::from(Sha256::digest(c.as_ref())) == self.fingerprint)
            .ok_or_else(wrong)?;
        let mut roots = rustls::RootCertStore::empty();
        roots.add(root.clone().into_owned()).map_err(|_| wrong())?;
        WebPkiServerVerifier::builder_with_provider(Arc::new(roots), self.provider.clone())
            .build()
            .map_err(|_| wrong())?
            .verify_server_cert(end_entity, &[], server_name, ocsp, now)
            .map_err(|_| wrong())
    }
    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(message, cert, dss, &self.provider.signature_verification_algorithms)
    }
    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(message, cert, dss, &self.provider.signature_verification_algorithms)
    }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider.signature_verification_algorithms.supported_schemes()
    }
}

/// Connects to the saved address but checks the certificate against the computer's `.local` name,
/// so a wrong address fails instead of being trusted.
pub async fn send(computer: &Computer, token: Option<&str>, route: Route) -> Result<Reply, ClientError> {
    let unreachable = |_| ClientError::Unreachable;
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let verifier = Arc::new(Pinned {
        fingerprint: computer.fingerprint,
        provider: provider.clone(),
        refused: Mutex::new(None),
    });
    let tls = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|_| ClientError::Unreachable)?
        .dangerous() // replaces only which root is trusted; the checks themselves are webpki's
        .with_custom_certificate_verifier(verifier.clone())
        .with_no_client_auth();
    let host = local_hostname(&computer.installation_id);
    let origin = format!("https://{host}:{}", computer.port);
    let client = reqwest::Client::builder()
        .use_preconfigured_tls(tls)
        .resolve(&host, (computer.ipv4, computer.port).into())
        .no_proxy()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        // Away from home nothing answers, and the app asks again shortly.
        .connect_timeout(Duration::from_secs(4))
        // The computer backs up and applies before it answers.
        .timeout(Duration::from_secs(if matches!(route, Route::Changes { .. }) { 75 } else { 16 }))
        .build()
        .map_err(unreachable)?;
    let url = format!("{origin}{}", route.path());
    let mut request = match &route {
        Route::Redeem { body } | Route::Complete { body } => client.post(url).header("Content-Type", "application/json").body(body.clone()),
        Route::Logout { csrf } => client
            .post(url)
            .header("Content-Type", "application/json")
            .header("X-Vault-CSRF", csrf)
            .body("{}"),
        Route::Changes { body, csrf, .. } => client
            .post(url)
            .header("Content-Type", "application/json")
            .header("X-Vault-CSRF", csrf)
            .body(body.clone()),
        Route::Copy { held: Some(held), .. } => client.get(url).header("X-Vault-Copy", held),
        Route::Status | Route::Snapshot { .. } | Route::Copy { .. } => client.get(url),
    };
    request = request.header("Origin", &origin).header("X-Vault-Request", "1");
    if let Some(token) = token {
        request = request.header("Cookie", format!("{COOKIE}={token}"));
    }
    let mut response = request.send().await.map_err(|_| {
        verifier
            .refused
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .take()
            .unwrap_or(ClientError::Unreachable)
    })?;
    let status = response.status().as_u16();
    let change = token_change(response.headers().get_all("set-cookie").iter().filter_map(|v| v.to_str().ok()));
    let limit = if response.status().is_success() { route.limit() } else { 4096 };
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(unreachable)? {
        if body.len() + chunk.len() > limit {
            return Err(ClientError::ResponseTooLarge);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(Reply { status, body, token: change })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(address: &str, port: &str) -> String {
        format!(
            "{PREFIX}i={}&a={address}&p={port}&f={}&c={}",
            "a".repeat(32),
            "0F".repeat(32).to_lowercase(),
            "c".repeat(64)
        )
    }

    #[test]
    fn a_pairing_code_from_the_computer_is_read() {
        let pairing = PairingText::parse(&text("192.168.1.20", "47321")).unwrap();
        assert_eq!(pairing.computer.installation_id, "a".repeat(32));
        assert_eq!(pairing.computer.ipv4, Ipv4Addr::new(192, 168, 1, 20));
        assert_eq!(pairing.computer.port, 47321);
        assert_eq!(pairing.computer.fingerprint, [0x0f; 32]);
        assert_eq!(pairing.code, "c".repeat(64));
    }

    #[test]
    fn a_public_address_bad_length_unknown_version_or_extra_field_is_refused() {
        let good = text("192.168.1.20", "47321");
        for bad in [
            text("8.8.8.8", "47321"),
            text("127.0.0.1", "47321"),
            text("192.168.1.20", "80"),
            good.replace(":1?", ":2?"),
            good.replace(&"c".repeat(64), &"c".repeat(63)),
            good.replace(&"a".repeat(32), &"g".repeat(32)),
            format!("{good}&x=1"),
            format!("{good}&p=47321"),
            good.split("&c=").next().unwrap().to_string(),
            "https://example.com".to_string(),
        ] {
            assert_eq!(PairingText::parse(&bad).unwrap_err(), ClientError::PairingText, "{bad}");
        }
    }

    #[test]
    fn only_the_six_phone_routes_can_be_requested() {
        let id = "b".repeat(64);
        let body = || Some("{}".to_string());
        assert!(Route::parse("/api/pair/redeem", body(), None).is_ok());
        assert!(Route::parse("/api/pair/complete", body(), None).is_ok());
        assert!(Route::parse("/api/status", None, None).is_ok());
        assert_eq!(
            Route::parse(&format!("/api/snapshot/{id}"), None, None),
            Ok(Route::Snapshot { id: id.clone() })
        );
        assert!(Route::parse("/api/logout", body(), Some("d".repeat(64))).is_ok());
        assert!(Route::parse(&format!("/api/copy/{id}"), None, None).is_ok());
        for (path, body, csrf) in [
            ("https://example.com/api/status".to_string(), None, None),
            ("/api/status?x=1".to_string(), None, None),
            ("/api/snapshot/../status".to_string(), None, None),
            (format!("/api/snapshot/{id}/.."), None, None),
            ("/mobile/".to_string(), None, None),
            ("/api/status".to_string(), body(), None),
            ("/api/pair/redeem".to_string(), None, None),
            ("/api/logout".to_string(), body(), None),
            ("/api/logout".to_string(), body(), Some("d\r\nx: 1".to_string())),
        ] {
            assert_eq!(Route::parse(&path, body, csrf), Err(ClientError::RouteNotAllowed), "{path}");
        }
    }

    #[test]
    fn the_device_token_is_taken_from_the_cookie_only() {
        let set = format!(
            "__Host-vaultspend-device={}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=100",
            "e".repeat(64)
        );
        assert_eq!(token_change([set.as_str()].into_iter()), Token::Set("e".repeat(64)));
        assert_eq!(token_change(["__Host-vaultspend-device=; Path=/; Max-Age=0"].into_iter()), Token::Cleared);
        assert_eq!(token_change(["other=1"].into_iter()), Token::Unchanged);
        assert_eq!(token_change(std::iter::empty()), Token::Unchanged);
    }
}
