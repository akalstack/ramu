# Provider cost and tokens

A plan to show cost, tokens and plan limits the same way for every provider Ramu runs: Claude Code, Codex, OpenCode, Antigravity and Cursor (now Grok Build).

## Who it helps

- **Subscription users** see how much of each plan window is left, so they know which login to continue on before a limit stops them mid-task.
- **API-key users** see what each thread, project and day cost in money, so a surprise bill does not need a trip to each provider's console.
- **Both** see one layout for every provider, and every estimate is labeled as an estimate.

## Ground rules

- All prices were checked on **2026-12-13** on the linked official pages. **Unverified** means no official page confirmed it.
- Ramu keeps no model price table. Model prices come from models.dev, with LiteLLM filling gaps (`apps/server/src/providers/modelSignals.ts`). The only prices Ramu keeps itself are subscription prices (`PLAN_PRICES` in `packages/shared/src/usageCost.ts`).
- Subscriptions are shown as **plan usage** (percent of a window). API keys are shown as **money**.

## Today, across providers

| Area | Has today | Missing |
| --- | --- | --- |
| Storage | `turn_costs` holds per-turn input (cache included), output, cache read, cache write and cost (`apps/server/src/db.ts`) | Reasoning tokens kept separately; added into output today |
| Cost rule | Model price × tokens, otherwise the provider's reported cost (`apps/server/src/agent/costReport.ts`) | — |
| Usage page | Plan limits tab; Cost & tokens tab with 1/7/30/90-day periods, host filter, daily chart, plan value against price, by model, own work (`apps/web/src/usage/CostPage.tsx`, `apps/mobile/src/components/CostDashboard.tsx`) | Per project, calendar week and month |
| Per thread | Agent-facing text: "Used 312k tokens, 92% cached, $0.39", and "About 8M tokens ($3.16)" request estimates (`apps/server/src/background/threads.ts`). In the app: `usage.thread` sums the thread's turns, helpers included, and the desktop thread header and phone Thread details show "$0.42 est. · 1.2M tokens" in the device's currency (`threadCost` and `threadCostWords` in `packages/shared/src/usageCost.ts`). The currency is one choice per device, on the Cost page menu and in Settings › Appearance › Currency, automatic from the region by default | Cache share and per-turn detail on hover |
| Labels | "Estimated from tokens" against "Reported by the provider"; footnotes for unpriced models and turns without tokens | One shared badge for estimate against exact |

## Claude Code

### Plans and prices

| Plan | Price | Claude Code | Limits | Source |
| --- | --- | --- | --- | --- |
| Free | $0 | No | Limited, 5-hour and weekly | [claude.com/pricing](https://claude.com/pricing) |
| Pro | $20/mo; $17/mo billed annually | Yes | 1x baseline, 5-hour and weekly | [claude.com/pricing](https://claude.com/pricing) |
| Max (5x) | $100/mo | Yes | 5x Pro; weekly all-model limit plus a Fable weekly limit | [Max plan](https://support.claude.com/en/articles/11049741-what-is-the-max-plan) |
| Ultra (was Max 20x) | $200/mo | Yes | 10x Pro weekly; no 5-hour limit on verified accounts | [Ultra plan](https://support.claude.com/en/articles/17728952-what-is-the-ultra-plan) |
| **Team Standard** | **$25/seat/mo monthly; $20 annual** | Yes | 1.25x Pro per session; 5-hour and weekly | [Team pricing](https://claude.com/pricing/team), [Team plan](https://support.claude.com/en/articles/9266767-what-is-the-team-plan) |
| **Team Premium** | **$125/seat/mo monthly; $100 annual** | Yes | 6.25x Pro per session; 5-hour and weekly | same |
| Enterprise (self-serve) | $20/seat/mo billed annually, plus all usage at API rates | Yes | No plan or seat limits on usage-based plans | [Enterprise plan](https://support.claude.com/en/articles/9797531-what-is-the-enterprise-plan) |
| Enterprise (sales-assisted) | Unverified | Yes | Older organizations keep Standard/Premium seat limits | same |
| API | Per token, see below | Yes | Rate limits by tier | [API pricing](https://platform.claude.com/docs/en/about-claude/pricing) |

- **Team seats:** 2 to 150, and the two seat types can be mixed. Up to $500/month in pooled API credits, which do not raise usage limits.
- **Team usage wording conflict:** the pricing page says Premium gets "5x more usage than standard seats". The help article gives the 1.25x and 6.25x figures used above.
- **Absolute 5-hour and weekly amounts:** not published (unverified).
- **Per-plan Opus and Sonnet weekly caps:** unverified. The help articles name only a Fable weekly limit.

### Seat types

| Seat | Reported as | Ramu plan | Ramu price |
| --- | --- | --- | --- |
| Team Standard | `subscriptionType: team`, account file `seatTier: team_standard` | `team_standard` → "Team Standard" | $25/mo |
| Team Premium | `seatTier: team_premium` | `team_premium` → "Team Premium" | $125/mo |
| Team, seat unknown | `team` with no seat tier | `team` → "Team" | $25/mo, labeled "Standard seat assumed" |
| Enterprise seats | `seatTier: enterprise_standard` / `enterprise_premium` (expected; unverified) | named by seat | No price; usage is billed at API rates |

- The seat type is read from `~/.claude.json` (`oauthAccount.seatTier`), seen on a real Team Standard login. `organizationRateLimitTier` (`default_raven`) does not name the plan.
- `claude auth status` also reports `planTier` (`max_20x`, or `other` for Team). It could replace reading the account file for Max and Ultra.

### API prices (per 1M tokens)

| Model | Input | Cache write 5m / 1h | Cache read | Output |
| --- | --- | --- | --- | --- |
| Fable 5.2 | $8 | $10 / $16 | $0.20 | $40 |
| Opus 5.5 | $4 | $5 / $8 | $0.20 | $20 |
| Sonnet 5.5 | $2 | $2.50 / $4 | $0.10 | $10 |
| Haiku 5.5 (≤100k prompt) | $0.10 | $0.125 / $0.20 | $0.01 | $0.50 |

- Batch processing is 50% off. US-only inference costs 1.1x. Source: [API pricing](https://platform.claude.com/docs/en/about-claude/pricing).

### What Claude Code exposes

| Data | Where | Doc |
| --- | --- | --- |
| Tokens per turn (input, output, cache read, cache creation) | SDK `result.usage`; `modelUsage` per model, subagents included | [Cost tracking](https://code.claude.com/docs/en/agent-sdk/cost-tracking) |
| Cost per turn | `total_cost_usd`, a running client-side estimate | [Headless](https://code.claude.com/docs/en/headless) |
| Plan windows | SDK `rate_limit_event` (status, `resetsAt`, `utilization`) | [SDK reference](https://code.claude.com/docs/en/agent-sdk/typescript#sdkratelimitevent) |
| 5-hour and 7-day percent | Status line JSON `rate_limits`, documented for Pro, Max and Ultra only | [Status line](https://code.claude.com/docs/en/statusline) |
| Plan usage on demand | Undocumented usage endpoint behind `/usage` (unverified) | [Costs](https://code.claude.com/docs/en/costs) |
| API-key limits | `anthropic-ratelimit-*` headers | [Rate limits](https://platform.claude.com/docs/en/api/rate-limits) |

### Ramu today and gaps

| Has today | Missing | How to get it |
| --- | --- | --- |
| Tokens and reported cost per turn (`apps/server/src/agent/claudeStreamPump.ts`) | Reasoning tokens (not reported separately) | None available; keep inside output |
| 5-hour, weekly, Opus/Sonnet and model-scoped windows, live and polled every 5 minutes (`apps/server/src/agent/usageReader.ts`) | — | — |
| Plan names, including Team Standard and Premium; prices for Pro, Max, Ultra and Team | Enterprise price (usage-based) | Treat Enterprise as billed: show money, not plan value |
| — | Seat type override when the account file has none | Open question below |

## Codex

### Plans and prices

| Plan | Price | Codex limits | Source |
| --- | --- | --- | --- |
| Free | $0 | GPT-6 Luna, rolling out; no numbers | [Codex pricing](https://learn.chatgpt.com/docs/pricing) |
| Go | $8/mo | Same as Free | same |
| Plus | $20/mo | Local messages per 5 hours, e.g. GPT-6.2 Sol 17–180 | same |
| Pro | $100, $200 or $500/mo | No 5-hour limit | same, [Pro tiers](https://help.openai.com/en/articles/9793128-about-chatgpt-pro-tiers) |
| Business Standard | $25/user/mo monthly; $20 annual | Same as Plus | [Business pricing](https://openai.com/business/chatgpt-pricing/) |
| Business Premium | Unverified (USD not shown) | More than Standard, no 5-hour limit | same |
| Enterprise / Edu | Contact sales | Flexible pricing: no fixed limits | [Codex pricing](https://learn.chatgpt.com/docs/pricing) |
| API key | Per token | API rate limits | [API pricing](https://developers.openai.com/api/docs/pricing) |

- **Weekly limits** "may also apply"; no numbers are published.
- **Credits:** extra usage is charged in credits, e.g. GPT-6.2 Sol at 50 / 2.5 / 250 credits per 1M input / cached / output tokens. The dollar price of a credit is unverified.
- **Business seat count:** 1–200 seats on one page, "2+ users" on another (unverified).

### API prices (per 1M tokens)

| Model | Input | Cached input | Output |
| --- | --- | --- | --- |
| gpt-6.3-astra | $8.00 | $0.40 | $40.00 |
| gpt-6.2-sol | $2.00 | $0.10 | $10.00 |
| gpt-6.1-terra | $1.00 | $0.05 | $5.00 |
| gpt-6-luna | $0.10 | $0.01 | $0.50 |

- Reasoning tokens are billed as output. Cache writes are now billed separately, e.g. gpt-6.2-sol at $2.50 for 30 minutes. Source: [API pricing](https://developers.openai.com/api/docs/pricing).

### What Codex exposes

| Data | Where | Doc |
| --- | --- | --- |
| Tokens per turn: input, cached input, output, reasoning output, cache write | `exec --json` `turn.completed`; app-server `thread/tokenUsage/updated` | [Non-interactive](https://learn.chatgpt.com/docs/non-interactive-mode), [exec_events.rs](https://github.com/openai/codex/blob/main/codex-rs/exec/src/exec_events.rs) |
| Cost per turn | Not reported | — |
| Plan windows | `account/rateLimits/read` and `account/rateLimits/updated`: primary and secondary `{usedPercent, windowDurationMins, resetsAt}`, `credits` | [App server](https://learn.chatgpt.com/docs/app-server) |
| Credit balance and spend limits | `CreditsSnapshot`, `SpendControlLimitSnapshot` | [protocol.rs](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/protocol.rs) |
| History | `~/.codex/sessions/**/rollout-*.jsonl(.zst)` `token_count` events | [recorder.rs](https://github.com/openai/codex/blob/main/codex-rs/rollout/src/recorder.rs) |

### Ramu today and gaps

| Has today | Missing | How to get it |
| --- | --- | --- |
| Input, output, cached input per call (`apps/server/src/providers/codex.ts`) | Reasoning tokens, cache writes | Read `reasoningOutputTokens` and the cache-write field from `thread/tokenUsage/updated` |
| Estimated cost from model prices | Reported cost | None available; keep estimating |
| 5-hour and weekly windows; monthly for Free and Go | Per-model windows (dropped), credit balance | Keep `rateLimitsByLimitId` as scoped windows; show `credits.balance` |
| Plan from the ID token; prices for Go $8, Plus, Pro and Business (reported as `team` or `business`, priced as a Standard seat at $25 and labeled "Standard seat assumed") | The $100/$500 Pro tiers | Pro tiers need a plan string that tells them apart (unverified) |

## OpenCode

### Plans and prices

| Plan | Price | Limits | Source |
| --- | --- | --- | --- |
| OpenCode | Free, MIT, bring your own provider keys | Your provider's | [opencode.ai](https://opencode.ai/) |
| Go | $10/mo | 5-hour = 20% of the monthly allowance; weekly = 50%, resets Monday 00:00 UTC | [Go](https://opencode.ai/docs/go/) |
| Go Plus | $40/mo | same shape | same |
| Go Teams | $20/member/mo | same shape | same |
| Zen | Pay as you go, plus 4.6% + $0.31 per credit purchase | Credit balance | [Zen](https://opencode.ai/docs/zen/) |
| Black | Unverified; the page redirects to Go | — | — |

- Zen sample prices per 1M tokens: Claude Sonnet 5.5 $2 in / $10 out, GPT 6.2 Sol $2 / $10, Kimi K3 $3 / $15 ([Zen](https://opencode.ai/docs/zen/)).
- 3-, 6- and 12-month Go terms are 5%, 7.5% and 10% cheaper per month.

### What OpenCode exposes

| Data | Where | Doc |
| --- | --- | --- |
| Tokens per step: input, output, reasoning, cache read, cache write | `session.step.ended`; `run --format json` `step-finish` | [usage.ts](https://github.com/anomalyco/opencode/blob/dev/packages/core/src/session/usage.ts) |
| Cost per step (provider's or catalog price) | Same event, `cost` | same |
| Totals by day and project | `opencode stats --json` | [stats.ts](https://github.com/anomalyco/opencode/blob/dev/packages/cli/src/commands/handlers/stats.ts) |
| Go usage limits | Console `UsageLimits` service; public endpoint unverified | [usage-limits.ts](https://github.com/anomalyco/opencode/blob/dev/packages/core/src/usage-limits.ts) |

### Ramu today and gaps

| Has today | Missing | How to get it |
| --- | --- | --- |
| Tokens and reported cost per step (`apps/server/src/providers/opencode.ts`) | Reasoning kept separately | Store `reasoning` in its own column |
| Every login counted as billed (money) | Go subscriptions shown as plan usage | Detect Go, then read its limits once the endpoint is confirmed |
| Limit notices as 100% readings | Real 5-hour, weekly and monthly percent | Same as above |

## Antigravity

### Plans and prices

| Plan | US price | Antigravity quota | Source |
| --- | --- | --- | --- |
| Free | $0 | Weekly refresh, limited | [Antigravity plans](https://antigravity.google/docs/plans) |
| Google AI Plus | $4.99/mo | Weekly refresh, limited | [Gemini subscriptions](https://gemini.google/us/subscriptions/?hl=en) |
| Google AI Pro | $19.99/mo | 5-hour refresh, higher weekly limit | same |
| Google AI Ultra 5x | $99.99/mo | Higher | same |
| Google AI Ultra 20x | $199.99/mo | Highest; 5-hour refresh, maximum weekly | same |
| Business (Google Cloud) | From $30/seat, or $0/seat pay as you go | Pooled credits | [Antigravity pricing](https://antigravity.google/pricing) |
| Workspace Team Standard / Premium / Enterprise | $25/$125/$35 monthly; $20/$100/$30 annual | Unverified | [Gemini subscriptions](https://gemini.google/us/subscriptions/?hl=en) |

- Exact quota amounts are not published (unverified). Pro and Ultra can buy credit overages.
- Gemini API per 1M tokens, e.g. gemini-4-carbon $4 in / $20 out, gemini-3-flash-preview $0.50 / $3 ([API pricing](https://aistudio.google.com/docs/pricing)).

### What Antigravity exposes

| Data | Where | Doc |
| --- | --- | --- |
| Tokens per prompt: input, output, cache read/write | ACP prompt response `usage` | ACP spec |
| Cost | Not reported | — |
| Quota windows | `agy usage --json` (5h, weekly, other) per model group | Not documented publicly |
| Quota in the app | Settings page only, officially | [Antigravity plans](https://antigravity.google/docs/plans) |
| Plan name | ACP `_meta.antigravity.tier.name` | — |

### Ramu today and gaps

| Has today | Missing | How to get it |
| --- | --- | --- |
| Tokens per prompt (`apps/server/src/providers/acp.ts`) | Reasoning tokens | Not in ACP `usage` (unverified) |
| Estimated cost | — | — |
| 5-hour and weekly windows per model group via `agy usage --json` (`apps/server/src/providers/antigravityUsage.ts`) | — | — |
| Prices for Google AI Plus ($4.99), Pro ($19.99), Ultra 5x ($99.99) and Ultra 20x ($199.99); plain "Google AI Ultra" priced as 20x, the tier the old single Ultra became | The exact tier names Antigravity reports for the two Ultra tiers (unverified) | Check `_meta.antigravity.tier.name` on a real Ultra login |

## Cursor (now Grok Build)

- Cursor became Grok Build on 2026-11-30 ([announcement](https://grok.com/news/cursor-is-now-grok-build)). `cursor.com/pricing` redirects to [grok.com/pricing](https://grok.com/pricing).
- The old Pro ($20), Pro+ ($60) and Ultra ($200) plans are closed to new customers; existing subscribers keep them until they switch or cancel ([legacy plans](https://docs.grok.com/build/agents-window/account/pricing/legacy-cursor-plans), checked 2026-12-13).

### Plans and prices

| Plan | Monthly | Annual | Usage | Source |
| --- | --- | --- | --- | --- |
| Free | $0 | $0 | Limited | [Grok pricing](https://docs.grok.com/x-subscription/pricing) |
| Plus | $8 | $80 | Base | same |
| Premium | $30 | $300 | 4x Plus | same |
| Super | $100 | $1,000 | 15x Plus | same |
| Ultra | $200 | $2,000 | 50x Plus | same |
| Team seat | $30 / $100 / $200 (Premium, Super, Ultra) | — | Same as the seat's plan | same |
| Enterprise | Contact sales | — | — | same |

- Paid plans share a **weekly** pool between Grok and Grok Build. Beyond it, usage is paid from prepaid credit up to a monthly cap ([models and pricing](https://docs.grok.com/build/agents-window/models-and-pricing)).
- Teams also pay $0.25 per 1M tokens on eligible third-party requests.

### What it exposes

| Data | Where | Doc |
| --- | --- | --- |
| Tokens per turn: input, output, reasoning, cache read/write | `@cursor/sdk` usage message | SDK types |
| Cost per turn | Not reported to the CLI (unverified) | [Headless](https://docs.grok.com/build/cli/headless-scripting) |
| Team spend and token usage | Admin API `/teams/spend`, `/teams/filtered-usage-events` | [Admin API](https://docs.grok.com/build/agents-window/account/teams/admin-api) |
| Personal limits | No API found (unverified) | — |

### Ramu today and gaps

| Has today | Missing | How to get it |
| --- | --- | --- |
| Tokens per turn (`apps/server/src/providers/cursor.ts`) | Reasoning separately | Store it in its own column |
| Estimated cost | — | — |
| Limit notices only | Weekly pool percent | No personal API; keep notices |
| Detects only `free`; prices for Plus $8, Premium $30, Super $100, Ultra $200, and the legacy Pro $20 and Pro+ $60 that existing subscribers keep ([legacy plans](https://docs.grok.com/build/agents-window/account/pricing/legacy-cursor-plans)) | Paid plan name | Read the plan from the SDK account call if it has one (unverified) |

## How Ramu should present it

### Two kinds of login

| Login kind | Primary figure | Secondary figure |
| --- | --- | --- |
| Subscription (Pro, Max, Team, Plus, Go, AI Pro…) | Percent used of each window (5-hour, weekly, monthly), with reset time | Value at API prices against the plan price ("Saved $X") |
| API key or pay as you go (Claude API, OpenAI key, Zen, Enterprise usage-based) | Money spent | Tokens |

### Levels

| Level | Shows | Where |
| --- | --- | --- |
| Turn | Tokens (input, cached, output, reasoning) and cost | Hover on the turn's footer |
| Thread / chat | Total tokens, cache share, cost or plan share; "About 8M tokens ($3.16)" estimates | Thread header menu, phone thread details |
| Project | Cost and tokens per day, top threads | Project page, Usage filter |
| Account (login) | Plan windows or money, plan value | Usage page, already |
| Day / week / month | Calendar buckets, not only rolling periods | Cost page period picker |

### Estimate against exact

| Figure | Label |
| --- | --- |
| Reported by the provider (OpenCode cost, API-key bills) | Plain value, "Reported" |
| Our price × tokens | "≈ $3.16" and "Estimated" in the tooltip |
| Plan price for a seat type Ramu assumed | "Standard seat assumed" |
| Unknown price | "No published price", never $0 |
| Plan limits from a limit notice only | "Limit reported, usage unavailable", already shown |

## Phased rollout

| Phase | Build | Likely files |
| --- | --- | --- |
| 1. Plan data (this change) | Claude Team Standard and Premium seats, prices and names | `packages/shared/src/usageCost.ts`, `packages/shared/src/providers/providers.ts`, `apps/server/src/providers/adapters/claude-code.ts`, `apps/server/src/providers/usage.ts` |
| 2. Price refresh | Done 2026-12-13: Codex Go and Business; Antigravity Ultra 5x/20x and Plus; Cursor → Grok Build plans. Left: Enterprise counted as billed | `apps/server/src/agent/costReport.ts` |
| 3. Token detail | Reasoning tokens and Codex cache writes in `turn_costs` (migration) | `apps/server/src/db.ts`, `apps/server/src/providers/codex.ts`, `opencode.ts`, `cursor.ts`, `acp.ts` |
| 4. Thread and project views | Per-thread cost and tokens done 2026-12-13 (desktop header, phone Thread details). Left: project filter and calendar weeks on the Cost page | `apps/web/src/usage/CostPage.tsx`, `apps/mobile/src/components/CostDashboard.tsx`, `apps/server/src/agent/costReport.ts` |
| 5. More plan windows | Codex per-model windows and credits; OpenCode Go limits | `apps/server/src/providers/codex.ts`, `apps/server/src/providers/opencode.ts`, `apps/server/src/providers/usage.ts` |

### Acceptance checks

- A Team Premium login shows "Claude Team Premium · $125/mo" on the Cost page, and its plan windows on Plan limits.
- An API-key login never shows a plan percent; a subscription login always shows its windows first.
- Every estimated figure carries "Estimated"; no unknown price shows as $0.

## Open questions

- **Seat type override:** when a Team account file has no `seatTier`, should the person be able to pick Standard or Premium on the account? It needs a per-account setting; wait until the account-settings change lands.
- **Annual billing:** prices use monthly billing. Should the account let the person say they pay annually ($20 Team Standard, $100 Premium, $17 Pro)?
- **Enterprise:** treat as billed (money) or as a plan? Usage-based Enterprise has no plan limits.
- **Codex Pro tiers:** does the plan string tell Pro $100, $200 and $500 apart? Unverified.
- **Cursor plan detection:** does the SDK or `grok` CLI report the plan? Unverified.
- **OpenCode Go limits:** is there a public endpoint? Unverified.
- **Antigravity quota:** `agy usage --json` is undocumented and could change without notice.
