# Kandy Pulse | Public launch plan

**Goal** — Any visitor arriving by direct URL, a QR scan, a shared message, search or LinkedIn can open a working stock research dashboard on a phone, explain a score change and recognize missing evidence in under two minutes. They can do this without installing software, registering, sharing their holdings or connecting a brokerage account.

**Release decision** — Start with a free, read-only, English-language interactive demo using fictional companies, positions, prices, news and run history. Keep the private Mac installation separate. Offer real market data and customer accounts only after their own reviews. This plan governs public releases. [PLAN.md](PLAN.md) covers the private project roadmap.

**Status** — The repository now has a separate web demo with a mobile layout, fictional examples, an interactive chart, an English and Chinese safety notice, installation guidance and a web app manifest. The demo has no live pricing or brokerage connection. Public hosting, verified contact delivery, device checks and launch approval are pending. The private account dashboard still runs locally.

## Launch decisions

### One address for everyone

Publish the demo at the root of a dedicated HTTPS domain. The owner can share it directly, on a résumé, in a message, through a QR code or on a social network. Anyone with the URL can try the full example. LinkedIn is one discovery channel. Visitors can continue without an account or installation.

Use an installable web app for the first mobile release. Scanning opens the website, and the visitor chooses whether to add it to their home screen. This release requires an internet connection. Keep App Store and Google Play distribution as a later decision based on pilot feedback and demand for native features.

| Entry | User journey | Acceptance test |
| --- | --- | --- |
| Laptop or desktop | Select **Get app**, verify the address below the QR code and scan with the phone camera. | Decode the production QR on two phones. It must equal the approved HTTPS root exactly, even when the desktop page contains a search query, path or fragment. |
| iPhone | Open the page in Safari, tap Share and Add to Home Screen, select Open as Web App when available, then confirm. | Reopen using the app icon. Check the correct brand, standalone layout, sample label and access to the notice. |
| Android | Use the browser install prompt when available or Chrome’s Install app / Add to Home screen menu. | Test accepting, declining and launching again. All features must remain usable in a normal browser. |
| In-app browser or unsupported device | Continue on the web or open in Safari or Chrome. | No forced redirects, download attempts, login walls or requests for device permissions. |

Review the [Apple installation flow](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios), [Chrome for Android instructions](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en) and [MDN installability criteria](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable) before each release. The browser controls native prompts. Require an HTTPS origin, a valid manifest, standalone launch, correct 192px and 512px icons and working routes. Defer offline storage until there is a reviewed policy for cache updates and private sessions.

### What visitors see before interacting

Show a short safety notice on first entry through every public route. Keep the full notice reachable from the footer after dismissal. Offer English and Chinese, an effective date, an accessible close control and keyboard dismissal. The visitor may dismiss it without agreeing to data collection. Installation, notice dismissal, account authentication and provider consent are four independent actions.

**First-view text** — Fictional data only. No broker connection or trading. Never share passwords or verification codes. **Privacy & security**

**Full notice** — Use the bilingual text in [the demo interface](frontend/src/PublicDesk.jsx) for the preview. Describe the educational purpose, fictional examples, score limitations, browser preferences, log exposure, storage clearing and credential safety. Show the full destination beside the QR. Keep the sort preference separate from any private installation by using a dedicated origin. Before public launch, name the operator, support and incident contact, hosting provider, actual log fields and retention period. Verify which parties receive URLs. Keep the notice versioned and update both languages when these facts change. Review the final wording for the launch audience and jurisdictions.

### Contact, hosting and request logs

**Operator and support** — Katie maintains Kandy Pulse. The public contact and security address is **katiejobgo666@gmail.com**. Verify the mailbox before inviting visitors. The address appears in the contact panel and in both notice languages. It is visible to anyone viewing the demo. Confirm this is acceptable before posting a public URL.

**Proposed hosting** — Netlify Free on credit-based pricing. The [pricing page](https://www.netlify.com/pricing/) lists 300 credits per month for hosting activity. [Forms usage](https://docs.netlify.com/manage/forms/usage-and-billing/) is free and unlimited on credit-based plans. Check the actual account plan and remaining site credits before launch.

**What is retained** — Treat the following as different records. Review the [Observability time filter](https://docs.netlify.com/manage/monitoring/observability/overview/), [CDN request fields](https://docs.netlify.com/manage/monitoring/log-drains/) and [form submission controls](https://docs.netlify.com/manage/forms/submissions/) for the deployed account.

| Record | Who handles it | Required action |
| --- | --- | --- |
| HTTP requests | Hosting provider | The free credit plan exposes a 24-hour investigation window. Verify actual provider retention and any exports separately. Document the host’s deletion criteria and contact channel. |
| Feedback | Netlify Forms and Katie’s Gmail | Submitting the form sends a reply address and message to Netlify. Verified messages can generate email notifications. Review and delete copies in both places, including spam, exports and trash. |
| Browser preferences | Visitor’s browser | The table saves a sorting option. The React form keeps a draft in memory and clears it after server acceptance. Clearing site data removes stored preferences. |

**Proposed feedback policy for owner approval** — Check incoming messages weekly. Delete resolved inquiries from Forms and Gmail within 30 days of closure unless an incident requires documented preservation. Verify deletion on both services and record any backup or provider limitations. Finalize the schedule, confirm who can access the mailbox, and update both notices to reflect actual practices before launch. A dashboard time filter alone supplies no deletion guarantee.

#### Enable direct messages on the approved site

1. Create a dedicated Netlify project. Choose `frontend` as the base directory, `npm run build:demo` as the build command and `dist-demo` as the publish directory. Keep brokerage, market and email credentials out of the project.
2. In the project, select **Forms → Enable form detection**. Deploy once and check that the hidden [static form definition](frontend/demo-public/contact.html) registers as **kandy-contact**. Its field names must match [the React form](frontend/src/ContactBox.jsx). [Netlify setup guide](https://docs.netlify.com/manage/forms/setup/)
3. Under **Forms → Submission notifications**, add an email notification for **kandy-contact** addressed to **katiejobgo666@gmail.com**. Confirm the recipient in Gmail if requested. Configure the email subject as “Kandy Pulse feedback”. [Notification instructions](https://docs.netlify.com/manage/forms/notifications/)
4. [Demo build settings](frontend/.env.demo) supply the approved HTTPS origin and Netlify provider when building locally for drag-and-drop. Confirm the origin still matches your site name before building. For a site rename, update it and rebuild. Only the approved site and its matching Netlify version links accept same-origin POSTs. Local previews display a link to the online form and an email draft option. QR installation stays restricted to the approved origin.
5. Submit a harmless test from a second email address. Check Verified submissions, Gmail inbox, spam and the reply address. Confirm failure handling on a network outage. A successful HTTP response records submission acceptance only. Delete the test in both locations. Do not announce availability until this check succeeds.

The approved demo may submit to its own form endpoint. All other demo navigation must work without an API. Keep form text out of URLs and analytics. The hidden spam field is a first check. Monitor unwanted submissions and turn off processing if abused. No Gmail password or application password belongs in browser code.

### Robinhood account decision

A Robinhood sign-in alone cannot establish ownership inside this application. [The current login](src/robinhood_auth.py) uses a loopback callback, an internal scope and a shared environment file. [The dashboard](src/dashboard.py) reads one configured account. [The local web app](src/web.py) has no visitor identity or per-customer authorization. Sharing this server could expose the operator’s holdings and run records to a visitor. Keep it on loopback and exclude all brokerage secrets from the demo host.

Before any personal data pilot, verify the exact commercial use case and permitted read scopes with Robinhood. The existing trading MCP connection can have capabilities beyond the product’s needs. Check the active [Robinhood external agent instructions](https://robinhood.com/us/en/support/articles/onboarding-an-external-agent/) and [third-party connection policy](https://robinhood.com/us/en/support/articles/third-party-connections/). If an approved read-only integration is unavailable, continue with fictional examples.

A future customer first signs into Kandy Pulse. Explain what data is needed, for what purpose, for how long and how access can be withdrawn. Redirect to the provider’s official authorization page. Verify state, PKCE, callback, identity and account selection on the server. Bind a narrowly scoped grant to one authenticated user. Test denial, expiry, sign-out, disconnection and deletion. Require server-side ownership checks on every read and scheduled task. Never use the current shared .env or local JSON history as the customer store. Never send credentials in a QR code.

### How to answer a customer who asks about account linking

> You can try every example without signing in. Kandy Pulse currently uses fictional data and cannot access your real portfolio. If we introduce account connections, you will see what information is requested and how to disconnect before you authorize anything.

### Visual direction

Use warm ivory (#FAF7EF), vivid orange (#F46513) and dark ink (#211E18). Use deep burnt orange for small text on light backgrounds. Keep original branding, generous spacing, compact navigation, bold portfolio figures, medium-weight headings and quieter labels. Use tabular figures for stable numeric alignment. Keep positive and negative changes readable through explicit signs and words.

Use motion to reveal a chart, inspect a date and open panels. Respect reduced motion and avoid flashing or fabricated live indicators. Check that users can move through the chart by keyboard and touch. The desktop installation panel should be reachable by either QR or link. On a phone prioritize instructions for the device in hand. Require no horizontal page overflow, even on a long symbol name.

### Motion and interaction acceptance

- Test 7D, 30D and 90D charts against the example dates. Verify the ending balance matches Portfolio. Check each date with the arrow keys. Changing periods must reset the selected point.
- Confirm every card, home-screen icon, link preview and QR destination uses the original Kandy Pulse identity. Keep the editorial contrast between thin labels and heavy values. Use orange as a brand cue independent of the direction of change.
- Check installation and the reading flow with reduced motion enabled. The chart, prompts and privacy text must remain available when animation is disabled.

### Build and publish safely

From the repository root, run the following with a supported Node version.

```sh
npm --prefix frontend ci
npm --prefix frontend run dev:demo
```

For a public release, set the approved origin in the hosting build environment. Replace the example with the domain you control. Use the exact origin without a trailing slash, path, credentials or tracking parameters. All Vite client variables are public.

```sh
VITE_DEMO_ORIGIN=https://demo.example.com npm --prefix frontend run build:demo
npm --prefix frontend run preview:demo
```

Publish only `frontend/dist-demo/` at the root of a separate static site. The QR is enabled when HTTPS and the configured public origin match. Local preview shows instructions. Keep `frontend/dist/`, the repository, local development servers and FastAPI private. The demo build has no API proxy. Verify that the host honors [route rules](frontend/demo-public/_redirects) and [response headers](frontend/demo-public/_headers) or implement their equivalents. Check that unknown API and private-file paths return 403/404. Use a controlled HTTPS staging host with its own matching origin for phone testing.

**Release sign-off** — Record the final origin, scanned destination, safety notice version, phone models, browser versions, keyboard test, network inspection and rollback revision. Record the date, owner and result for each gate. No public URL or real account integration has been approved yet.

## 1. What the visitor should experience

The first audience includes curious investors, students, recruiters and engineers arriving from any channel. Give each person a useful result before asking them to read documentation.

| Time | Visitor action | What the page must explain |
| --- | --- | --- |
| 0–15 seconds | Open the website or scan the desktop QR. | A visible **Interactive demo · Fictional data** label, a short purpose statement and one action, **Explore scores**. Start with a populated example even on weekends. |
| 15–40 seconds | Open the highlighted symbol. | Show the base score, component points, date and the reason it changed. Explain abbreviations on demand. |
| 40–70 seconds | Follow the earlier run link and return. | Show both dates, the previous score and which inputs changed. Preserve the selected symbol and filters on return. |
| 70–100 seconds | Select **Unscored** or filter by base points. | Explain missing data and show the count of complete, incomplete and skipped results. Provide a clear reset. |
| 100–120 seconds | Explore the sample portfolio on a phone. | Show shares and coverage at a glance. Tap to inspect the quote, currency, time and estimated position value. End with **How scoring works**, **View code** and **Report a problem**. |

**Example to build and test.** Use a fictional symbol such as `NOVA-X`. In the earlier run it earned 23 + 12 + 10 = 45/60. In the next run it earned 23 + 15 + 10 = 48/60. The card should explain “Technical points increased by 3. Fundamentals and market points stayed the same.” Show the technical input that crossed a threshold. Make the two underlying examples reproducible with the existing scoring functions. The dates describe a simulation.

Add four contrasting cases to the same walkthrough. Include a fully scored symbol with news, one with unavailable news, a symbol missing market data, and a skipped symbol missing EPS. Include one held symbol outside the watchlist. A visitor should be able to explain why each appears where it does.

### Copy and interaction rules

- Lead with **What changed in this sample watchlist?** Use **Sample portfolio**, **Sample analysis** and **Run history**. Replace local API and Robinhood sign-in messages with a retry action and a support link.
- Show **Base score /60** first and **News sentiment /20** separately. Label every denominator. Keep mixed-denominator totals inside the detailed breakdown. Explain that points reflect fixed rules and that 48/60 does not represent an 80% chance of a price increase.
- Replace public Buy, Hold and Sell labels with descriptive score bands, for example **48–60 points**. Remove action language from the public data, tooltips, help text and previews. Show how the score was computed and what evidence is missing.
- Keep the sample badge and observation date visible on direct links. Replace “Today” and live freshness indicators with the selected sample session. Keep quote time, analysis time and webpage update time distinct.
- Make all examples usable with a keyboard and screen reader. Pair color with text and signed numbers. Check focus after filtering, long company names, fractional shares, missing quotes, loading, empty lists, invalid links, retry and reset. Target WCAG 2.2 AA. Test 320, 390, 760 and 1280 CSS pixels, 200% zoom and a real iPhone or Android phone inside LinkedIn. [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## 2. What the current code means for launch

| Area reviewed | Current behavior | Release decision |
| --- | --- | --- |
| [Web server](src/web.py) and [dashboard](src/dashboard.py) | FastAPI accepts local hosts, sets API responses to no-store and caches dashboard data for 30 seconds by configured account. The dashboard reads Robinhood and portfolio history. | Keep this server local. A public visitor gets a separate static build with no brokerage connection. |
| [Storage](src/storage.py) and [run details](src/dashboard.py) | Runs and snapshots live in local JSON. History searches the run list. A run ID can return scores, saved errors and skipped symbols. | Publish only reviewed fictional examples. Treat IDs, timestamps, errors and text as potential disclosures. Require ownership checks before private accounts. |
| [Scoring](src/analysis/investment_score.py) and [dashboard validation](src/dashboard.py) | The CLI can save totals out of 50, 60, 70 or 80. The dashboard validates a 60-point base and compares earlier complete scores. Optional news is separate. | Reuse the same validated scoring logic in the sample generator. Show a score version. Test completeness, ordering, and historical comparisons independently of sentiment. |
| [Market inputs](src/data/market_data.py) and [news selection](src/data/news_data.py) | Market data uses yfinance. Optional Finnhub headlines are filtered for the target company and scored with FinBERT. The research view can display saved headlines. | Use original fictional text and synthetic inputs throughout the public demo. Require documented provider approval before publishing real inputs or derived results. |
| [Analysis](src/main.py) and [scheduler](src/scheduler.py) | A successful run can still skip much of a watchlist. A scheduled run depends on the Mac and its local environment. | Display data coverage alongside run status. The demo must work with the Mac off, the broker signed out and provider APIs unavailable. |
| [React routes](frontend/src/app.jsx) and [requests](frontend/src/api.js) | Portfolio, analysis, operations and run details already support navigation. Requests currently expect local API paths. | Reuse the React views. Add an explicit demo data source, shareable links, sample-specific language and safe error states. |

## 3. Build the smallest public version

### Week 1 — Audit the static demo and validate the data boundary

**Owner:** Python and frontend engineering. **First branch:** `feat/public-demo-data` from the latest merged main.

1. Review [the fictional dataset](frontend/src/demo.js) and the [demo request adapter](frontend/src/api.js) against the actual public bundle. The current samples illustrate arithmetic with hand-authored points. Add validated offline fixtures generated from the Python rules before claiming parity with the private scoring engine.
2. Compare all component values, denominators, skip reasons, historic deltas and available inputs. Add a schema allowlist for any future generated fixture import. Reject provider error text and real headlines.
3. Check that the public build and the private build are separate in CI. Abort publication if the approved release directory, demo label, manifest, required icons, HTTPS origin or privacy contact is missing.
4. Inspect outgoing connections on every page and verify that an unknown sample run fails locally. Prevent any fallback to private APIs. Test current and historical pages from a direct URL.
5. Review the public-facing dependency licenses, QR destination and installed application name with someone unfamiliar with the project.

**Acceptance:** Build in a clean checkout with no account setup and no market network calls. Run with outbound access to providers blocked. Compare output from two builds of identical inputs. Use dummy markers in fake private files and fail CI if any appear in bundles, maps, HTML, JSON, logs or preview metadata. Browser traffic must stay on the approved static host. Only an explicit contact submission may post a message.

### Week 2 — Test onboarding, mobile installation and score explanations

**Owner:** Product and frontend engineering.

- Add the landing page, score guide, sample badges and a reset button. Deep-link to one example stock using a public fixture ID. Show an “as of” date, the inputs used, the scoring thresholds and the largest point changes. Explain ties and the first observation.
- Put a coverage summary above ranked symbols. For example, “8 requested · 5 complete · 1 incomplete · 2 skipped.” Let the visitor inspect reasons. Distinguish unavailable account information, no holdings and a search with zero matches.
- On phones, keep the score change and explanation accessible without horizontal scrolling. Test the existing 760px holdings layout at the breakpoint and on both sides. Ensure tap targets, focus states and chart alternatives work. Label cash flows so portfolio balance changes cannot be mistaken for investment returns.
- Add **Methodology**, **Data and limitations**, **Privacy**, **Contact** and **Last updated**. Provide a feedback link with a release ID. Ask visitors to omit personal financial information. Use synthetic examples in every screenshot and social preview.

**Acceptance:** Five first-time testers try the link without coaching. At least four can explain the +3 change and locate a skip reason in two minutes. All five must identify the data as fictional and understand that the page cannot place orders. Record anonymous task outcomes, recurring misunderstandings and fixes.

### Week 3 — Validate security, scoring and failure handling

**Owner:** Engineering, with an independent reviewer before launch.

| Risk | Control to implement | Proof required before sharing |
| --- | --- | --- |
| Account or secret disclosure | Deploy only approved static assets. Block private API, data, log, environment and source-map paths at the host. Serve navigation fallbacks only for known frontend routes. | Probe the deployed preview for `/.env`, `/.git/config`, `/data/runs.json`, `/data/logs/`, `/api/dashboard`, `/api/runs/1` and unexpected assets. Require 403/404 and check the body. Scan the built artifact and repository history before sharing code. |
| Unsafe content | Render text as text, restrict external links to approved HTTPS destinations, bundle fonts and scripts locally, and configure a restrictive Content Security Policy. | Injection strings in company names, headlines and error fixtures render harmlessly. Verify HTTPS, no mixed content, framing restrictions, MIME sniffing protection and referrer policy in production. |
| Abuse and cost | Use static hosting with bandwidth alerts and rate limits. Keep user-submitted ticker lookups, provider calls, model loading, scheduled jobs and order routes out of the public deployment. | Repeated page requests generate zero broker or model calls. Agree on a monthly spending cap before launch and verify the alert destination. |
| Tracking and customer trust | Launch without third-party analytics, ad pixels or session replay. Store only the sort preference in the browser. Disclose any optional contact submission separately. Document host request logs, access, deletion schedule and a contact address. | Inspect cookies, local storage, outgoing requests and host log settings in a fresh browser. Exclude account values, search terms and holdings from telemetry and URLs. |
| Supply chain and release mistakes | Pin dependencies and build versions, scan secrets and dependencies, require a reviewed PR and limit deployment rights. Use separate preview and production targets. | CI tests the exact release revision. Resolve exploitable high or critical findings before release. Verify the rollback procedure on a preview. |

Use the [OWASP Application Security Verification Standard](https://owasp.org/www-project-application-security-verification-standard/) to organize the checks. Track evidence against each control, including owner, revision, result and date.

### Week 4 — Pilot, publish and monitor

**Owner:** Project maintainer. Move to the next step only after the checks below pass.

1. Deploy a private preview, then test the exact production build with a small invited group. Collect feedback on confusing scores, mobile usability, missing states and data expectations.
2. Publish a stable HTTPS URL. Check it from a signed-out device, a second network and LinkedIn’s in-app browser. Verify the preview title, description and image. Refresh a nested history link. Confirm a visitor can restart the example without help.
3. Prepare a 30–45 second captioned walkthrough and an English README quick start. Link the live demo first, then the source and methodology. Publish a release tag, known limitations and a feedback address. Use sample data in all media.
4. Review errors and feedback after 24 hours and seven days. Log the top three issues by frequency and severity. Do a second five-person test after fixing the biggest obstacle.

**Suggested LinkedIn copy, once the release passes**

> I built Kandy Pulse to answer a question I kept running into while reviewing stocks. What changed since the last analysis, and which inputs explain the difference?
>
> Try the interactive demo on your phone. Open a sample stock, compare its two scores, then check why another stock was skipped. The examples use fictional data and require no sign-in.
>
> I’d love to hear which part of the explanation you found hardest to follow.

Add the verified demo and repository links before posting.

## 4. How to establish accuracy and reliability

Treat calculation correctness, data coverage, and predictive performance as three separate questions.

### A. Does the program calculate what it claims?

Maintain a small set of hand-calculated reference cases. Run each through the offline generator, API-shaped JSON and rendered page. A reviewer should be able to repeat the arithmetic without depending on the same scoring function.

| Test case | Required behavior |
| --- | --- |
| 23 fundamental + 15 technical + 10 market | Base 48/60. With 10 news points the saved total is 58/80. Both presentations have the same rank and base explanation. |
| Market missing, news available | Total can be 48/70 for 23 + 15 + 10 news. No comparable base, band or change. Explain the missing market input. |
| News requested but unavailable | A valid 48/60 base stays comparable. Show news as unavailable, distinguish it from news disabled and retain the partial-total flag. |
| Saved 50/60 with missing market or components adding to 48 | Show **Insufficient data** and identify the problem. Exclude from ranking, range matches and comparisons. |
| Earlier 45, current 48, intervening failed run | Show +3 against the earlier validated run and both dates. Component changes must sum to +3. No earlier record means no delta. |
| Earlier and current base both 48 | Show zero change and any offsetting component changes. A change in news alone leaves the base unchanged. |
| Empty history, bad prices, stale benchmarks or short history | Show the affected symbol, component or safe skip reason. Reject impossible values and distinguish missing inputs from zero. |
| 0–60 filter, 3 complete, 1 incomplete and 1 skipped | Show 3 of 3 complete matches and both hidden counts. Reset restores all five symbols. |
| EUR account, 1.125 shares at USD 3.8125 | Display USD 4.29 as the estimated position value and label the account value in EUR. Show quote time. |
| Two runs use different rule versions | Show “Scoring method changed” and suppress the point delta until a compatible baseline exists. |

Require exact component sums, consistent denominators and correct labels across every reference case. Version the rules and record the input observation time, provider or synthetic source, market session, run ID and missing fields. Keep source timestamps distinct from the time a user loads the page.

### B. Can users tell when data is unreliable?

- Reconcile requested unique symbols with complete, incomplete and skipped symbols. Treat a failed run as a separate state. A successful job can still have poor coverage. Show counts even if only one stock received a result.
- For a future real-data product, define eligibility before counting coverage. Separate common stock, ETFs and unsupported instruments. Track missing fundamentals, insufficient bars, timeouts, throttling and stale data separately. Keep a declared universe and explain every exclusion.
- Check session dates against the exchange calendar, including pre-open, early closes, holidays and daylight-saving changes. Display the latest completed session or explicitly flag a forming bar. Define price adjustment, quote currency and timestamp rules.
- Test missing news, duplicates, company aliases, multi-company headlines and wrong-company matches. Before offering real sentiment, have two reviewers label a sample by target company, reconcile disagreements and publish confusion counts, coverage and sample size. Separate article relevance from sentiment direction.
- Keep the last valid published snapshot available during a provider outage with a visible age and stale warning. For real data, suppress freshness-dependent rankings after the agreed expiry. Record which inputs failed and when the next refresh is due.

### C. Do higher scores predict future performance?

The demo demonstrates scoring mechanics. Make no return, win-rate or market-beating claims. Before any predictive claim, define an evaluation protocol and obtain suitable historical data rights. Freeze scoring rules in advance. Use fundamentals available on each historical date, include delisted companies, account for splits, and separate development periods from untouched evaluation periods.

Compare predeclared score groups with a benchmark over the same 5- and 20-session windows. State the earliest observable entry time, sample size, missing observations, transaction costs, drawdowns and uncertainty. Check whether results hold across sectors and different periods. Publish weak or negative outcomes alongside positive ones. Use an independent review before making claims in the product or LinkedIn post.

## 5. Public release checklist

- [ ] **Open access** — A visitor can start from a direct link without LinkedIn, a brokerage login, software installation or prior browser storage.
- [ ] **Mobile** — A desktop QR resolves only to the approved HTTPS domain. Test Safari on iPhone and Chrome on Android, including home-screen relaunch and the browser-only fallback.
- [ ] **Notice** — Review the final bilingual notice against actual host logs, retention, contact details and deployment settings. Confirm visitors can reopen it after dismissal.
- [ ] **Design** — Validate contrast, focus, responsive typography, reduced motion, chart controls, small-screen navigation and sample labeling on every route.

Treat the following as proposed targets. Record measured results before marking a box complete.

- [ ] **Privacy** — Zero real account records, tokens, provider responses or private logs in the public build, previews, screenshots and sample downloads. Confirm the static host has no access to production brokerage credentials.
- [ ] **Data rights** — Every public example has documented provenance. The [yfinance project notice](https://github.com/ranaroussi/yfinance#readme) describes Yahoo Finance data as intended for personal use. [Finnhub’s redistribution terms](https://finnhub.io/terms-of-service) cover data and derived results. Require appropriate written rights for the intended public use before enabling real news, quotes or derived scores. Review model, font, logo and library licenses separately.
- [ ] **Product scope** — Confirm the demo is educational, public output contains no personalized instructions or trading controls, and all descriptions match the deployed functionality. Obtain jurisdiction-specific review before introducing personal recommendations, paid services, account connections or trading.
- [ ] **Correctness** — All reference cases pass on both current and historical screens. The sample manifest accounts for every symbol. Record the score version and release revision.
- [ ] **Usability** — Meet the five-person test above. Pass keyboard, screen reader, small screen and color-contrast checks. Confirm no horizontal page scrolling at 320px.
- [ ] **Performance** — In five cold mobile test runs on the same documented network profile, at least four show the first usable score within three seconds. Capture the device, network profile, browser and measured times.
- [ ] **Operations** — Pass Python and React tests, production build, artifact inspection and deployed smoke tests. Assign an incident contact. Verify that the previous known-good version can be restored in 15 minutes.

**Release record** — Keep a short entry per deployment with the commit, sample version, score version, URL, owner, date, test evidence, open issues and rollback target. A failed privacy, rights, correctness or availability check blocks publication.

**If something goes wrong** — Pull the public link or switch to a safe maintenance page immediately for private-data exposure, invalid scoring or a compromised build. Purge affected assets, revoke any exposed credentials, check access logs, preserve restricted incident evidence and assess notification obligations. Restore a verified build, repeat the failing checks and document the cause. A rollback cannot retract previously downloaded assets.

## 6. After the demo proves useful

| Stage | First deliverable | Gate before expanding |
| --- | --- | --- |
| Public demo | Synthetic fixtures, stock cards, score changes and mobile portfolio | Complete the launch checklist and review pilot feedback. |
| Public research with approved data | A fixed small universe refreshed by a server-side job, with timestamps and coverage | Written display, caching and derived-data permissions. Test outages, provider budgets, freshness and reproducibility. Publish a methodology and correction policy. |
| Private customer beta | Authenticated personal watchlists with export and deletion | Isolate all user-owned data, logs, run IDs and caches. Test access control and recovery with two independent accounts. |
| Optional read-only brokerage sync | One approved integration with explicit consent and revocation | Review the provider agreement, security design, privacy obligations and support process. Exercise disconnection and credential revocation before onboarding clients. |

For the customer beta, use managed authentication and a database with explicit user and account ownership. Derive identity from the server session. Authorize every portfolio, run, snapshot and export request. Scope caches and scheduled work to the same owner. Test that user B cannot read user A’s run by changing an ID, following a copied link, searching history or receiving a cached response. Use the [OWASP object-level authorization guidance](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/) for these tests.

Keep provider credentials in a server-side secret store. Use limited read permissions, encrypted connections, expiry and rotation. Specify the retention period and deletion process for records, backups and logs before collecting customer data. Verify sign-out, account removal and restoration from backup. Never ask a visitor to paste brokerage credentials into the public demo.

Live orders, automated trading and paid personalized recommendations each require a separate product decision and review. The first public milestone ends when a stranger can explain a score change, spot missing information and leave feedback using the public URL or QR code.
