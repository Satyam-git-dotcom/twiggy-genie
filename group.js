import { z } from "zod";
import { check, execute } from "./commerce.js";

// A link grants read + single-serving additions. Never expose the host state.
export async function groupOrder(body, { s, row, sql, save, digest }) {
  const { action, link, dish_id } = z
    .object({
      action: z.enum(["open", "close", "view", "add"]),
      link: z.string().max(80).optional(),
      dish_id: z
        .string()
        .regex(/^D\d{4}$/)
        .optional(),
    })
    .strict()
    .parse(body);
  if (action === "close") {
    delete s.group;
    await save();
    return { closed: true };
  }
  if (action === "open") {
    const cart = execute(s, "view_cart", {});
    check(cart.items.length, "Pick a meal first to choose a restaurant.");
    const secret = crypto.randomUUID();
    s.group = {
      hash: await digest(secret),
      until: Date.now() + 3600000,
      restaurant: cart.items[0].restaurant_id,
    };
    s.pending = s.chat = null;
    await save();
    return { link: row.id + "." + secret, until: s.group.until };
  }
  const [owner, key] = z
    .tuple([z.string().uuid(), z.string().uuid()])
    .parse(link?.split("."));
  const host = await sql(
    "SELECT state,revision FROM users WHERE id=?",
    owner,
  ).first();
  const state = host && JSON.parse(host.state),
    g = state?.group;
  const closed = "This group link has expired or closed.";
  check(g && g.until > Date.now() && g.hash === (await digest(key)), closed);
  const cart = () => execute(state, "view_cart", {});
  const current = cart();
  check(current.items[0]?.restaurant_id === g.restaurant, closed);
  const filters = state.preferences?.filters || {};
  const limit = Math.min(
    state.profile.budget,
    state.preferences?.limit ?? Infinity,
  );
  // A guest orders to the host's city. Apply both profiles to each new dish.
  const guest = {
    profile: { ...s.profile, city: state.profile.city },
    lines: {},
    orders: [],
  };
  const safe = new Set(
    execute(guest, "get_menu", { restaurant_id: g.restaurant })
      .dishes.filter((x) => x.available && x.price <= s.profile.budget)
      .map((x) => x.id),
  );
  const menu = execute(state, "get_menu", {
    restaurant_id: g.restaurant,
    exclude: filters.exclude,
    diet: filters.diet,
    max_eta: filters.max_eta,
  }).dishes.filter((x) => x.available && safe.has(x.id));
  if (action === "add") {
    check(
      menu.some((x) => x.id === dish_id),
      "That dish is unavailable for this group.",
    );
    const result = execute(state, "add_to_cart", { dish_id, quantity: 1 });
    check(result.total <= limit, "That exceeds the group limit.");
    state.suggestion = null;
    const r = await sql(
      "UPDATE users SET state=?, revision=revision+1 WHERE id=? AND revision=?",
      JSON.stringify(state),
      owner,
      host.revision,
    ).run();
    check(r.meta.changes, "Cart changed. Refresh before adding.");
  }
  const { restaurant, total, items } = cart();
  return {
    restaurant,
    total,
    until: g.until,
    remaining: limit - total,
    city: state.profile.city,
    items: items.map(({ name, quantity, price }) => ({
      name,
      quantity,
      price,
    })),
    menu: menu
      .filter((x) => x.price <= limit - total)
      .map(({ name, id, price, allergens, veg_type }) => ({
        name,
        id,
        price,
        allergens,
        veg_type,
      })),
  };
}
