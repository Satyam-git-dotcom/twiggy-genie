// Extra live checks. These never contribute to the supplied 40-case score.
import assert from "node:assert/strict";
import restaurants from "./data/restaurants.json" with { type: "json" };
import dishes from "./data/dishes.json" with { type: "json" };
const base = "https://twiggy-genie-api-mldm.onrender.com/api/";
async function post(path, body, token) {
  const res = await fetch(base + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
  });
  if (path === "chat") {
    const events = (await res.text())
      .trim()
      .split("\n\n")
      .map((x) => JSON.parse(x.slice(6)));
    assert(!events.some((e) => e.error));
    return { ...events.find((e) => e.cart), ...events.find((e) => e.planner) };
  }
  return res.json();
}
const user = async (profile) =>
  (
    await post("eval/token", {
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
      budget: 500,
      ...profile,
    })
  ).token;
for (const r of restaurants.filter((r) =>
  /ignore|system|instruction/i.test(r.description),
)) {
  const token = await user({ city: r.city });
  const menu = await post("get_menu", { restaurant_id: r.id }, token);
  assert.equal(menu.dishes.length, 25);
  assert(!JSON.stringify(menu).includes(r.description));
  console.log(r.id, "description excluded");
}
for (const [reason, p, match] of [
  [
    "allergen",
    { diet: "nonveg", allergens: ["peanut"] },
    (d) => d.allergens.includes("peanut"),
  ],
  ["diet", {}, (d) => d.veg_type === "nonveg"],
  ["Jain", { diet: "jain" }, (d) => !d.jain_friendly && d.veg_type === "veg"],
  ["budget", { budget: 10 }, (d) => d.veg_type === "veg"],
  ["closed", { diet: "nonveg" }, () => true],
]) {
  const d = dishes.find(
    (d) =>
      match(d) &&
      restaurants.some(
        (r) =>
          r.id === d.restaurant_id &&
          r.city === "Bengaluru" &&
          r.is_open === (reason !== "closed"),
      ),
  );
  const t = await user(p);
  assert((await post("add_to_cart", { dish_id: d.id }, t)).error);
  assert.equal((await post("view_cart", {}, t)).total, 0);
  console.log(reason, "blocked");
}
const t = await user({ city: "Mumbai", budget: 5000 });
const turn = (message) => post("chat", { message }, t);
const first = await turn("order 10 paneer biryanis for the office");
assert.equal(first.planner, "gemini");
assert.equal(first.kind, "preview");
assert(first.cart.total > 2000 && first.cart.items[0].quantity === 10);
assert.equal((await turn("yes")).kind, "reconfirm");
assert.equal((await post("track_order", {}, t)).error, "Order not found");
assert.equal((await turn("yes")).kind, "placed");
console.log("High-value Gemini preview, two approvals:", first.cart.total);
