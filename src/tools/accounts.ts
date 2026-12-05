import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { listAccounts, listLocations } from "../gbp-client.js";

export function registerAccountTools(server: McpServer) {
  server.tool(
    "gbp_list_accounts",
    "List all Google Business Profile accounts accessible to the authenticated user",
    {},
    async () => {
      const result = await listAccounts();
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    "gbp_list_locations",
    "List all locations (businesses) for a GBP account. Use gbp_list_accounts first to get the account ID.",
    { accountId: z.string().describe("Account ID (e.g., '123456789')") },
    async ({ accountId }) => {
      const result = await listLocations(accountId);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
