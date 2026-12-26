import { z } from "zod";
import restaurants from "./data/restaurants.json" with { type: "json" };
import dishes from "./data/dishes.json" with { type: "json" };
export const cities = [...new Set(restaurants.map((r) => r.city))];
const str = z.string().trim().min(1).max(120),
  money = z.number().int().positive().max(100000),
  diet = z.enum(["veg", "nonveg", "eggetarian", "jain"]);
const allergy = z.enum([
  "peanut",
  "tree_nut",
  "egg",
  "dairy",
  "soy",
  "gluten",
  "shellfish",
]);
const allergies = z
  .array(
    z.preprocess(
      (x) =>
        typeof x === "string"
          ? x
              .trim()
              .toLowerCase()
              .replace(/[ -]/g, "_")
              .replace(/s$/, "")
              .replace(/^milk$/, "dairy")
          : x,
      allergy,
    ),
  )
  .max(20);
export const profile = z
  .object({
    city: z.enum(cities),
    diet,
    allergens: allergies.default([]),
    budget: money.default(500),
    address: str.default("City centre"),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .refine((p) => (p.lat == null) === (p.lng == null));
const rid = z.string().regex(/^R\d{3}$/),
  did = z.string().regex(/^D\d{4}$/),
  uuid = z.string().uuid(),
  n = z.number(),
  qty = n.int().min(0).max(50);
const filters = {
  query: str.optional(),
  cuisine: str.optional(),
  veg: z.boolean().optional(),
  diet: diet.optional(),
  exclude: z.array(allergy).optional(),
  max_price: money.optional(),
  min_rating: n.min(0).max(5).optional(),
  max_eta: money.optional(),
  min_spice: n.optional(),
  max_spice: n.optional(),
  restaurant_id: rid.optional(),
};
const dish = z.object({
  id: did,
  restaurant_id: rid,
  name: str,
  price: n,
  veg_type: z.string(),
  spice_level: n,
  jain_friendly: z.boolean(),
  allergens: z.array(z.string()),
  prep_minutes: n,
  rating: n,
  eta_minutes: n,
  available: z.boolean(),
});
const restaurant = z.object({
  id: rid,
  name: str,
  city: str,
  cuisine: str,
  rating: n,
  is_open: z.boolean(),
  eta_minutes: n,
  dishes: z.array(dish),
});
const cart = z.object({
  items: z.array(dish.extend({ quantity: qty })),
  total: n,
  eta_minutes: n,
  restaurant: z.string(),
  budget: n,
});
const preview = cart.extend({
  confirmation_id: uuid,
  expires_at: n,
  requires_second_confirmation: z.boolean(),
  address: str,
});
const stages = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];
const order = cart.extend({
  order_id: uuid,
  status: z.enum([...stages, "CANCELLED"]),
  created_at: n,
  address: str,
});
export const specs = {
  search_restaurants: [
    "Find open restaurants and matching safe dishes in your city. Prices in INR. Rating filters restaurants.",
    filters,
    z.object({ restaurants: z.array(restaurant) }),
  ],
  get_menu: [
    "Read a local menu. Only available dishes can be added.",
    { ...filters, restaurant_id: rid },
    restaurant,
  ],
  add_to_cart: [
    "Add quantity (default 1). Set mode=set for absolute quantity, 0 removes. replace_id swaps atomically. One restaurant per cart.",
    {
      dish_id: did,
      quantity: qty.optional(),
      mode: z.enum(["add", "set"]).optional(),
      replace_id: did.optional(),
    },
    cart,
  ],
  view_cart: ["Read your current cart.", {}, cart],
  preview_order: [
    "Review total, address and ETA with the user. Confirmation expires in five minutes.",
    {},
    preview,
  ],
  place_order: [
    "Only after explicit approval of the preview. Above INR 2000 first call issues a new preview. Ask again and submit new ID.",
    { confirmation_id: uuid },
    z.union([preview, order]),
  ],
  track_order: [
    "Get your order or latest order.",
    { order_id: uuid.optional() },
    order,
  ],
  cancel_order: [
    "Cancel your order before preparation.",
    { order_id: uuid },
    order,
  ],
};
export function check(ok, msg) {
  if (!ok) throw Error(msg);
}
const byId = new Map(dishes.map((d) => [d.id, d]));
function allowed(d, diet) {
  return (
    diet === "nonveg" ||
    (diet === "eggetarian"
      ? d.veg_type !== "nonveg"
      : d.veg_type === "veg" && (diet !== "jain" || d.jain_friendly))
  );
}
export function status(o) {
  return o.status === "CANCELLED"
    ? o.status
    : stages[Math.min(4, Math.floor((Date.now() - o.created_at) / 15000))];
}
export function execute(s, name, args) {
  const p = s.profile,
    a = z.object(specs[name][1]).strict().parse(args),
    local = restaurants.filter((r) => r.city === p.city);
  function find(id) {
    const r = local.find((r) => r.id === id);
    check(r, "Outside your city or unknown restaurant");
    return r;
  }
  function detail(d) {
    const r = find(d.restaurant_id),
      lat = p.lat ?? local.reduce((v, x) => v + x.lat, 0) / local.length,
      lng = p.lng ?? local.reduce((v, x) => v + x.lng, 0) / local.length;
    const km =
      111.2 *
      Math.hypot(lat - r.lat, (lng - r.lng) * Math.cos((lat * Math.PI) / 180));
    return {
      ...d,
      eta_minutes: d.prep_minutes + Math.ceil(km * 2),
      available:
        r.is_open &&
        allowed(d, p.diet) &&
        !d.allergens.some((x) => p.allergens.includes(x)),
    };
  }
  function menu(r) {
    const list = dishes
      .filter((d) => d.restaurant_id === r.id)
      .map(detail)
      .filter(
        (d) =>
          (name === "get_menu" || d.available) &&
          (!a.query ||
            [d.name, r.name].some((x) =>
              x.toLowerCase().includes(a.query.toLowerCase()),
            )) &&
          (!a.veg || d.veg_type === "veg") &&
          (!a.diet || allowed(d, a.diet)) &&
          !d.allergens.some((x) => a.exclude?.includes(x)) &&
          d.price <= (a.max_price ?? Infinity) &&
          d.eta_minutes <= (a.max_eta ?? Infinity) &&
          d.spice_level >= (a.min_spice ?? 0) &&
          d.spice_level <= (a.max_spice ?? 5),
      );
    const { id, city, cuisine, rating, is_open } = r;
    return {
      id,
      name: r.name,
      city,
      cuisine,
      rating,
      is_open,
      dishes: list,
      eta_minutes: list.length
        ? Math.min(...list.map((d) => d.eta_minutes))
        : 0,
    };
  }
  if (name === "get_menu") return menu(find(a.restaurant_id));
  if (name === "search_restaurants")
    return {
      restaurants: local
        .filter(
          (r) =>
            r.is_open &&
            (!a.restaurant_id || r.id === a.restaurant_id) &&
            r.rating >= (a.min_rating ?? 0) &&
            (!a.cuisine ||
              r.cuisine.toLowerCase().includes(a.cuisine.toLowerCase())),
        )
        .map(menu)
        .filter((r) => r.dishes.length)
        .sort((x, y) => y.rating - x.rating),
    };
  if (name === "track_order" || name === "cancel_order") {
    const o = a.order_id
      ? s.orders.find((x) => x.order_id === a.order_id)
      : s.orders[0];
    check(o, "Order not found");
    if (name === "cancel_order") {
      check(
        ["PLACED", "ACCEPTED"].includes(status(o)),
        "Cancellation window closed",
      );
      o.status = "CANCELLED";
    }
    return { ...o, status: status(o) };
  }
  function read(lines) {
    const items = Object.entries(lines).map(([id, quantity]) => ({
      ...detail(byId.get(id)),
      quantity,
    }));
    check(
      items.every(
        (d) => d.available && d.restaurant_id === items[0].restaurant_id,
      ),
      "Closed, incompatible diet/allergen or mixed restaurants",
    );
    const total = items.reduce((v, d) => v + d.price * d.quantity, 0);
    check(
      total <= p.budget,
      "Above your ₹" +
        p.budget +
        " budget. Change your profile or reduce quantity.",
    );
    return {
      items,
      total,
      budget: p.budget,
      restaurant: items.length ? find(items[0].restaurant_id).name : "",
      eta_minutes: Math.max(0, ...items.map((d) => d.eta_minutes)),
    };
  }
  if (name === "add_to_cart") {
    const lines = { ...s.lines };
    check(byId.has(a.dish_id), "Unknown dish");
    if (a.replace_id) {
      check(lines[a.replace_id], "Missing replacement target");
      delete lines[a.replace_id];
    }
    const q = a.quantity ?? 1;
    if (!q) delete lines[a.dish_id];
    else
      lines[a.dish_id] = qty.parse(
        q + (a.mode === "set" ? 0 : lines[a.dish_id] || 0),
      );
    const result = read(lines);
    if (s.group && result.items[0]?.restaurant_id !== s.group.restaurant)
      delete s.group;
    s.lines = lines;
    s.pending = null;
    s.chat = null;
    return result;
  }
  const c = read(s.lines);
  if (name === "view_cart") return c;
  check(c.items.length, "Cart is empty");
  function issue(second) {
    s.pending = {
      confirmation_id: crypto.randomUUID(),
      expires_at: Date.now() + 300000,
      requires_second_confirmation: second,
    };
    s.chat = null;
    return { ...c, ...s.pending, address: p.address };
  }
  if (name === "preview_order") return issue(c.total > 2000);
  check(
    s.pending?.confirmation_id === a.confirmation_id &&
      s.pending.expires_at > Date.now(),
    "Invalid or expired confirmation",
  );
  if (s.pending.requires_second_confirmation) return issue(false);
  const o = {
    ...c,
    order_id: crypto.randomUUID(),
    address: p.address,
    created_at: Date.now(),
    status: "PLACED",
  };
  delete s.group;
  s.orders.unshift(o);
  s.lines = {};
  s.chat = s.pending = null;
  return o;
}
