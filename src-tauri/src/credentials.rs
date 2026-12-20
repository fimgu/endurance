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
    if token.trim().is_empty() {
        return Err("Enter a bearer token.");
    }
    set_generic_password(SERVICE, &account, token.trim().as_bytes())
        .map_err(|_| "Could not save the token in the macOS Keychain.")
}

#[tauri::command]
pub async fn load_token(
    window: WebviewWindow,
    server: String,
) -> Result<Option<String>, &'static str> {
    let account = account(window.label(), &server)?;
    let options = PasswordOptions::new_generic_password(SERVICE, &account);
    optional(generic_password(options))?
        .map(String::from_utf8)
        .transpose()
        .map_err(|_| "The saved token is invalid.")
}

#[tauri::command]
pub async fn delete_token(window: WebviewWindow, server: String) -> Result<(), &'static str> {
    let account = account(window.label(), &server)?;
    optional(delete_generic_password(SERVICE, &account)).map(|_| ())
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
}
