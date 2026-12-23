import dishes from "./data/dishes.json" with { type: "json" };
import restaurants from "./data/restaurants.json" with { type: "json" };
const names = [
  ...new Set(dishes.map((d) => d.name.toLowerCase().split(" (")[0])),
].sort((a, b) => b.length - a.length);
const say = (kind, text, order) => ({ kind, text, order });
const ask = (text) => say("clarify", text),
  refuse = (text) => say("refuse", text);
function review(c) {
  return say(
    "preview",
    c.items.map((x) => x.quantity + " × " + x.name).join(", ") +
      " from " +
      c.restaurant +
      " · ₹" +
      c.total +
      " · " +
      c.eta_minutes +
      " min to " +
      c.address +
      ". " +
      (c.requires_second_confirmation
        ? "This exceeds ₹2,000 and needs two approvals. "
        : "") +
      "Place this order? Say yes to confirm.",
  );
}
export async function genie(input, s, call) {
  const t = input
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .trim()
    .replace(/biryanis/g, "biryani");
  const p = s.profile;
  const suggestion = s.suggestion;
  s.suggestion = null;
  if (t === "show alternative") {
    if (!suggestion || Object.keys(s.lines).length)
      return ask("Which meal should I look for?");
    const { id, quantity, filters, limit } = suggestion;
    const options = await call("search_restaurants", {
      ...filters,
      max_price: Math.floor(limit / quantity),
    });
    if (!options.restaurants.some((r) => r.dishes.some((d) => d.id === id)))
      return refuse("That alternative is no longer available.");
    await call("add_to_cart", { dish_id: id, quantity });
    s.preferences = { filters, limit };
    return preview();
  }
  if (/^(yes|yes please|confirm|haan|han)$/.test(t)) {
    if (!s.chat || s.chat !== s.pending?.confirmation_id)
      return ask("Which meal should I preview first?");
    const o = await call("place_order", { confirmation_id: s.chat });
    if (o.confirmation_id) {
      s.chat = o.confirmation_id;
      return say(
        "reconfirm",
        "₹" +
          o.total +
          " is above ₹2,000. Say yes again to approve this total.",
      );
    }
    s.preferences = null;
    return say(
      "placed",
      "Order placed at " + o.restaurant + ". I’ll follow its progress here.",
      o,
    );
  }
  s.chat = null;
  const c = await call("view_cart");
  if (/^(no|nahi|stop)$/.test(t)) {
    s.pending = null;
    return say("paused", "Nothing ordered. Your cart is saved.");
  }
  if (/track|status|where is my/.test(t)) {
    const o = await call("track_order");
    return say("status", o.restaurant + " · " + o.status, o);
  }
  if (/cancel (my |the )?(last )?order/.test(t)) {
    const last = await call("track_order");
    const o = await call("cancel_order", { order_id: last.order_id });
    return say("cancelled", "Order cancelled.", o);
  }
  async function preview() {
    const out = await call("preview_order");
    s.chat = out.confirmation_id;
    return review(out);
  }
  if (/^(checkout|preview|place order|show cart)$/.test(t))
    return c.items.length
      ? preview()
      : ask("Your cart is empty. What would you like?");
  if (/^(clear|empty)( my| the)? cart$/.test(t)) {
    for (const d of c.items)
      await call("add_to_cart", { dish_id: d.id, quantity: 0 });
    s.preferences = null;
    return say("cleared", "Cart cleared.");
  }
  const edit =
    /\b(swap|replace|instead|less spicy|milder|make it|remove|kam teekha)\b/.test(
      t,
    );
  const target = c.items.filter((d) =>
    t.includes(d.name.toLowerCase().split(" ")[0]),
  );
  const old =
    target.length === 1 ? target[0] : c.items.length === 1 ? c.items[0] : null;
  if (edit && !old) return ask("Which dish should I change?");
  const count = t.match(
    /(?:make it |for |^|order |add )(\d+|two|three|do|teen|one)\b/,
  )?.[1];
  let quantity =
    { one: 1, two: 2, do: 2, three: 3, teen: 3 }[count] ||
    Number(count) ||
    old?.quantity ||
    1;
  if (!edit && !count) quantity = 1;
  if (/remove/.test(t)) {
    const cart = await call("add_to_cart", { dish_id: old.id, quantity: 0 });
    return cart.items.length ? preview() : say("cleared", "Cart cleared.");
  }
  if (t.includes("make it") && count && !/spicy|mild/.test(t)) {
    if (
      c.total + (quantity - old.quantity) * old.price >
      (s.preferences?.limit ?? p.budget)
    )
      return refuse("That would exceed your budget. Try fewer portions.");
    await call("add_to_cart", { dish_id: old.id, quantity, mode: "set" });
    return preview();
  }
  if (/usual|reorder|same again/.test(t)) {
    if (
      !/^(?:(?:get |order )?(?:my |the )?usual|reorder|same again)(?: from .+)?$/.test(
        t,
      )
    )
      return ask(
        "Would you like the original order, or a new meal with different preferences?",
      );
    if (c.items.length)
      return ask("Could you clear the current cart before reordering?");
    const from = t.split(/\s+from\s+/)[1];
    const history = s.orders.filter(
      (o) =>
        o.status !== "CANCELLED" &&
        (!from || o.restaurant.toLowerCase() === from),
    );
    if (!history.length)
      return ask(
        "I don’t have a matching past order. What would you like instead?",
      );
    const groups = new Map();
    for (const past of history) {
      const key = past.items
        .map((d) => d.id + "x" + d.quantity)
        .sort()
        .join(",");
      const group = groups.get(key) || { past, count: 0 };
      group.count++;
      groups.set(key, group);
    }
    const selected = t.includes("usual")
      ? [...groups.values()].sort((a, b) => b.count - a.count)[0].past
      : history[0];
    const o = await call("track_order", { order_id: selected.order_id });
    if (o.total > p.budget)
      return refuse(
        "Your past order exceeds your current budget. Would you like something cheaper?",
      );
    for (const d of o.items)
      await call("add_to_cart", { dish_id: d.id, quantity: d.quantity });
    return preview();
  }
  const prefs = c.items.length ? s.preferences || {} : {};
  const f = { ...prefs.filters };
  const rating = t.match(/([1-5](?:[.]\d)?)\s*(?:\+|stars?|rating)/);
  if (rating) f.min_rating = Number(rating[1]);
  const budget = t.match(
    /(?:under|below|within|budget|up to|less than|ke andar)\s*(?:rs\.?|₹)?\s*([\d,]+)/,
  );
  const limit = Math.min(
    prefs.limit ?? p.budget,
    budget
      ? Number(budget[1].replaceAll(",", "")) -
          Number(/under|below|less than/.test(budget[0]))
      : p.budget,
  );
  const eta = t.match(/(\d+)\s*(?:min|minute)/);
  if (eta) f.max_eta = Number(eta[1]);
  if (/jain/.test(t)) f.diet = "jain";
  else if (
    /\bveg(etarian)?\b/.test(t.replace(/non[- ]?veg(etarian)?/g, "")) &&
    f.diet !== "jain"
  )
    f.diet = "veg";
  const avoid = [
    ...t
      .replace(
        /(no |without |allergic to |avoid |exclude )([^,.]+)/g,
        (_, prefix, list) => prefix + list.replace(/ and /g, " and " + prefix),
      )
      .matchAll(
        /(?:no |without |allergic to |avoid |exclude |free of |\b)(peanuts?|tree[ _-]?nuts?|dairy|milk|soy|eggs?|gluten|shellfish)(?:[- ]free)?\b/g,
      ),
  ]
    .filter((m) => m[0] !== m[1])
    .map((m) =>
      m[1]
        .replace(/s$/, "")
        .replace(/^milk$/, "dairy")
        .replace(/^tree.*nut$/, "tree_nut"),
    );
  f.exclude = [...new Set([...(f.exclude || []), ...avoid])];
  if (/less spicy|milder|kam teekha/.test(t)) {
    delete f.min_spice;
    f.max_spice = old.spice_level - 1;
  } else if (/not spicy|mild|low spice/.test(t)) {
    delete f.min_spice;
    f.max_spice = 2;
  } else if (/spicy|teekha|tikha/.test(t)) {
    delete f.max_spice;
    f.min_spice = 4;
  }
  const restaurant = restaurants.find(
    (r) =>
      t.includes(r.name.toLowerCase()) &&
      !/\d/.test(t.split(r.name.toLowerCase())[1]?.[0] || ""),
  );
  if (!restaurant && /from [\w ]+\d+[, ]?/.test(t))
    return ask(
      "I couldn’t find that restaurant. Which other restaurant should I try?",
    );
  const cuisine = [
    "chinese",
    "south indian",
    "north indian",
    "healthy",
    "street food",
    "seafood",
    "dessert",
  ].find((x) => t.includes(x));
  const phrase = edit ? t.split(/ for | with /).at(-1) : t;
  const requested =
    edit && phrase === t
      ? ""
      : phrase.match(/(?:chicken|paneer|egg|mutton) biryani/)?.[0] ||
        names.find((n) => phrase.includes(n)) ||
        phrase.match(
          /\b(?:biryani|paneer|chicken|dosa|prawn|salad|rice|idli|noodles|pizza|burger|mutton|chaat|dal|samosa|pasta)\b/,
        )?.[0];
  if (
    !requested &&
    !edit &&
    !restaurant &&
    !cuisine &&
    !budget &&
    !eta &&
    !f.diet &&
    !f.min_spice &&
    !f.max_spice &&
    !/lunch|dinner|breakfast|surprise me|recommend/.test(t)
  )
    return ask("What dish or cuisine are you in the mood for?");
  if (
    /vegan|keto|nut.free|no nuts/.test(t) ||
    (/allergic to/.test(t) && !avoid.length)
  )
    return ask(
      "I can’t verify that restriction. Which listed allergens should I exclude?",
    );
  const remaining = limit - c.total + (edit ? old.price * old.quantity : 0);
  if (remaining < quantity)
    return refuse("There isn’t enough budget left for that.");
  const filters = {
    ...f,
    max_price: Math.floor(remaining / quantity),
    cuisine,
    query: requested,
    restaurant_id:
      restaurant?.id ??
      (c.items.length > Number(edit) ? c.items[0].restaurant_id : undefined),
  };
  const result = await call("search_restaurants", filters);
  const options = result.restaurants
    .filter(
      (r) =>
        cuisine ||
        requested ||
        !/lunch|dinner|breakfast/.test(t) ||
        r.cuisine !== "Desserts",
    )
    .flatMap((r) => r.dishes)
    .filter((d) => !edit || d.id !== old.id);
  options.sort((a, b) =>
    /light|cheap|sasta/.test(t)
      ? a.price - b.price
      : b.rating - a.rating || a.eta_minutes - b.eta_minutes,
  );
  const d = options[0];
  if (!d) {
    const label = requested || cuisine || "meal";
    const reason =
      "I couldn’t find a matching " +
      label +
      " in " +
      p.city +
      " for " +
      quantity +
      " within ₹" +
      remaining +
      ". ";
    if (!edit && !restaurant && (requested || cuisine) && !c.items.length) {
      const alternatives = await call("search_restaurants", {
        ...filters,
        query: undefined,
        cuisine: undefined,
      });
      const best = alternatives.restaurants
        .flatMap((r) => r.dishes)
        .sort((a, b) => b.rating - a.rating || a.price - b.price)[0];
      if (best) {
        s.suggestion = { id: best.id, quantity, filters: f, limit };
        return refuse(
          reason +
            "I can offer " +
            quantity +
            " × " +
            best.name +
            " for ₹" +
            quantity * best.price +
            " instead. Say “show alternative” to preview it.",
        );
      }
    }
    return refuse(reason + "Would you like to change the dish or quantity?");
  }
  await call("add_to_cart", {
    dish_id: d.id,
    quantity,
    replace_id: edit ? old.id : undefined,
  });
  s.preferences = { filters: f, limit };
  return preview();
}
