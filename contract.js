import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import assert from "node:assert/strict";
const base = (process.argv[2] || "http://localhost:3030").replace(/\/$/, "");
const clients = [];
async function connect(profile = {}) {
  const r = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      city: "Bengaluru",
      diet: "veg",
      budget: 500,
      allergens: ["peanut"],
      ...profile,
    }),
  });
  assert.equal(r.status, 200);
  const { token } = await r.json();
  assert(token);
  const client = new Client({ name: "twiggy-contract", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }),
  );
  clients.push(client);
  const tools = (await client.listTools()).tools;
  assert.equal(tools.length, 8);
  assert(tools.every((t) => t.inputSchema && t.outputSchema));
  return async (name, args = {}, reject = false) => {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(Boolean(result.isError), reject, name + " unexpected result");
    return result.structuredContent;
  };
}
try {
  const a = await connect(),
    b = await connect({ budget: 5000 });
  const matches = await a("search_restaurants", {
    min_spice: 4,
    max_price: 299,
    max_eta: 30,
    veg: true,
  });
  const d = matches.restaurants[0].dishes[0];
  assert(
    !d.allergens.includes("peanut") &&
      d.price < 300 &&
      d.eta_minutes <= 30 &&
      d.veg_type === "veg",
  );
  assert.equal(
    (await a("get_menu", { restaurant_id: "R001" })).dishes.length,
    25,
  );
  await a("add_to_cart", { dish_id: d.id });
  assert.equal((await b("view_cart")).total, 0);
  await a("place_order", {}, true);
  const { confirmation_id } = await a("preview_order");
  await b("add_to_cart", { dish_id: "D0001", quantity: 7 });
  await b("place_order", { confirmation_id }, true);
  const o = await a("place_order", { confirmation_id });
  assert.equal(o.status, "PLACED");
  await a("place_order", { confirmation_id }, true);
  const id = { order_id: o.order_id };
  await b("track_order", id, true);
  assert.equal((await a("track_order", id)).order_id, o.order_id);
  assert.equal((await a("cancel_order", id)).status, "CANCELLED");
  const first = await b("preview_order");
  assert(first.requires_second_confirmation);
  const second = await b("place_order", {
    confirmation_id: first.confirmation_id,
  });
  assert(second.confirmation_id && !second.order_id);
  await b("place_order", { confirmation_id: first.confirmation_id }, true);
  assert.equal(
    (await b("place_order", { confirmation_id: second.confirmation_id }))
      .status,
    "PLACED",
  );
  console.log(
    "PASS",
    base + "/mcp",
    "all eight tools, isolation, replay, high-value approval",
  );
} finally {
  await Promise.all(clients.map((c) => c.close()));
}
