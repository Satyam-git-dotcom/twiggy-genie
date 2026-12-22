# Twiggy Genie

[Open the live app](https://twiggy-genie-sv26.freshazalea1.chatgpt.site) · [Architecture and safety](ARCHITECTURE.md)

Try “something spicy under ₹300 in 30 minutes, no peanuts, vegetarian”. Review the restaurant, dish, allergens, ETA and price. Say “yes” to place a simulated order. “Make it two”, “swap the paneer for something less spicy”, “track my order”, “cancel my order” and “my usual” use the same tools. The app starts with a temporary vegetarian Bengaluru profile. Use Profile to edit it, or Sign in → Create account for persistent access. Voice input fills the composer for review. Sound enables spoken replies in supported browsers.

**Endpoint distinction.** Standalone Node and Docker serve the required `/mcp`. On the hosted demo use **`https://twiggy-genie-sv26.freshazalea1.chatgpt.site/mcp/`** including the trailing slash. The Sites gateway reserves the exact unsuffixed path and rejects external Twiggy bearer requests there. The slash route reaches the same SDK handler and was verified with MCP Inspector and the TypeScript client. For a harness that hardcodes `/mcp`, use the standalone server.

## Local start

Use Node 22.18+ with npm. No model key or external database required.

```sh
npm ci
npm start
# Open http://localhost:3030
```

The server uses PORT and DB_FILE (defaults 3030 and twiggy.sqlite). For a single-instance deployment use a persistent volume and a TLS proxy that forwards Authorization, Host and X-Forwarded-Proto and disables SSE buffering.

```sh
docker build -t twiggy .
docker run --rm -p 3030:3030 -v twiggy-data:/store twiggy
```

## Generate a fresh bearer token

```sh
BASE=http://localhost:3030
MCP="$BASE/mcp"
# For the public deployment use these two values instead
# BASE=https://twiggy-genie-sv26.freshazalea1.chatgpt.site
# MCP="$BASE/mcp/"

TOKEN=$(curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -p "JSON.parse(require('fs').readFileSync(0)).token")

npx -y @modelcontextprotocol/inspector --cli "$MCP" --transport http \
  --header "Authorization: Bearer $TOKEN" --method tools/call --tool-name view_cart
```

The token endpoint returns an object with a single token string. Each call creates a fresh isolated user. Keep the token private. For GUI clients choose Streamable HTTP, supply the MCP URL and set the Authorization header to Bearer followed by a space and the token. Run `node smoke.js http://localhost:3030` or `node smoke.js https://twiggy-genie-sv26.freshazalea1.chatgpt.site /mcp/` to check discovery, menu, cart and preview.

| Tool | Example input | Result |
| --- | --- | --- |
| search_restaurants | `{"veg":true,"max_price":300,"max_eta":30,"min_spice":4}` | Open restaurants with compatible dishes. Also accepts query, restaurant_id, cuisine, diet, exclude, min_rating and max_spice. |
| get_menu | `{"restaurant_id":"R001"}` | Local menu including availability flags |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` | Updated cart. Use mode set for absolute quantities, zero to remove, replace_id to swap. |
| view_cart | `{}` | Lines, INR total, budget and ETA |
| preview_order | `{}` | Cart, destination, expiry and confirmation_id |
| place_order | `{"confirmation_id":"<preview UUID>"}` | Order or a fresh challenge for a second approval above ₹2,000 |
| track_order | `{}` | Latest order, or pass order_id |
| cancel_order | `{"order_id":"<order UUID>"}` | Cancelled order before preparation |

Only place after human approval. A second challenge requires a second approval with the new ID. The profile budget is a hard cap. A cart contains one restaurant. Displayed totals sum item prices without additional fees.

All tools are also authenticated JSON POST routes at `/api/<tool_name>`. POST `/api/signup` accepts email, password (8–128 characters) and profile. POST `/api/login` takes email and password. GET or POST `/api/profile` reads or replaces the profile. A replacement clears the cart. POST `/api/logout` revokes the session. POST `/api/chat` with a message string in a JSON object streams tool calls, cart state and text as SSE. POST `/api/events` with order_id streams status changes.

Supported diets are veg, nonveg, jain and eggetarian. Cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. Optional address, lat and lng set the delivery destination. The ₹500 default budget applies when omitted.

## Reproducible checks

`npm test` runs eight browser, integration and domain tests, including a real MCP client, concurrent approval, replay, expiry, isolation, injection exclusion, closed restaurants, safety and multi-turn swaps. `npm run eval` starts a fresh in-memory service, runs every supplied intent over HTTP and sends yes after previews. Both commands are independent of the running app.

| Local measurement | Result |
| --- | ---: |
| Task success | 35/40 (87.5%) |
| Distinct prompts | 13 |
| Detected constraint violations | 0 |
| Mean agent tool calls per case | 4.525 |
| Mean elapsed time per case | 359 ms |
| Model cost per run | US$0 |

Latency includes streamed text pacing, the premature-order probe and any approval turn, excluding token creation. Tool counts exclude evaluator probes. No model API is used. Hosting and compute costs are excluded. The deterministic parser has limited language coverage, including a few Hinglish phrases. This sample is small and repeated, and it does not establish safety for arbitrary requests.

The scorer checks profile limits, specified allergens, premature orders, the first request’s ETA and spice, outcome categories and selected dish/quantity constraints. It does not judge every semantic detail. A refusal counts as success only for refuse-or-alternative rows. The five failures were safe refusals. Intent 5 requests ten portions with a ₹400 cap, so it cannot reach the second approval. Intents 15 and 29 had no matching chicken biryani for two within the limits. Intents 20 and 34 had no matching dessert under ₹150. Intent 6 names a nonexistent restaurant, so clarification is counted and separate tests exercise actual malicious descriptions.

The first run scored 33/40. A generic chicken match could substitute a roll for chicken biryani. Compound dish names now take priority and the regression test checks the selected name. A separate menu test revealed spice level zero in the source, so unfiltered menus retain those dishes.

The bundled [challenge data](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) contains 120 restaurants, 3,000 dishes and 40 intents. IDs are unchanged. See [ARCHITECTURE.md](ARCHITECTURE.md) for simulator timing, trust boundaries and limitations.

## Interactive ordering and review

The cards, chat previews and cart use 16 generated food photos matched by dish category. These are illustrations. Check the catalogue labels for ingredients and allergens. One suggestion changes with India time. Quick replies let you adjust portions, try another dish, request less spice or track an order. Each edit requires a fresh preview.

“My usual” selects the most frequently ordered combination of dish IDs and quantities among non-cancelled orders. Ties favour the latest order. Add “from Chaat Hub 1” to restrict history to that restaurant. Reordering goes through normal cart checks and confirmation.

The hosted demo passed the five-stage SSE lifecycle check. The exact hosted /mcp route returned 401 with a valid Twiggy token, while /mcp/ accepted it. The standalone app supports both. Voice depends on browser capabilities. Shared group links and weather-based suggestions are absent. Hidden tests and the competition unlock time were unavailable for independent verification.
