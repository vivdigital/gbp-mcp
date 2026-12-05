import fs from "fs";
import { getAuthenticatedClient } from "./auth.js";
import {
  buildCreateMediaBody,
  canonicalizeSourceUrl,
  createMediaUrl,
  deleteMediaUrl,
  mapCategory,
  mediaParent,
  parseMediaLocation,
  parseMediaName,
  validateSourceImage,
  type ApiCategory,
  type MediaFormat,
} from "./media-utils.js";

const BASE_URL = "https://mybusiness.googleapis.com/v4";
const ACCOUNT_MGMT_URL = "https://mybusinessaccountmanagement.googleapis.com/v1";
const BUSINESS_INFO_URL = "https://mybusinessbusinessinformation.googleapis.com/v1";

async function getAccessToken(): Promise<string> {
  const client = await getAuthenticatedClient();
  const { token } = await client.getAccessToken();
  if (!token) throw new Error("Failed to get access token");
  return token;
}

async function apiRequest(
  url: string,
  method: string = "GET",
  body?: Record<string, unknown>
): Promise<unknown> {
  const token = await getAccessToken();
  const options: RequestInit = {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  };
  if (body) options.body = JSON.stringify(body);

  let response = await fetch(url, options);
  let text = await response.text();
  // Retry transient Google 429/503 (not for POST, which is not idempotent)
  for (let attempt = 0; attempt < 3 && method !== "POST" && (response.status === 503 || response.status === 429); attempt++) {
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    response = await fetch(url, options);
    text = await response.text();
  }

  if (!response.ok) {
    throw new Error(`GBP API error ${response.status}: ${text}`);
  }
  return text ? JSON.parse(text) : {};
}

// === Accounts ===

async function listAllPages(
  baseUrl: string,
  key: "accounts" | "locations",
  pageSize: number,
  extraQuery: string = ""
): Promise<Record<string, unknown>> {
  const items: unknown[] = [];
  let pageToken = "";
  for (let i = 0; i < 20; i++) {
    let url = `${baseUrl}?pageSize=${pageSize}${extraQuery}`;
    if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;
    const res = (await apiRequest(url)) as Record<string, unknown>;
    items.push(...((res[key] as unknown[]) ?? []));
    pageToken = (res.nextPageToken as string) ?? "";
    if (!pageToken) break;
  }
  return { [key]: items };
}

export async function listAccounts(): Promise<unknown> {
  return listAllPages(`${ACCOUNT_MGMT_URL}/accounts`, "accounts", 20);
}

// === Locations ===

export async function listLocations(accountId: string): Promise<unknown> {
  return listAllPages(
    `${BUSINESS_INFO_URL}/accounts/${accountId}/locations`,
    "locations",
    100,
    "&readMask=name,title,storefrontAddress,websiteUri,phoneNumbers,regularHours"
  );
}
// === Local Posts ===

export async function listPosts(
  locationName: string,
  pageSize: number = 10,
  pageToken?: string
): Promise<unknown> {
  let url = `${BASE_URL}/${locationName}/localPosts?pageSize=${pageSize}`;
  if (pageToken) url += `&pageToken=${pageToken}`;
  return apiRequest(url);
}

export async function getPost(postName: string): Promise<unknown> {
  return apiRequest(`${BASE_URL}/${postName}`);
}

export interface CreatePostParams {
  locationName: string;
  summary: string;
  languageCode?: string;
  topicType?: "STANDARD" | "EVENT" | "OFFER";
  actionType?: string;
  actionUrl?: string;
  mediaUrl?: string;
  mediaFormat?: "PHOTO" | "VIDEO";
  eventTitle?: string;
  eventStartDate?: string;
  eventStartTime?: string;
  eventEndDate?: string;
  eventEndTime?: string;
  offerCouponCode?: string;
  offerTermsConditions?: string;
  offerRedeemOnlineUrl?: string;
  dryRun?: boolean;
}

export const CTA_ACTION_TYPES = ["BOOK", "ORDER", "SHOP", "LEARN_MORE", "SIGN_UP", "CALL"] as const;

/**
 * Build a LocalPost callToAction.
 * - CALL: {actionType:"CALL"} with NO url (Google returns 400 "URL is not needed for CALL actions"
 *   if a url is sent; the button dials the profile's primary phone). Any actionUrl passed is ignored.
 * - BOOK/ORDER/SHOP/LEARN_MORE/SIGN_UP: actionUrl is required.
 */
export function buildCallToAction(
  actionType?: string,
  actionUrl?: string
): { actionType: string; url?: string } | undefined {
  const url = actionUrl?.trim();
  if (!actionType) {
    if (url) throw new Error("Validation error: actionUrl was given without actionType. Set actionType (BOOK, ORDER, SHOP, LEARN_MORE, SIGN_UP) or drop actionUrl.");
    return undefined;
  }
  if (!(CTA_ACTION_TYPES as readonly string[]).includes(actionType)) {
    throw new Error(`Validation error: unknown actionType '${actionType}'. Use one of ${CTA_ACTION_TYPES.join(", ")}.`);
  }
  if (actionType === "CALL") return { actionType: "CALL" };
  if (!url) {
    throw new Error(`Validation error: actionUrl is required when actionType is ${actionType} (only CALL works without a URL).`);
  }
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(`Validation error: actionUrl must start with http:// or https:// (got '${url}').`);
  }
  return { actionType, url };
}

function buildDate(dateStr: string, timeStr?: string) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const date: Record<string, unknown> = { year, month, day };
  if (timeStr) {
    const [hours, minutes] = timeStr.split(":").map(Number);
    return { date, time: { hours, minutes, seconds: 0 } };
  }
  return { date };
}

export async function createPost(params: CreatePostParams): Promise<unknown> {
  const body: Record<string, unknown> = {
    summary: params.summary,
    languageCode: params.languageCode || "en",
    topicType: params.topicType || "STANDARD",
  };

  const cta = buildCallToAction(params.actionType, params.actionUrl);
  if (cta) body.callToAction = cta;

  if (params.mediaUrl) {
    body.media = [
      {
        mediaFormat: params.mediaFormat || "PHOTO",
        sourceUrl: params.mediaUrl,
      },
    ];
  }

  if (params.topicType === "EVENT" && params.eventTitle) {
    body.event = {
      title: params.eventTitle,
      schedule: {
        startDate: params.eventStartDate
          ? buildDate(params.eventStartDate, params.eventStartTime)
          : undefined,
        endDate: params.eventEndDate
          ? buildDate(params.eventEndDate, params.eventEndTime)
          : undefined,
      },
    };
  }

  if (params.topicType === "OFFER") {
    body.offer = {
      couponCode: params.offerCouponCode,
      termsConditions: params.offerTermsConditions,
      redeemOnlineUrl: params.offerRedeemOnlineUrl,
    };
  }

  const createUrl = `${BASE_URL}/${params.locationName}/localPosts`;
  if (params.dryRun) {
    return { dryRun: true, note: "Validated only; nothing was sent to Google.", method: "POST", url: createUrl, body };
  }
  return apiRequest(
    createUrl,
    "POST",
    body
  );
}

export interface UpdatePostParams {
  postName: string;
  summary?: string;
  actionType?: string;
  actionUrl?: string;
  removeCallToAction?: boolean;
  dryRun?: boolean;
}

export async function updatePost(params: UpdatePostParams): Promise<unknown> {
  const { postName, summary, actionType, actionUrl, removeCallToAction, dryRun } = params;
  const body: Record<string, unknown> = {};
  const mask: string[] = [];
  if (summary !== undefined) {
    body.summary = summary;
    mask.push("summary");
  }
  if (removeCallToAction) {
    if (actionType || actionUrl) {
      throw new Error("Validation error: removeCallToAction cannot be combined with actionType/actionUrl.");
    }
    // callToAction in the mask but absent from the body clears the button.
    mask.push("callToAction");
  } else {
    const cta = buildCallToAction(actionType, actionUrl);
    if (cta) {
      body.callToAction = cta;
      mask.push("callToAction");
    }
  }
  if (mask.length === 0) {
    throw new Error("Validation error: nothing to update. Pass summary, actionType (plus actionUrl unless CALL), or removeCallToAction=true.");
  }
  const patchUrl = `${BASE_URL}/${postName}?updateMask=${mask.join(",")}`;
  if (dryRun) {
    return { dryRun: true, note: "Validated only; nothing was sent to Google.", method: "PATCH", url: patchUrl, body };
  }
  return apiRequest(patchUrl, "PATCH", body);
}

export async function deletePost(postName: string): Promise<unknown> {
  return apiRequest(`${BASE_URL}/${postName}`, "DELETE");
}

// === Reviews ===

export async function listReviews(
  locationName: string,
  pageSize: number = 20,
  pageToken?: string
): Promise<unknown> {
  let url = `${BASE_URL}/${locationName}/reviews?pageSize=${pageSize}`;
  if (pageToken) url += `&pageToken=${pageToken}`;
  return apiRequest(url);
}

export async function getReview(reviewName: string): Promise<unknown> {
  return apiRequest(`${BASE_URL}/${reviewName}`);
}

export async function replyToReview(
  reviewName: string,
  comment: string
): Promise<unknown> {
  return apiRequest(`${BASE_URL}/${reviewName}/reply`, "PUT", { comment });
}

export async function deleteReviewReply(reviewName: string): Promise<unknown> {
  return apiRequest(`${BASE_URL}/${reviewName}/reply`, "DELETE");
}

// === Media ===

export async function listMedia(locationName: string): Promise<unknown> {
  return apiRequest(`${BASE_URL}/${locationName}/media`);
}

export async function getMediaInsights(locationName: string): Promise<unknown> {
  return apiRequest(
    `${BASE_URL}/${locationName}/media?view=BASIC`
  );
}

export async function getMediaItem(mediaName: string): Promise<unknown> {
  const parsed = parseMediaName(mediaName);
  return apiRequest(
    `${BASE_URL}/accounts/${parsed.accountId}/locations/${parsed.locationId}/media/${parsed.mediaKey}`
  );
}

/**
 * Resolve accounts/{a}/locations/{l} from a full name, or from locations/{id}
 * by walking accounts. Also verifies the location is reachable (getLocation).
 */
export async function resolveLocationResource(args: {
  locationName?: string;
  accountId?: string;
  locationId?: string;
}): Promise<{
  accountId: string;
  locationId: string;
  parent: string;
  location: unknown;
}> {
  const parsed = parseMediaLocation(args);
  const location = await getLocation(`locations/${parsed.locationId}`);
  let accountId = parsed.accountId;
  if (!accountId) {
    accountId = await findAccountForLocation(parsed.locationId);
  }
  return {
    accountId,
    locationId: parsed.locationId,
    parent: mediaParent(accountId, parsed.locationId),
    location,
  };
}

async function findAccountForLocation(locationId: string): Promise<string> {
  const accountsRes = (await listAccounts()) as { accounts?: Array<{ name?: string }> };
  const accounts = accountsRes.accounts ?? [];
  const matches: string[] = [];
  for (const acct of accounts) {
    const name = acct.name || "";
    const id = name.replace(/^accounts\//, "");
    if (!id) continue;
    const locsRes = (await listLocations(id)) as { locations?: Array<{ name?: string }> };
    const hit = (locsRes.locations ?? []).some((loc) => {
      const n = loc.name || "";
      return n === `locations/${locationId}` || n.endsWith(`/locations/${locationId}`);
    });
    if (hit) matches.push(id);
  }
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) {
    throw new Error(
      `Validation error: location locations/${locationId} is reachable, but no account from gbp_list_accounts owns it. Pass accountId.`
    );
  }
  throw new Error(
    `Validation error: locations/${locationId} is associated with multiple accounts (${matches.join(", ")}). Pass accountId.`
  );
}

export interface CreateMediaParams {
  locationName?: string;
  accountId?: string;
  locationId?: string;
  sourceUrl: string;
  category: string;
  mediaFormat?: MediaFormat;
  description?: string;
  /** Defaults to true: validate and return the request without POSTing to Google. */
  dryRun?: boolean;
}

export async function createMedia(params: CreateMediaParams): Promise<unknown> {
  const dryRun = params.dryRun !== false;
  const category: ApiCategory = mapCategory(params.category);
  const resolved = await resolveLocationResource(params);
  const image = await validateSourceImage(params.sourceUrl, category);
  const sourceUrl = image.canonicalUrl || canonicalizeSourceUrl(params.sourceUrl);
  const built = buildCreateMediaBody({
    sourceUrl,
    category,
    mediaFormat: params.mediaFormat,
    description: params.description,
  });
  const warnings = [...image.warnings, ...built.warnings];
  const url = createMediaUrl(resolved.accountId, resolved.locationId);
  const locationMeta = resolved.location as Record<string, unknown>;
  const result: Record<string, unknown> = {
    dryRun,
    note: dryRun
      ? "Validated only; nothing was sent to Google."
      : "Posted to Google Business Profile media API.",
    method: "POST",
    url,
    body: built.body,
    image: {
      contentType: image.contentType,
      bytes: image.bytes,
      width: image.width,
      height: image.height,
      finalUrl: image.finalUrl,
      canonicalUrl: image.canonicalUrl,
      usedConfirmPage: image.usedConfirmPage,
    },
    location: {
      name: locationMeta.name ?? `locations/${resolved.locationId}`,
      title: locationMeta.title ?? null,
      accountId: resolved.accountId,
      locationId: resolved.locationId,
      parent: resolved.parent,
    },
  };
  if (warnings.length) result.warnings = warnings;
  if (dryRun) return result;
  const created = await apiRequest(url, "POST", built.body);
  result.google = created;
  return result;
}

export interface DeleteMediaParams {
  mediaName: string;
  /** Defaults to true: validate and return the request without DELETEing on Google. */
  dryRun?: boolean;
}

export async function deleteMedia(params: DeleteMediaParams): Promise<unknown> {
  const dryRun = params.dryRun !== false;
  const url = deleteMediaUrl(params.mediaName);
  let existing: unknown = null;
  try {
    existing = await getMediaItem(params.mediaName);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (dryRun) {
      throw new Error(
        `Validation error: media item was not reachable, so the delete was not sent. ${msg}`
      );
    }
    throw e;
  }
  const result: Record<string, unknown> = {
    dryRun,
    note: dryRun
      ? "Validated only; nothing was deleted on Google."
      : "Deleted on Google Business Profile.",
    method: "DELETE",
    url,
    mediaName: params.mediaName,
    existing,
  };
  if (dryRun) return result;
  const deleted = await apiRequest(url, "DELETE");
  result.google = deleted;
  return result;
}

// === Location details / services / attributes / categories (Business Information API) ===

export function normalizeLocation(location: string): string {
  const m = location.match(/locations\/(\d+)/);
  if (m) return `locations/${m[1]}`;
  if (/^\d+$/.test(location.trim())) return `locations/${location.trim()}`;
  throw new Error(`Invalid location: ${location}`);
}

export const DEFAULT_LOCATION_MASK =
  "name,title,categories,profile,regularHours,specialHours,phoneNumbers,websiteUri,serviceArea,storefrontAddress,openInfo,labels,serviceItems";

export async function getLocation(location: string, readMask?: string): Promise<unknown> {
  const loc = normalizeLocation(location);
  return apiRequest(
    `${BUSINESS_INFO_URL}/${loc}?readMask=${encodeURIComponent(readMask || DEFAULT_LOCATION_MASK)}`
  );
}

export async function updateLocation(
  location: string,
  updateMask: string,
  fields: Record<string, unknown>,
  validateOnly: boolean = false
): Promise<unknown> {
  const loc = normalizeLocation(location);
  return apiRequest(
    `${BUSINESS_INFO_URL}/${loc}?updateMask=${encodeURIComponent(updateMask)}&validateOnly=${validateOnly}`,
    "PATCH",
    fields
  );
}

export async function listServices(location: string): Promise<unknown> {
  const res = (await getLocation(location, "name,title,categories,serviceItems")) as Record<string, unknown>;
  return res;
}

export async function updateServices(
  location: string,
  serviceItems: unknown[],
  validateOnly: boolean = false
): Promise<unknown> {
  return updateLocation(location, "serviceItems", { serviceItems }, validateOnly);
}

export async function getAttributes(location: string): Promise<unknown> {
  const loc = normalizeLocation(location);
  return apiRequest(`${BUSINESS_INFO_URL}/${loc}/attributes`);
}

export async function updateAttributes(
  location: string,
  attributes: unknown[],
  attributeMask: string,
  validateOnly: boolean = false
): Promise<unknown> {
  // Attributes PATCH has no validateOnly in the API; callers must not send it for real in validate mode.
  if (validateOnly) {
    return { validateOnly: true, note: "Attributes API has no validateOnly; nothing was sent.", wouldSend: { name: `${normalizeLocation(location)}/attributes`, attributeMask, attributes } };
  }
  const loc = normalizeLocation(location);
  return apiRequest(
    `${BUSINESS_INFO_URL}/${loc}/attributes?attributeMask=${encodeURIComponent(attributeMask)}`,
    "PATCH",
    { name: `${loc}/attributes`, attributes }
  );
}

export async function listAttributeDefinitions(params: {
  parent?: string;
  categoryName?: string;
  regionCode?: string;
  languageCode?: string;
  showAll?: boolean;
}): Promise<unknown> {
  const items: unknown[] = [];
  let pageToken = "";
  for (let i = 0; i < 20; i++) {
    const q = new URLSearchParams({ pageSize: "200" });
    if (params.parent) q.set("parent", params.parent);
    if (params.categoryName) q.set("categoryName", params.categoryName);
    if (params.regionCode) q.set("regionCode", params.regionCode);
    if (params.languageCode) q.set("languageCode", params.languageCode);
    if (params.showAll) q.set("showAll", "true");
    if (pageToken) q.set("pageToken", pageToken);
    const res = (await apiRequest(`${BUSINESS_INFO_URL}/attributes?${q.toString()}`)) as Record<string, unknown>;
    items.push(...((res.attributeMetadata as unknown[]) ?? []));
    pageToken = (res.nextPageToken as string) ?? "";
    if (!pageToken) break;
  }
  return { attributeMetadata: items };
}

export async function listCategoryServices(params: {
  categoryNames?: string[];
  regionCode?: string;
  languageCode?: string;
  searchTerm?: string;
}): Promise<unknown> {
  const region = params.regionCode || "US";
  const lang = params.languageCode || "en";
  if (params.categoryNames && params.categoryNames.length) {
    const q = new URLSearchParams({ regionCode: region, languageCode: lang, view: "FULL" });
    for (const n of params.categoryNames) q.append("names", n);
    const res = (await apiRequest(`${BUSINESS_INFO_URL}/categories:batchGet?${q.toString()}`)) as Record<string, unknown>;
    return res;
  }
  if (!params.searchTerm) throw new Error("Provide categoryNames or searchTerm");
  const q = new URLSearchParams({
    regionCode: region,
    languageCode: lang,
    view: "FULL",
    filter: `displayName=${params.searchTerm}`,
    pageSize: "50",
  });
  return apiRequest(`${BUSINESS_INFO_URL}/categories?${q.toString()}`);
}

// === Business Profile Performance API (READ-ONLY) ===
// Only GET endpoints. Local rate guard: PERF_RATE_PER_MIN (default 30) per container.
const PERFORMANCE_URL = "https://businessprofileperformance.googleapis.com/v1";
const PERF_PER_MIN = Math.max(1, parseInt(process.env.PERF_RATE_PER_MIN || "30", 10));
const PERF_RATE_FILE = "/tmp/gbp-perf-rate.json";

function perfRateGuard() {
  const now = Date.now();
  let hits: number[] = [];
  try { hits = JSON.parse(fs.readFileSync(PERF_RATE_FILE, "utf-8")); } catch { hits = []; }
  hits = hits.filter((t) => now - t < 60_000);
  if (hits.length >= PERF_PER_MIN) {
    const wait = Math.ceil((60_000 - (now - hits[0])) / 1000);
    throw new Error(`RATE_LIMITED (local guard): max ${PERF_PER_MIN} Performance API requests/min. Retry in ~${wait}s.`);
  }
  hits.push(now);
  try { fs.writeFileSync(PERF_RATE_FILE, JSON.stringify(hits)); } catch { /* best effort */ }
}

function perfError(e: unknown): never {
  const msg = e instanceof Error ? e.message : String(e);
  if (/SERVICE_DISABLED|has not been used in project|is disabled/.test(msg)) {
    throw new Error("SERVICE_DISABLED: enable the Business Profile Performance API in your Google Cloud project: https://console.cloud.google.com/apis/library/businessprofileperformance.googleapis.com");
  }
  throw new Error(msg.slice(0, 1500));
}

function ymd(d: string, label: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || "");
  if (!m) throw new Error(`${label} must be YYYY-MM-DD; got "${d}"`);
  return { year: +m[1], month: +m[2], day: +m[3] };
}

export const DAILY_METRICS = [
  "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
  "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
  "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
  "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
  "BUSINESS_CONVERSATIONS",
  "BUSINESS_DIRECTION_REQUESTS",
  "CALL_CLICKS",
  "WEBSITE_CLICKS",
  "BUSINESS_BOOKINGS",
  "BUSINESS_FOOD_ORDERS",
  "BUSINESS_FOOD_MENU_CLICKS",
] as const;

export async function fetchDailyMetrics(location: string, metrics: string[], startDate: string, endDate: string): Promise<unknown> {
  const loc = normalizeLocation(location);
  const s = ymd(startDate, "start_date");
  const e = ymd(endDate, "end_date");
  const q = new URLSearchParams();
  for (const m of metrics) q.append("dailyMetrics", m);
  q.set("dailyRange.start_date.year", String(s.year));
  q.set("dailyRange.start_date.month", String(s.month));
  q.set("dailyRange.start_date.day", String(s.day));
  q.set("dailyRange.end_date.year", String(e.year));
  q.set("dailyRange.end_date.month", String(e.month));
  q.set("dailyRange.end_date.day", String(e.day));
  perfRateGuard();
  try {
    return await apiRequest(`${PERFORMANCE_URL}/${loc}:fetchMultiDailyMetricsTimeSeries?${q.toString()}`);
  } catch (err) {
    perfError(err);
  }
}

export async function fetchSearchKeywords(location: string, startMonth: string, endMonth: string, maxPages = 5): Promise<unknown> {
  const loc = normalizeLocation(location);
  const ym = (v: string, label: string) => {
    const m = /^(\d{4})-(\d{2})$/.exec(v || "");
    if (!m) throw new Error(`${label} must be YYYY-MM; got "${v}"`);
    return { year: +m[1], month: +m[2] };
  };
  const s = ym(startMonth, "start_month");
  const e = ym(endMonth, "end_month");
  const rows: unknown[] = [];
  let pageToken = "";
  for (let i = 0; i < Math.min(Math.max(maxPages, 1), 20); i++) {
    const q = new URLSearchParams({
      "monthlyRange.start_month.year": String(s.year),
      "monthlyRange.start_month.month": String(s.month),
      "monthlyRange.end_month.year": String(e.year),
      "monthlyRange.end_month.month": String(e.month),
      pageSize: "100",
    });
    if (pageToken) q.set("pageToken", pageToken);
    perfRateGuard();
    let res: Record<string, unknown>;
    try {
      res = (await apiRequest(`${PERFORMANCE_URL}/${loc}/searchkeywords/impressions/monthly?${q.toString()}`)) as Record<string, unknown>;
    } catch (err) {
      perfError(err);
    }
    rows.push(...(((res as any).searchKeywordsCounts as unknown[]) ?? []));
    pageToken = ((res as any).nextPageToken as string) ?? "";
    if (!pageToken) break;
  }
  return { searchKeywordsCounts: rows, morePages: !!pageToken };
}

// Business Information API read: Google-updated version of a location (pending Google edits)
export async function getGoogleUpdated(location: string, readMask?: string): Promise<unknown> {
  const loc = normalizeLocation(location);
  return apiRequest(`${BUSINESS_INFO_URL}/${loc}:getGoogleUpdated?readMask=${encodeURIComponent(readMask || DEFAULT_LOCATION_MASK)}`);
}
