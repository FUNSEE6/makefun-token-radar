// Token Radar's dashboard (plain JavaScript, no libraries, no network).
//
// window.RADAR (data.js) carries the whole board: the ranked rows, the live
// set, the comps and the fitted model. This page renders three tabs (Board,
// Live tokens, How the value is computed), a detail view for every row, and
// deep links so a screenshot can land on one view:
//
//   #detail=<slug>               open one protocol's detail view
//   #filter=category:<name>     the board filtered to one category
//   #filter=watchlist            the board filtered to the watchlist
//
// The implied value is recomputed here from the fitted parameters in data.js,
// so the page and board.json agree by construction (impliedOf mirrors the
// model in lib/model.ts); the stored implied_value_usd is what is shown.

const DATA = window.RADAR;
const MODEL = DATA.model;
const WATCH = new Set(DATA.watchlist);

/** Escape a string for HTML: names come from the snapshot, not from this page. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** $1,234,567; $0 for null or zero. */
function usd(n) {
  if (n === null || n === undefined) return '—';
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

/** $2.75B / $1.56M / $5.01M: a short dollar value. */
function usdShort(n) {
  if (n === null || n === undefined) return '—';
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

/** +12.3% / -4.5% / 0.0% / — when unreported. */
function pct(n) {
  if (n === null || n === undefined) return '—';
  const v = Math.round(n * 10) / 10;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
}

function pctClass(n) {
  if (n === null || n === undefined || n === 0) return 'flat';
  return n > 0 ? 'up' : 'down';
}

/** 214 days / 1.8 years / — when unreported. */
function ageText(days) {
  if (days === null || days === undefined) return '—';
  if (days < 365) return `${days} days`;
  return `${(days / 365).toFixed(1)} years`;
}

/** 62% / —. */
function oddsText(o) {
  if (o === null || o === undefined) return '—';
  return `${Math.round(o * 100)}%`;
}

function catName(c) {
  return c === null || c === undefined ? 'Uncategorised' : c;
}

/** The implied value, recomputed from the fitted parameters in data.js.
    Mirrors impliedValue in lib/model.ts: the same double-precision maths
    over the same inputs must give the same whole dollar. */
function impliedOf(row) {
  const age = row.age_days === null || row.age_days === undefined ? MODEL.unknown_age_days : row.age_days;
  const growthPct = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
  const growth = 1 + (growthPct / 100) * MODEL.growth_weight;
  const maturity = MODEL.maturity_floor + (Math.min(Math.max(age, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
  const base = Math.pow(10, MODEL.log_intercept + MODEL.log_slope * Math.log10(Math.max(1, row.tvl_usd))) * (MODEL.category_factor[row.category] ?? 1);
  return { implied: Math.max(1, Math.round(base * growth * maturity)), base, growthPct, growth, maturity, age };
}

const state = {
  tab: 'board',
  q: '',
  category: '',
  chain: '',
  watchOnly: false,
  sort: 'implied',
  dir: -1,
  selected: null,
};

const SORTS = {
  implied: (a, b) => a.implied_value_usd - b.implied_value_usd,
  tvl: (a, b) => a.tvl_usd - b.tvl_usd,
  growth: (a, b) => (a.change_7d ?? 0) - (b.change_7d ?? 0),
  age: (a, b) => (a.age_days ?? -1) - (b.age_days ?? -1),
  odds: (a, b) => a.launch_odds - b.launch_odds,
  expected: (a, b) => a.expected_value_usd - b.expected_value_usd,
};

/** The board after the search box, the filters and the sort. */
function filteredRows() {
  const q = state.q.trim().toLowerCase();
  let rows = DATA.rows.filter((r) => {
    if (state.watchOnly && !WATCH.has(r.slug)) return false;
    if (state.category && r.category !== state.category) return false;
    if (state.chain && !r.chains.includes(state.chain)) return false;
    if (q && !(r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q))) return false;
    return true;
  });
  const cmp = SORTS[state.sort] || SORTS.implied;
  rows = [...rows].sort((a, b) => cmp(a, b) * state.dir);
  return rows;
}

function setHash() {
  const parts = [];
  if (state.selected) parts.push(`detail=${encodeURIComponent(state.selected)}`);
  else if (state.watchOnly) parts.push('filter=watchlist');
  else if (state.category) parts.push(`filter=category:${encodeURIComponent(state.category)}`);
  if (state.tab !== 'board' && !state.selected) parts.push(`tab=${state.tab}`);
  history.replaceState(null, '', parts.length ? `#${parts.join('&')}` : location.pathname + location.search);
}

function readHash() {
  const hash = location.hash.replace(/^#/, '');
  if (!hash) return;
  for (const part of hash.split('&')) {
    const [k, v] = part.split('=');
    if (k === 'detail' && v) {
      const slug = decodeURIComponent(v);
      if (DATA.rows.some((r) => r.slug === slug)) state.selected = slug;
    } else if (k === 'filter' && v) {
      const f = decodeURIComponent(v);
      if (f === 'watchlist') state.watchOnly = true;
      else if (f.startsWith('category:')) state.category = f.slice('category:'.length);
    } else if (k === 'tab' && (v === 'live' || v === 'method' || v === 'board')) {
      state.tab = v;
    }
  }
}

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function render() {
  const main = document.querySelector('main');
  main.setAttribute('aria-busy', 'false');
  main.innerHTML = '';
  const wrap = el('<div class="wrap"></div>');
  wrap.appendChild(header());
  wrap.appendChild(tabs());
  if (state.selected) {
    wrap.appendChild(detailView(state.selected));
  } else if (state.tab === 'live') {
    wrap.appendChild(liveView());
  } else if (state.tab === 'method') {
    wrap.appendChild(methodView());
  } else {
    wrap.appendChild(boardView());
  }
  wrap.appendChild(footer());
  main.appendChild(wrap);
}

function header() {
  const top = DATA.rows[0];
  const h = el(`<header class="masthead">
    <div class="eyebrow">Token Radar &middot; ${esc(DATA.source)} snapshot &middot; ${esc(DATA.as_of)}</div>
    <h1>Pre-token protocols, ranked by implied value</h1>
    <p class="lede">A radar for the token that has not launched yet. Every protocol below has
    locked value but no token: the board ranks them by the value a launch would imply,
    fitted from the snapshot's own live-token protocols, not from a name or a hunch.
    <strong>${esc(top ? top.name : '')}</strong> leads the board at
    <strong>${usd(top ? top.implied_value_usd : null)}</strong>.</p>
    <div class="meta">
      <span><b>${DATA.board_size}</b> protocols ranked</span>
      <span><b>${DATA.watchlist_size}</b> on the watchlist</span>
      <span><b>${DATA.early_size}</b> found by the radar</span>
      <span>TVL floor <b>${usd(DATA.floor_usd)}</b></span>
      <span class="mono">model ${esc(DATA.model_version)} &middot; R&sup2; ${MODEL.r_squared.toFixed(2)} &middot; comps n=${MODEL.comps_n}</span>
    </div>
  </header>`);
  return h;
}

function tabs() {
  const t = el(`<nav class="tabs" aria-label="Views">
    <button class="tab" data-tab="board" aria-selected="${state.tab === 'board'}">Board <span class="count">${DATA.board_size}</span></button>
    <button class="tab" data-tab="live" aria-selected="${state.tab === 'live'}">Live tokens <span class="count">${DATA.live_size}</span></button>
    <button class="tab" data-tab="method" aria-selected="${state.tab === 'method'}">How the value is computed</button>
  </nav>`);
  t.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    state.tab = b.dataset.tab;
    state.selected = null;
    setHash();
    render();
  }));
  return t;
}

function boardView() {
  const categories = [...new Set(DATA.rows.map((r) => r.category))].filter(Boolean).sort();
  const chains = [...new Set(DATA.rows.flatMap((r) => r.chains))].sort();
  const rows = filteredRows();
  const section = el(`<section aria-label="Ranked board">
    <div class="toolbar">
      <label for="q">Search</label>
      <input id="q" type="search" placeholder="Protocol name or slug…" value="${esc(state.q)}" autocomplete="off">
      <label for="cat">Category</label>
      <select id="cat">
        <option value="">All categories</option>
        ${categories.map((c) => `<option value="${esc(c)}" ${state.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
      <label for="chain">Chain</label>
      <select id="chain">
        <option value="">All chains</option>
        ${chains.map((c) => `<option value="${esc(c)}" ${state.chain === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
      <label class="check"><input id="watch" type="checkbox" ${state.watchOnly ? 'checked' : ''}> Watchlist only</label>
      <span class="result-count"><b>${rows.length}</b> of ${DATA.board_size} shown</span>
    </div>
    <div class="table-scroll">
      <table>
        <caption>Ranked by <b>${state.sort === 'implied' ? 'implied value' : state.sort}</b>. Click a row for the model breakdown and the farm plan.</caption>
        <thead><tr>
          <th scope="col" class="num">Rank</th>
          <th scope="col">Protocol</th>
          <th scope="col">Category</th>
          <th scope="col">Chains</th>
          <th scope="col" class="num" aria-sort="${state.sort === 'tvl' ? (state.dir === -1 ? 'descending' : 'ascending') : 'none'}"><button class="sort" data-sort="tvl">TVL</button></th>
          <th scope="col" class="num" aria-sort="${state.sort === 'growth' ? (state.dir === -1 ? 'descending' : 'ascending') : 'none'}"><button class="sort" data-sort="growth">7-day</button></th>
          <th scope="col" class="num" aria-sort="${state.sort === 'age' ? (state.dir === -1 ? 'descending' : 'ascending') : 'none'}"><button class="sort" data-sort="age">Age</button></th>
          <th scope="col" class="num" aria-sort="${state.sort === 'implied' ? (state.dir === -1 ? 'descending' : 'ascending') : 'none'}"><button class="sort" data-sort="implied">Implied value</button></th>
          <th scope="col" class="num" aria-sort="${state.sort === 'odds' ? (state.dir === -1 ? 'descending' : 'ascending') : 'none'}"><button class="sort" data-sort="odds">Launch odds</button></th>
          <th scope="col" class="num" aria-sort="${state.sort === 'expected' ? (state.dir === -1 ? 'descending' : 'ascending') : 'none'}"><button class="sort" data-sort="expected">Expected value</button></th>
        </tr></thead>
        <tbody>
          ${rows.length === 0
            ? '<tr><td colspan="10" class="empty"><b>Nothing matches.</b> Clear the search or a filter to see the board again.</td></tr>'
            : rows.map((r) => `<tr data-slug="${esc(r.slug)}" tabindex="0" class="${r.rank <= 3 ? 'top3' : ''}">
            <td class="rank">${r.rank}</td>
            <td><span class="name">${esc(r.name)}</span>${WATCH.has(r.slug) ? '<span class="watch">Watch</span>' : ''}<span class="sub slug">${esc(r.slug)}</span></td>
            <td class="cat">${esc(catName(r.category))}</td>
            <td>${r.chains.slice(0, 3).map((c) => `<span class="chip">${esc(c)}</span>`).join('')}${r.chains.length > 3 ? `<span class="chip">+${r.chains.length - 3}</span>` : ''}</td>
            <td class="num tvl">${usdShort(r.tvl_usd)}</td>
            <td class="num ${pctClass(r.change_7d)}">${pct(r.change_7d)}</td>
            <td class="num">${ageText(r.age_days)}</td>
            <td class="num"><span class="value">${usd(r.implied_value_usd)}</span></td>
            <td class="num odds">${oddsText(r.launch_odds)}</td>
            <td class="num">${usd(r.expected_value_usd)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
  </section>`);

  section.querySelector('#q').addEventListener('input', (e) => { state.q = e.target.value; render(); restoreFocus('q'); });
  section.querySelector('#cat').addEventListener('change', (e) => { state.category = e.target.value; setHash(); render(); });
  section.querySelector('#chain').addEventListener('change', (e) => { state.chain = e.target.value; render(); });
  section.querySelector('#watch').addEventListener('change', (e) => { state.watchOnly = e.target.checked; setHash(); render(); });
  section.querySelectorAll('button.sort').forEach((b) => b.addEventListener('click', () => {
    if (state.sort === b.dataset.sort) state.dir = -state.dir;
    else { state.sort = b.dataset.sort; state.dir = -1; }
    render();
  }));
  section.querySelectorAll('tbody tr[data-slug]').forEach((tr) => {
    const open = () => { state.selected = tr.dataset.slug; setHash(); render(); window.scrollTo({ top: 0 }); };
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
  return section;
}

function restoreFocus(id) {
  const input = document.getElementById(id);
  if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
}

function detailView(slug) {
  const row = DATA.rows.find((r) => r.slug === slug);
  if (!row) return el('<p class="empty">That protocol is not on the board.</p>');
  const v = impliedOf(row);
  const factor = MODEL.category_factor[row.category] ?? 1;
  const odds = row.launch_odds;
  const section = el(`<section aria-label="Protocol detail">
    <button class="back" type="button">&larr; Back to the board</button>
    <div class="detail-head">
      <div class="eyebrow">Rank ${row.rank} of ${DATA.board_size}${WATCH.has(row.slug) ? ' &middot; on the watchlist' : ''}</div>
      <h2>${esc(row.name)}</h2>
      <div class="sub">${esc(catName(row.category))} &middot; ${row.chains.map((c) => esc(c)).join(', ') || 'no chain listed'} &middot; running ${ageText(row.age_days)} with no token</div>
    </div>
    <div class="stat-grid">
      <div class="stat"><div class="k">Implied value</div><div class="v amber">${usd(row.implied_value_usd)}</div><div class="d">what a launch would imply</div></div>
      <div class="stat"><div class="k">Total value locked</div><div class="v">${usd(row.tvl_usd)}</div><div class="d">${pct(row.change_7d)} over 7 days</div></div>
      <div class="stat"><div class="k">Launch odds</div><div class="v">${oddsText(odds)}</div><div class="d">from its category's cohort</div></div>
      <div class="stat"><div class="k">Expected value</div><div class="v">${usd(row.expected_value_usd)}</div><div class="d">implied value &times; launch odds</div></div>
    </div>
    <div class="card">
      <h3>How the ${usd(row.implied_value_usd)} is built</h3>
      <p>The model fits the market's own comps, then applies this protocol's figures.
      The growth and maturity steps are priors, not measurements: the page shows them so the
      number can be argued with.</p>
      <table class="breakdown">
        <tbody>
          <tr><td>Fitted base from TVL &mdash; the comps curve at ${usdShort(row.tvl_usd)} of TVL</td><td class="num">${usd(v.base / factor)}</td></tr>
          <tr><td>Category factor &mdash; ${esc(catName(row.category))} trades at ${factor.toFixed(2)}&times; the curve${MODEL.category_factor_n[row.category] ? ` (n=${MODEL.category_factor_n[row.category]} comps)` : ' (too few comps, so 1.00)'}</td><td class="num">&times; ${factor.toFixed(2)}</td></tr>
          <tr><td>Growth &mdash; 7-day TVL change ${pct(row.change_7d)}${row.change_7d === null ? ' (unreported, so 0%)' : ''}, counted at half weight</td><td class="num">&times; ${v.growth.toFixed(2)}</td></tr>
          <tr><td>Maturity &mdash; ${ageText(row.age_days)} running with no token${row.age_days === null ? ' (listing date unreported, so one year)' : ''}</td><td class="num">&times; ${v.maturity.toFixed(2)}</td></tr>
          <tr class="total"><td>Implied value (recomputed on this page)</td><td class="num">${usd(v.implied)}</td></tr>
        </tbody>
      </table>
    </div>
    <div class="card">
      <h3>Farm plan &mdash; ${esc(row.name)}</h3>
      <p>Six steps, sized to this protocol's own record. The plan is a suggestion for
      qualifying activity, not a promise: a launch is never guaranteed, and the odds
      above are a category average, not a forecast for this protocol.</p>
      <ol class="steps">
        ${row.farm_steps.map((s) => {
          const m = s.match(/^(.*?)\s*Cost:\s*(.*?)\s*\.\s*Time:\s*(.*?)\s*\.\s*$/);
          const text = m ? m[1] : s;
          const cost = m ? m[2] : '';
          const time = m ? m[3] : '';
          return `<li>${esc(text)}<span class="cost"><b>Cost:</b> ${esc(cost)} &middot; <b>Time:</b> ${esc(time)}</span></li>`;
        }).join('')}
      </ol>
    </div>
  </section>`);
  section.querySelector('.back').addEventListener('click', () => {
    state.selected = null;
    setHash();
    render();
  });
  return section;
}

function liveView() {
  const section = el(`<section aria-label="Live tokens">
    <div class="card">
      <h3>Live tokens: the market's own values</h3>
      <p>These ${DATA.live_size} protocols already trade, so their market caps are the market's
      own verdict, not a model. They are the comps the radar is fitted on: the top
      ${DATA.comps_n} of them by market cap carry the curve that prices the pre-token board.
      A pre-token protocol is not here &mdash; it is on the board instead.</p>
    </div>
    <div class="table-scroll">
      <table>
        <caption>The largest live-token protocols in the snapshot, by market cap.</caption>
        <thead><tr>
          <th scope="col" class="num">#</th>
          <th scope="col">Protocol</th>
          <th scope="col">Category</th>
          <th scope="col" class="num">TVL</th>
          <th scope="col" class="num">Market cap</th>
          <th scope="col" class="num">7-day</th>
          <th scope="col" class="num">Mcap / TVL</th>
        </tr></thead>
        <tbody>
          ${DATA.live.map((p, i) => `<tr>
            <td class="rank">${i + 1}</td>
            <td><span class="name">${esc(p.name)}</span><span class="sub slug">${esc(p.slug)}</span></td>
            <td class="cat">${esc(catName(p.category))}</td>
            <td class="num tvl">${usdShort(p.tvl_usd)}</td>
            <td class="num"><span class="value">${usd(p.mcap_usd)}</span></td>
            <td class="num ${pctClass(p.change_7d)}">${pct(p.change_7d)}</td>
            <td class="num">${p.ratio === null ? '—' : p.ratio.toFixed(2) + '×'}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
  </section>`);
  return section;
}

function methodView() {
  const factors = Object.entries(MODEL.category_factor).sort((a, b) => b[1] - a[1]);
  const section = el(`<section class="method" aria-label="Methodology">
    <div class="card">
      <h3>The model, in one paragraph</h3>
      <p>Implied value is fitted from the snapshot's own live-token protocols.
      A log-log regression of market cap on TVL over <b>${MODEL.comps_n}</b> comps gives the
      curve; a category factor (the median of actual over fitted, shrunk toward 1.0) moves
      a protocol up or down by what its category actually trades at; a growth multiplier
      counts the 7-day TVL change at half weight (clamped to <b>${MODEL.growth_floor}%..${MODEL.growth_cap}%</b>);
      a maturity multiplier rises from <b>${MODEL.maturity_floor}</b> to <b>1.00</b> over
      <b>${MODEL.maturity_days / 365} years</b> of running with no token. Launch odds are the
      category's share of protocols that already record a token, shrunk toward the
      snapshot-wide rate of <b>${(MODEL.global_launch_odds * 100).toFixed(0)}%</b>.</p>
      <div class="formula">implied = 10^(${MODEL.log_intercept.toFixed(4)} + ${MODEL.log_slope.toFixed(4)} &middot; log10(TVL)) &times; category_factor &times; (1 + clamp(change_7d, ${MODEL.growth_floor}, ${MODEL.growth_cap}) / 100 &times; ${MODEL.growth_weight}) &times; maturity</div>
      <p>Fit quality: <b>R&sup2; = ${MODEL.r_squared.toFixed(3)}</b>, residual SD
      <b>${MODEL.residual_sd_log10.toFixed(2)}</b> in log10 (a factor of about
      ${Math.pow(10, MODEL.residual_sd_log10).toFixed(1)}&times; either way). TVL alone explains
      little of a token's market cap, so the category factor and the priors carry most of the
      ranking &mdash; the model says so, and the board should be read with that in mind.
      The snapshot-wide median market-cap/TVL is <b>${MODEL.global_median_ratio.toFixed(2)}&times;</b>.</p>
    </div>
    <div class="card">
      <h3>Category factors (fitted, shrunk toward 1.00)</h3>
      <p>Only categories with at least three comps get a factor; the rest trade at the curve.
      The shrink (pseudo-count ${MODEL.shrink_k}) keeps a small sample from moving the board far.</p>
      <div class="table-scroll">
        <table class="factor-table">
          <thead><tr><th scope="col">Category</th><th scope="col" class="num">Factor</th><th scope="col" class="num">Comps</th><th scope="col" class="num">Launch odds</th></tr></thead>
          <tbody>
            ${factors.map(([c, f]) => `<tr><td>${esc(c)}</td><td class="num">${f.toFixed(2)}&times;</td><td class="num">${MODEL.category_factor_n[c] ?? ''}</td><td class="num">${oddsText(MODEL.category_odds[c])}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
    <div class="card">
      <h3>The comps, and the curve</h3>
      <p>Every live-token protocol with a market cap and a TVL (n=${DATA.comps_n}), on log scales.
      The amber line is the fitted curve; amber dots are the five largest comps. A point far above
      the line is a protocol the market prices above its TVL; far below, one it prices below it.</p>
      ${scatter()}
      <div class="legend"><span><span class="dot" style="background:#6ea8fe"></span>comp protocol</span><span><span class="dot" style="background:#f2b544"></span>five largest comps</span><span><span class="dot" style="background:#f2b544"></span>fitted curve</span></div>
    </div>
    <div class="card">
      <h3>What is left out, and why</h3>
      <p>Wrapped, staked and bridged products, versioned names and exchange products are excluded
      from the board: their value is a claim on another protocol, not a token of their own.
      Protocols with no token at all and no TVL above the snapshot floor are not in the input.
      The board ranks by implied value, not by expected value, so a protocol is not punished
      for a category that rarely launches &mdash; the odds sit beside the value instead.</p>
    </div>
  </section>`);
  return section;
}

function scatter() {
  const W = 760; const H = 420; const m = { t: 16, r: 16, b: 40, l: 64 };
  const xs = DATA.comps.map((p) => Math.log10(p.tvl_usd));
  const ys = DATA.comps.map((p) => Math.log10(p.mcap_usd));
  const x0 = Math.floor(Math.min(...xs)); const x1 = Math.ceil(Math.max(...xs));
  const y0 = Math.floor(Math.min(...ys)); const y1 = Math.ceil(Math.max(...ys));
  const X = (x) => m.l + ((x - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (y) => H - m.b - ((y - y0) / (y1 - y0)) * (H - m.t - m.b);
  const top5 = new Set([...DATA.comps].sort((a, b) => b.mcap_usd - a.mcap_usd).slice(0, 5).map((p) => p.slug));
  let ticks = '';
  for (let x = x0; x <= x1; x++) {
    ticks += `<line class="grid" x1="${X(x)}" y1="${m.t}" x2="${X(x)}" y2="${H - m.b}"/>`;
    ticks += `<text class="tick" x="${X(x)}" y="${H - m.b + 16}" text-anchor="middle">$10^${x}</text>`;
  }
  for (let y = y0; y <= y1; y++) {
    ticks += `<line class="grid" x1="${m.l}" y1="${Y(y)}" x2="${W - m.r}" y2="${Y(y)}"/>`;
    ticks += `<text class="tick" x="${m.l - 8}" y="${Y(y) + 3}" text-anchor="end">$10^${y}</text>`;
  }
  const fitX0 = X(x0); const fitY0 = Y(MODEL.log_intercept + MODEL.log_slope * x0);
  const fitX1 = X(x1); const fitY1 = Y(MODEL.log_intercept + MODEL.log_slope * x1);
  const pts = DATA.comps.map((p) => `<circle class="${top5.has(p.slug) ? 'pt-top' : 'pt'}" cx="${X(Math.log10(p.tvl_usd)).toFixed(1)}" cy="${Y(Math.log10(p.mcap_usd)).toFixed(1)}" r="${top5.has(p.slug) ? 4.5 : 3}"><title>${esc(p.name)}: TVL ${usdShort(p.tvl_usd)}, mcap ${usdShort(p.mcap_usd)}</title></circle>`).join('');
  return `<svg class="scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="Scatter of market cap against TVL for the ${DATA.comps_n} comps, with the fitted curve">
    ${ticks}
    <line class="axis" x1="${m.l}" y1="${H - m.b}" x2="${W - m.r}" y2="${H - m.b}"/>
    <line class="axis" x1="${m.l}" y1="${m.t}" x2="${m.l}" y2="${H - m.b}"/>
    <text class="tick" x="${(W - m.r + m.l) / 2}" y="${H - 8}" text-anchor="middle">TVL (log scale)</text>
    <text class="tick" x="14" y="${(H - m.b + m.t) / 2}" text-anchor="middle" transform="rotate(-90 14 ${(H - m.b + m.t) / 2})">Market cap (log scale)</text>
    <line class="fit" x1="${fitX0.toFixed(1)}" y1="${fitY0.toFixed(1)}" x2="${fitX1.toFixed(1)}" y2="${fitY1.toFixed(1)}"/>
    ${pts}
  </svg>`;
}

function footer() {
  return el(`<footer class="foot">
    <p>Source: ${esc(DATA.source)} snapshot, as of ${esc(DATA.as_of)}, TVL floor ${usd(DATA.floor_usd)}. The board covers the
    ${DATA.watchlist_size} watchlist protocols plus every other rankable pre-token protocol in the snapshot.</p>
    <p>Implied value is this entry's own claim, fitted from the snapshot: it is not a prediction that a
    token will launch, nor a price. Farm plans are suggestions for qualifying activity, not advice; a
    launch is never guaranteed.</p>
  </footer>`);
}

readHash();
render();
