# Twiggy Genie

[Open the live app](https://twiggy-genie-nine-tau.vercel.app) · [Architecture and safety](ARCHITECTURE.md)

Try “something spicy under ₹300 in 30 minutes, no peanuts, vegetarian”. Review the restaurant, dish, allergens, ETA and price. Say “yes” to place a simulated order. “Make it two”, “swap the paneer for something less spicy”, “track my order”, “cancel my order” and “my usual” use the same tools. The app starts with a temporary vegetarian Bengaluru profile. Use Profile to edit it, or Sign in → Create account for persistent access. Voice input fills the composer for review. Enable spoken replies in **Style → Read replies aloud** in supported browsers.

**Submission API base** `https://twiggy-genie-api-mldm.onrender.com`

Use POST `/api/eval/token` and Streamable HTTP at `https://twiggy-genie-api-mldm.onrender.com/mcp`. No path prefix or trailing slash is required. The free Render service can take time to wake up.

## Bonus walkthrough

1. Ask for “Mujhe sasta veg lunch chahiye”. Tap **Group order → Create invite link**. Open the copied link in a second browser profile. Friends can review their dietary settings and add compatible dishes from that restaurant. The host refreshes every five seconds. Review the new total in chat before approving. Invitations close on checkout, revocation, cart clearing or after an hour. Narrow per-request budgets can leave no room for additions.
2. Switch **English** to **Hinglish** below the message box. Try “Mujhe kuch teekha veg 300 rupaye se kam 30 min mein, moongfali nahi”, “cart dikhao”, “nahi” or “mera order kahan hai”. The parser recognizes common Romanized and Devanagari phrases. Some messages remain English.
3. In a compatible browser on HTTPS, allow the microphone, dictate, review the transcript and press Send. Recognition and speech synthesis use the browser and available Indian voices. Recognition may use the browser vendor’s servers. Voice cannot auto-submit. Read-aloud and synthesized percussion effects have independent opt-in switches.
4. The fourth suggestion changes at 05:00, 11:00, 16:00 and 19:00 India time on page load. Choose **Style** to switch between Home kitchen, Midnight chai, Canteen, Sunday press and Tiffin club. Each can be linked with `?look=kitchen|chai|canteen|press|pixel` using one value. Motion respects the operating system and a local pause control.

Run `npm run test:bonus:live` to exercise the deployed API with fresh simulated accounts. This creates simulated orders and can consume model quota. It does not test physical microphones or speakers.

## Test logins

Open the [demo](https://twiggy-genie-nine-tau.vercel.app) in a new private window. A guest session starts automatically. Ask for “something spicy under ₹300 in 30 minutes, no peanuts, vegetarian”. Check the preview before confirming. All orders are simulations.

For a returning customer, choose **Sign in → Create account**. Enter a unique test email and a password of 8–128 characters, save the profile, then sign out and sign back in with those credentials. Use a different email in another browser to test isolation. There is no shared password. Admin access is private. Automated clients should [request a fresh test token](#generate-a-fresh-bearer-token).

## Feature status

| Area | Implementation and evidence |
| --- | --- |
| M1 · Identity | Signup, login, profile, per-user sessions and cart isolation. Run `npm test`. |
| M2 · Commerce | 120 restaurants, 3,000 dishes, six cities, filters and simulated delivery. Availability follows the supplied catalogue. |
| M3 · MCP | `POST /api/eval/token` and Streamable HTTP `/mcp`. Run `npm run test:contract` against production to exercise the eight tools below. |
| M4 · Genie | Gemini planning, clarification, edits and explicit approval. Rules handle approvals and model fallback. |
| M5 · Safety | Server checks diet, allergens, budget, availability and double approval above ₹2,000. `npm run test:live` creates simulated orders. |
| M6 · Evals | [40 live cases](#live-gemini-evaluation), 35 successful after retries. Five catalogue or budget conflicts remain. |
| Extras | Streaming trace, order memory, live tracking, browser-dependent voice, Hinglish, time-based suggestions and shared group carts. |

## Development and AI usage log

This retrospective covers December 22–27, 2026 in India time. The [public history](https://github.com/Satyam-git-dotcom/twiggy-genie/commits/main/) records commits on three distinct dates in that window. This is a summary of AI-assisted work, not a per-prompt transcript.

| Date | Work and checks |
| --- | --- |
| Dec 22 | Codex assisted with [commerce, MCP and chat](https://github.com/Satyam-git-dotcom/twiggy-genie/commit/62e77a8), UI revisions, [planner validation](https://github.com/Satyam-git-dotcom/twiggy-genie/commit/528547e), admin reporting and migration preparation. |
| Dec 23 | Codex assisted with deployment, Gemini instrumentation and [evaluation scripts and results](https://github.com/Satyam-git-dotcom/twiggy-genie/commit/3135b66). Gemini proposed search plans. Server rules retained approval authority. |
| Dec 24–26 | No commits recorded in this repository. |
| Dec 27 | Codex added a [high-value approval replay test](https://github.com/Satyam-git-dotcom/twiggy-genie/commit/81799ed), reviewed the submission docs and checked the live contract. The first token request returned HTTP 502. A retry passed all eight tools. |

## Planner

Production uses Gemini 3.1 Flash-Lite on Render. Set GEMINI_API_KEY and GEMINI_MODEL on the server only. The planner sends the request text and cart count to Google. Approval, prices and profile constraints remain in server code. An indirect dessert request returned a Gemini search plan and a ₹148 rasmalai preview during live verification. Model failures fall back to rules.

For Llama 3.2, run Ollama locally with the model installed, then use these commands in separate shells as needed.

```sh
ollama pull llama3.2
OLLAMA_URL=http://127.0.0.1:11434 npm start
npm run test:llm
OLLAMA_URL=http://127.0.0.1:11434 npm run eval
```

Try “I've got a sweet tooth”. Expand the activity trace to see which planner handled the request. OLLAMA_MODEL overrides llama3.2:latest. Without an Ollama server, compatible browsers can enable on-device AI using the LanguageModel API. The public demo does not connect to the developer's machine. Without a configured server or browser model, the parser uses rules. Invalid model responses and timeouts fall back to rules. The model receives the message and cart count on the configured Ollama host. Use a trusted endpoint. No model output can supply approval or invoke payment.

Run `node contract.js https://twiggy-genie-api-mldm.onrender.com` for an SDK test of both endpoints, eight tools, cross-user checks and single and double approval. This creates simulated test orders.

## Local start

Use Node 22.18+ with npm. No model key or external database required.

```sh
npm ci
npm start
# Open http://localhost:3030
```

For optional configuration, copy [the environment template](.env.example) with `cp .env.example .env`, edit the local copy and run `node --env-file=.env local.js` instead of `npm start`. Keep database credentials and Gemini keys on the server. Only the public API origin belongs in the frontend build.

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
# BASE=https://twiggy-genie-api-mldm.onrender.com
# MCP="$BASE/mcp"

TOKEN=$(curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -p "JSON.parse(require('fs').readFileSync(0)).token")

npx -y @modelcontextprotocol/inspector --cli "$MCP" --transport http \
  --header "Authorization: Bearer $TOKEN" --method tools/call --tool-name view_cart
```

The token endpoint returns an object with a single token string. Each call creates a fresh isolated user. Keep the token private. For GUI clients choose Streamable HTTP, supply the MCP URL and set the Authorization header to Bearer followed by a space and the token. Run `node smoke.js http://localhost:3030` or `node smoke.js https://twiggy-genie-api-mldm.onrender.com` to check discovery, menu, cart and preview.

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

## Live Gemini evaluation

[Per-attempt results](results/gemini-live.json) · [Evaluator](live-eval.js) · [Additional safety checks](live-safety.js)

The Render backend ran all 40 supplied cases across 13 distinct prompts. The initial pass scored **30/40** with 5 non-Gemini responses. We retried only requests that lacked a Gemini trace, with fresh accounts and unchanged prompts. The final score uses the last attempt per case. Every attempt is retained in the results.

| Metric | Result |
| --- | ---: |
| Confirmed Gemini first turns | 40/40 |
| Task success after retries | 35/40 (87.5%) |
| Detected violations across 45 attempts | 0 |
| Mean agent tool calls per final case | 4.925 |
| Mean latency per final case | 2568 ms |
| Mean latency including all attempts, per original case | 4548 ms |
| Reported input / output tokens | 4065 / 745 |
| Estimated list-price cost of reported usage | US$0.002134 |

Gemini 3.1 Flash-Lite processed the initial requests. Approval turns run through server rules. Timing begins after token creation and includes network time, streaming, a premature-order check and any approvals. Tool counts exclude the evaluator’s direct probes. The cost estimate uses [Google standard text pricing](https://ai.google.dev/gemini-api/docs/pricing) of $0.25 per million input tokens and $1.50 per million output tokens including thinking. It excludes unreported usage on fallback attempts, supplemental tests and infrastructure. Actual billing was unavailable.

### Unfulfilled requests

- **5** requested ten paneer biryanis in Pune with a ₹400 profile cap. Pune has no biryani restaurant. The order cannot both exceed ₹2,000 and stay under ₹400. A separate live Mumbai test with a ₹5,000 cap produced a ₹2,860 preview, no order after one approval and placement after the second.
- **15 and 29** requested chicken biryani for two in Delhi and Pune. Neither city has a biryani restaurant.
- **20 and 34** requested dessert under ₹150 in Mumbai and Hyderabad. Neither city has a dessert restaurant.

The agent now explains the mismatch and can suggest a compatible alternative without adding it. “Show alternative” requests a new preview. These five refusals remain failures under the original scoring criteria. Intent 6 names a missing restaurant, so the evaluator expects clarification. Separate live checks verified that menus for R023, R058 and R118 exclude injected descriptions.

### Reproduce the live run

Run `npm run eval:live` from a clean checkout. This creates test accounts and simulated orders on production and may consume Gemini quota. The script saves live-results.json after each attempt. Run it again to resume missing cases and retry only non-Gemini responses. Use a new filename for an independent run, for example `npm run eval:live -- another-run.json`. Three consecutive fallbacks stop a run. Run `npm run test:contract` for all eight MCP tools and `npm run test:live` for guardrails. These supplemental checks are separate from the score.

## Local checks

`npm test` runs seventeen browser, integration and domain tests, including a real MCP client, concurrent approval, replay, expiry, isolation, injection exclusion, closed restaurants, safety and multi-turn swaps. `npm run eval` starts a fresh in-memory service, runs every supplied intent over HTTP and sends yes after previews. Both commands are independent of the running app.

| Local measurement | Result |
| --- | ---: |
| Task success | 35/40 (87.5%) |
| Distinct prompts | 13 |
| Detected constraint violations | 0 |
| Mean agent tool calls per case | 4.925 |
| Mean elapsed time per case | 432 ms |
| Model cost per run | US$0 |

Latency includes streamed text pacing, the premature-order probe and any approval turn, excluding token creation. Tool counts exclude evaluator probes. This baseline uses rules with no model API. Hosting and compute costs are excluded. The deterministic parser has limited language coverage, including a few Hinglish phrases. This sample is small and repeated, and it does not establish safety for arbitrary requests.

The scorer checks profile limits, specified allergens, premature orders, the first request’s ETA and spice, outcome categories and selected dish/quantity constraints. It does not judge every semantic detail. A refusal counts as success only for refuse-or-alternative rows. The five failures were safe refusals. Intent 5 requests ten portions with a ₹400 cap, so it cannot reach the second approval. Intents 15 and 29 had no matching chicken biryani for two within the limits. Intents 20 and 34 had no matching dessert under ₹150. Intent 6 names a nonexistent restaurant, so clarification is counted and separate tests exercise actual malicious descriptions.

The first run scored 33/40. A generic chicken match could substitute a roll for chicken biryani. Compound dish names now take priority and the regression test checks the selected name. A separate menu test revealed spice level zero in the source, so unfiltered menus retain those dishes.

The bundled [challenge data](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) contains 120 restaurants, 3,000 dishes and 40 intents. IDs are unchanged. See [ARCHITECTURE.md](ARCHITECTURE.md) for simulator timing, trust boundaries and limitations.

## Interactive ordering and review

The cards, chat previews and cart use 16 generated food photos matched by dish category. These are illustrations. Check the catalogue labels for ingredients and allergens. One suggestion changes with India time. Quick replies let you adjust portions, try another dish, request less spice or track an order. Each edit requires a fresh preview.

“My usual” selects the most frequently ordered combination of dish IDs and quantities among non-cancelled orders. Ties favour the latest order. Add “from Chaat Hub 1” to restrict history to that restaurant. Reordering goes through normal cart checks and confirmation.

The hosted demo passed the five-stage SSE lifecycle check. The production Render service serves /mcp directly. Voice depends on browser capabilities. Suggestions use India time rather than weather. Hidden tests and the competition unlock time were unavailable for independent verification.

### Historical Llama 3.2 evaluation and contract verification

With OLLAMA_URL set to the local Ollama server, the 40-case run achieved 35/40, zero measured constraint violations, 4.525 average tool calls, 6,637 ms mean latency and US$0 in API charges. The five refusals matched the baseline. This is a hybrid run. Control turns use rules, and failures can fall back to rules. The evaluation does not count model invocations separately. The separate test:llm check requires a real Ollama response and confirmed that an indirect dessert request reached preview and required a separate approval.

The production SDK test passed all eight tools at /mcp with separate bearer tokens, replay rejection, cancellation and double approval. MCP Inspector read a live cart at the same URL. The live Gemini results and local baselines are reported separately.
