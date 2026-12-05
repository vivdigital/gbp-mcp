import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  listReviews,
  getReview,
  replyToReview,
  deleteReviewReply,
} from "../gbp-client.js";

export function registerReviewTools(server: McpServer) {
  server.tool(
    "gbp_list_reviews",
    "List reviews for a GBP location",
    {
      locationName: z
        .string()
        .describe("Full location resource name, e.g. 'accounts/123/locations/456'"),
      pageSize: z.number().optional().default(20).describe("Number of reviews (max 50)"),
      pageToken: z.string().optional().describe("Pagination token"),
    },
    async ({ locationName, pageSize, pageToken }) => {
      const result = await listReviews(locationName, pageSize, pageToken);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    "gbp_get_review",
    "Get a specific review by resource name",
    {
      reviewName: z
        .string()
        .describe("Full review resource name, e.g. 'accounts/123/locations/456/reviews/789'"),
    },
    async ({ reviewName }) => {
      const result = await getReview(reviewName);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    "gbp_reply_review",
    "Reply to a review on behalf of the business",
    {
      reviewName: z
        .string()
        .describe("Full review resource name"),
      comment: z.string().describe("Reply text"),
    },
    async ({ reviewName, comment }) => {
      const result = await replyToReview(reviewName, comment);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    "gbp_delete_review_reply",
    "Delete a business reply to a review",
    {
      reviewName: z.string().describe("Full review resource name"),
    },
    async ({ reviewName }) => {
      await deleteReviewReply(reviewName);
      return { content: [{ type: "text", text: "Review reply deleted." }] };
    }
  );
}
