import http from "http";
import { createOAuth2Client, getAuthUrl, getRedirectUri, saveTokens } from "./auth.js";
import open from "open";

const oauth2Client = createOAuth2Client();
const authUrl = getAuthUrl(oauth2Client);
const redirectUri = new URL(getRedirectUri());
const listenPort = redirectUri.port
  ? Number(redirectUri.port)
  : redirectUri.protocol === "https:"
    ? 443
    : 80;
const callbackPath = redirectUri.pathname || "/callback";
const listenHost =
  redirectUri.hostname === "localhost" ? "127.0.0.1" : redirectUri.hostname;

const server = http.createServer(async (req, res) => {
  const reqUrl = req.url ? new URL(req.url, redirectUri.origin) : null;
  if (!reqUrl || reqUrl.pathname !== callbackPath) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const code = reqUrl.searchParams.get("code");

  if (!code) {
    res.writeHead(400);
    res.end("No code received");
    return;
  }

  try {
    const { tokens } = await oauth2Client.getToken(code);
    saveTokens(tokens as Record<string, unknown>);
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<h1>Authorization successful!</h1><p>You can close this window.</p>");
    console.log("Tokens saved successfully!");
    setTimeout(() => process.exit(0), 500);
  } catch (err) {
    res.writeHead(500);
    res.end("Token exchange failed: " + String(err));
    console.error("Token exchange error:", err);
  }
});

server.listen(listenPort, listenHost, () => {
  console.log("Opening browser for Google authorization...");
  console.log("Listening for the OAuth callback on", redirectUri.href);
  console.log("If the browser doesn't open, visit:", authUrl);
  open(authUrl);
});
