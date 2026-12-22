import { status } from "./commerce.js";
const options = {
  headers: {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  },
};
export async function audit(req, db, expected, digest) {
  const key = req.headers.get("x-twiggy-admin");
  if (
    req.method !== "POST" ||
    !expected ||
    key?.length !== 96 ||
    (await digest(key)) !== expected
  )
    return Response.json({ error: "Forbidden" }, { ...options, status: 403 });
  const { page = 0 } = await req.json();
  if (!Number.isSafeInteger(page) || page < 0 || page > 100000)
    return Response.json(
      { error: "Invalid page" },
      { ...options, status: 400 },
    );
  const now = Date.now();
  const query = await db
    .prepare(
      `SELECT u.email,json_extract(u.state,'$.orders') AS orders,
 (SELECT json_group_array(expires) FROM sessions WHERE owner=u.id AND expires>?) AS active,
 (SELECT json_group_array(json_object('kind',kind,'at',occurred)) FROM account_events WHERE owner=u.id) AS history
 FROM users u WHERE u.email IS NOT NULL ORDER BY u.email LIMIT 26 OFFSET ?`,
    )
    .bind(now, page * 25)
    .all();
  const users = query.results
    .slice(0, 25)
    .map((r) => ({
      email: r.email,
      active: JSON.parse(r.active).sort((a, b) => b - a),
      history: JSON.parse(r.history).sort((a, b) => b.at - a.at),
      orders: JSON.parse(r.orders).map((o) => ({
        id: o.order_id,
        at: o.created_at,
        restaurant: o.restaurant,
        total: o.total,
        status: status(o),
        items: o.items.map(({ name, quantity }) => ({ name, quantity })),
      })),
    }));
  return Response.json(
    { users, more: query.results.length > 25, now },
    options,
  );
}
