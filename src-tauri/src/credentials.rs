//! Commands are additionally scoped to the local main webview by the Keychain capability.
use security_framework::passwords::{
    delete_generic_password, generic_password, set_generic_password, PasswordOptions,
};
use security_framework_sys::base::errSecItemNotFound;
use tauri::{Url, WebviewWindow};

const SERVICE: &str = "app.endurance.desktop.tars";
const INVALID: &str = "Invalid TARS server address.";

fn account(label: &str, server: &str) -> Result<String, &'static str> {
    if label != "main" {
        return Err("Keychain access denied.");
    }
    let url = Url::parse(server).map_err(|_| INVALID)?;
    let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    if !(url.scheme() == "https" || (local && url.scheme() == "http"))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.path().ends_with("/v1")
    {
        return Err(INVALID);
    }
    Ok(url.into())
}

fn optional<T>(result: security_framework::base::Result<T>) -> Result<Option<T>, &'static str> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(error) if error.code() == errSecItemNotFound => Ok(None),
        Err(_) => Err("Could not access the macOS Keychain."),
    }
}

#[tauri::command]
pub async fn save_token(
    window: WebviewWindow,
    server: String,
    token: String,
) -> Result<(), &'static str> {
    let account = account(window.label(), &server)?;
    save(SERVICE, &account, &token)
}

fn save(service: &str, account: &str, token: &str) -> Result<(), &'static str> {
    if token.trim().is_empty() {
        return Err("Enter a bearer token.");
    }
    set_generic_password(service, account, token.trim().as_bytes())
        .map_err(|_| "Could not save the token in the macOS Keychain.")
}

#[tauri::command]
pub async fn load_token(
    window: WebviewWindow,
    server: String,
) -> Result<Option<String>, &'static str> {
    let account = account(window.label(), &server)?;
    load(SERVICE, &account)
}

fn load(service: &str, account: &str) -> Result<Option<String>, &'static str> {
    let options = PasswordOptions::new_generic_password(service, account);
    optional(generic_password(options))?
        .map(String::from_utf8)
        .transpose()
        .map_err(|_| "The saved token is invalid.")
}

#[tauri::command]
pub async fn delete_token(window: WebviewWindow, server: String) -> Result<(), &'static str> {
    let account = account(window.label(), &server)?;
    delete(SERVICE, &account)
}

fn delete(service: &str, account: &str) -> Result<(), &'static str> {
    optional(delete_generic_password(service, account)).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;
    use security_framework::base::Error;

    #[test]
    fn restrict_accounts_to_main_and_canonical_endpoints() {
        assert_eq!(
            account("main", "https://EXAMPLE.test:443/one/v1").unwrap(),
            "https://example.test/one/v1"
        );
        assert_ne!(
            account("main", "https://example.test/one/v1"),
            account("main", "https://example.test/two/v1")
        );
        assert!(account("main", "http://127.0.0.1:1431/v1").is_ok());
        assert!(account("other", "https://example.test/v1").is_err());
        for invalid in [
            "https://example.test/v1?token=sample",
            "https://user@example.test/v1",
            "http://example.test/v1",
            "https://example.test",
            "file:///v1",
        ] {
            assert!(account("main", invalid).is_err());
        }
    }

    #[test]
    fn only_a_missing_record_means_no_token() {
        assert_eq!(optional(Ok(42)), Ok(Some(42)));
        assert_eq!(
            optional::<()>(Err(Error::from_code(errSecItemNotFound))),
            Ok(None)
        );
        assert!(optional::<()>(Err(Error::from_code(-1))).is_err());
    }

    #[test]
    #[ignore = "writes temporary synthetic records to the current macOS Keychain"]
    fn keychain_round_trip() {
        use std::time::{SystemTime, UNIX_EPOCH};

        // Use a unique service so this test never shares the application's records.
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let service = format!("{SERVICE}.test.{}.{nonce}", std::process::id());
        let first = account("main", "https://EXAMPLE.invalid:443/first/v1").unwrap();
        let second = account("main", "https://example.invalid/second/v1").unwrap();
        struct Cleanup<'a>(&'a str, [&'a str; 2]);
        impl Drop for Cleanup<'_> {
            fn drop(&mut self) {
                for key in self.1 {
                    let _ = delete(self.0, key);
                }
            }
        }

        for key in [&first, &second] {
            assert!(load(&service, key).unwrap().is_none());
        }
        let _cleanup = Cleanup(&service, [&first, &second]);
        save(&service, &first, "  synthetic-old  ").unwrap();
        save(&service, &second, "synthetic-other").unwrap();
        assert_eq!(
            load(&service, &first).unwrap().as_deref(),
            Some("synthetic-old")
        );
        save(&service, &first, "synthetic-new").unwrap();
        assert!(save(&service, &first, " ").is_err());
        assert_eq!(
            load(&service, &first).unwrap().as_deref(),
            Some("synthetic-new")
        );

        delete(&service, &first).unwrap();
        delete(&service, &first).unwrap();
        assert!(load(&service, &first).unwrap().is_none());
        assert_eq!(
            load(&service, &second).unwrap().as_deref(),
            Some("synthetic-other")
        );
        delete(&service, &second).unwrap();
        assert!(load(&service, &second).unwrap().is_none());
    }
}
