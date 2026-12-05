import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { listMedia, createMedia, deleteMedia } from "../gbp-client.js";
import { TOOL_CATEGORIES } from "../media-utils.js";

export function registerMediaTools(server: McpServer) {
  server.tool(
    "gbp_list_media",
    "List media items (photos/videos) for a GBP location",
    {
      locationName: z
        .string()
        .describe("Full location resource name, e.g. 'accounts/123/locations/456'"),
    },
    async ({ locationName }) => {
      const result = await listMedia(locationName);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    "gbp_create_media",
    "Create a photo on a GBP location via the v4 media API (POST accounts/{a}/locations/{l}/media, sourceUrl). Accepts locationName as 'accounts/{a}/locations/{l}' or 'locations/{l}' (account is resolved), or accountId + locationId. Categories: COVER, PROFILE, ADDITIONAL, EXTERIOR, INTERIOR, PRODUCT, AT_WORK, TEAM (sent as TEAMS). Drive uc?export=download links are followed, including the confirm page, and the file must be a JPEG/PNG between 10KB and 5MB with a minimum 250x250. Cover recommended size is 1024x576. dryRun defaults to true and returns the exact request body without POSTing. Set dryRun=false only when an explicit live upload is approved. This tool never deletes existing media.",
    {
      locationName: z
        .string()
        .optional()
        .describe(
          "Location resource name: 'accounts/123/locations/456', 'locations/456', or a numeric location ID"
        ),
      accountId: z
        .string()
        .optional()
        .describe("GBP account ID (with or without the 'accounts/' prefix). Optional if locationName includes it or can be resolved."),
      locationId: z
        .string()
        .optional()
        .describe("GBP location ID (with or without the 'locations/' prefix). Use with accountId, or pass locationName instead."),
      sourceUrl: z
        .string()
        .describe(
          "Public image URL. Google Drive links (including uc?export=download) are accepted if the file is shared as 'Anyone with the link'."
        ),
      category: z
        .enum(TOOL_CATEGORIES)
        .describe(
          "Photo category. COVER and PROFILE are unique per location. TEAM is sent to Google as TEAMS."
        ),
      mediaFormat: z
        .enum(["PHOTO"])
        .optional()
        .default("PHOTO")
        .describe("Media type. Only PHOTO is supported."),
      description: z
        .string()
        .optional()
        .describe("Optional description. Ignored for COVER photos (Google does not allow it)."),
      dryRun: z
        .boolean()
        .optional()
        .default(true)
        .describe(
          "If true (the default), validate the location and image and return the exact POST body without sending anything to Google. Set false only to actually upload."
        ),
    },
    async (params) => {
      if (!params.locationName && !params.locationId) {
        throw new Error(
          "Validation error: pass locationName or locationId (and accountId if the account cannot be resolved)."
        );
      }
      const result = await createMedia(params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    "gbp_delete_media",
    "Delete a media item from a GBP location (DELETE accounts/{a}/locations/{l}/media/{mediaKey}). Never runs as a side effect of gbp_create_media or any other tool — only when this tool is called explicitly. dryRun defaults to true and returns the exact request without deleting. Set dryRun=false only when an explicit live delete is approved.",
    {
      mediaName: z
        .string()
        .describe(
          "Full media resource name, e.g. 'accounts/123/locations/456/media/ABC' or '.../media/profile'"
        ),
      dryRun: z
        .boolean()
        .optional()
        .default(true)
        .describe(
          "If true (the default), verify the media item exists and return the exact DELETE URL without sending anything to Google. Set false only to actually delete."
        ),
    },
    async (params) => {
      const result = await deleteMedia(params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
