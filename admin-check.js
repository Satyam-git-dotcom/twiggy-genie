import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const js = readFileSync("admin/worker.js", "utf8").replace(
  /^import html.*$/m,
  'const html="dashboard";',
);
const worker = (await import("data:text/javascript," + encodeURIComponent(js)))
  .default;
test("private dashboard requires verified owner identity and same-origin requests", async () => {
  const origin = "https://admin.test",
    env = { OWNER_EMAIL: "owner@example.org", ADMIN_KEY: "fake" };
  const owner = {
    "oai-authenticated-user-id": "123",
    "oai-authenticated-user-email": env.OWNER_EMAIL,
  };
  const get = (headers) => worker.fetch(new Request(origin, { headers }), env);
  assert.equal((await get({})).status, 403);
  assert.equal(
    (
      await get({
        ...owner,
        "oai-authenticated-user-email": "stranger@example.org",
      })
    ).status,
    403,
  );
  assert.equal((await get(owner)).status, 200);
  const read = (headers) =>
    worker.fetch(
      new Request(origin + "/report", {
        method: "POST",
        headers,
        body: '{"page":0}',
      }),
      env,
    );
  assert.equal(
    (
      await read({
        ...owner,
        origin: "https://foreign.test",
        "x-admin-read": "1",
      })
    ).status,
    403,
  );
  assert.equal((await read({ origin, "x-admin-read": "1" })).status, 403);
  const saved = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(options.headers["x-twiggy-admin"], env.ADMIN_KEY);
      return Response.json({ users: [] });
    };
    const result = await read({ ...owner, origin, "x-admin-read": "1" });
    assert.equal(result.status, 200);
    assert.match(result.headers.get("cache-control"), /no-store/);
    assert.deepEqual(await result.json(), { users: [] });
  } finally {
    globalThis.fetch = saved;
  }
});
