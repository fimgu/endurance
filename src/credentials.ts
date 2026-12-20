/// <reference lib="esnext.disposable" />
import { invoke, isTauri } from "@tauri-apps/api/core";
import { endpoint } from "./tars/client.ts";

export function supportsKeychain(): boolean {
  return isTauri() && "__ENDURANCE_KEYCHAIN__" in window;
}

async function keychain<T>(command: string, server: string, token?: string): Promise<T> {
  if (!supportsKeychain()) throw Error("The macOS Keychain is unavailable.");
  const account = endpoint(server);
  try {
    return await invoke<T>(command, { server: account, token });
  } catch (error) {
    throw Error(typeof error === "string" ? error : "Could not access the macOS Keychain.");
  }
}

export async function saveToken(server: string, token: string): Promise<void> {
  await keychain("save_token", server, token);
}

export async function loadToken(server: string): Promise<string | null> {
  if (!supportsKeychain()) return null;
  return keychain<string | null>("load_token", server);
}

export async function deleteToken(server: string): Promise<void> {
  await keychain("delete_token", server);
}
