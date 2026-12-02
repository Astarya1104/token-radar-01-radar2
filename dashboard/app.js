// Token Radar radar-2: a plain, no-network dashboard. It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the ranked board, a searchable and filterable table, a live count of the rows
// on screen, and a right-hand detail panel with the model's multiplier breakdown and a farm plan.
// Nothing here fetches: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) {
    var host = document.getElementById('board');
    if (host) host.textContent = 'Token Radar: no data. data.js must sit beside the page.';
    return;
  }
  var app = document.getElementById('board');
  var MODEL = DATA.model;

  // state: the search text, the category and chain filters, the sort key and the selected protocol.
  var state = { q: '', category: 'all', chain: 'all', sort: 'rank', selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (Math.round(n * 1e4) / 1e4).toFixed(4);
  }

  // The model, in the page: the same arithmetic lib/model.ts runs. It is the check the page makes
  // against the board, and it is why radar-2 is visible: reach = 1 + chain_weight x ln(1 + chains).
  function impliedBreakdown(row) {
    var growth = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * MODEL.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? MODEL.unknown_age_days : row.age_days;
    var maturityMult = MODEL.maturity_floor + (Math.min(Math.max(age, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
    var chains = row.chain_count === null || row.chain_count === undefined ? 0 : row.chain_count;
    var reachMult = 1 + MODEL.chain_weight * Math.log(1 + (chains > 0 ? Math.floor(chains) : 0));
    var base = row.tvl_usd * MODEL.base_multiple;
    return {
      growth: growth,
      growthMult: growthMult,
      maturityMult: maturityMult,
      chains: chains,
      reachMult: reachMult,
      base: base,
      implied: Math.max(1, Math.round(base * growthMult * maturityMult * reachMult))
    };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan: the same derivation main.ts writes into board.json, from category, chains, TVL and
  // age. No protocol name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + " of liquidity to " + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  // ---- deep links in the fragment (no network, no reload) ----
  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('sort')) state.sort = params.get('sort');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.sort !== 'rank') params.set('sort', state.sort);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  // every distinct value a filter needs, built once from the rows.
  function distinct(list, pick) {
    var seen = {};
    list.forEach(function (r) { (pick(r) || []).forEach(function (v) { if (v) seen[v] = true; }); });
    return Object.keys(seen).sort();
  }
  var ALL_CATEGORIES = distinct(DATA.rows, function (r) { return [r.category || 'Other']; });
  var ALL_CHAINS = distinct(DATA.rows, function (r) { return r.chains || []; });

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  var SORT_DIR = { rank: 1, implied: -1, tvl: -1, change: -1 };
  function sortedRows(list) {
    var key = state.sort;
    var dir = SORT_DIR[key] === undefined ? -1 : SORT_DIR[key];
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'change') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'implied') { av = a.implied_value_usd; bv = b.implied_value_usd; }
      else { av = a.rank; bv = b.rank; }
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function head() {
    return el('header', { class: 'head' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' }), el('span', { class: 'beta', text: DATA.model_version })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: 'Model ' + DATA.model_version })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
      el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Implied value is a model, not a promise.' }),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function controls() {
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, slug, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); refresh(); });

    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      ALL_CATEGORIES.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    cat.addEventListener('change', function () { state.category = cat.value; writeHash(); refresh(); });

    var chain = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      ALL_CHAINS.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chain.addEventListener('change', function () { state.chain = chain.value; writeHash(); refresh(); });

    var sort = el('select', { id: 'sort', 'aria-label': 'Sort the board' },
      el('option', { value: 'rank', text: 'Sort: rank (best first)', selected: state.sort === 'rank' ? 'selected' : null }),
      el('option', { value: 'implied', text: 'Sort: implied value (high first)', selected: state.sort === 'implied' ? 'selected' : null }),
      el('option', { value: 'tvl', text: 'Sort: TVL (high first)', selected: state.sort === 'tvl' ? 'selected' : null }),
      el('option', { value: 'change', text: 'Sort: 7d change (high first)', selected: state.sort === 'change' ? 'selected' : null })
    );
    sort.addEventListener('change', function () { state.sort = sort.value; writeHash(); refresh(); });

    var n = rows().length;
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chain),
      el('div', { class: 'field' }, el('label', { for: 'sort', text: 'Sort' }), sort),
      el('span', { class: 'count' }, el('b', { text: String(n) }), ' of ' + DATA.board_size + ' rows shown')
    );
  }

  function th(label, key) {
    var active = state.sort === key;
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { state.sort = key; writeHash(); refresh(); } },
        label,
        active ? el('span', { 'aria-hidden': 'true', text: SORT_DIR[key] === 1 ? ' \u2191' : ' \u2193' }) : null
      )
    );
  }

  function board() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); refresh(); } })
      ));
    }
    var max = list.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 1);
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var chains = r.chains || [];
      var shown = chains.slice(0, 3);
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { select(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(r.slug); } }
      },
        el('td', { class: 'num' }, el('span', { class: 'rank-badge', text: String(r.rank) })),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: r.category || 'Other' })
        )),
        el('td', null, el('div', { class: 'chips' },
          shown.map(function (c) { return el('span', { class: 'chain-chip', text: c }); }),
          chains.length > shown.length ? el('span', { class: 'sub', text: '+' + (chains.length - shown.length) }) : null
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        ))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols. Rank is the model\u2019s claim; the selector re-sorts the view without touching it. Select a row for its multipliers and farm plan.' }),
          el('thead', null, el('tr', null,
            th('Rank', 'rank'),
            el('th', { scope: 'col', text: 'Protocol' }),
            el('th', { scope: 'col', text: 'Chains' }),
            th('TVL', 'tvl'),
            th('7d', 'change'),
            el('th', { scope: 'col', text: 'Age' }),
            th('Implied value', 'implied')
          )),
          tbody
        )
      )
    );
  }

  function modelNote() {
    return el('section', { class: 'panel', style: 'margin-top:14px;background:#121821;' },
      el('div', { class: 'detail-section' },
        el('h3', { text: 'How implied value is computed (' + DATA.model_version + ')' }),
        el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
        el('div', { class: 'mult-formula', text: 'implied = round( tvl_usd x ' + MODEL.base_multiple + ' x growthMult x maturityMult x reachMult )' }),
        el('div', { class: 'mult-formula', text: 'growthMult = 1 + clamp(change_7d, ' + MODEL.growth_floor + ', ' + MODEL.growth_cap + ')/100 x ' + MODEL.growth_weight }),
        el('div', { class: 'mult-formula', text: 'maturityMult = ' + MODEL.maturity_floor + ' + min(age_days, ' + MODEL.maturity_days + ')/' + MODEL.maturity_days + ' x ' + MODEL.maturity_range }),
        el('div', { class: 'mult-formula', text: 'reachMult = 1 + ' + MODEL.chain_weight + ' x ln(1 + distinct_chains)' }),
        el('p', { class: 'sub', text: 'radar-2 adds reach: a protocol deployed on more distinct chains reaches more users and more of the coming token\u2019s market, so its value rises with the log of its chain count. One chain keeps the neutral 1, and each further chain adds less than the last, so breadth alone cannot buy a ranking.' })
      )
    );
  }

  // ---- the right-hand detail panel ----
  var detailHost = el('aside', { class: 'detail', id: 'detail', 'aria-live': 'polite' });

  function renderDetail() {
    detailHost.textContent = '';
    if (!state.selected) {
      detailHost.appendChild(el('div', { class: 'detail-head' }, el('span', { class: 'sub', text: 'Detail panel' }), el('h2', { text: 'Select a protocol' })));
      detailHost.appendChild(el('div', { class: 'placeholder' },
        el('h2', { text: 'Pick a row on the left' }),
        el('p', { text: 'The panel shows the protocol\u2019s metrics, the model\u2019s multiplier breakdown, its chains and a numbered farm plan.' })
      ));
      return;
    }
    var row = DATA.rows.filter(function (r) { return r.slug === state.selected; })[0];
    if (!row) {
      detailHost.appendChild(el('div', { class: 'placeholder' }, el('h2', { text: 'Not on the board' }), el('p', { text: 'That protocol is not one of the ' + DATA.board_size + ' ranked rows.' })));
      return;
    }
    var b = impliedBreakdown(row);
    var agree = b.implied === row.implied_value_usd;
    detailHost.appendChild(el('div', { class: 'detail-head' },
      el('span', { class: 'sub', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
      el('h2', { text: row.name }),
      el('p', { class: 'sub', text: (row.category || 'Other') })
    ));

    detailHost.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Metrics from the snapshot' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'Slug' }), el('b', { text: row.slug })),
        el('div', null, el('span', { text: 'Category' }), el('b', { text: row.category || 'Other' })),
        el('div', null, el('span', { text: 'Chains' }), el('b', { class: 'num', text: String(row.chain_count) })),
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtFull(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Seven-day change' }), el('b', { class: 'num ' + (row.change_7d === null ? '' : row.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Listed at' }), el('b', { class: 'num', text: row.listed_at || 'unknown' }))
      )
    ));

    detailHost.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Model multiplier breakdown (' + DATA.model_version + ')' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'Base = TVL x ' + MODEL.base_multiple }), el('b', { class: 'num', text: fmtUsd(b.base) })),
        el('div', null, el('span', { text: 'Growth multiplier (clamped ' + b.growth.toFixed(2) + '%)' }), el('b', { class: 'num', text: fmtMult(b.growthMult) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: fmtMult(b.maturityMult) })),
        el('div', null, el('span', { text: 'Reach multiplier (' + b.chains + ' chains)' }), el('b', { class: 'num', text: fmtMult(b.reachMult) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtFull(row.implied_value_usd) }))
      ),
      el('div', { class: 'mult-formula', text: 'reach = 1 + ' + MODEL.chain_weight + ' x ln(1 + ' + b.chains + ') = ' + fmtMult(b.reachMult) }),
      el('p', { class: 'sub', text: 'The page recomputes this row as ' + fmtUsd(b.implied) + (agree ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') })
    ));

    detailHost.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Chains the snapshot records' }),
      el('div', { class: 'chips' }, (row.chains || []).map(function (c) { return el('span', { class: 'chain-chip', text: c }); })),
      (row.chains || []).length === 0 ? el('p', { class: 'sub', text: 'The snapshot names no chain for this protocol.' }) : null
    ));

    detailHost.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, farmSteps(row).map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
  }

  // select: mark a row, paint the detail panel, and repaint the table so the highlight follows.
  function select(slug) {
    state.selected = slug;
    writeHash();
    renderDetail();
    var wrap = app.querySelector('.table-panel');
    if (wrap && wrap.parentNode) {
      var fresh = board();
      fresh.classList.add('table-panel');
      wrap.parentNode.replaceChild(fresh, wrap);
    }
  }

  // refresh: repaint the header, lede, controls, board and detail; keeps the selected row.
  function refresh() {
    app.textContent = '';
    var grid = el('div', { class: 'wrap' });
    var left = el('div', { class: 'col-board' });
    left.appendChild(head());
    left.appendChild(lede());
    left.appendChild(controls());
    var table = board();
    table.classList.add('table-panel');
    left.appendChild(table);
    left.appendChild(modelNote());
    left.appendChild(el('div', { class: 'foot' },
      el('span', { text: 'Token Radar ' + DATA.model_version + ' \u00b7 snapshot ' + DATA.as_of + ' \u00b7 source: ' + DATA.source + ' \u00b7 implied value is the entry\u2019s own claim, never a promise.' })
    ));
    grid.appendChild(left);
    renderDetail();
    grid.appendChild(detailHost);
    app.appendChild(grid);
    app.setAttribute('aria-busy', 'false');
  }

  readHash();
  refresh();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.selected) { state.selected = null; writeHash(); refresh(); }
  });
})();
