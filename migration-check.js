import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { restore } from "./import-data.js";
import { postgres, schema } from "./postgres.js";
import { handle } from "./server.js";
import { plan } from "./planner.js";
test("Postgres preserves data, rolls back incomplete imports and serves real checkout", async () => {
  const db = new PGlite();
  try {
    await db.exec(schema);
    const state = JSON.stringify({
      profile: { city: "Bengaluru", diet: "veg", budget: 500, allergens: [] },
      orders: [{ order_id: "historic" }],
      lines: { D0001: 1 },
    });
    const data = {
      users: [
        {
          id: "owner",
          email: "a@example.org",
          password: "hash",
          state,
          revision: 12,
        },
      ],
      sessions: [{ digest: "opaque", owner: "owner", expires: 1900000000000 }],
      account_events: [
        { id: 21, owner: "owner", kind: "signup", occurred: 1800000000000 },
      ],
      counts: { users: 1, sessions: 1, account_events: 1 },
    };
    const client = {
      query: (q, p) => (q === schema ? db.exec(q) : db.query(q, p)),
    };
    await assert.rejects(restore(client, { ...data, sessions: [] }));
    assert.equal((await db.query("SELECT * FROM twiggy.users")).rows.length, 0);
    assert.deepEqual(await restore(client, data), data.counts);
    await assert.rejects(restore(client, data));
    assert.equal(
      (await db.query("SELECT state FROM twiggy.users")).rows[0].state,
      state,
    );
    const adapter = postgres(db);
    let token;
    async function post(path, args) {
      const response = await handle(
        new Request("https://api.example.org/api/" + path, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + token,
            origin: "https://app.example.org",
          },
          body: JSON.stringify(args),
        }),
        adapter,
        "",
        { FRONTEND_ORIGIN: "https://app.example.org" },
      );
      const body = await response.json();
      assert.equal(response.status, 200, body.error);
      return body;
    }
    token = (
      await post("signup", {
        email: "b@example.org",
        password: "longpassword",
        profile: JSON.parse(state).profile,
      })
    ).token;
    await post("add_to_cart", { dish_id: "D0001" });
    const { confirmation_id } = await post("preview_order", {});
    assert.equal(
      (await post("place_order", { confirmation_id })).status,
      "PLACED",
    );
  } finally {
    await db.close();
  }
});
test("Gemini structured response is validated, approval bypasses provider", async () => {
  const orig = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async (url, opts) => {
      calls++;
      assert.match(url, /googleapis.com/);
      assert.equal(opts.headers["x-goog-api-key"], "fake");
      return Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    intent: "search",
                    food: "dessert",
                    spice: "any",
                  }),
                },
              ],
            },
          },
        ],
      });
    };
    const cfg = { GEMINI_API_KEY: "fake", GEMINI_MODEL: "gemini-test" };
    assert.equal(
      (await plan("sweet tooth", { lines: {} }, cfg)).source,
      "gemini",
    );
    assert.equal((await plan("yes", { lines: {} }, cfg)).source, "rules");
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = orig;
  }
});
