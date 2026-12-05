import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  listPosts,
  getPost,
  createPost,
  updatePost,
  deletePost,
} from "../gbp-client.js";

export function registerPostTools(server: McpServer) {
  server.tool(
    "gbp_list_posts",
    "List local posts for a GBP location",
    {
      locationName: z
        .string()
        .describe("Full location resource name, e.g. 'accounts/123/locations/456'"),
      pageSize: z.number().optional().default(10).describe("Number of posts to return (max 100)"),
      pageToken: z.string().optional().describe("Pagination token from previous response"),
    },
    async ({ locationName, pageSize, pageToken }) => {
      const result = await listPosts(locationName, pageSize, pageToken);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    "gbp_get_post",
    "Get a specific GBP post by its resource name",
    {
      postName: z
        .string()
        .describe("Full post resource name, e.g. 'accounts/123/locations/456/localPosts/789'"),
    },
    async ({ postName }) => {
      const result = await getPost(postName);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    "gbp_create_post",
    "Create a new post on a GBP location. Supports standard posts, event posts, and offer posts. Can include text, media (photo/video URL), and a call-to-action button. CTA rules: actionType=CALL adds a 'Call now' button with NO url (it dials the profile's primary phone; any actionUrl is ignored). BOOK, ORDER, SHOP, LEARN_MORE and SIGN_UP require actionUrl (http/https) and fail validation without it. Set dryRun=true to validate and see the exact request body without posting.",
    {
      locationName: z
        .string()
        .describe("Full location resource name, e.g. 'accounts/123/locations/456'"),
      summary: z
        .string()
        .max(1500)
        .describe("Post text content (max 1500 characters)"),
      languageCode: z
        .string()
        .optional()
        .default("en")
        .describe("Language code (default: 'en' for English)"),
      topicType: z
        .enum(["STANDARD", "EVENT", "OFFER"])
        .optional()
        .default("STANDARD")
        .describe("Post type: STANDARD, EVENT, or OFFER"),
      actionType: z
        .enum(["BOOK", "ORDER", "SHOP", "LEARN_MORE", "SIGN_UP", "CALL"])
        .optional()
        .describe("Call-to-action button type. CALL = 'Call now' button, no URL needed (phone comes from the profile). Others require actionUrl."),
      actionUrl: z
        .string()
        .optional()
        .describe("URL for the CTA button. Required for BOOK/ORDER/SHOP/LEARN_MORE/SIGN_UP; ignored (not sent) for CALL."),
      mediaUrl: z
        .string()
        .optional()
        .describe("Public URL of a photo or video to attach"),
      mediaFormat: z
        .enum(["PHOTO", "VIDEO"])
        .optional()
        .default("PHOTO")
        .describe("Media type: PHOTO or VIDEO"),
      eventTitle: z
        .string()
        .optional()
        .describe("Event title (required if topicType is EVENT)"),
      eventStartDate: z
        .string()
        .optional()
        .describe("Event start date in YYYY-MM-DD format"),
      eventStartTime: z
        .string()
        .optional()
        .describe("Event start time in HH:MM format (optional)"),
      eventEndDate: z
        .string()
        .optional()
        .describe("Event end date in YYYY-MM-DD format"),
      eventEndTime: z
        .string()
        .optional()
        .describe("Event end time in HH:MM format (optional)"),
      offerCouponCode: z
        .string()
        .optional()
        .describe("Coupon code for OFFER posts"),
      offerTermsConditions: z
        .string()
        .optional()
        .describe("Terms and conditions for OFFER posts"),
      offerRedeemOnlineUrl: z
        .string()
        .optional()
        .describe("URL where the offer can be redeemed online"),
      dryRun: z
        .boolean()
        .optional()
        .default(false)
        .describe("If true, validate and return the request body without sending anything to Google"),
    },
    async (params) => {
      const result = await createPost(params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    "gbp_update_post",
    "Update an existing GBP post's text and/or call-to-action button. Only the fields you pass are changed (updateMask is built from them: summary and/or callToAction). To add or change a 'Call now' button pass actionType=CALL with no actionUrl. BOOK/ORDER/SHOP/LEARN_MORE/SIGN_UP require actionUrl. removeCallToAction=true removes the button. Set dryRun=true to validate and see the exact PATCH without sending it.",
    {
      postName: z
        .string()
        .describe("Full post resource name, e.g. 'accounts/123/locations/456/localPosts/789'"),
      summary: z
        .string()
        .max(1500)
        .optional()
        .describe("Updated post text. Omit to leave the text unchanged (e.g. when only adding a CTA)."),
      actionType: z
        .enum(["BOOK", "ORDER", "SHOP", "LEARN_MORE", "SIGN_UP", "CALL"])
        .optional()
        .describe("New CTA button type. CALL = 'Call now', no URL (phone comes from the profile). Others require actionUrl."),
      actionUrl: z
        .string()
        .optional()
        .describe("URL for the CTA button. Required for BOOK/ORDER/SHOP/LEARN_MORE/SIGN_UP; ignored (not sent) for CALL."),
      removeCallToAction: z
        .boolean()
        .optional()
        .default(false)
        .describe("If true, remove the post's existing CTA button. Cannot be combined with actionType/actionUrl."),
      dryRun: z
        .boolean()
        .optional()
        .default(false)
        .describe("If true, validate and return the PATCH url (with updateMask) and body without sending anything to Google"),
    },
    async (params) => {
      const result = await updatePost(params);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    "gbp_delete_post",
    "Delete a GBP post",
    {
      postName: z
        .string()
        .describe("Full post resource name, e.g. 'accounts/123/locations/456/localPosts/789'"),
    },
    async ({ postName }) => {
      await deletePost(postName);
      return { content: [{ type: "text", text: "Post deleted successfully." }] };
    }
  );
}
