use super::*;
use crate::mobile::certificates::{MemorySecrets, ensure_identity, legacy_identity};
use crate::mobile::devices::Devices;
fn test_devices() -> Arc<Devices> {
    Arc::new(Devices::new(Arc::new(MemorySecrets::default())))
}
#[test]
fn explicit_root_replacement_changes_trust_and_origin_binding() {
    let store = MemorySecrets::default();
    let ip = "192.168.1.103".parse().unwrap();
    let first = ensure_identity(&store, ip, 1_800_000_000).unwrap();
    let next_ip = "192.168.1.104".parse().unwrap();
    let replacement = crate::mobile::certificates::reset_identity(&store, next_ip, 1_800_000_001).unwrap();
    assert_ne!(first.installation_id, replacement.installation_id);
    assert_ne!(first.fingerprint().unwrap(), replacement.fingerprint().unwrap());
    assert!(ensure_identity(&store, ip, 1_800_000_002).is_err());
    assert_eq!(
        ensure_identity(&store, next_ip, 1_800_000_002).unwrap().installation_id,
        replacement.installation_id
    );
}

#[test]
fn identity_is_stable_renewable_and_never_silently_changes_address() {
    let store = MemorySecrets::default();
    let ip = "192.168.1.103".parse().unwrap();
    let first = ensure_identity(&store, ip, 1_800_000_000).unwrap();
    let reopened = ensure_identity(&store, ip, 1_800_000_001).unwrap();
    assert_eq!(first.root_pem, reopened.root_pem);
    assert_eq!(first.leaf_pem, reopened.leaf_pem);
    let renewed = ensure_identity(&store, ip, first.leaf_expires - 10 * 86400).unwrap();
    assert_eq!(first.root_pem, renewed.root_pem);
    assert_ne!(first.leaf_pem, renewed.leaf_pem);
    assert!(ensure_identity(&store, "192.168.1.104".parse().unwrap(), 1_800_000_000).is_err());
    assert!(ensure_identity(&store, ip, first.root_expires).is_err());
}

#[test]
fn selected_interface_and_host_are_explicit_and_private() {
    for address in ["0.0.0.0", "127.0.0.1", "8.8.8.8", "169.254.1.1", "224.0.0.1"] {
        let config = MobileConfig {
            enabled: true,
            ipv4: address.parse().unwrap(),
            port: 8443,
            interface: "wifi".into(),
            identity_initialized: false,
            hostname: None,
        };
        assert!(config.validate().is_err());
    }
    let config = MobileConfig {
        enabled: true,
        ipv4: "192.168.1.103".parse().unwrap(),
        port: 8443,
        interface: "wifi".into(),
        identity_initialized: false,
        hostname: None,
    };
    assert!(config.validate().is_ok());
    assert_eq!(config.origin(), "https://192.168.1.103:8443");
    assert!(!config.present_in(&[("vpn".into(), config.ipv4)]));
    assert!(config.present_in(&[("wifi".into(), config.ipv4)]));
}

#[test]
fn secret_refusal_and_damaged_bundle_do_not_regenerate_trust() {
    use std::sync::atomic::Ordering;
    let store = MemorySecrets::default();
    let ip = "192.168.1.103".parse().unwrap();
    let now = 1_800_000_000;
    let original = ensure_identity(&store, ip, now).unwrap();
    let bytes = store.bytes.lock().unwrap().clone();
    store.fail.store(true, Ordering::SeqCst);
    assert!(ensure_identity(&store, ip, original.leaf_expires - 86400).is_err());
    assert_eq!(*store.bytes.lock().unwrap(), bytes);
    store.fail.store(false, Ordering::SeqCst);
    *store.bytes.lock().unwrap() = Some(b"broken protected identity".to_vec());
    assert!(ensure_identity(&store, ip, now).is_err());
    assert_eq!(store.bytes.lock().unwrap().as_ref().unwrap(), b"broken protected identity");
}

#[test]
fn failed_refresh_after_root_expiry_and_expired_leaf_recovery_are_explicit() {
    let store = MemorySecrets::default();
    let ip = "192.168.1.103".parse().unwrap();
    let now = 1_800_000_000;
    let original = ensure_identity(&store, ip, now).unwrap();
    let recovered = ensure_identity(&store, ip, original.leaf_expires + 86400).unwrap();
    assert_eq!(original.root_pem, recovered.root_pem);
    assert!(recovered.leaf_expires > original.leaf_expires);
    let bytes = store.bytes.lock().unwrap().clone();
    assert!(ensure_identity(&store, ip, original.root_expires).is_err());
    assert_eq!(*store.bytes.lock().unwrap(), bytes);
}

#[test]
fn assets_have_an_exact_nonfinancial_allowlist_and_security_headers() {
    let origin = "https://192.168.1.103:8443";
    let host = "192.168.1.103:8443";
    let make = |path: &str| Request::builder().uri(path).header("Host", host).body(()).unwrap();
    for asset in MOBILE_ASSETS {
        let response = asset_response(&make(asset.path), host, origin);
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers()["x-content-type-options"], "nosniff");
        assert!(
            response.headers()["content-security-policy"]
                .to_str()
                .unwrap()
                .contains("script-src 'self'")
        );
    }
    for path in [
        "/api/snapshot",
        "/config.json",
        "/mobile-certificates.protected",
        "/mobile/root-key.pem",
        "/mobile/../config.json",
        "/mobile/%2e%2e/config.json",
        "/mobile/preview.html",
        "/mobile/storage-test.html",
    ] {
        let response = asset_response(&make(path), host, origin);
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        assert_eq!(response.headers()["cache-control"], "no-store");
    }
    for request in [
        Request::builder()
            .uri("/mobile/index.html")
            .header("Host", "attacker.invalid")
            .body(())
            .unwrap(),
        Request::builder()
            .uri("/mobile/index.html")
            .header("Host", host)
            .header("Origin", "https://attacker.invalid")
            .body(())
            .unwrap(),
        Request::builder()
            .uri("/mobile/index.html")
            .header("Host", host)
            .header("Content-Length", "999999")
            .body(())
            .unwrap(),
    ] {
        assert_eq!(asset_response(&request, host, origin).status(), StatusCode::BAD_REQUEST);
    }
    assert_eq!(
        asset_response(
            &Request::builder()
                .method("POST")
                .uri("/mobile/index.html")
                .header("Host", host)
                .body(())
                .unwrap(),
            host,
            origin
        )
        .status(),
        StatusCode::METHOD_NOT_ALLOWED
    );
}

#[test]
fn service_defaults_off_and_corrupt_settings_do_not_block_the_desktop() {
    let directory = std::env::temp_dir().join(format!("vault-mobile-task5-config-{}", std::process::id()));
    std::fs::create_dir_all(&directory).unwrap();
    let service = MobileService::new(directory.clone(), test_devices());
    service.resume();
    assert!(!service.status().running);
    assert!(service.status().error.is_none());
    std::fs::write(service.config_path(), b"corrupt config").unwrap();
    service.resume();
    assert!(!service.status().running);
    assert!(service.status().error.is_some());
    std::fs::remove_file(service.config_path()).unwrap();
    std::fs::remove_dir(directory).unwrap();
}

#[test]
fn real_https_serves_embedded_assets_with_test_only_trust_and_stops_all_connections() {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    let config = MobileConfig {
        enabled: true,
        ipv4: Ipv4Addr::LOCALHOST,
        port,
        interface: "test-only-loopback".into(),
        identity_initialized: false,
        hostname: None,
    };
    let store = Arc::new(MemorySecrets::default());
    let bundle = ensure_identity(store.as_ref(), config.ipv4, chrono::Utc::now().timestamp()).unwrap();
    let pem = bundle.root_pem.clone();
    let fingerprint = bundle.fingerprint().unwrap();
    let status = Arc::new(Mutex::new(MobileStatus::default()));
    let running = start_listener(
        listener,
        config.clone(),
        false,
        store.clone(),
        bundle.clone(),
        bundle.tls_config().unwrap(),
        status.clone(),
    )
    .unwrap();
    // One deliberately incomplete TLS socket proves shutdown cancels outstanding handshakes.
    let slow = std::net::TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
    slow.set_read_timeout(Some(Duration::from_secs(1))).unwrap();
    let runtime = tokio::runtime::Runtime::new().unwrap();
    runtime.block_on(async {
        let client = reqwest::Client::builder()
            .add_root_certificate(reqwest::Certificate::from_pem(pem.as_bytes()).unwrap())
            .resolve("localhost", (Ipv4Addr::LOCALHOST, port).into())
            .https_only(true)
            .timeout(Duration::from_secs(3))
            .build()
            .unwrap();
        let response = client.get(format!("{}/mobile/index.html", config.origin())).send().await.unwrap();
        assert_eq!(response.status(), 200);
        assert!(response.text().await.unwrap().contains("/assets/"));
        for asset in MOBILE_ASSETS {
            let response = client.get(format!("{}{}", config.origin(), asset.path)).send().await.unwrap();
            assert_eq!(response.status(), 200, "{}", asset.path);
            assert_eq!(response.bytes().await.unwrap().as_ref(), asset.content);
        }
        let response = client.get(format!("{}/api/snapshot", config.origin())).send().await.unwrap();
        assert_eq!(response.status(), 404);
        assert_eq!(response.headers()["cache-control"], "no-store");
        assert!(
            client.get(format!("https://localhost:{port}/mobile/index.html")).send().await.is_err(),
            "Wrong DNS SAN must fail, even with the correct trusted root"
        );
        let untrusted = reqwest::Client::builder().timeout(Duration::from_secs(3)).build().unwrap();
        assert!(untrusted.get(format!("{}/mobile/index.html", config.origin())).send().await.is_err());
    });
    let before = std::time::Instant::now();
    running.stop();
    assert!(before.elapsed() < Duration::from_secs(2));
    assert!(!status.lock().unwrap().running);
    assert!(std::net::TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_err());
    let recovered = ensure_identity(store.as_ref(), config.ipv4, chrono::Utc::now().timestamp()).unwrap();
    assert_eq!(fingerprint, recovered.fingerprint().unwrap());
    let occupied = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).unwrap();
    assert!(TcpListener::bind((Ipv4Addr::LOCALHOST, port)).is_err());
    drop(occupied);
}

#[test]
fn failed_secret_write_during_renewal_retains_the_original_trusted_bundle() {
    struct RejectWrites<'a>(&'a MemorySecrets);
    impl SecretStore for RejectWrites<'_> {
        fn read(&self) -> Result<Option<zeroize::Zeroizing<Vec<u8>>>, String> {
            self.0.read()
        }
        fn write(&self, _bytes: &[u8]) -> Result<(), String> {
            Err("Injected write failure".into())
        }
    }
    let store = MemorySecrets::default();
    let ip = "192.168.1.103".parse().unwrap();
    let first = ensure_identity(&store, ip, 1_800_000_000).unwrap();
    let before = store.bytes.lock().unwrap().clone();
    assert!(ensure_identity(&RejectWrites(&store), ip, first.leaf_expires - 86400).is_err());
    assert_eq!(*store.bytes.lock().unwrap(), before);
}

#[test]
fn disappearance_of_selected_interface_stops_listener_with_actionable_status() {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    let config = MobileConfig {
        enabled: true,
        ipv4: "192.168.1.103".parse().unwrap(),
        port,
        interface: "deliberately-absent-test-interface".into(),
        identity_initialized: false,
        hostname: None,
    };
    let store = Arc::new(MemorySecrets::default());
    let bundle = ensure_identity(store.as_ref(), config.ipv4, chrono::Utc::now().timestamp()).unwrap();
    let tls = bundle.tls_config().unwrap();
    let status = Arc::new(Mutex::new(MobileStatus::default()));
    let running = start_listener(listener, config, true, store, bundle, tls, status.clone()).unwrap();
    let before = std::time::Instant::now();
    while status.lock().unwrap().running && before.elapsed() < Duration::from_secs(3) {
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(!status.lock().unwrap().running);
    assert!(status.lock().unwrap().error.as_ref().unwrap().contains("network"));
    running.stop();
    assert!(std::net::TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_err());
}

#[test]
fn a_known_missing_identity_cannot_be_recreated_by_export_or_setup() {
    let directory = std::env::temp_dir().join(format!("vault-mobile-task5-missing-{}", std::process::id()));
    std::fs::create_dir_all(&directory).unwrap();
    let service = MobileService::new(directory.clone(), test_devices());
    let config = MobileConfig {
        enabled: false,
        ipv4: "192.168.1.103".parse().unwrap(),
        port: 8443,
        interface: "test-interface".into(),
        identity_initialized: true,
        hostname: None,
    };
    service.save_config(&config).unwrap();
    assert!(service.public_certificate().is_err());
    let mut omitted = config.clone();
    omitted.identity_initialized = false;
    assert!(service.configure(omitted).is_ok());
    assert!(service.load_config().unwrap().unwrap().identity_initialized);
    assert!(service.public_certificate().is_err());
    assert!(!directory.join("mobile-certificates.protected").exists());
    assert!(!service.status().running);
    std::fs::remove_file(service.config_path()).unwrap();
    std::fs::remove_dir(directory).unwrap();
}

#[test]
fn named_https_uses_dns_san_and_rejects_ip_host_even_with_correct_root() {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    let store = Arc::new(MemorySecrets::default());
    let bundle = crate::mobile::certificates::ensure_guided_identity(store.as_ref(), Ipv4Addr::LOCALHOST, chrono::Utc::now().timestamp()).unwrap();
    let config = MobileConfig {
        enabled: true,
        ipv4: Ipv4Addr::LOCALHOST,
        port,
        interface: "fixture-only".into(),
        identity_initialized: true,
        hostname: bundle.hostname.clone(),
    };
    let status = Arc::new(Mutex::new(MobileStatus::default()));
    let running = start_listener(
        listener,
        config.clone(),
        false,
        store,
        bundle.clone(),
        bundle.tls_config().unwrap(),
        status,
    )
    .unwrap();
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        let client = reqwest::Client::builder()
            .no_proxy()
            .add_root_certificate(reqwest::Certificate::from_pem(bundle.root_pem.as_bytes()).unwrap())
            .resolve(config.hostname.as_ref().unwrap(), (Ipv4Addr::LOCALHOST, port).into())
            .timeout(Duration::from_secs(3))
            .build()
            .unwrap();
        assert_eq!(
            client
                .get(format!("{}/mobile/index.html", config.origin()))
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
        assert!(client.get(format!("https://127.0.0.1:{port}/mobile/index.html")).send().await.is_err());
        assert_eq!(
            client
                .get(format!("{}/mobile/index.html", config.origin()))
                .header("Host", format!("127.0.0.1:{port}"))
                .send()
                .await
                .unwrap()
                .status(),
            400
        );
    });
    running.stop();
}
#[test]
fn local_origin_is_stable_and_arbitrary_local_names_are_rejected() {
    let mut config = MobileConfig {
        enabled: true,
        ipv4: "192.168.1.2".parse().unwrap(),
        port: 8443,
        interface: "home".into(),
        identity_initialized: true,
        hostname: Some(crate::mobile::certificates::local_hostname(&"a".repeat(32))),
    };
    let origin = config.origin();
    config.ipv4 = "192.168.1.3".parse().unwrap();
    assert_eq!(origin, config.origin());
    config.validate().unwrap();
    config.hostname = Some("evil.local".into());
    assert!(config.validate().is_err());
    let dir = std::env::temp_dir().join(format!("vault-mobile-guided-stop-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let service = MobileService::new(dir.clone(), test_devices());
    service.stop();
    service.refresh_network().unwrap();
    assert!(!service.status().running);
    std::fs::remove_dir(dir).unwrap();
}

fn outdated_service(label: &str) -> (MobileService, Arc<MemorySecrets>, Arc<Devices>, PathBuf, MobileConfig) {
    let directory = std::env::temp_dir().join(format!("vault-mobile-vs37-{label}-{}", std::process::id()));
    std::fs::create_dir_all(&directory).unwrap();
    let store = Arc::new(MemorySecrets::default());
    let devices = test_devices();
    let service = MobileService::with_secrets(directory.clone(), devices.clone(), store.clone());
    let config = MobileConfig {
        enabled: true,
        ipv4: "192.168.1.20".parse().unwrap(),
        port: 8443,
        interface: "deliberately-absent-test-interface".into(),
        identity_initialized: true,
        hostname: None,
    };
    (service, store, devices, directory, config)
}
fn pair_one_phone(devices: &Devices) {
    let code = devices.begin(100).unwrap();
    let claim = devices.redeem(&code, "Phone", 101).unwrap();
    devices.decide(&devices.pending(101)[0].id, Some(vec!["personal".into()]), 102).unwrap();
    devices.complete(&claim, "old-root", 103).unwrap();
    assert_eq!(devices.list().unwrap().len(), 1);
}
fn installation(store: &MemorySecrets) -> String {
    let value: serde_json::Value = serde_json::from_slice(store.bytes.lock().unwrap().as_ref().unwrap()).unwrap();
    value["installation_id"].as_str().unwrap().to_string()
}

#[test]
fn an_outdated_root_is_replaced_and_paired_phones_are_signed_out() {
    let (service, store, devices, directory, config) = outdated_service("replace");
    let old = legacy_identity(store.as_ref(), config.ipv4, chrono::Utc::now().timestamp()).unwrap();
    assert!(old.needs_trust_upgrade());
    pair_one_phone(&devices);
    service.save_config(&config).unwrap();
    service.configure(config.clone()).unwrap();
    let new = ensure_identity(store.as_ref(), config.ipv4, chrono::Utc::now().timestamp()).unwrap();
    assert_ne!(new.installation_id, old.installation_id);
    assert!(!new.needs_trust_upgrade());
    assert!(devices.list().unwrap().is_empty());
    assert!(!service.load_config().unwrap().unwrap().enabled);
    assert!(!service.status().running);
    assert!(service.status().trust_replaced);
    // A second start has nothing left to upgrade: no second reset, and the notice stays for the session.
    let _ = service.configure(config.clone());
    assert_eq!(installation(&store), new.installation_id);
    assert!(service.status().trust_replaced);
    std::fs::remove_dir_all(directory).unwrap();
}

#[test]
fn the_debug_fixture_seeds_an_outdated_root_that_the_next_start_replaces() {
    let (service, store, devices, directory, config) = outdated_service("seeded");
    service.seed_outdated_identity().unwrap();
    assert!(crate::mobile::certificates::trust_upgrade_due(
        store.as_ref(),
        chrono::Utc::now().timestamp()
    ));
    let seeded = installation(&store);
    pair_one_phone(&devices);
    service.configure(config).unwrap();
    assert_ne!(installation(&store), seeded);
    assert!(devices.list().unwrap().is_empty());
    assert!(service.status().trust_replaced);
    std::fs::remove_dir_all(directory).unwrap();
}

#[test]
fn the_guided_setup_start_also_replaces_an_outdated_root() {
    let (service, store, devices, directory, config) = outdated_service("guided");
    let old = legacy_identity(store.as_ref(), config.ipv4, chrono::Utc::now().timestamp()).unwrap();
    pair_one_phone(&devices);
    service.configure_guided(config).unwrap();
    assert_ne!(installation(&store), old.installation_id);
    assert!(devices.list().unwrap().is_empty());
    assert!(service.status().trust_replaced);
    std::fs::remove_dir_all(directory).unwrap();
}

#[test]
fn a_damaged_saved_identity_is_never_replaced_by_the_upgrade() {
    let (service, store, devices, directory, config) = outdated_service("damaged");
    *store.bytes.lock().unwrap() = Some(b"broken protected identity".to_vec());
    pair_one_phone(&devices);
    assert!(service.configure(config).is_err());
    assert_eq!(store.bytes.lock().unwrap().as_ref().unwrap(), b"broken protected identity");
    assert_eq!(devices.list().unwrap().len(), 1);
    assert!(!service.status().trust_replaced);
    std::fs::remove_dir_all(directory).unwrap();
}

fn restarted(service: &MobileService, store: &Arc<MemorySecrets>, devices: &Arc<Devices>) -> MobileService {
    MobileService::with_secrets(service.inner.directory.clone(), devices.clone(), store.clone())
}

#[test]
fn launching_with_an_outdated_root_changes_nothing_and_keeps_the_notice_pending_across_restarts() {
    let (service, store, devices, directory, config) = outdated_service("launch");
    let old = legacy_identity(store.as_ref(), config.ipv4, chrono::Utc::now().timestamp()).unwrap();
    pair_one_phone(&devices);
    service.save_config(&config).unwrap();
    let saved = std::fs::read(service.config_path()).unwrap();
    service.resume();
    assert_eq!(installation(&store), old.installation_id);
    assert_eq!(devices.list().unwrap().len(), 1, "launch must not sign phones out");
    assert_eq!(std::fs::read(service.config_path()).unwrap(), saved, "launch must not rewrite settings");
    assert!(!service.status().running);
    assert!(service.status().trust_replaced);
    let relaunched = restarted(&service, &store, &devices);
    relaunched.resume();
    assert!(relaunched.status().trust_replaced);
    assert_eq!(installation(&store), old.installation_id);
    // Only the user starting setup replaces it; the notice then stays and the new root is not pending.
    relaunched.configure(config.clone()).unwrap();
    assert_ne!(installation(&store), old.installation_id);
    assert!(devices.list().unwrap().is_empty());
    assert!(relaunched.status().trust_replaced);
    assert!(!restarted(&service, &store, &devices).status().trust_replaced);
    std::fs::remove_dir_all(directory).unwrap();
}

#[test]
fn a_network_refresh_never_replaces_an_outdated_root() {
    let (service, store, devices, directory, mut config) = outdated_service("refresh");
    let old = legacy_identity(store.as_ref(), config.ipv4, chrono::Utc::now().timestamp()).unwrap();
    config.hostname = Some(crate::mobile::certificates::local_hostname(&old.installation_id));
    config.interface = interfaces().into_iter().next().map(|(name, _)| name).unwrap_or_else(|| "none".into());
    pair_one_phone(&devices);
    service.save_config(&config).unwrap();
    service.refresh_network().unwrap();
    assert_eq!(installation(&store), old.installation_id);
    assert_eq!(devices.list().unwrap().len(), 1);
    assert!(!service.status().running);
    std::fs::remove_dir_all(directory).unwrap();
}

#[test]
fn a_root_near_expiry_is_pending_at_launch_and_replaced_by_a_user_start() {
    let (service, store, devices, directory, config) = outdated_service("expiry");
    let now = chrono::Utc::now().timestamp();
    let old = crate::mobile::certificates::near_expiry_identity(store.as_ref(), config.ipv4, now, 30).unwrap();
    pair_one_phone(&devices);
    service.save_config(&config).unwrap();
    service.resume();
    assert_eq!(installation(&store), old.installation_id);
    assert_eq!(devices.list().unwrap().len(), 1);
    assert!(!service.status().running);
    assert!(service.status().trust_replaced);
    service.configure(config).unwrap();
    assert_ne!(installation(&store), old.installation_id);
    assert!(devices.list().unwrap().is_empty());
    assert!(!restarted(&service, &store, &devices).status().trust_replaced);
    std::fs::remove_dir_all(directory).unwrap();
}
#[test]
fn physical_lan_networks_are_listed_before_virtual_adapters() {
    let net = |name: &str, ip: &str| (name.to_string(), ip.parse::<Ipv4Addr>().unwrap());
    let names = |found| prefer_physical_networks(found).into_iter().map(|(name, _)| name).collect::<Vec<_>>();
    // The 26 Nov 2026 failure: Windows listed the WSL adapter first, so the wizard pre-selected an address no phone can reach.
    assert_eq!(
        names(vec![
            net("vEthernet (WSL)", "172.21.64.1"),
            net("vEthernet (Default Switch)", "172.18.80.1"),
            net("Ethernet", "192.168.1.103"),
            net("Wi-Fi", "192.168.1.78")
        ]),
        ["Ethernet", "Wi-Fi", "vEthernet (WSL)", "vEthernet (Default Switch)"]
    );
    assert_eq!(
        names(vec![
            net("docker0", "172.17.0.1"),
            net("br-1a2b3c", "172.18.0.1"),
            net("virbr0", "192.168.122.1"),
            net("tailscale0", "10.8.0.2"),
            net("utun3", "10.9.0.2"),
            net("en0", "192.168.1.5")
        ]),
        ["en0", "docker0", "br-1a2b3c", "virbr0", "tailscale0", "utun3"]
    );
    assert_eq!(
        names(vec![
            net("VMware Network Adapter VMnet8", "192.168.5.1"),
            net("VirtualBox Host-Only Network", "192.168.56.1"),
            net("Ethernet 2", "10.0.0.7")
        ]),
        ["Ethernet 2", "VMware Network Adapter VMnet8", "VirtualBox Host-Only Network"]
    );
    // Order among physical adapters is kept, and nothing is dropped when only virtual adapters exist.
    assert_eq!(
        names(vec![net("Wi-Fi", "192.168.1.78"), net("Ethernet", "192.168.1.103")]),
        ["Wi-Fi", "Ethernet"]
    );
    assert_eq!(names(vec![net("vEthernet (WSL)", "172.21.64.1")]), ["vEthernet (WSL)"]);
    assert!(prefer_physical_networks(Vec::new()).is_empty());
}

#[test]
fn the_handshake_sends_the_root_after_the_server_certificate() {
    use rustls::pki_types::{CertificateDer, pem::PemObject};
    use sha2::{Digest, Sha256};
    let store = MemorySecrets::default();
    let ip = "192.168.1.103".parse().unwrap();
    let bundle = ensure_identity(&store, ip, chrono::Utc::now().timestamp()).unwrap();
    let mut roots = rustls::RootCertStore::empty();
    roots.add(CertificateDer::from_pem_slice(bundle.root_pem.as_bytes()).unwrap()).unwrap();
    let client = rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_root_certificates(roots)
        .with_no_client_auth();
    let mut client = rustls::ClientConnection::new(Arc::new(client), rustls::pki_types::ServerName::try_from("192.168.1.103").unwrap()).unwrap();
    let mut server = rustls::ServerConnection::new(bundle.tls_config().unwrap()).unwrap();
    while client.is_handshaking() || server.is_handshaking() {
        let mut wire = Vec::new();
        while client.wants_write() {
            client.write_tls(&mut wire).unwrap();
        }
        let mut remaining = wire.as_slice();
        while !remaining.is_empty() {
            server.read_tls(&mut remaining).unwrap();
            server.process_new_packets().unwrap();
        }
        let mut wire = Vec::new();
        while server.wants_write() {
            server.write_tls(&mut wire).unwrap();
        }
        let mut remaining = wire.as_slice();
        while !remaining.is_empty() {
            client.read_tls(&mut remaining).unwrap();
            client.process_new_packets().unwrap();
        }
    }
    let chain = client.peer_certificates().unwrap();
    assert_eq!(chain.len(), 2);
    let sent: Vec<_> = Sha256::digest(chain[1].as_ref()).iter().map(|n| format!("{n:02X}")).collect();
    assert_eq!(sent.join(":"), bundle.fingerprint().unwrap());
}

/// The real phone API with no desktop behind it: a request that passes every header check answers `mobile_unavailable`.
struct ApiOnly;
impl crate::mobile::api::Routes for ApiOnly {
    fn respond(
        &self,
        request: hyper::Request<hyper::body::Incoming>,
        host: String,
        origin: String,
        installation: String,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = hyper::Response<crate::mobile::api::Delivery>> + Send + '_>> {
        Box::pin(async move { crate::mobile::api::respond(request, &host, &origin, None, installation).await })
    }
    fn cancel(&self) {}
}

/// Starts a named-host server and returns what a phone would have saved after pairing with it.
fn app_server(made_at: i64, certificate_only: bool) -> (Running, crate::mobile::client::Computer) {
    app_server_with(made_at, certificate_only, Arc::new(ApiOnly))
}
fn app_server_with(made_at: i64, certificate_only: bool, routes: Arc<dyn crate::mobile::api::Routes>) -> (Running, crate::mobile::client::Computer) {
    use rustls::pki_types::{CertificateDer, pem::PemObject};
    use sha2::{Digest, Sha256};
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    let store = Arc::new(MemorySecrets::default());
    let bundle = crate::mobile::certificates::ensure_guided_identity(store.as_ref(), Ipv4Addr::LOCALHOST, made_at).unwrap();
    let config = MobileConfig {
        enabled: true,
        ipv4: Ipv4Addr::LOCALHOST,
        port,
        interface: "fixture-only".into(),
        identity_initialized: true,
        hostname: bundle.hostname.clone(),
    };
    let root = CertificateDer::from_pem_slice(bundle.root_pem.as_bytes()).unwrap();
    let computer = crate::mobile::client::Computer {
        installation_id: bundle.installation_id.clone(),
        ipv4: Ipv4Addr::LOCALHOST,
        port,
        fingerprint: Sha256::digest(root.as_ref()).into(),
    };
    let tls = if certificate_only {
        bundle.server_certificate_only_tls_config().unwrap()
    } else {
        bundle.tls_config().unwrap()
    };
    // A server started with an old identity would renew it at once, or stop if it could not. Telling it the
    // certificate is not due keeps it serving the old one.
    let mut bundle = bundle;
    if made_at < chrono::Utc::now().timestamp() - 90 * 86400 {
        bundle.leaf_expires = i64::MAX;
    }
    let status = Arc::new(Mutex::new(MobileStatus::default()));
    let running = start_listener_with_app(listener, config, false, store, bundle, tls, status, Some(routes)).unwrap();
    (running, computer)
}

#[test]
fn the_app_reaches_the_real_api_over_its_pinned_connection() {
    use crate::mobile::client::{Route, Token, send};
    let (running, computer) = app_server(chrono::Utc::now().timestamp(), false);
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        for route in [Route::Status, Route::Redeem { body: "{}".into() }] {
            let reply = send(&computer, Some(&"e".repeat(64)), route).await.unwrap();
            assert_eq!(reply.status, 503);
            assert_eq!(reply.body, br#"{"error":"mobile_unavailable"}"#);
            assert_eq!(reply.token, Token::Unchanged);
        }
    });
    running.stop();
}

#[test]
fn the_app_refuses_another_root_another_name_an_expired_certificate_and_an_old_computer() {
    use crate::mobile::client::{ClientError, Route, send};
    let now = chrono::Utc::now().timestamp();
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let refused = |computer: &crate::mobile::client::Computer| runtime.block_on(send(computer, None, Route::Status)).unwrap_err();

    let (running, computer) = app_server(now, false);
    let mut other_root = computer.clone();
    other_root.fingerprint = [7; 32];
    assert_eq!(refused(&other_root), ClientError::WrongComputer);
    let mut other_name = computer.clone();
    other_name.installation_id = "a".repeat(32);
    assert_eq!(refused(&other_name), ClientError::WrongComputer);
    running.stop();

    let (running, expired) = app_server(now - 200 * 86400, false);
    assert_eq!(refused(&expired), ClientError::WrongComputer);
    running.stop();

    let (running, old) = app_server(now, true);
    assert_eq!(refused(&old), ClientError::OldComputer);
    running.stop();
}

/// A computer's pairing routes backed by the real device registry, without a desktop window.
struct PairingOnly(Arc<Devices>);
impl crate::mobile::api::Routes for PairingOnly {
    fn respond(
        &self,
        request: hyper::Request<hyper::body::Incoming>,
        _host: String,
        _origin: String,
        installation: String,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = hyper::Response<crate::mobile::api::Delivery>> + Send + '_>> {
        Box::pin(async move {
            use http_body_util::BodyExt;
            let now = chrono::Utc::now().timestamp();
            let path = request.uri().path().to_owned();
            let token = request
                .headers()
                .get("cookie")
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.split_once('='))
                .map(|(_, v)| v.to_owned())
                .unwrap_or_default();
            if let Some(opaque) = path.strip_prefix("/api/copy/") {
                let (status, bytes) = match self.0.authorize_copy(&token, opaque, now) {
                    Ok(profile) => (200, crate::mobile::copy::encode(&profile, 1, None, b"database bytes", false)),
                    Err(error) => (403, serde_json::json!({ "error": error }).to_string().into_bytes()),
                };
                let (parts, _) = reply_with(status).into_parts();
                return hyper::Response::from_parts(parts, crate::mobile::api::Delivery::plain(bytes.into()));
            }
            let body = request.into_body().collect().await.unwrap().to_bytes();
            let value: serde_json::Value = serde_json::from_slice(&body).unwrap_or_default();
            let text = |name: &str| value[name].as_str().unwrap_or_default().to_owned();
            let (status, reply, cookie) = match path.as_str() {
                "/api/pair/redeem" => match self.0.redeem(&text("code"), &text("label"), now) {
                    Ok(claim) => (202, serde_json::json!({ "claim": claim }), None),
                    Err(error) => (403, serde_json::json!({ "error": error }), None),
                },
                "/api/pair/complete" => match self.0.complete(&text("claim"), &installation, now) {
                    Ok(token) => (200, serde_json::json!({ "paired": true }), Some(token)),
                    Err(error) => (
                        if error == "mobile_confirmation_pending" { 409 } else { 403 },
                        serde_json::json!({ "error": error }),
                        None,
                    ),
                },
                "/api/status" => match self.0.grant_for(&token, "main", now) {
                    Ok(grant) => (
                        200,
                        serde_json::json!({"profiles":[{"id":grant.opaque,"name":"Main","refreshable":true}]}),
                        None,
                    ),
                    Err(error) => (401, serde_json::json!({ "error": error }), None),
                },
                _ => (404, serde_json::json!({}), None),
            };
            let (mut parts, _) = reply_with(status).into_parts();
            if let Some(token) = cookie {
                let value = format!("{}={token}; Path=/", crate::mobile::devices::COOKIE);
                parts.headers.insert("set-cookie", value.parse().unwrap());
            }
            hyper::Response::from_parts(parts, crate::mobile::api::Delivery::plain(reply.to_string().into()))
        })
    }
    fn cancel(&self) {}
}
fn reply_with(status: u16) -> hyper::Response<()> {
    hyper::Response::builder().status(status).body(()).unwrap()
}

#[test]
fn the_app_pairs_only_after_approval_remembers_it_and_can_forget() {
    use crate::mobile::client::PairingText;
    use crate::mobile::pairing::{Phone, Progress};
    let devices = test_devices();
    let (running, computer) = app_server_with(chrono::Utc::now().timestamp(), false, Arc::new(PairingOnly(devices.clone())));
    let storage = Arc::new(MemorySecrets::default());
    let phone = Phone::new(storage.clone());
    let code = devices.begin(chrono::Utc::now().timestamp()).unwrap();
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        let pairing = || PairingText {
            computer: computer.clone(),
            code: code.clone(),
        };
        phone.begin(pairing(), "My phone").await.unwrap();
        assert_eq!(phone.check().await.unwrap(), Progress::Waiting);
        assert!(!phone.paired().unwrap());
        let request = devices.pending(chrono::Utc::now().timestamp()).remove(0);
        assert_eq!(request.label, "My phone");
        devices
            .decide(&request.id, Some(vec!["main".into()]), chrono::Utc::now().timestamp())
            .unwrap();
        assert_eq!(phone.check().await.unwrap(), Progress::Paired);
        assert!(Phone::new(storage.clone()).paired().unwrap());
        // The code was single use.
        assert!(Phone::new(Arc::new(MemorySecrets::default())).begin(pairing(), "Other").await.is_err());
    });
    // With the computer gone, forgetting still removes it from the phone.
    running.stop();
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        assert!(!phone.forget().await.unwrap());
        assert!(!phone.paired().unwrap());
    });
}

#[test]
fn the_computers_pairing_code_is_the_one_the_app_reads() {
    let config = MobileConfig {
        enabled: true,
        ipv4: "192.168.1.20".parse().unwrap(),
        port: 47321,
        interface: "wifi".into(),
        identity_initialized: true,
        hostname: Some(crate::mobile::certificates::local_hostname(&"a".repeat(32))),
    };
    let fingerprint = vec!["0F"; 32].join(":");
    let text = app_pairing_text(&config, &fingerprint, &"c".repeat(64)).unwrap();
    let read = crate::mobile::client::PairingText::parse(&text).unwrap();
    assert_eq!(read.computer.installation_id, "a".repeat(32));
    assert_eq!(read.computer.ipv4, config.ipv4);
    assert_eq!(read.computer.port, 47321);
    assert_eq!(read.computer.fingerprint, [0x0f; 32]);
    assert_eq!(read.code, "c".repeat(64));
    let by_address = MobileConfig { hostname: None, ..config };
    assert!(app_pairing_text(&by_address, &fingerprint, &"c".repeat(64)).is_err());
}

#[test]
fn an_approved_app_downloads_the_open_profile() {
    use crate::mobile::client::PairingText;
    use crate::mobile::pairing::Phone;
    let devices = test_devices();
    let (running, computer) = app_server_with(chrono::Utc::now().timestamp(), false, Arc::new(PairingOnly(devices.clone())));
    let phone = Phone::new(Arc::new(MemorySecrets::default()));
    let now = || chrono::Utc::now().timestamp();
    let code = devices.begin_app(now()).unwrap();
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        assert!(phone.look().await.is_err(), "nothing to fetch before pairing");
        phone
            .begin(
                PairingText {
                    computer: computer.clone(),
                    code,
                },
                "My phone",
            )
            .await
            .unwrap();
        let request = devices.pending(now()).remove(0);
        devices.decide(&request.id, Some(vec!["main".into()]), now()).unwrap();
        phone.check().await.unwrap();

        let copy = phone.fetch_copy(&phone.look().await.unwrap(), None).await.unwrap();
        assert_eq!(copy.profile_name, "main");
        assert_eq!(copy.database, b"database bytes");
    });
    running.stop();
}

/// Status and the upload route over a real connection, with the real apply behind them. The desktop's
/// own header, session and profile checks are in `api.rs` and need the running app.
struct ChangesOnly {
    devices: Arc<Devices>,
    pair: Arc<Mutex<crate::mobile::sync::tests::Pair>>,
    /// Applies the changes but answers with a failure, like a reply that never arrives.
    lose_reply: Arc<std::sync::atomic::AtomicBool>,
    uploads: Arc<std::sync::atomic::AtomicUsize>,
}
impl crate::mobile::api::Routes for ChangesOnly {
    fn respond(
        &self,
        request: hyper::Request<hyper::body::Incoming>,
        _host: String,
        _origin: String,
        installation: String,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = hyper::Response<crate::mobile::api::Delivery>> + Send + '_>> {
        use crate::mobile::api::Delivery;
        Box::pin(async move {
            use http_body_util::BodyExt;
            let path = request.uri().path().to_owned();
            let now = chrono::Utc::now().timestamp();
            let token = request
                .headers()
                .get("cookie")
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.split_once('='))
                .map(|(_, v)| v.to_owned())
                .unwrap_or_default();
            let json = |status: u16, value: serde_json::Value| reply_with(status).map(|_| Delivery::plain(value.to_string().into()));
            if path.starts_with("/api/pair/") {
                return PairingOnly(self.devices.clone()).respond(request, _host, _origin, installation).await;
            }
            if path == "/api/status" {
                let opaque = self.devices.grant_for(&token, "main", now).unwrap().opaque;
                return json(
                    200,
                    serde_json::json!({"profiles":[{"id":opaque,"refreshable":true}],"csrf":"d".repeat(64)}),
                );
            }
            if path.starts_with("/api/copy/") {
                let copy = crate::mobile::copy::encode("Home", 1, None, b"database bytes", true);
                return reply_with(200).map(|_| Delivery::plain(copy.into()));
            }
            let opaque = path.strip_prefix("/api/sync/").unwrap().to_owned();
            self.uploads.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            assert_eq!(request.headers()["x-vault-csrf"], "d".repeat(64));
            let bytes = request.into_body().collect().await.unwrap().to_bytes();
            let upload: crate::mobile::sync::Upload = serde_json::from_slice(&bytes).unwrap();
            let Ok((internal, _)) = self.devices.authorize_write(&token, &opaque, now) else {
                return json(403, serde_json::json!({"error":"sync_not_allowed"}));
            };
            let pair = self.pair.lock().unwrap();
            // The pair was admitted for the device id "phone".
            let sender = crate::mobile::sync::Sender {
                profile_id: &internal,
                db_path: &pair.db,
                device_id: "phone",
            };
            let reply = crate::mobile::sync::apply(&pair.mac, &pair.admission, &sender, &upload.entries, &upload.choices, || Ok(())).unwrap();
            if self.lose_reply.swap(false, std::sync::atomic::Ordering::SeqCst) {
                return json(503, serde_json::json!({"error":"mobile_refresh_unavailable"}));
            }
            json(200, serde_json::to_value(reply).unwrap())
        })
    }
    fn cancel(&self) {}
}

#[test]
fn a_phone_change_reaches_the_computer_once_even_when_the_reply_is_lost() {
    use crate::mobile::client::PairingText;
    use crate::mobile::pairing::Phone;
    let devices = test_devices();
    let pair = crate::mobile::sync::tests::Pair::new("transport");
    pair.add("add-one");
    let pair = Arc::new(Mutex::new(pair));
    let lose_reply = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let routes = ChangesOnly {
        devices: devices.clone(),
        pair: pair.clone(),
        lose_reply: lose_reply.clone(),
        uploads: Default::default(),
    };
    let (running, computer) = app_server_with(chrono::Utc::now().timestamp(), false, Arc::new(routes));
    let phone = Phone::new(Arc::new(MemorySecrets::default()));
    let now = || chrono::Utc::now().timestamp();
    let code = devices.begin_app(now()).unwrap();
    let pending = || crate::mobile::sync::pending(&pair.lock().unwrap().phone).unwrap();
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        phone.begin(PairingText { computer, code }, "My phone").await.unwrap();
        let request = devices.pending(now()).remove(0);
        devices.decide(&request.id, Some(vec!["main".into()]), now()).unwrap();
        phone.check().await.unwrap();

        let open = phone.look().await.unwrap();
        let refused = phone.send_changes(&open, pending(), vec![]).await.unwrap_err();
        assert!(refused.to_string().contains("isn't accepting changes"), "{refused}");
        assert_eq!(pair.lock().unwrap().count(), 0);

        let id = devices.list().unwrap()[0]["id"].as_str().unwrap().to_owned();
        devices.set_may_write(&id, true).unwrap();
        lose_reply.store(true, std::sync::atomic::Ordering::SeqCst);
        assert!(phone.send_changes(&open, pending(), vec![]).await.is_err());
        assert_eq!(pair.lock().unwrap().count(), 1, "applied, though the phone never heard");
        assert_eq!(pending().len(), 1, "still waiting on the phone");

        let reply = phone.send_changes(&open, pending(), vec![]).await.unwrap();
        let guard = pair.lock().unwrap();
        assert!(crate::mobile::sync::acknowledge(&guard.phone, &reply).unwrap().is_empty());
        assert_eq!(guard.count(), 1);
        assert!(crate::mobile::sync::pending(&guard.phone).unwrap().is_empty());
    });
    running.stop();
}

/// A computer whose open profile and data marker the test chooses.
#[derive(Default)]
struct Shared {
    /// The profile open there, and the marker for its data.
    open: Mutex<(String, String)>,
    copies: std::sync::atomic::AtomicUsize,
    limited: std::sync::atomic::AtomicBool,
}
struct Computers(Arc<Devices>, Arc<Shared>);
impl crate::mobile::api::Routes for Computers {
    fn respond(
        &self,
        request: hyper::Request<hyper::body::Incoming>,
        host: String,
        origin: String,
        installation: String,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = hyper::Response<crate::mobile::api::Delivery>> + Send + '_>> {
        use crate::mobile::api::Delivery;
        use std::sync::atomic::Ordering::SeqCst;
        Box::pin(async move {
            let path = request.uri().path().to_owned();
            if path.starts_with("/api/pair/") {
                return PairingOnly(self.0.clone()).respond(request, host, origin, installation).await;
            }
            let reply = |status: u16, body: Vec<u8>| reply_with(status).map(|_| Delivery::plain(body.into()));
            if path == "/api/status" {
                let (id, version) = self.1.open.lock().unwrap().clone();
                let body = serde_json::json!({"profiles":[{"id":id,"refreshable":true,"version":version}],"csrf":"d".repeat(64)});
                return reply(200, body.to_string().into_bytes());
            }
            if self.1.limited.load(SeqCst) {
                return reply(429, b"{}".to_vec());
            }
            self.1.copies.fetch_add(1, SeqCst);
            reply(200, crate::mobile::copy::encode("Home", 1, None, b"database bytes", false))
        })
    }
    fn cancel(&self) {}
}

#[derive(Default)]
struct PhoneCopy(std::sync::atomic::AtomicUsize);
impl crate::mobile::phone_sync::Local for PhoneCopy {
    fn held(&self) -> Result<crate::mobile::phone_sync::Held, String> {
        Ok(crate::mobile::phone_sync::Held {
            entries: Vec::new(),
            copy_id: None,
        })
    }
    fn acknowledge(
        &self,
        _: &crate::mobile::sync::Reply,
    ) -> Result<(Vec<budget_core::store::sync::SyncBatchItem>, Vec<budget_core::store::sync::SyncEntry>), String> {
        unreachable!("nothing is sent")
    }
    fn unsent(&self) -> Result<Vec<budget_core::store::sync::SyncUnsent>, String> {
        Ok(Vec::new())
    }
    fn replace(&self, _: &crate::mobile::copy::Copy) -> Result<(), String> {
        self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Ok(())
    }
}

async fn pair_with(phone: &crate::mobile::pairing::Phone, devices: &Devices, computer: crate::mobile::client::Computer) {
    let now = || chrono::Utc::now().timestamp();
    let code = devices.begin_app(now()).unwrap();
    phone
        .begin(crate::mobile::client::PairingText { computer, code }, "My phone")
        .await
        .unwrap();
    let request = devices.pending(now()).remove(0);
    devices.decide(&request.id, Some(vec!["main".into()]), now()).unwrap();
    phone.check().await.unwrap();
}

#[test]
fn the_app_downloads_only_something_new_and_stays_with_its_own_profile() {
    use crate::mobile::pairing::Phone;
    use crate::mobile::phone_sync::{Memory, apply, run};
    use std::sync::atomic::Ordering::SeqCst;
    let devices = test_devices();
    let shared = Arc::new(Shared::default());
    let open = |id: &str, version: &str| *shared.open.lock().unwrap() = ("b".repeat(63) + id, version.into());
    open("1", "first");
    let (running, computer) = app_server_with(
        chrono::Utc::now().timestamp(),
        false,
        Arc::new(Computers(devices.clone(), shared.clone())),
    );
    let storage = Arc::new(MemorySecrets::default());
    let phone = Phone::new(storage.clone());
    let copy = PhoneCopy::default();
    let mut memory = Memory::default();
    let counts = || (shared.copies.load(SeqCst), copy.0.load(SeqCst));
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        pair_with(&phone, &devices, computer).await;
        assert!(run(&copy, &phone, &mut memory, false, vec![]).await.unwrap().replaced);
        assert_eq!(counts(), (1, 1));

        let quiet = run(&copy, &phone, &mut memory, true, vec![]).await.unwrap();
        assert!(!quiet.ready && !quiet.replaced, "nothing changed on the computer");
        assert_eq!(counts(), (1, 1));

        open("1", "second");
        assert!(run(&copy, &phone, &mut memory, true, vec![]).await.unwrap().ready);
        assert!(
            run(&copy, &phone, &mut memory, true, vec![]).await.unwrap().ready,
            "still waiting to be put in place"
        );
        assert_eq!(counts(), (2, 1), "downloaded once, and not put in place until asked");
        assert!(apply(&copy, &phone, &mut memory).unwrap().replaced);
        assert_eq!(counts(), (2, 2));

        // Someone else's profile is opened on the computer.
        open("2", "third");
        let other = run(&copy, &Phone::new(storage.clone()), &mut memory, true, vec![]).await.unwrap();
        assert!(!other.ready && !other.replaced);
        assert_eq!(counts(), (2, 2), "a restarted app must not swap profiles by itself either");

        open("1", "fourth");
        shared.limited.store(true, SeqCst);
        let early = run(&copy, &phone, &mut memory, true, vec![]).await.unwrap();
        assert!(!early.ready, "asked again later rather than reported");
        assert!(
            run(&copy, &phone, &mut memory, false, vec![])
                .await
                .err()
                .unwrap()
                .contains("a moment ago")
        );
    });
    running.stop();
}

#[test]
fn a_computer_that_moved_to_another_address_is_found_by_name() {
    use crate::mobile::pairing::Phone;
    let devices = test_devices();
    let shared = Arc::new(Shared::default());
    *shared.open.lock().unwrap() = ("b".repeat(64), "first".into());
    let (running, computer) = app_server_with(chrono::Utc::now().timestamp(), false, Arc::new(Computers(devices.clone(), shared)));
    assert_eq!(computer.ipv4, std::net::Ipv4Addr::LOCALHOST);
    let storage = Arc::new(MemorySecrets::default());
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        pair_with(&Phone::new(storage.clone()), &devices, computer).await;
        // The router gives the computer a new address.
        let mut saved: serde_json::Value = serde_json::from_slice(&storage.read().unwrap().unwrap()).unwrap();
        saved["ipv4"] = "127.0.0.2".into();
        storage.write(saved.to_string().as_bytes()).unwrap();

        let lost = Phone::new(storage.clone()).with_finder(|_, _| None);
        assert!(lost.look().await.is_err());
        let found = Phone::new(storage.clone()).with_finder(|_, _| Some(std::net::Ipv4Addr::LOCALHOST));
        found.look().await.unwrap();
        lost.look().await.unwrap(); // the new address was saved
    });
    running.stop();
}

/// The phone's copy as a real database, so held changes behave as they do in the app.
struct RealCopy(Arc<Mutex<crate::mobile::sync::tests::Pair>>);
impl crate::mobile::phone_sync::Local for RealCopy {
    fn held(&self) -> Result<crate::mobile::phone_sync::Held, String> {
        Ok(crate::mobile::phone_sync::Held {
            entries: crate::mobile::sync::pending(&self.0.lock().unwrap().phone)?,
            copy_id: None,
        })
    }
    fn acknowledge(
        &self,
        reply: &crate::mobile::sync::Reply,
    ) -> Result<(Vec<budget_core::store::sync::SyncBatchItem>, Vec<budget_core::store::sync::SyncEntry>), String> {
        let pair = self.0.lock().unwrap();
        Ok((
            crate::mobile::sync::acknowledge(&pair.phone, reply)?,
            crate::mobile::sync::pending(&pair.phone)?,
        ))
    }
    fn unsent(&self) -> Result<Vec<budget_core::store::sync::SyncUnsent>, String> {
        Ok(Vec::new())
    }
    fn replace(&self, _: &crate::mobile::copy::Copy) -> Result<(), String> {
        Ok(())
    }
}

#[test]
fn a_held_change_is_sent_once_and_goes_through_when_the_person_decides() {
    use crate::mobile::pairing::Phone;
    use crate::mobile::phone_sync::{Memory, run};
    use budget_core::store::sync::{SyncChoice, SyncItemOutcome, SyncKeep};
    use std::sync::atomic::Ordering::SeqCst;
    let devices = test_devices();
    let (pair, row) = crate::mobile::sync::tests::Pair::with_row("held-once");
    pair.change_amount("phone-edit", row, "-9.00");
    // The computer edits the same row, so the phone's change is held.
    pair.mac.update_transaction_amount(row, "-7.00".parse().unwrap()).unwrap();
    let pair = Arc::new(Mutex::new(pair));
    let uploads = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let routes = ChangesOnly {
        devices: devices.clone(),
        pair: pair.clone(),
        lose_reply: Default::default(),
        uploads: uploads.clone(),
    };
    let (running, computer) = app_server_with(chrono::Utc::now().timestamp(), false, Arc::new(routes));
    let phone = Phone::new(Arc::new(MemorySecrets::default()));
    let copy = RealCopy(pair.clone());
    let mut memory = Memory::default();
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        pair_with(&phone, &devices, computer).await;
        let id = devices.list().unwrap()[0]["id"].as_str().unwrap().to_owned();
        devices.set_may_write(&id, true).unwrap();
        let mut token = String::new();
        for _ in 0..3 {
            let answer = run(&copy, &phone, &mut memory, true, vec![]).await.unwrap();
            let SyncItemOutcome::Held(conflict) = &answer.waiting[0].outcome else {
                panic!("expected a conflict")
            };
            token = conflict.token.clone();
        }
        assert_eq!(uploads.load(SeqCst), 1);
        let choice = SyncChoice {
            operation_id: "phone-edit".into(),
            keep: SyncKeep::Computer,
            seen: vec![token],
        };
        let decided = run(&copy, &phone, &mut memory, false, vec![choice]).await.unwrap();
        assert!(decided.waiting.is_empty() && decided.replaced);
        assert!(crate::mobile::sync::pending(&pair.lock().unwrap().phone).unwrap().is_empty());
    });
    running.stop();
}
