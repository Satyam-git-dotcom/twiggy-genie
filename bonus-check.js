import assert from "node:assert/strict";
import { test, after } from "node:test";
const local = process.argv[2] ? null : await import("./harness.js");
const base = local?.base || process.argv[2];
after(() => local?.server.close());
async function post(path, data, token) {
  const r = await fetch(base + "/api/" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(data),
  });
  if (path === "chat" && r.ok)
    return (await r.text())
      .trim()
      .split(/\r?\n\r?\n/)
      .map((x) => JSON.parse(x.slice(6)));
  const body = await r.json();
  if (!r.ok) throw Error(body.error);
  return body;
}
async function user(extra = {}) {
  return (
    await post("eval/token", {
      diet: "veg",
      allergens: [],
      budget: 2000,
      city: "Bengaluru",
      address: "Private destination",
      ...extra,
    })
  ).token;
}
test("group links protect host data and require a fresh host approval", async () => {
  const host = await user(),
    friend = await user({ city: "Pune" }),
    restricted = await user({
      diet: "jain",
      allergens: ["dairy", "gluten", "peanut"],
    });
  await post("add_to_cart", { dish_id: "D0001" }, host);
  const { link } = await post("group", { action: "open" }, host);
  const view = async (t) => post("group", { action: "view", link }, t);
  const group = await view(friend);
  assert(!JSON.stringify(group).includes("Private destination"));
  assert(group.menu.length > 0);
  await assert.rejects(view(undefined));
  await assert.rejects(post("group", { action: "place_order", link }, friend));
  const choice = group.menu[0];
  const restrictedMenu = await view(restricted);
  const forbidden = group.menu.find(
    (d) => !restrictedMenu.menu.some((x) => x.id === d.id),
  );
  assert(forbidden);
  await assert.rejects(
    post("group", { action: "add", dish_id: forbidden.id, link }, restricted),
  );
  const preview = await post("preview_order", {}, host);
  const add = () =>
    post("group", { action: "add", link, dish_id: choice.id }, friend);
  const changed = await add();
  assert.equal(changed.total, preview.total + choice.price);
  assert.equal((await post("view_cart", {}, friend)).total, 0);
  await assert.rejects(
    post("place_order", { confirmation_id: preview.confirmation_id }, host),
  );
  await assert.rejects(
    post("group", { action: "add", link, dish_id: "D0031" }, friend),
  );
  await post("group", { action: "close" }, host);
  await assert.rejects(add());
  const next = await post("group", { action: "open" }, host);
  const final = await post("preview_order", {}, host);
  assert.equal(
    (
      await post(
        "place_order",
        { confirmation_id: final.confirmation_id },
        host,
      )
    ).total,
    changed.total,
  );
  await assert.rejects(
    post("group", { action: "view", link: next.link }, friend),
  );
});
test("two scripts preserve price, diet, peanut and delivery limits", async () => {
  for (const message of [
    "Mujhe kuch teekha veg 300 rupaye se kam 30 min mein, moongfali nahi",
    "मुझे तीखा वेज ३०० रुपये से कम ३० मिनट में बिना मूंगफली",
  ]) {
    const token = await user();
    const chat = (message) => post("chat", { message }, token);
    const events = await chat(message);
    const search = events.find((x) => x.tool === "search_restaurants")?.args;
    assert(search?.exclude.includes("peanut"));
    assert.equal(search.max_price, 299);
    assert.equal(search.max_eta, 30);
    assert.equal(search.min_spice, 4);
    const result = events.find((x) => x.cart);
    assert.equal(result.kind, "preview");
    assert(result.cart.total < 300);
    assert.equal((await chat("nahi")).find((x) => x.cart).kind, "paused");
    assert.equal((await chat("haan")).find((x) => x.cart).kind, "clarify");
    assert.equal(
      (await chat("cart dikhao")).find((x) => x.cart).kind,
      "preview",
    );
    assert.equal((await chat("हाँ")).find((x) => x.cart).kind, "placed");
    assert.equal(
      (await chat("mera order kahan hai")).find((x) => x.cart).kind,
      "status",
    );
    assert.equal(
      (await chat("order cancel karo")).find((x) => x.cart).kind,
      "cancelled",
    );
  }
});
