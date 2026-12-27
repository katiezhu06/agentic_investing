const byId = (id) => document.getElementById(id);
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", { style: "percent", minimumFractionDigits: 1 });

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function loadJson(url) {
  const response = await fetch(url);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "The dashboard request failed.");
  return payload;
}

function scoreParts(stock) {
  return [
    ["Fundamental", stock.fundamental.fundamental_score, 30],
    ["Technical", stock.technical.technical_score, 20],
    ["Market", stock.market.market_score, 10],
    ["News", stock.news.news_score, 20],
  ];
}

function showStock(stock, rows) {
  for (const [symbol, row, button] of rows) {
    const active = symbol === stock.symbol;
    row.classList.toggle("selected", active);
    button.setAttribute("aria-pressed", active);
  }
  byId("detail-company").textContent = `${stock.symbol} · ${stock.name}`;
  byId("detail-score").textContent = `${stock.total_score}/${stock.max_score}`;
  byId("score-bars").replaceChildren(...scoreParts(stock).map(([name, value, max]) => {
    const item = element("div");
    const label = element("div", undefined, "bar-line");
    label.append(element("span", name), element("strong", `${value}/${max}`));
    item.append(label, filledBar(value / max));
    return item;
  }));
  byId("headline-count").textContent = `(${stock.news.headlines.length})`;
  byId("headlines").replaceChildren(...stock.news.headlines.map((title) => element("li", title)));
}

function showWatchlist(stocks) {
  const rows = stocks.map((stock) => {
    const row = element("tr");
    const company = element("td");
    const button = element("button", stock.symbol, "company-select");
    button.type = "button";
    button.setAttribute("aria-controls", "score-bars headlines");
    button.append(element("span", stock.name, "company-name"));
    button.addEventListener("click", () => showStock(stock, rows));
    company.append(button);
    row.append(company, ...scoreParts(stock).map(([, value]) => element("td", value)));
    const total = element("td");
    total.append(element("span", stock.total_score, "row-score"));
    row.append(total);
    return [stock.symbol, row, button];
  });
  byId("watchlist-rows").replaceChildren(...rows.map(([, row]) => row));
  showStock(stocks[0], rows);
}

function filledBar(value, style) {
  const track = element("div", undefined, style ? "track exposure-track" : "track");
  track.setAttribute("aria-hidden", "true");
  const fill = element("span", undefined, style);
  fill.style.width = `${Number(value) * 100}%`;
  track.append(fill);
  return track;
}

function showSimulation(result) {
  const { before, after, sector, ticker } = result;
  const items = [[ticker, "stock_weight"], [sector, "sector_weight"], ["Cash", "cash_weight"]];
  byId("exposure-rows").replaceChildren(...items.map(([name, key]) => {
    const row = element("div", undefined, "exposure-row");
    const label = element("div", undefined, "exposure-label");
    const values = element("strong");
    const previous = percent.format(before[key]);
    const current = percent.format(after[key]);
    values.setAttribute("aria-label", `Before ${previous}, after ${current}`);
    values.append(element("span", previous, "previous"), document.createTextNode(` → ${current}`));
    label.append(element("span", name), values);
    row.append(label, filledBar(before[key], "before"), filledBar(after[key], "after"));
    return row;
  }));
  byId("exposure-note").textContent = `Portfolio value stays at ${money.format(after.total_value)}.`;
}

const form = byId("simulation-form");
const submit = form.querySelector("button");
submit.disabled = true;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = new URLSearchParams(new FormData(form));
  const errorLabel = byId("simulation-error");
  errorLabel.hidden = true;
  submit.disabled = true;
  try {
    showSimulation(await loadJson(`/api/simulate?${query}`));
  } catch (error) {
    byId("exposure-rows").replaceChildren();
    byId("exposure-note").textContent = "";
    errorLabel.textContent = error.message;
    errorLabel.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

function updateNavigation() {
  const active = location.hash === "#portfolio" ? "#portfolio" : "#overview";
  for (const link of document.querySelectorAll(".sidebar nav a")) {
    const selected = link.getAttribute("href") === active;
    link.classList.toggle("nav-active", selected);
    if (selected) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

window.addEventListener("hashchange", updateNavigation);
updateNavigation();

async function initialize() {
  try {
    const { watchlist, portfolio, simulation } = await loadJson("/api/dashboard");
    const best = watchlist.reduce((highest, stock) => stock.total_score > highest.total_score ? stock : highest);
    byId("metric-count").textContent = watchlist.length;
    byId("metric-best").textContent = `${best.total_score}/${best.max_score}`;
    byId("metric-best-name").textContent = `${best.symbol} · ${best.name}`;
    byId("metric-value").textContent = money.format(portfolio.value);
    byId("metric-cash").textContent = `${money.format(portfolio.cash)} available cash`;
    showWatchlist(watchlist);
    byId("ticker").replaceChildren(...portfolio.tickers.map((ticker) => element("option", ticker)));
    byId("ticker").value = simulation.ticker;
    showSimulation(simulation);
    submit.disabled = false;
  } catch (error) {
    const errorLabel = byId("dashboard-error");
    errorLabel.textContent = `Could not load the sample dashboard. ${error.message}`;
    errorLabel.hidden = false;
  }
}

initialize();
