import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  GBP_MAX_BYTES,
  GBP_MIN_BYTES,
  buildCreateMediaBody,
  canonicalizeSourceUrl,
  createMediaUrl,
  deleteMediaUrl,
  extractDriveConfirmToken,
  extractDriveFileId,
  fetchPublicImage,
  inspectImageBuffer,
  mapCategory,
  parseMediaLocation,
  parseMediaName,
  validateImageConstraints,
  validateSourceImage,
} from "../dist/media-utils.js";

const fix = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const read = (name) => fs.readFileSync(path.join(fix, name));

function startServer(routes) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const route = routes[url.pathname];
      if (!route) {
        res.statusCode = 404;
        res.end("missing");
        return;
      }
      route(req, res, url);
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        server,
        url: (p) => `http://127.0.0.1:${port}${p}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test("extracts Drive file ids from common URL shapes", () => {
  const id = "1S7rby_NC8rEMFaMxMqMJJXTib0V4Vetr";
  assert.equal(extractDriveFileId(`https://drive.google.com/uc?export=download&id=${id}`), id);
  assert.equal(extractDriveFileId(`https://drive.google.com/file/d/${id}/view?usp=sharing`), id);
  assert.equal(extractDriveFileId(`https://drive.google.com/open?id=${id}`), id);
  assert.equal(extractDriveFileId(`https://docs.google.com/uc?export=download&id=${id}`), id);
  assert.equal(extractDriveFileId("https://example.com/photo.jpg"), null);
});

test("canonicalizes Drive URLs to uc?export=download", () => {
  const id = "1S7rby_NC8rEMFaMxMqMJJXTib0V4Vetr";
  assert.equal(
    canonicalizeSourceUrl(`https://drive.google.com/file/d/${id}/view`),
    `https://drive.google.com/uc?export=download&id=${id}`
  );
  assert.equal(
    canonicalizeSourceUrl("https://cdn.example.com/a.jpg"),
    "https://cdn.example.com/a.jpg"
  );
});

test("parses Drive confirm tokens from HTML", () => {
  const html = `
    <form id="download-form" action="/uc">
      <input name="id" value="abc">
      <input name="confirm" value="tX9k">
    </form>
    <a id="uc-download-link" href="/uc?export=download&confirm=tX9k&id=abc">Download anyway</a>
  `;
  assert.equal(extractDriveConfirmToken(html), "tX9k");
  assert.equal(extractDriveConfirmToken("<html><body>nope</body></html>"), null);
});

test("maps TEAM to API TEAMS and rejects unknown categories", () => {
  assert.equal(mapCategory("TEAM"), "TEAMS");
  assert.equal(mapCategory("teams"), "TEAMS");
  assert.equal(mapCategory("COVER"), "COVER");
  assert.equal(mapCategory("PROFILE"), "PROFILE");
  assert.throws(() => mapCategory("LOGO"), /category must be one of/);
});

test("parses locationName, accountId, and locationId forms", () => {
  assert.deepEqual(parseMediaLocation({ locationName: "accounts/111/locations/222" }), {
    accountId: "111",
    locationId: "222",
  });
  assert.deepEqual(parseMediaLocation({ locationName: "locations/456" }), {
    accountId: undefined,
    locationId: "456",
  });
  assert.deepEqual(parseMediaLocation({ locationName: "456" }), {
    accountId: undefined,
    locationId: "456",
  });
  assert.deepEqual(
    parseMediaLocation({ accountId: "accounts/111", locationId: "locations/222" }),
    { accountId: "111", locationId: "222" }
  );
  assert.throws(() => parseMediaLocation({}), /locationName/);
  assert.throws(() => parseMediaLocation({ locationName: "accounts/1/posts/2" }), /locationName must be/);
});

test("builds create and delete API URLs and validates mediaName", () => {
  assert.equal(
    createMediaUrl("111", "222"),
    "https://mybusiness.googleapis.com/v4/accounts/111/locations/222/media"
  );
  assert.equal(
    deleteMediaUrl("accounts/111/locations/222/media/profile"),
    "https://mybusiness.googleapis.com/v4/accounts/111/locations/222/media/profile"
  );
  assert.deepEqual(parseMediaName("accounts/111/locations/222/media/ABC"), {
    accountId: "111",
    locationId: "222",
    mediaKey: "ABC",
  });
  assert.throws(() => parseMediaName("locations/222/media/ABC"), /mediaName must be/);
});

test("reads JPEG and PNG dimensions", () => {
  const jpg = inspectImageBuffer(read("ok-300x300.jpg"));
  assert.equal(jpg.kind, "jpeg");
  assert.equal(jpg.width, 300);
  assert.equal(jpg.height, 300);
  const png = inspectImageBuffer(read("ok-300x300.png"));
  assert.equal(png.kind, "png");
  assert.equal(png.width, 300);
  assert.equal(png.height, 300);
  assert.throws(() => inspectImageBuffer(Buffer.from("not-an-image")), /JPEG or PNG/);
});

test("enforces 10KB-5MB and 250x250, warns on small covers", () => {
  const ok = inspectImageBuffer(read("ok-300x300.jpg"));
  assert.deepEqual(validateImageConstraints(ok, "ADDITIONAL"), []);

  const coverRec = inspectImageBuffer(read("cover-1024x576.jpg"));
  assert.deepEqual(validateImageConstraints(coverRec, "COVER"), []);

  const smallCover = inspectImageBuffer(read("small-cover-400x300.jpg"));
  const warnings = validateImageConstraints(smallCover, "COVER");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /recommended at 1024x576/);

  const tiny = inspectImageBuffer(read("tiny-100x100.jpg"));
  assert.throws(() => validateImageConstraints(tiny, "ADDITIONAL"), /at least 250x250/);

  const tinyBytes = inspectImageBuffer(read("tinybytes-250x250.jpg"));
  assert.ok(tinyBytes.bytes < GBP_MIN_BYTES);
  assert.throws(() => validateImageConstraints(tinyBytes, "ADDITIONAL"), /at least 10240 bytes/);

  const huge = { ...ok, bytes: GBP_MAX_BYTES + 1 };
  assert.throws(() => validateImageConstraints(huge, "ADDITIONAL"), /5 MB/);
});

test("buildCreateMediaBody uses TEAMS, omits COVER description, keeps others", () => {
  const cover = buildCreateMediaBody({
    sourceUrl: "https://example.com/c.jpg",
    category: "COVER",
    description: "should be dropped",
  });
  assert.deepEqual(cover.body, {
    mediaFormat: "PHOTO",
    locationAssociation: { category: "COVER" },
    sourceUrl: "https://example.com/c.jpg",
  });
  assert.match(cover.warnings[0], /description is not applied for COVER/);

  const extra = buildCreateMediaBody({
    sourceUrl: "https://example.com/a.jpg",
    category: "TEAMS",
    description: "Staff photo",
  });
  assert.equal(extra.body.locationAssociation.category, "TEAMS");
  assert.equal(extra.body.description, "Staff photo");
  assert.deepEqual(extra.warnings, []);
});

test("fetchPublicImage follows a Drive-style confirm page and serves JPEG", async () => {
  const image = read("ok-300x300.jpg");
  const id = "1S7rby_NC8rEMFaMxMqMJJXTib0V4Vetr";
  let downloaded = false;
  const srv = await startServer({
    "/uc": (req, res, url) => {
      const confirm = url.searchParams.get("confirm");
      if (!confirm) {
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(
          `<html><body><input name="confirm" value="OKTOKEN"><a href="/uc?export=download&confirm=OKTOKEN&id=${id}">Download anyway</a></body></html>`
        );
        return;
      }
      assert.equal(confirm, "OKTOKEN");
      downloaded = true;
      res.setHeader("content-type", "application/octet-stream");
      res.end(image);
    },
  });
  try {
    const result = await fetchPublicImage(`${srv.url("/uc")}?export=download&id=${id}`);
    assert.equal(result.usedConfirmPage, true);
    assert.equal(result.image.width, 300);
    assert.equal(result.image.height, 300);
    assert.equal(result.image.kind, "jpeg");
    assert.equal(downloaded, true);
  } finally {
    await srv.close();
  }
});

test("validateSourceImage returns warnings for a small cover photo", async () => {
  const image = read("small-cover-400x300.jpg");
  const srv = await startServer({
    "/cover.jpg": (_req, res) => {
      res.setHeader("content-type", "image/jpeg");
      res.end(image);
    },
  });
  try {
    const result = await validateSourceImage(srv.url("/cover.jpg"), "COVER");
    assert.equal(result.ok, true);
    assert.equal(result.width, 400);
    assert.equal(result.height, 300);
    assert.ok(result.warnings.some((w) => /1024x576/.test(w)));
  } finally {
    await srv.close();
  }
});

test("createMedia dryRun defaults to true (not false)", async () => {
  // Import the source text to lock the default: dryRun !== false
  const client = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/gbp-client.ts"),
    "utf8"
  );
  assert.match(client, /const dryRun = params\.dryRun !== false;/);
  assert.match(client, /export async function createMedia/);
  assert.match(client, /export async function deleteMedia/);
  const mediaTools = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/tools/media.ts"),
    "utf8"
  );
  assert.match(mediaTools, /gbp_create_media/);
  assert.match(mediaTools, /gbp_delete_media/);
  assert.match(mediaTools, /\.default\(true\)/);
  // delete is only registered as its own tool, never called from create
  const createBlock = mediaTools.slice(
    mediaTools.indexOf("gbp_create_media"),
    mediaTools.indexOf("gbp_delete_media")
  );
  assert.doesNotMatch(createBlock, /deleteMedia\(/);
});

test("existing list/post tool names stay registered in 1.4.0", () => {
  const index = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/index.ts"),
    "utf8"
  );
  assert.match(index, /version: "1.4.0"/);
  const posts = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/tools/posts.ts"),
    "utf8"
  );
  assert.match(posts, /dryRun/);
  assert.match(posts, /actionType=CALL/);
});
