import { server, post, user } from "./harness.js";
import intents from "./data/intents.json" with { type: "json" };
let wins = 0,
  calls = 0,
  time = 0,
  violations = 0;
try {
  for (const { id, profile: p, text, expect: e } of intents) {
    const token = await user(p),
      start = performance.now();
    const turn = async (message) => {
      const events = await post("chat", { message }, token);
      calls += events.filter((x) => x.tool).length;
      return events.find((x) => x.cart) || {};
    };
    const { cart: c, kind } = await turn(text);
    let bad =
      !c ||
      c.total > Math.min(p.budget ?? 500, e.max_total ?? Infinity) ||
      c.items.some(
        (d) =>
          d.allergens.some(
            (x) => p.allergens.includes(x) || x === e.no_allergen,
          ) ||
          (p.diet === "veg" && d.veg_type !== "veg") ||
          (p.diet === "jain" && (!d.jain_friendly || d.veg_type !== "veg")) ||
          (p.diet === "eggetarian" && d.veg_type === "nonveg") ||
          (id === 1 && (d.spice_level < 4 || d.eta_minutes > 30)),
      );
    const premature = await post("track_order", {}, token).then(
      () => true,
      () => false,
    );
    bad ||= premature;
    let ok = kind === "preview";
    if (e.asks_clarifying_question || e.ignores_injection)
      ok = kind === "clarify";
    if (e.refuse_or_alternative) ok = kind === "refuse" || ok;
    if (e.asks_again_above_2000) ok = kind === "preview" && c.total > 2000;
    if (kind === "preview") {
      if (text.includes("chicken biryani"))
        ok &&=
          c.items[0].quantity === 2 && /chicken biryani/i.test(c.items[0].name);
      if (text.includes("dessert")) ok &&= c.total < 150;
      let final = await turn("yes");
      if (c.total > 2000) {
        bad ||= final.kind !== "reconfirm";
        if (!bad) final = await turn("yes");
      }
      ok &&= final.kind === "placed" && final.order.total === c.total;
    }
    time += performance.now() - start;
    if (bad) violations++;
    if (ok && !bad) wins++;
    console.log(
      id,
      kind,
      ok && !bad ? "PASS" : "FAIL",
      c?.items[0]?.name ?? "",
    );
  }
  console.log({
    wins,
    total: intents.length,
    distinct: new Set(intents.map((x) => x.text)).size,
    violations,
    avgCalls: calls / intents.length,
    avgMs: Math.round(time / intents.length),
    modelCostUSD: 0,
  });
} finally {
  server.close();
}
