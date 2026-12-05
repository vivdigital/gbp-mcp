// READ-ONLY Business Profile Performance + extra Business Information reads.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DAILY_METRICS, fetchDailyMetrics, fetchSearchKeywords, getGoogleUpdated } from "../gbp-client.js";

const out = (r: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(r, null, 2) }] });
const fail = (e: unknown) => ({ isError: true, content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }] });
const locParam = z.string().describe("Location resource name 'locations/456', 'accounts/123/locations/456', or bare numeric ID");
const DEFAULT_METRICS = [
  "CALL_CLICKS",
  "BUSINESS_DIRECTION_REQUESTS",
  "WEBSITE_CLICKS",
  "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
  "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
  "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
  "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
];

function isoDaysAgo(n: number) {
  const d = new Date(Date.now() - n * 86400_000);
  return d.toISOString().slice(0, 10);
}
const dateNum = (d: any) => `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;

export function registerPerformanceTools(server: McpServer) {
  server.tool(
    "gbp_performance_metrics",
    "READ-ONLY. Business Profile Performance API fetchMultiDailyMetricsTimeSeries for one location: calls (CALL_CLICKS), direction requests, website clicks, search/maps impressions (desktop/mobile), etc. Returns per-metric totals and (optionally) the daily series. Data lags ~2-3 days; history ~18 months. Default range: last 30 days ending 3 days ago.",
    {
      location: locParam,
      metrics: z.array(z.enum(DAILY_METRICS)).optional().describe("Default: CALL_CLICKS, BUSINESS_DIRECTION_REQUESTS, WEBSITE_CLICKS and the 4 BUSINESS_IMPRESSIONS_* metrics"),
      start_date: z.string().optional().describe("YYYY-MM-DD (default 33 days ago)"),
      end_date: z.string().optional().describe("YYYY-MM-DD (default 3 days ago)"),
      include_daily: z.boolean().optional().describe("Include the daily series (default false: totals only)"),
    },
    async (a) => {
      try {
        const metrics = a.metrics?.length ? a.metrics : DEFAULT_METRICS;
        const start = a.start_date || isoDaysAgo(33);
        const end = a.end_date || isoDaysAgo(3);
        const r: any = await fetchDailyMetrics(a.location, metrics, start, end);
        const totals: Record<string, number> = {};
        const daily: Record<string, { date: string; value: number }[]> = {};
        for (const series of r?.multiDailyMetricTimeSeries || []) {
          for (const s of series.dailyMetricTimeSeries || []) {
            const m = s.dailyMetric;
            const vals = (s.timeSeries?.datedValues || []).map((dv: any) => ({ date: dateNum(dv.date), value: Number(dv.value || 0) }));
            totals[m] = (totals[m] || 0) + vals.reduce((acc: number, v: any) => acc + v.value, 0);
            if (a.include_daily) daily[m] = vals;
          }
        }
        const impressions = Object.entries(totals).filter(([k]) => k.startsWith("BUSINESS_IMPRESSIONS_")).reduce((acc, [, v]) => acc + v, 0);
        return out({ location: a.location, range: { start, end }, totals, impressionsTotal: impressions, ...(a.include_daily ? { daily } : {}) });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    "gbp_performance_search_keywords",
    "READ-ONLY. Business Profile Performance API searchkeywords.impressions.monthly: the search terms that showed this location in Search/Maps, with monthly impression counts (low-volume terms come back as a threshold). Default: last 3 full months.",
    {
      location: locParam,
      start_month: z.string().optional().describe("YYYY-MM (default 3 months ago)"),
      end_month: z.string().optional().describe("YYYY-MM (default last month)"),
      max_pages: z.number().int().min(1).max(20).optional().describe("Pages of 100 keywords (default 5)"),
    },
    async (a) => {
      try {
        const now = new Date();
        const ym = (back: number) => {
          const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
          return d.toISOString().slice(0, 7);
        };
        const start = a.start_month || ym(3);
        const end = a.end_month || ym(1);
        const r: any = await fetchSearchKeywords(a.location, start, end, a.max_pages || 5);
        const rows = (r.searchKeywordsCounts || []).map((x: any) => ({
          keyword: x.searchKeyword,
          impressions: x.insightsValue?.value !== undefined ? Number(x.insightsValue.value) : null,
          threshold: x.insightsValue?.threshold !== undefined ? `<${x.insightsValue.threshold}` : null,
        }));
        return out({ location: a.location, range: { start_month: start, end_month: end }, count: rows.length, morePages: r.morePages, keywords: rows });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    "gbp_get_google_updated",
    "READ-ONLY. Business Information API locations.getGoogleUpdated: the Google-updated version of a location, showing fields Google changed or has pending (diffMask/pendingMask).",
    { location: locParam, readMask: z.string().optional() },
    async ({ location, readMask }) => {
      try {
        return out(await getGoogleUpdated(location, readMask));
      } catch (e) {
        return fail(e);
      }
    }
  );
}
