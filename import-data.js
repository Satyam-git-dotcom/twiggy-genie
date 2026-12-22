import { schema, pool } from "./postgres.js";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const tables = {
  users: ["id", "email", "password", "state", "revision"],
  sessions: ["digest", "owner", "expires"],
  account_events: ["id", "owner", "kind", "occurred"],
};
export async function restore(client, source) {
  await client.query("BEGIN");
  try {
    await client.query(schema);
    await client.query(
      "LOCK TABLE twiggy.users,twiggy.sessions,twiggy.account_events IN ACCESS EXCLUSIVE MODE",
    );
    const counts = {};
    for (const [table, cols] of Object.entries(tables)) {
      const rows = source[table];
      if (
        !Array.isArray(rows) ||
        rows.length !== source.counts[table] ||
        (!rows.length && table === "users")
      )
        throw Error("Incomplete snapshot");
      const existing = await client.query(
        "SELECT 1 FROM twiggy." + table + " LIMIT 1",
      );
      if (existing.rows.length) throw Error("Destination is not empty");
      for (const row of rows) {
        if (cols.some((k) => row[k] === undefined))
          throw Error("Missing column");
        if (table === "users") {
          const s = JSON.parse(row.state);
          if (!s.profile || !Array.isArray(s.orders) || !s.lines)
            throw Error("Invalid user state");
        }
        const result = await client.query(
          "INSERT INTO twiggy." +
            table +
            " (" +
            cols.join(",") +
            ") VALUES (" +
            cols.map((_, i) => "$" + (i + 1)).join(",") +
            ") RETURNING *",
          cols.map((k) => row[k]),
        );
        for (const k of cols)
          if (
            String(result.rows[0][k]) !== String(row[k]) ||
            (result.rows[0][k] === null) !== (row[k] === null)
          )
            throw Error("Record mismatch");
      }
      counts[table] = rows.length;
    }
    await client.query(
      "SELECT setval(pg_get_serial_sequence('twiggy.account_events','id'),coalesce(max(id),0)+1,false) FROM twiggy.account_events",
    );
    await client.query("COMMIT");
    return counts;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const db = pool(process.env.DATABASE_URL);
  try {
    assert(process.env.MIGRATION_KEY?.length >= 64);
    const r = await fetch(
      "https://twiggy-genie-sv26.freshazalea1.chatgpt.site/internal/frozen-snapshot",
      {
        method: "POST",
        headers: { "x-migration-key": process.env.MIGRATION_KEY },
        redirect: "error",
      },
    );
    if (!r.ok) throw Error();
    const data = await r.json();
    const c = await db.connect();
    try {
      console.log(await restore(c, data));
    } finally {
      c.release();
    }
  } catch {
    console.error(
      "Import stopped. Verify source freeze and empty destination.",
    );
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
