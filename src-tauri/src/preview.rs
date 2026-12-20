//! Optional one-shot pairing with scripts/local.mjs. No URL or command is supplied by the webview.
use std::io::{self, Read};
use std::sync::Mutex;
use tauri::{State, WebviewWindow};

pub struct Pairing(pub Mutex<Option<(u16, String)>>);

pub fn read_pairing(input: impl Read) -> Option<(u16, String)> {
    let mut line = String::new();
    input.take(64).read_to_string(&mut line).ok()?;
    let (port, secret) = line.split_once(' ')?;
    let port = port.parse::<u16>().ok()?;
    if port == 0 || secret.len() != 32 || !secret.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some((port, secret.to_string()))
}

pub fn from_stdin() -> Pairing {
    Pairing(Mutex::new(read_pairing(io::stdin().lock())))
}

#[tauri::command]
pub fn take_preview(window: WebviewWindow, state: State<'_, Pairing>) -> Option<(u16, String)> {
    if window.label() != "main" {
        return None;
    }
    state.0.lock().ok()?.take()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_local_port_and_ephemeral_secret() {
        let secret = "a".repeat(32);
        let read = |s: String| read_pairing(s.as_bytes());
        assert_eq!(read(format!("1234 {secret}")), Some((1234, secret.clone())));
        assert!(read(format!("65536 {secret}")).is_none());
        assert!(read(format!("example.org {secret}")).is_none());
        assert!(read(format!("1234 {secret}'")).is_none());
        assert!(read("1234 ".into()).is_none());
    }
}
