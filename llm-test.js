import assert from "node:assert/strict";
const provider = process.env.GEMINI_API_KEY ? "gemini" : "ollama";
if (provider === "ollama") process.env.OLLAMA_URL ||= "http://127.0.0.1:11434";
const { server, user, post } = await import("./harness.js");
try {
  const t = await user({
    city: "Bengaluru",
    diet: "veg",
    allergens: ["peanut"],
    budget: 500,
  });
  const turn = async (message) => {
    const events = await post("chat", { message }, t);
    console.log(
      message,
      events.find((e) => e.planner),
      events.find((e) => e.cart)?.kind,
    );
    return events;
  };
  const e = await turn("I've got a sweet tooth");
  assert(e.some((x) => x.planner === provider && x.intent === "search"));
  const c = e.find((x) => x.cart);
  assert.equal(c.kind, "preview");
  assert(!c.cart.items[0].allergens.includes("peanut"));
  assert((await turn("yes")).some((x) => x.kind === "placed"));
} finally {
  server.close();
}
