import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const base = process.argv[2] || "http://localhost:3030";
const res = await fetch(base + "/api/eval/token", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    city: "Bengaluru",
    diet: "veg",
    allergens: ["peanut"],
    budget: 500,
  }),
});
console.log("Token endpoint", res.status, res.headers.get("content-type"));
const { token } = await res.json();
const client = new Client({ name: "twiggy-check", version: "1" });
try {
  await client.connect(
    new StreamableHTTPClientTransport(
      new URL(base + (process.argv[3] || "/mcp")),
      { requestInit: { headers: { Authorization: "Bearer " + token } } },
    ),
  );
  console.log((await client.listTools()).tools.map((t) => t.name));
  for (const [name, args] of [
    ["get_menu", { restaurant_id: "R001" }],
    ["add_to_cart", { dish_id: "D0001" }],
    ["preview_order", {}],
  ]) {
    const r = await client.callTool({ name, arguments: args });
    console.log(
      name,
      r.isError
        ? r.content
        : (r.structuredContent.total ?? r.structuredContent.dishes.length),
    );
    if (r.isError) process.exitCode = 1;
  }
} finally {
  await client.close();
}
