import type { App } from "obsidian";

const SECRET_ID = "fingertip-translation-gemini-api-key";

/** `App.secretStorage` có từ Obsidian 1.11.4, chưa có trong bản type đang dùng. */
interface SecretStorageLike {
  getSecret(id: string): string | null;
  setSecret(id: string, secret: string): void;
}

function storage(app: App): SecretStorageLike | undefined {
  return (app as App & { secretStorage?: SecretStorageLike }).secretStorage;
}

/**
 * Reads the Gemini API key from Obsidian's secret storage, so it never ends up in the plugin's data.json.
 */
export function getGeminiApiKey(app: App): string {
  return storage(app)?.getSecret(SECRET_ID)?.trim() ?? "";
}

export function setGeminiApiKey(app: App, key: string): void {
  const secrets = storage(app);
  if (!secrets) throw new Error("Obsidian bản này không hỗ trợ lưu API key an toàn, hãy cập nhật Obsidian");
  secrets.setSecret(SECRET_ID, key.trim());
}
