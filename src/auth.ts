import { google } from "googleapis";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_REDIRECT_URI = "http://localhost:3456/callback";
const DEFAULT_TOKENS_PATH = path.join(__dirname, "..", "credentials", "gbp-tokens.json");

const SCOPES = ["https://www.googleapis.com/auth/business.manage"];

/** Load key=value pairs from a local .env file without overriding existing env vars. */
function loadDotEnv() {
  const envPath = path.join(__dirname, "..", ".env");
  if (!fs.existsSync(envPath)) return;
  for (const raw of fs.readFileSync(envPath, "utf-8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv();

export function getRedirectUri(): string {
  return process.env.GOOGLE_REDIRECT_URI || DEFAULT_REDIRECT_URI;
}

export function getTokensPath(): string {
  return process.env.GBP_TOKENS_PATH || DEFAULT_TOKENS_PATH;
}

export function createOAuth2Client() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set");
  }
  return new google.auth.OAuth2(clientId, clientSecret, getRedirectUri());
}

export function getAuthUrl(oauth2Client: InstanceType<typeof google.auth.OAuth2>) {
  return oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: SCOPES,
  });
}

export function saveTokens(tokens: Record<string, unknown>) {
  const tokensPath = getTokensPath();
  fs.mkdirSync(path.dirname(tokensPath), { recursive: true });
  fs.writeFileSync(tokensPath, JSON.stringify(tokens, null, 2));
}

export function loadTokens(): Record<string, unknown> | null {
  const tokensPath = getTokensPath();
  if (!fs.existsSync(tokensPath)) return null;
  return JSON.parse(fs.readFileSync(tokensPath, "utf-8"));
}

export async function getAuthenticatedClient() {
  const client = createOAuth2Client();
  const tokens = loadTokens();
  if (!tokens) {
    throw new Error(
      "No tokens found. Run `npm run auth` first to authorize the application."
    );
  }
  client.setCredentials(tokens as any);

  client.on("tokens", (newTokens) => {
    const merged = { ...tokens, ...newTokens };
    saveTokens(merged);
  });

  return client;
}
