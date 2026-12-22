// Temporary D1 adapter. Deploy ONLY for the approved cutover window.
export async function frozen(request, env) {
  const headers = { "Cache-Control": "no-store" };
  const reject = () => new Response("Maintenance", { status: 503, headers });
  if (
    request.method !== "POST" ||
    new URL(request.url).pathname !== "/internal/frozen-snapshot" ||
    !env.MIGRATION_DIGEST
  )
    return reject();
  const key = request.headers.get("x-migration-key");
  if (!key || key.length < 64) return reject();
  const hash = Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  if (hash !== env.MIGRATION_DIGEST) return reject();
  const names = ["users", "sessions", "account_events"];
  const results = await env.DB.batch(
    names.flatMap((t) => [
      env.DB.prepare("SELECT * FROM " + t),
      env.DB.prepare("SELECT count(*) AS n FROM " + t),
    ]),
  );
  const snapshot = { counts: {} };
  names.forEach((t, i) => {
    snapshot[t] = results[i * 2].results;
    snapshot.counts[t] = results[i * 2 + 1].results[0].n;
  });
  return Response.json(snapshot, { headers });
}
