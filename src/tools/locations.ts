import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  getLocation,
  updateLocation,
  listServices,
  updateServices,
  getAttributes,
  updateAttributes,
  listAttributeDefinitions,
  listCategoryServices,
} from "../gbp-client.js";

const out = (r: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(r, null, 2) }] });
const locParam = z
  .string()
  .describe("Location resource name 'locations/456', 'accounts/123/locations/456', or bare numeric ID");

export function registerLocationTools(server: McpServer) {
  server.tool(
    "gbp_get_location",
    "Get location details (Business Information API). Default readMask: title,categories,profile,regularHours,specialHours,phoneNumbers,websiteUri,serviceArea,storefrontAddress,openInfo,labels,serviceItems",
    {
      location: locParam,
      readMask: z.string().optional().describe("Comma-separated field mask; omit for the default"),
    },
    async ({ location, readMask }) => out(await getLocation(location, readMask))
  );

  server.tool(
    "gbp_update_location",
    "PATCH a location's fields. WRITES to the live listing unless validate_only=true. updateMask lists the fields in 'fields' being changed (e.g. 'profile' with fields {profile:{description:'...'}}).",
    {
      location: locParam,
      updateMask: z.string().describe("Comma-separated fields to update, e.g. 'profile' or 'title,websiteUri'"),
      fields: z.record(z.any()).describe("Location object containing the fields named in updateMask"),
      validate_only: z.boolean().optional().default(false).describe("If true, validate the request without applying it"),
    },
    async ({ location, updateMask, fields, validate_only }) =>
      out(await updateLocation(location, updateMask, fields, validate_only ?? false))
  );

  server.tool(
    "gbp_list_services",
    "List a location's services (serviceItems) together with its categories",
    { location: locParam },
    async ({ location }) => out(await listServices(location))
  );

  server.tool(
    "gbp_update_services",
    "Replace a location's serviceItems (updateMask=serviceItems). WRITES unless validate_only=true. Send the full desired list. Each item is {structuredServiceItem:{serviceTypeId,description}} or {freeFormServiceItem:{category,label:{displayName,description,languageCode}}}.",
    {
      location: locParam,
      serviceItems: z.array(z.record(z.any())).describe("Full list of serviceItems"),
      validate_only: z.boolean().optional().default(false),
    },
    async ({ location, serviceItems, validate_only }) =>
      out(await updateServices(location, serviceItems, validate_only ?? false))
  );

  server.tool(
    "gbp_list_category_services",
    "List category-level predefined services (serviceTypes) for GBP categories, via categories:batchGet (names like 'categories/gcid:plumber') or categories.list search by display name.",
    {
      categoryNames: z.array(z.string()).optional().describe("e.g. ['categories/gcid:plumber']"),
      searchTerm: z.string().optional().describe("Category display name search if categoryNames omitted"),
      regionCode: z.string().optional().default("US"),
      languageCode: z.string().optional().default("en"),
    },
    async (p) => out(await listCategoryServices(p))
  );

  server.tool(
    "gbp_get_attributes",
    "Get a location's attributes (includes payment types, amenities, etc.)",
    { location: locParam },
    async ({ location }) => out(await getAttributes(location))
  );

  server.tool(
    "gbp_update_attributes",
    "Update location attributes. WRITES unless validate_only=true (then nothing is sent; the API has no dry-run). attributeMask is comma-separated attribute names, e.g. 'attributes/pay_credit_card'.",
    {
      location: locParam,
      attributes: z.array(z.record(z.any())).describe("Attribute objects, e.g. {name:'attributes/pay_credit_card', values:[true]}"),
      attributeMask: z.string().describe("Comma-separated attribute names to update"),
      validate_only: z.boolean().optional().default(false),
    },
    async ({ location, attributes, attributeMask, validate_only }) =>
      out(await updateAttributes(location, attributes, attributeMask, validate_only ?? false))
  );

  server.tool(
    "gbp_list_attribute_definitions",
    "List available attribute definitions (incl. payment types) by categoryName/region/language, or by parent location/account",
    {
      parent: z.string().optional().describe("Location resource name 'locations/456' to list attributes available for it"),
      categoryName: z.string().optional().describe("e.g. 'categories/gcid:plumber'"),
      regionCode: z.string().optional().describe("Required with categoryName; not allowed with parent"),
      languageCode: z.string().optional().describe("Required with categoryName; not allowed with parent"),
      showAll: z.boolean().optional(),
    },
    async (p) => out(await listAttributeDefinitions(p))
  );
}
