import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerAccountTools } from "./tools/accounts.js";
import { registerPostTools } from "./tools/posts.js";
import { registerReviewTools } from "./tools/reviews.js";
import { registerMediaTools } from "./tools/media.js";
import { registerLocationTools } from "./tools/locations.js";
import { registerPerformanceTools } from "./tools/performance.js";

const server = new McpServer({
  name: "gbp-mcp",
  version: "1.4.0",
});

registerAccountTools(server);
registerPostTools(server);
registerReviewTools(server);
registerMediaTools(server);
registerLocationTools(server);
registerPerformanceTools(server);

const transport = new StdioServerTransport();
await server.connect(transport);
