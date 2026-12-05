/**
 * Pure helpers for GBP media create/delete: URL canonicalization, Drive
 * confirm-page handling, image type/size/dimension checks, and request bodies.
 * No Google API calls live here.
 */

export const GBP_MIN_BYTES = 10 * 1024; // 10 KB
export const GBP_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const GBP_MIN_EDGE = 250; // px
export const COVER_RECOMMENDED_WIDTH = 1024;
export const COVER_RECOMMENDED_HEIGHT = 576;

/** Categories accepted by the tool. TEAM is accepted and mapped to API TEAMS. */
export const TOOL_CATEGORIES = [
  "COVER",
  "PROFILE",
  "ADDITIONAL",
  "EXTERIOR",
  "INTERIOR",
  "PRODUCT",
  "AT_WORK",
  "TEAM",
] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

/** Official v4 LocationAssociation.Category values we will send. */
export const API_CATEGORIES = [
  "COVER",
  "PROFILE",
  "ADDITIONAL",
  "EXTERIOR",
  "INTERIOR",
  "PRODUCT",
  "AT_WORK",
  "TEAMS",
] as const;
export type ApiCategory = (typeof API_CATEGORIES)[number];

export type MediaFormat = "PHOTO";

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function extractDriveFileId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    if (
      host !== "drive.google.com" &&
      host !== "docs.google.com" &&
      host !== "drive.usercontent.google.com"
    ) {
      return null;
    }
    const idParam = u.searchParams.get("id");
    if (idParam && /^[\w-]+$/.test(idParam)) return idParam;
    const file = u.pathname.match(/\/file\/d\/([\w-]+)/);
    if (file) return file[1];
    const uc = u.pathname.match(/\/uc\/(?:open|download)\/([\w-]+)/);
    if (uc) return uc[1];
    return null;
  } catch {
    return null;
  }
}

/** Rewrite Drive share/view links to the uc?export=download form Google (and we) can fetch. */
export function canonicalizeSourceUrl(sourceUrl: string): string {
  const trimmed = sourceUrl.trim();
  const id = extractDriveFileId(trimmed);
  if (id) return `https://drive.google.com/uc?export=download&id=${id}`;
  return trimmed;
}

export function extractDriveConfirmToken(html: string): string | null {
  const patterns = [
    /name=["']confirm["']\s+value=["']([^"']+)["']/i,
    /value=["']([^"']+)["']\s+name=["']confirm["']/i,
    /confirm=([0-9A-Za-z_-]{1,64})/,
    /["']uc-download-link["'][^>]*href=["'][^"']*confirm=([0-9A-Za-z_-]+)/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1] && m[1].toLowerCase() !== "download") return m[1];
  }
  return null;
}

export function mapCategory(category: string): ApiCategory {
  const raw = (category || "").trim().toUpperCase();
  if (raw === "TEAM" || raw === "TEAMS") return "TEAMS";
  if ((API_CATEGORIES as readonly string[]).includes(raw)) return raw as ApiCategory;
  const allowed = [...TOOL_CATEGORIES].join(", ");
  throw new Error(`Validation error: category must be one of ${allowed} (got '${category}').`);
}

export interface ParsedLocation {
  accountId?: string;
  locationId: string;
}

export function parseMediaLocation(args: {
  locationName?: string;
  accountId?: string;
  locationId?: string;
}): ParsedLocation {
  let accountId = args.accountId?.trim().replace(/^accounts\//, "") || undefined;
  let locationId = args.locationId?.trim().replace(/^locations\//, "") || undefined;
  const name = args.locationName?.trim();
  if (name) {
    const full = name.match(/^accounts\/([^/]+)\/locations\/([^/]+)\/?$/);
    const locOnly = name.match(/^(?:locations\/)?(\d+)$/);
    if (full) {
      accountId = accountId || full[1];
      locationId = locationId || full[2];
    } else if (locOnly) {
      locationId = locationId || locOnly[1];
    } else {
      throw new Error(
        `Validation error: locationName must be 'accounts/{accountId}/locations/{locationId}', 'locations/{locationId}', or a numeric ID (got '${name}').`
      );
    }
  }
  if (accountId && !/^[\w.-]+$/.test(accountId)) {
    throw new Error(`Validation error: invalid accountId '${accountId}'.`);
  }
  if (!locationId || !/^\d+$/.test(locationId)) {
    throw new Error(
      "Validation error: pass locationName (accounts/{a}/locations/{l} or locations/{l}) or locationId."
    );
  }
  return { accountId, locationId };
}

export function mediaParent(accountId: string, locationId: string): string {
  return `accounts/${accountId}/locations/${locationId}`;
}

export function createMediaUrl(accountId: string, locationId: string): string {
  return `https://mybusiness.googleapis.com/v4/${mediaParent(accountId, locationId)}/media`;
}

export function parseMediaName(mediaName: string): {
  accountId: string;
  locationId: string;
  mediaKey: string;
} {
  const m = mediaName.trim().match(/^accounts\/([^/]+)\/locations\/([^/]+)\/media\/([^/]+)$/);
  if (!m) {
    throw new Error(
      `Validation error: mediaName must be 'accounts/{accountId}/locations/{locationId}/media/{mediaKey}' (got '${mediaName}').`
    );
  }
  return { accountId: m[1], locationId: m[2], mediaKey: m[3] };
}

export function deleteMediaUrl(mediaName: string): string {
  const parsed = parseMediaName(mediaName);
  return `https://mybusiness.googleapis.com/v4/accounts/${parsed.accountId}/locations/${parsed.locationId}/media/${parsed.mediaKey}`;
}

export interface ImageInfo {
  contentType: string;
  kind: "jpeg" | "png";
  bytes: number;
  width: number;
  height: number;
}

export function sniffImage(buffer: Buffer): { kind: "jpeg" | "png"; contentType: string } | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { kind: "jpeg", contentType: "image/jpeg" };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { kind: "png", contentType: "image/png" };
  }
  return null;
}

export function readJpegDimensions(buffer: Buffer): { width: number; height: number } {
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buffer[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    // RST, standalone
    if (marker >= 0xd0 && marker <= 0xd7) {
      offset += 2;
      continue;
    }
    if (offset + 3 >= buffer.length) break;
    const size = buffer.readUInt16BE(offset + 2);
    // SOF0–SOF3, SOF5–SOF7, SOF9–SOF11, SOF13–SOF15 (not DHT/DAC etc.)
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      if (offset + 8 >= buffer.length) break;
      const height = buffer.readUInt16BE(offset + 5);
      const width = buffer.readUInt16BE(offset + 7);
      return { width, height };
    }
    if (size < 2) break;
    offset += 2 + size;
  }
  throw new Error("Validation error: could not read JPEG dimensions.");
}

export function readPngDimensions(buffer: Buffer): { width: number; height: number } {
  // signature (8) + IHDR length(4) + 'IHDR'(4) + data
  if (buffer.length < 24 || buffer.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("Validation error: could not read PNG dimensions.");
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return { width, height };
}

export function inspectImageBuffer(buffer: Buffer, contentTypeHeader?: string | null): ImageInfo {
  const sniffed = sniffImage(buffer);
  if (!sniffed) {
    const header = (contentTypeHeader || "").split(";")[0].trim().toLowerCase();
    throw new Error(
      `Validation error: URL did not return a JPEG or PNG image (content-type '${header || "unknown"}'). GBP photo uploads require image/jpeg or image/png.`
    );
  }
  const dims = sniffed.kind === "jpeg" ? readJpegDimensions(buffer) : readPngDimensions(buffer);
  return {
    contentType: sniffed.contentType,
    kind: sniffed.kind,
    bytes: buffer.length,
    width: dims.width,
    height: dims.height,
  };
}

export interface ImageValidation extends ImageInfo {
  ok: true;
  finalUrl: string;
  sourceUrl: string;
  canonicalUrl: string;
  usedConfirmPage: boolean;
  warnings: string[];
}

export function validateImageConstraints(
  image: ImageInfo,
  category: ApiCategory
): string[] {
  const errors: string[] = [];
  if (image.bytes < GBP_MIN_BYTES) {
    errors.push(
      `File is ${image.bytes} bytes; GBP requires at least ${GBP_MIN_BYTES} bytes (10 KB).`
    );
  }
  if (image.bytes > GBP_MAX_BYTES) {
    errors.push(
      `File is ${image.bytes} bytes; GBP limit is ${GBP_MAX_BYTES} bytes (5 MB).`
    );
  }
  if (image.width < GBP_MIN_EDGE || image.height < GBP_MIN_EDGE) {
    errors.push(
      `Image is ${image.width}x${image.height}; GBP requires at least ${GBP_MIN_EDGE}x${GBP_MIN_EDGE} pixels.`
    );
  }
  if (errors.length) {
    throw new Error(`Validation error: ${errors.join(" ")}`);
  }
  const warnings: string[] = [];
  if (
    category === "COVER" &&
    (image.width < COVER_RECOMMENDED_WIDTH || image.height < COVER_RECOMMENDED_HEIGHT)
  ) {
    warnings.push(
      `Cover photos are recommended at ${COVER_RECOMMENDED_WIDTH}x${COVER_RECOMMENDED_HEIGHT} or larger (got ${image.width}x${image.height}). The image meets the minimum ${GBP_MIN_EDGE}x${GBP_MIN_EDGE} requirement.`
    );
  }
  return warnings;
}

export function buildCreateMediaBody(opts: {
  sourceUrl: string;
  category: ApiCategory;
  mediaFormat?: MediaFormat;
  description?: string;
}): { body: Record<string, unknown>; warnings: string[] } {
  const mediaFormat = opts.mediaFormat || "PHOTO";
  if (mediaFormat !== "PHOTO") {
    throw new Error("Validation error: gbp_create_media currently supports mediaFormat=PHOTO only.");
  }
  const warnings: string[] = [];
  const body: Record<string, unknown> = {
    mediaFormat: "PHOTO",
    locationAssociation: { category: opts.category },
    sourceUrl: opts.sourceUrl,
  };
  const desc = opts.description?.trim();
  if (desc) {
    if (opts.category === "COVER") {
      warnings.push(
        "description is not applied for COVER photos (Google ignores or rejects it), so it was omitted from the request body."
      );
    } else {
      body.description = desc;
    }
  }
  return { body, warnings };
}

interface FetchResult {
  status: number;
  contentType: string;
  buffer: Buffer;
  finalUrl: string;
  setCookie: string[];
}

function mergeCookies(existing: string, setCookie: string[]): string {
  const map = new Map<string, string>();
  for (const part of existing.split(";")) {
    const p = part.trim();
    if (!p) continue;
    const eq = p.indexOf("=");
    if (eq > 0) map.set(p.slice(0, eq), p.slice(eq + 1));
  }
  for (const sc of setCookie) {
    const pair = sc.split(";")[0];
    const eq = pair.indexOf("=");
    if (eq > 0) map.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function fetchOnce(
  url: string,
  cookie: string,
  maxBytes: number
): Promise<FetchResult> {
  const res = await fetch(url, {
    method: "GET",
    redirect: "follow",
    headers: {
      "User-Agent": UA,
      Accept: "image/jpeg,image/png,image/*,*/*;q=0.8",
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const isHtml = contentType.includes("text/html");
  const limit = isHtml ? Math.max(maxBytes, 1024 * 1024) : maxBytes + 1;
  if (!res.body) {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > limit) {
      throw new Error(
        `Validation error: download exceeded ${GBP_MAX_BYTES} bytes (5 MB GBP limit).`
      );
    }
    const setCookie = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    return {
      status: res.status,
      contentType,
      buffer: Buffer.from(ab),
      finalUrl: res.url || url,
      setCookie,
    };
  }
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new Error(
        `Validation error: download exceeded ${GBP_MAX_BYTES} bytes (5 MB GBP limit).`
      );
    }
    chunks.push(Buffer.from(value));
  }
  const setCookie = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  return {
    status: res.status,
    contentType,
    buffer: Buffer.concat(chunks),
    finalUrl: res.url || url,
    setCookie,
  };
}

export async function fetchPublicImage(
  sourceUrl: string
): Promise<{
  image: ImageInfo;
  finalUrl: string;
  canonicalUrl: string;
  sourceUrl: string;
  usedConfirmPage: boolean;
}> {
  if (!/^https?:\/\//i.test(sourceUrl.trim())) {
    throw new Error("Validation error: sourceUrl must start with http:// or https://.");
  }
  const canonicalUrl = canonicalizeSourceUrl(sourceUrl);
  let url = canonicalUrl;
  let cookie = "";
  let usedConfirmPage = false;
  let last: FetchResult | null = null;

  for (let attempt = 0; attempt < 4; attempt++) {
    last = await fetchOnce(url, cookie, GBP_MAX_BYTES);
    cookie = mergeCookies(cookie, last.setCookie);
    if (last.status >= 400) {
      throw new Error(
        `Validation error: could not fetch sourceUrl (HTTP ${last.status} from ${last.finalUrl}).`
      );
    }
    const sniffed = sniffImage(last.buffer);
    if (sniffed) {
      const image = inspectImageBuffer(last.buffer, last.contentType);
      return {
        image,
        finalUrl: last.finalUrl,
        canonicalUrl,
        sourceUrl: sourceUrl.trim(),
        usedConfirmPage,
      };
    }
    const looksHtml =
      last.contentType.includes("text/html") ||
      last.buffer.subarray(0, 64).toString("utf8").toLowerCase().includes("<html");
    if (!looksHtml) {
      inspectImageBuffer(last.buffer, last.contentType); // throws
    }
    const html = last.buffer.toString("utf8");
    const token = extractDriveConfirmToken(html);
    const id =
      extractDriveFileId(canonicalUrl) ||
      extractDriveFileId(last.finalUrl) ||
      extractDriveFileId(url) ||
      new URL(url).searchParams.get("id") ||
      new URL(canonicalUrl).searchParams.get("id");
    if (!id || !token) {
      throw new Error(
        "Validation error: sourceUrl returned an HTML page instead of an image. If this is a Google Drive link, make sure the file is shared as 'Anyone with the link', or host the image on a direct public URL."
      );
    }
    usedConfirmPage = true;
    const current = new URL(url);
    const next = new URL(current.href);
    // Stay on the current host (real Drive or a test server). Drive share links
    // have already been canonicalized to /uc?export=download.
    if (!next.pathname.includes("/uc")) next.pathname = "/uc";
    next.searchParams.set("export", "download");
    next.searchParams.set("id", id);
    next.searchParams.set("confirm", token);
    url = next.toString();
  }
  throw new Error(
    "Validation error: sourceUrl kept returning a Google Drive confirm page instead of the image."
  );
}

export async function validateSourceImage(
  sourceUrl: string,
  category: ApiCategory
): Promise<ImageValidation> {
  const fetched = await fetchPublicImage(sourceUrl);
  const warnings = validateImageConstraints(fetched.image, category);
  if (fetched.usedConfirmPage) {
    warnings.push(
      "The Drive file required a virus-scan confirm page. Google's own fetch of sourceUrl may hit the same page; if create fails, host the image on a direct public URL."
    );
  }
  return {
    ok: true,
    ...fetched.image,
    finalUrl: fetched.finalUrl,
    sourceUrl: fetched.sourceUrl,
    canonicalUrl: fetched.canonicalUrl,
    usedConfirmPage: fetched.usedConfirmPage,
    warnings,
  };
}
