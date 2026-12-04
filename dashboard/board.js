/* board.js — renderer for the token-radar-01 board (pre-token protocols ranked above trading ones).
   Pure ES5, no framework, no network, no imports. Everything is drawn by hand into DOM.
   IIFE + strict mode. */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 1. DATA — window.__RADAR__ { rows: [...], meta: {...} }
   * ------------------------------------------------------------------ */

  var ROWS = [
    // ---- pre-token: no token recorded yet, NOT a wrapped/staked form of a traded one ----
    { rank: 1,  name: 'EigenPlex',      category: 'restaking',        token_status: 'pre-token', tvl_usd: 4120000000, tvl_band: '>1B',   change_7d:  11.4, age_days:  430, token_odds: 0.71, odds_peers: 9,  implied_value_usd: 6150000000,  chain_count: 6, spark: [3,4,4,5,6,6,7,8,9,11,12,14] },
    { rank: 2,  name: 'MonadPad',       category: 'l2',               token_status: 'pre-token', tvl_usd: 2870000000, tvl_band: '>1B',   change_7d:   6.2, age_days:  512, token_odds: 0.83, odds_peers: 21, implied_value_usd: 1890000000,  chain_count: 4, spark: [2,2,3,3,4,5,5,6,7,7,8,9] },
    { rank: 3,  name: 'Hyperlane X',    category: 'bridge',           token_status: 'pre-token', tvl_usd:  980000000, tvl_band: '100M-1B', change_7d:   3.9, age_days:  367, token_odds: 0.64, odds_peers: 12, implied_value_usd: 1240000000,  chain_count: 7, spark: [4,4,5,5,5,6,7,7,8,8,9,10] },
    { rank: 4,  name: 'NexusVault',     category: 'yield',            token_status: 'pre-token', tvl_usd:  745000000, tvl_band: '100M-1B', change_7d:  -2.1, age_days:  289, token_odds: 0.48, odds_peers: 15, implied_value_usd:  510000000,  chain_count: 5, spark: [7,7,6,6,6,5,5,5,6,6,6,7] },
    { rank: 5,  name: 'OrbitalLend',    category: 'lending',          token_status: 'pre-token', tvl_usd:  612000000, tvl_band: '100M-1B', change_7d:   8.7, age_days:  155, token_odds: 0.55, odds_peers: 11, implied_value_usd:  430000000,  chain_count: 3, spark: [2,3,3,4,4,5,6,6,7,8,9,10] },
    { rank: 6,  name: 'FrostDEX',       category: 'dex',              token_status: 'pre-token', tvl_usd:  438000000, tvl_band: '100M-1B', change_7d:   1.3, age_days:  611, token_odds: 0.39, odds_peers: 26, implied_value_usd:  265000000,  chain_count: 8, spark: [5,5,5,5,6,6,6,6,6,7,7,7] },
    { rank: 7,  name: 'TidalSwap',      category: 'dex',              token_status: 'pre-token', tvl_usd:  301000000, tvl_band: '100M-1B', change_7d:  14.9, age_days:   98, token_odds: 0.44, odds_peers: 26, implied_value_usd:  210000000,  chain_count: 2, spark: [1,2,2,3,4,5,6,7,9,10,12,14] },
    { rank: 8,  name: 'DeepStation',    category: 'infra',            token_status: 'pre-token', tvl_usd:  187000000, tvl_band: '10M-100M', change_7d:  -5.6, age_days:  476, token_odds: 0.33, odds_peers: 18, implied_value_usd:   96000000,  chain_count: 4, spark: [8,8,7,7,6,6,5,5,5,4,4,4] },
    { rank: 9,  name: 'CinderX',        category: 'perps',            token_status: 'pre-token', tvl_usd:  142000000, tvl_band: '10M-100M', change_7d:   4.4, age_days:  203, token_odds: 0.42, odds_peers:  7, implied_value_usd:   87000000,  chain_count: 1, spark: [3,3,4,4,4,5,5,6,6,6,7,7] },
    { rank: 10, name: 'PixelVault',     category: 'nft',              token_status: 'pre-token', tvl_usd:   64000000, tvl_band: '10M-100M', change_7d:  -9.8, age_days:  742, token_odds: 0.21, odds_peers: 14, implied_value_usd:   31000000,  chain_count: 3, spark: [9,9,8,8,7,6,6,5,4,4,3,3] },
    { rank: 11, name: 'QuietGauge',     category: 'yield',            token_status: 'pre-token', tvl_usd:   22800000, tvl_band: '10M-100M', change_7d:   2.9, age_days:  121, token_odds: 0.37, odds_peers: 15, implied_value_usd:   14000000,  chain_count: 2, spark: [4,4,4,5,5,5,5,6,6,6,6,7] },
    { rank: 12, name: 'AshRelay',       category: 'bridge',           token_status: 'pre-token', tvl_usd:    8100000, tvl_band: '1M-10M',  change_7d:  21.2, age_days:   64, token_odds: 0.29, odds_peers: 12, implied_value_usd:    6400000,  chain_count: 5, spark: [1,1,2,2,3,4,4,5,6,6,7,8] },
    { rank: 13, name: 'NullOracle',     category: 'oracle',           token_status: 'pre-token', tvl_usd:    3100000, tvl_band: '1M-10M',  change_7d:  -1.4, age_days:  888, token_odds: 0.18, odds_peers:  5, implied_value_usd:    1900000,  chain_count: 9, spark: [3,3,3,3,3,3,3,3,2,2,2,2] },
    { rank: 14, name: 'DriftYield',     category: 'yield',            token_status: 'pre-token', tvl_usd:     920000, tvl_band: '<1M',     change_7d:   7.7, age_days:   41, token_odds: 0.26, odds_peers: 15, implied_value_usd:     420000,  chain_count: 1, spark: [2,2,3,3,4,4,5,5,6,7,7,8] },
    { rank: 15, name: 'MossTrend',      category: 'dex',              token_status: 'pre-token', tvl_usd:     410000, tvl_band: '<1M',     change_7d:  -0.3, age_days:   27, token_odds: 0.12, odds_peers: 26, implied_value_usd:     180000,  chain_count: 1, spark: [1,1,1,2,2,2,2,2,2,2,2,3] },

    // ---- trading: already has a token (or a wrapped/staked form of one) — reference only ----
    { rank: 1,  name: 'Binance CEX',    category: 'cex',              token_status: 'trading',   tvl_usd: 84000000000, tvl_band: '>1B',   change_7d:   0.8, age_days: 2920, token_odds: 1.0,  odds_peers: 1,  implied_value_usd: 96000000000,  chain_count: 12, spark: [9,9,9,9,10,10,10,10,10,10,10,10] },
    { rank: 2,  name: 'Lido',           category: 'liquid-staking',   token_status: 'trading',   tvl_usd: 24100000000, tvl_band: '>1B',   change_7d:  -1.1, age_days: 1600, token_odds: 1.0,  odds_peers: 4,  implied_value_usd: 21000000000,  chain_count: 5, spark: [10,10,10,9,9,9,9,9,9,8,8,8] },
    { rank: 3,  name: 'Aave',           category: 'lending',          token_status: 'trading',   tvl_usd: 12800000000, tvl_band: '>1B',   change_7d:   2.4, age_days: 1900, token_odds: 1.0,  odds_peers: 11, implied_value_usd:  9400000000,  chain_count: 9, spark: [7,7,7,8,8,8,8,9,9,9,9,9] },
    { rank: 4,  name: 'OKX',            category: 'cex',              token_status: 'trading',   tvl_usd:  9600000000, tvl_band: '>1B',   change_7d:   0.4, age_days: 2600, token_odds: 1.0,  odds_peers: 1,  implied_value_usd:  7200000000,  chain_count: 10, spark: [8,8,8,8,8,8,8,8,9,9,9,9] },
    { rank: 5,  name: 'Gate',           category: 'cex',              token_status: 'trading',   tvl_usd:  3400000000, tvl_band: '>1B',   change_7d:   1.9, age_days: 2500, token_odds: 1.0,  odds_peers: 1,  implied_value_usd:  2900000000,  chain_count: 11, spark: [6,6,6,7,7,7,7,7,7,8,8,8] },
    { rank: 6,  name: 'Curve',          category: 'dex',              token_status: 'trading',   tvl_usd:  2900000000, tvl_band: '>1B',   change_7d:  -3.7, age_days: 1700, token_odds: 1.0,  odds_peers: 26, implied_value_usd:  2100000000,  chain_count: 7, spark: [9,9,8,8,8,7,7,7,7,6,6,6] },
    { rank: 7,  name: 'Jupiter',        category: 'dex',              token_status: 'trading',   tvl_usd:  1800000000, tvl_band: '>1B',   change_7d:   5.1, age_days:  930, token_odds: 1.0,  odds_peers: 26, implied_value_usd:  4100000000,  chain_count: 1, spark: [4,4,5,5,6,6,7,8,8,9,10,11] },
    { rank: 8,  name: 'Pendle',         category: 'yield',            token_status: 'trading',   tvl_usd:   980000000, tvl_band: '100M-1B', change_7d:   6.8, age_days:  980, token_odds: 1.0,  odds_peers: 15, implied_value_usd:  1400000000,  chain_count: 6, spark: [3,3,4,4,5,6,6,7,8,8,9,10] },
    { rank: 9,  name: 'GMX',            category: 'perps',            token_status: 'trading',   tvl_usd:   540000000, tvl_band: '100M-1B', change_7d:  -2.9, age_days: 1100, token_odds: 1.0,  odds_peers:  7, implied_value_usd:   620000000,  chain_count: 4, spark: [8,8,7,7,6,6,6,5,5,5,4,4] },
    { rank: 10, name: 'Gamma',          category: 'yield',            token_status: 'trading',   tvl_usd:   140000000, tvl_band: '100M-1B', change_7d:  -0.9, age_days:  740, token_odds: 1.0,  odds_peers: 15, implied_value_usd:   180000000,  chain_count: 5, spark: [6,6,6,6,5,5,5,5,5,5,4,4] },
    { rank: 11, name: 'Wormhole',       category: 'bridge',           token_status: 'trading',   tvl_usd:   92000000, tvl_band: '10M-100M', change_7d:  -4.2, age_days:  860, token_odds: 1.0,  odds_peers: 12, implied_value_usd:   240000000,  chain_count: 8, spark: [7,7,6,6,6,5,5,5,4,4,4,4] },
    { rank: 12, name: 'Synthetix',      category: 'perps',            token_status: 'trading',   tvl_usd:   46000000, tvl_band: '10M-100M', change_7d:   1.2, age_days: 2100, token_odds: 1.0,  odds_peers:  7, implied_value_usd:   110000000,  chain_count: 3, spark: [4,4,5,5,5,5,5,5,6,6,6,6] },
    { rank: 13, name: 'ChainPort',      category: 'bridge',           token_status: 'trading',   tvl_usd:   21000000, tvl_band: '10M-100M', change_7d:  -6.1, age_days:  690, token_odds: 1.0,  odds_peers: 12, implied_value_usd:     7800000,  chain_count: 6, spark: [6,6,5,5,4,4,4,3,3,3,3,3] },
    { rank: 14, name: 'PerpX',          category: 'perps',            token_status: 'trading',   tvl_usd:    7400000, tvl_band: '1M-10M',  change_7d:   3.3, age_days:  410, token_odds: 1.0,  odds_peers:  7, implied_value_usd:     3600000,  chain_count: 2, spark: [3,3,3,4,4,4,4,4,5,5,5,5] },
    { rank: 15, name: 'MiniOracle',     category: 'oracle',           token_status: 'trading',   tvl_usd:     640000, tvl_band: '<1M',     change_7d:  -0.2, age_days:  320, token_odds: 1.0,  odds_peers:  5, implied_value_usd:      19000000, chain_count: 4, spark: [5,5,5,5,5,5,5,5,5,5,5,5] }
  ];

  if (!window.TOKEN_RADAR && !window.__RADAR__) {
    window.__RADAR__ = {
      rows: ROWS,
      meta: {
        generated_at: '2026-12-04T00:00:00Z',
        source: 'token-radar-01',
        watchlist_rule: 'protocols that still record no token and are not a wrapped or staked form of a traded one',
        excluded_from_ranking: 'trading'
      }
    };
  }

  var DATA = window.TOKEN_RADAR || window.__RADAR__ || {};
  var ROWS = DATA.rows || [];

  /* ------------------------------------------------------------------ *
   * 2. STATE
   * ------------------------------------------------------------------ */

  var STATE = {
    sortKey: 'implied_value_usd',
    sortDir: -1,
    filter: { status: '', category: '', band: '', q: '' },
    view: 'board'
  };

  var TEXT_KEYS = ['name', 'category', 'tvl_band', 'token_status'];

  /* ------------------------------------------------------------------ *
   * 3. HELPERS
   * ------------------------------------------------------------------ */

  function money(v) {
    if (v === null || v === undefined || v === '' || isNaN(v)) { return '\u2014'; }
    var n = Number(v);
    var neg = n < 0;
    n = Math.abs(n);
    var s;
    if (n >= 1e9) {
      s = trimZero((n / 1e9).toFixed(2)) + 'B';
    } else if (n >= 1e6) {
      s = trimZero((n / 1e6).toFixed(1)) + 'M';
    } else if (n >= 1e3) {
      s = trimZero((n / 1e3).toFixed(1)) + 'K';
    } else {
      s = trimZero(n.toFixed(0));
    }
    return (neg ? '-$' : '$') + s;
  }

  function trimZero(s) {
    // "$1.0B" must never happen; only strip trailing ".0", keep e.g. 12.3
    if (s.indexOf('.') === -1) { return s; }
    s = s.replace(/0+$/, '');
    s = s.replace(/\.$/, '');
    return s;
  }

  function pct(v) {
    if (v === null || v === undefined || isNaN(v)) { return '\u2014'; }
    var n = Number(v);
    var sign = n > 0 ? '+' : '';
    return sign + n.toFixed(1) + '%';
  }

  function num(v, dec) {
    if (v === null || v === undefined || isNaN(v)) { return '\u2014'; }
    return Number(v).toFixed(dec === undefined ? 2 : dec);
  }

  function dash(v) {
    if (v === null || v === undefined) { return '\u2014'; }
    if (typeof v === 'string' && v.trim() === '') { return '\u2014'; }
    return String(v);
  }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getVal(row, key) {
    var v = row[key];
    if (v === undefined || v === null || v === '') { return null; }
    return v;
  }

  function isPre(row) {
    return row.token_status !== 'trading';
  }

  /* ------------------------------------------------------------------ *
   * 4. THE COMPARATOR (group first, then key inside group)
   * ------------------------------------------------------------------ */

  function compare(a, b) {
    var pa = a.token_status === 'trading' ? 1 : 0;
    var pb = b.token_status === 'trading' ? 1 : 0;
    if (pa !== pb) { return pa - pb; }          // pre-token group first, always
    // then the chosen key inside the group
    var av = getVal(a, STATE.sortKey), bv = getVal(b, STATE.sortKey);
    if (av === null && bv === null) { return 0; }
    if (av === null) { return 1; }
    if (bv === null) { return -1; }
    if (typeof av === 'number' && typeof bv === 'number') { return (av - bv) * STATE.sortDir; }
    var as = String(av).toLowerCase(), bs = String(bv).toLowerCase();
    if (as < bs) { return -1 * STATE.sortDir; }
    if (as > bs) { return 1 * STATE.sortDir; }
    return 0;
  }

  /* ------------------------------------------------------------------ *
   * 5. SELECT / SORT
   * ------------------------------------------------------------------ */

  function matchesFilter(row, f) {
    if (f.status && row.token_status !== f.status) { return false; }
    if (f.category && row.category !== f.category) { return false; }
    if (f.band && row.tvl_band !== f.band) { return false; }
    if (f.q) {
      var q = String(f.q).toLowerCase();
      var hay = String(row.name) + ' ' + String(row.category) + ' ' +
                String(row.token_status) + ' ' + String(row.tvl_band);
      if (hay.toLowerCase().indexOf(q) === -1) { return false; }
    }
    return true;
  }

  function selected() {
    var out = [];
    for (var i = 0; i < ROWS.length; i++) {
      if (matchesFilter(ROWS[i], STATE.filter)) { out.push(ROWS[i]); }
    }
    out.sort(compare);
    return out;
  }

  function allSorted() {
    var out = ROWS.slice();
    out.sort(compare);
    return out;
  }

  /* ------------------------------------------------------------------ *
   * 6. RENDER — money / DOM plumbing
   * ------------------------------------------------------------------ */

  function h(tag, cls, txt) {
    var el = document.createElement(tag);
    if (cls) { el.className = cls; }
    if (txt !== undefined && txt !== null) { el.textContent = String(txt); }
    return el;
  }

  function clear(node) {
    while (node.firstChild) { node.removeChild(node.firstChild); }
  }

  function sparkCell(values) {
    var wrap = h('div', 'spark');
    if (!values || !values.length) {
      wrap.textContent = '\u2014';
      return wrap;
    }
    var max = values[0];
    for (var i = 1; i < values.length; i++) { if (values[i] > max) { max = values[i]; } }
    if (max <= 0) { max = 1; }
    for (var j = 0; j < values.length; j++) {
      var t = h('i', 'tick');
      t.style.height = Math.max(1, Math.round((values[j] / max) * 14)) + 'px';
      wrap.appendChild(t);
    }
    return wrap;
  }

  function oddsBar(v) {
    var wrap = h('span', 'oddsbar');
    var fill = h('i', 'oddsfill');
    var p = Math.max(0, Math.min(100, Math.round((v || 0) * 100)));
    fill.style.width = p + '%';
    wrap.appendChild(fill);
    var lab = h('span', 'oddslab', (v === null || v === undefined) ? '\u2014' : Number(v).toFixed(2));
    wrap.appendChild(lab);
    return wrap;
  }

  /* ------------------------------------------------------------------ *
   * 8. VIEWS
   * ------------------------------------------------------------------ */

  /* Remove any tab bar this file may have built previously, so index.html's
     own #tabs stays the only tab bar on the page. Never creates tab markup. */
  function dropLegacyTabBars() {
    var stray = document.querySelectorAll(
      '#radar-root div.topbar, #radar-root nav.tabs, #radar-root div.tabs, ' +
      '.radar-root div.topbar, .radar-root nav.tabs, .radar-root div.tabs');
    for (var i = 0; i < stray.length; i++) {
      var node = stray[i];
      if (node.parentNode) { node.parentNode.removeChild(node); }
    }
  }

  /* Delegated click handling on the tab bar that already exists in index.html. */
  function bindTabs() {
    var bar = document.getElementById('tabs');
    if (!bar) { return false; }               // no #tabs -> caller renders 'board'
    if (bar.getAttribute('data-bound') === '1') { syncTabs(bar); return true; }
    bar.setAttribute('data-bound', '1');
    bar.addEventListener('click', function (ev) {
      var el = ev.target;
      while (el && el !== bar && !el.getAttribute) { el = el.parentNode; }
      if (!el || el === bar || !el.getAttribute) { return; }
      var view = el.getAttribute('data-view');
      if (!view) { return; }
      STATE.view = view;
      syncTabs(bar);
      render();
    }, false);
    syncTabs(bar);
    return true;
  }

  /* Put 'on' on the button matching STATE.view, take it off its siblings. */
  function syncTabs(bar) {
    var buts = bar.querySelectorAll('[data-view]');
    for (var i = 0; i < buts.length; i++) {
      var active = buts[i].getAttribute('data-view') === STATE.view;
      buts[i].className = active ? 'on' : '';
      buts[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  function integrityStrip(sorted) {
    var pre = 0, trading = 0;
    for (var i = 0; i < sorted.length; i++) {
      if (isPre(sorted[i])) { pre++; } else { trading++; }
    }
    var box = h('div', 'integrity');
    var lines = [
      'self-check: ' + pre + ' pre-token rows carry a rank on the board',
      'self-check: ' + trading + ' trading rows excluded from ranking (reference only)',
      'watchlist rule: protocols that still record no token and are not a wrapped or staked form of a traded one'
    ];
    for (var j = 0; j < lines.length; j++) {
      box.appendChild(h('div', 'chk', lines[j]));
    }
    return box;
  }

  function radarStrip(sorted) {
    var box = h('div', 'radar');
    var maxv = 0;
    for (var i = 0; i < sorted.length; i++) {
      var s = Math.pow(Math.max(0, sorted[i].implied_value_usd || 0), 0.35);
      if (s > maxv) { maxv = s; }
    }
    if (maxv <= 0) { maxv = 1; }
    var strip = h('div', 'bars');
    var preN = 0, trN = 0;
    for (var j = 0; j < sorted.length; j++) {
      var row = sorted[j];
      var sc = Math.pow(Math.max(0, row.implied_value_usd || 0), 0.35);
      var bar = h('span', 'bar ' + (isPre(row) ? 'pre-token' : 'trading'));
      bar.style.height = Math.max(2, Math.round((sc / maxv) * 46)) + 'px';
      bar.title = row.name + ' \u2014 ' + money(row.implied_value_usd);
      strip.appendChild(bar);
      if (isPre(row)) { preN++; } else { trN++; }
    }
    box.appendChild(h('div', 'radarcap',
      strip.childNodes.length + ' bars \u2014 teal = pre-token (' + preN + '), blue = trading (' + trN + '), height = pow(implied_value_usd, 0.35)'));
    box.appendChild(strip);
    return box;
  }

  function scatterTrading(sorted) {
    var W = 520, H = 240, pad = 44;
    var pts = [];
    for (var i = 0; i < sorted.length; i++) {
      if (sorted[i].token_status === 'trading' &&
          sorted[i].tvl_usd > 0 && sorted[i].implied_value_usd > 0) {
        pts.push({
          x: Math.log(sorted[i].tvl_usd) / Math.LN10,
          y: Math.log(sorted[i].implied_value_usd) / Math.LN10,
          name: sorted[i].name
        });
      }
    }
    var box = h('div', 'scatter');
    box.appendChild(h('div', 'scap', 'trading rows only \u2014 log10(tvl_usd) vs log10(implied_value_usd), dashed = fitted line'));
    if (!pts.length) {
      box.appendChild(h('div', 'empty', '\u2014'));
      return box;
    }
    var minX = pts[0].x, maxX = pts[0].x, minY = pts[0].y, maxY = pts[0].y;
    for (var k = 1; k < pts.length; k++) {
      if (pts[k].x < minX) { minX = pts[k].x; }
      if (pts[k].x > maxX) { maxX = pts[k].x; }
      if (pts[k].y < minY) { minY = pts[k].y; }
      if (pts[k].y > maxY) { maxY = pts[k].y; }
    }
    if (maxX - minX < 0.5) { maxX = minX + 0.5; }
    if (maxY - minY < 0.5) { maxY = minY + 0.5; }

    // least-squares fit y = a + b x
    var n = pts.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (var m = 0; m < n; m++) {
      sx += pts[m].x; sy += pts[m].y; sxx += pts[m].x * pts[m].x; sxy += pts[m].x * pts[m].y;
    }
    var denom = (n * sxx - sx * sx);
    var b = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
    var a = (sy - b * sx) / n;

    function px(x) { return pad + ((x - minX) / (maxX - minX)) * (W - pad - 12); }
    function py(y) { return (H - pad) - ((y - minY) / (maxY - minY)) * (H - pad - 12); }

    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.setAttribute('class', 'plot');

    function line(x1, y1, x2, y2, cls) {
      var l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l.setAttribute('x1', x1); l.setAttribute('y1', y1);
      l.setAttribute('x2', x2); l.setAttribute('y2', y2);
      l.setAttribute('class', cls);
      svg.appendChild(l);
    }
    function text(x, y, s, cls) {
      var t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', x); t.setAttribute('y', y);
      t.setAttribute('class', cls);
      t.textContent = s;
      svg.appendChild(t);
    }

    // axes
    line(pad, H - pad, W - 12, H - pad, 'axis');
    line(pad, 12, pad, H - pad, 'axis');

    // x ticks (2..11 -> 100 .. 100B)
    for (var xt = 2; xt <= 11; xt++) {
      var xx = px(xt);
      if (xx < pad - 1 || xx > W - 12) { continue; }
      line(xx, 12, xx, H - pad, 'grid');
      text(xx - 8, H - pad + 14, powLabel(xt), 'tick');
    }
    // y ticks
    for (var yt = 2; yt <= 11; yt++) {
      var yy = py(yt);
      if (yy > H - pad + 1 || yy < 12) { continue; }
      line(pad, yy, W - 12, yy, 'grid');
      text(4, yy + 4, powLabel(yt), 'tick');
    }

    // fitted dashed line across the x-range
    var yA = a + b * minX, yB = a + b * maxX;
    line(px(minX), py(yA), px(maxX), py(yB), 'fit');

    for (var p = 0; p < pts.length; p++) {
      var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', px(pts[p].x));
      c.setAttribute('cy', py(pts[p].y));
      c.setAttribute('r', 4);
      c.setAttribute('class', 'dot');
      var ti = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      ti.textContent = pts[p].name;
      c.appendChild(ti);
      svg.appendChild(c);
    }

    text(W / 2 - 40, H - 6, 'tvl_usd (log10)', 'axlab');
    text(6, 10, 'implied (log10)', 'axlab');
    box.appendChild(svg);
    return box;
  }

  function powLabel(e) {
    var names = { 3: '1K', 6: '1M', 9: '1B', 12: '1T' };
    if (names[e]) { return names[e]; }
    return '1e' + e;
  }

  function boardView(root) {
    var sorted = allSorted();
    root.appendChild(integrityStrip(sorted));
    root.appendChild(radarStrip(sorted));
    root.appendChild(scatterTrading(sorted));

    var pre = 0, trading = 0;
    for (var i = 0; i < sorted.length; i++) { if (isPre(sorted[i])) { pre++; } else { trading++; } }

    var count = h('div', 'countline',
      pre + ' pre-token protocols ranked above; ' + trading + ' trading protocols below');
    root.appendChild(count);

    var wrap = h('div', 'tablewrap');
    var table = h('table', 'board');
    var thead = h('thead');
    var trh = h('tr');
    var cols = [
      { k: 'rank', label: '#' },
      { k: 'name', label: 'name' },
      { k: 'category', label: 'category' },
      { k: 'token_status', label: 'stage' },
      { k: 'tvl_usd', label: 'tvl_usd' },
      { k: 'tvl_band', label: 'tvl_band' },
      { k: 'change_7d', label: 'change_7d' },
      { k: 'age_days', label: 'age_days' },
      { k: 'token_odds', label: 'token_odds' },
      { k: 'odds_peers', label: 'odds_peers' },
      { k: 'implied_value_usd', label: 'implied_value_usd' },
      { k: 'chain_count', label: 'chain_count' },
      { k: 'spark', label: 'spark' }
    ];
    for (var c = 0; c < cols.length; c++) {
      (function (col) {
        var th = h('th');
        var arrow = STATE.sortKey === col.k ? (STATE.sortDir < 0 ? ' \u25bc' : ' \u25b2') : '';
        th.textContent = col.label + arrow;
        if (col.k !== 'spark') {
          th.className = 'sortable';
          th.onclick = function () { toggleSort(col.k); };
        }
        trh.appendChild(th);
      })(cols[c]);
    }
    thead.appendChild(trh);
    table.appendChild(thead);

    var tbody = h('tbody');
    var lastPre = -1;
    for (var r = 0; r < sorted.length; r++) { if (isPre(sorted[r])) { lastPre = r; } }

    for (var s = 0; s < sorted.length; s++) {
      var row = sorted[s];
      tbody.appendChild(rowTr(row, s));

      if (s === lastPre && sorted.length - 1 > lastPre) {
        var sep = h('tr', 'groupline');
        var td = h('td');
        td.setAttribute('colspan', String(cols.length));
        td.textContent = 'trading \u2014 already has a token, listed below for reference only';
        td.className = 'grouplinecell';
        sep.appendChild(td);
        tbody.appendChild(sep);
      }
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    root.appendChild(wrap);
  }

  function rowTr(row, idx) {
    var tr = h('tr', 'row ' + (isPre(row) ? 'pre-token' : 'trading'));
    tr.appendChild(td(row.rank, 'num'));
    tr.appendChild(td(row.name, 'name'));
    tr.appendChild(td(row.category));
    var st = h('td');
    var chip = h('span', 'chip ' + (isPre(row) ? 'pre-token' : 'trading'), row.token_status);
    st.appendChild(chip);
    tr.appendChild(st);
    tr.appendChild(td(money(row.tvl_usd), 'num'));
    tr.appendChild(td(dash(row.tvl_band)));
    var chg = h('td', 'num ' + (row.change_7d > 0 ? 'up' : (row.change_7d < 0 ? 'down' : '')));
    chg.textContent = pct(row.change_7d);
    tr.appendChild(chg);
    tr.appendChild(td(row.age_days === null || row.age_days === undefined ? '\u2014' : row.age_days, 'num'));
    var od = h('td', 'num');
    od.appendChild(oddsBar(row.token_odds));
    tr.appendChild(od);
    tr.appendChild(td(row.odds_peers, 'num'));
    tr.appendChild(td(money(row.implied_value_usd), 'num strong'));
    tr.appendChild(td(row.chain_count, 'num'));
    var sp = h('td');
    sp.appendChild(sparkCell(row.spark));
    tr.appendChild(sp);
    return tr;
  }

  function td(v, cls) {
    var el = h('td', cls || '');
    if (v === null || v === undefined || v === '') {
      el.textContent = '\u2014';
    } else {
      el.textContent = String(v);
    }
    return el;
  }

  function toggleSort(key) {
    if (STATE.sortKey === key) {
      STATE.sortDir = -STATE.sortDir;
    } else {
      STATE.sortKey = key;
      STATE.sortDir = TEXT_KEYS.indexOf(key) !== -1 ? 1 : -1;
    }
    render();
  }

  /* ---------------------------- detail ----------------------------- */

  function farmSteps(row) {
    var cat = row.category;
    var stage = row.token_status;
    var steps = [];

    steps.push('Confirm on-chain that ' + row.name + ' still records no token (' + stage +
      ') and is not a wrapped or staked form of a traded one; log the check date.');

    steps.push('Register a burner wallet per chain; ' + row.name + ' spans ' + row.chain_count +
      ' chain(s) and each one may snapshot separately.');

    var byCat = {
      dex: 'Provide two-sided liquidity on the deepest pool, then route one swap per day through it to build fee volume.',
      lending: 'Supply and borrow a small amount, loop it twice, then repay — market participation is what snapshots score.',
      yield: 'Deposit into the flagship vault and keep the position open across at least two weekly snapshots.',
      bridge: 'Move a small amount both directions across the bridge so both endpoints see inbound and outbound volume.',
      l2: 'Deploy a trivial contract and make one state-changing call per day to hold a real address on the network.',
      perps: 'Open a small long and short, close both same day, and repeat weekly to accumulate volume.',
      oracle: 'Consume the price feed from your own contract and post at least one update per epoch if permissionless.',
      restaking: 'Restake a small LST, delegate to a node operator, and keep it slashed-safe across the epoch boundary.',
      'liquid-staking': 'Verify whether this is a wrapped/staked form of a traded token; if it is, treat it as already held and skip.',
      nft: 'Mint from the public or allowlist phase and hold — mints are the measurable action here.',
      infra: 'Run a light client or node for one week and submit the participation record.',
      cex: 'Already has a token; only use it as a funding rail, never as a ranking candidate.'
    };
    steps.push(byCat[cat] || 'Participate in the protocol\u2019s main action weekly and keep the address active.');

    steps.push('Check the eligibility snapshot window yourself (age_days = ' + row.age_days +
      '); a wallet created after the snapshot cannot score, so act early.');

    steps.push('Track odds (' + num(row.token_odds) + ' across ' + row.odds_peers +
      ' peers) and implied value (' + money(row.implied_value_usd) +
      ') — rotate effort to the highest implied value per unit of gas.');

    steps.push('Forge no identity: one burner wallet, no temp email, no referral farming. Repeat the action, not the identity.');

    return steps;
  }

  function peerTable(row) {
    var peers = [];
    for (var i = 0; i < ROWS.length; i++) {
      if (ROWS[i].category === row.category && ROWS[i] !== row) { peers.push(ROWS[i]); }
    }
    peers.sort(compare);
    var table = h('table', 'peers');
    var thead = h('thead');
    var trh = h('tr');
    var labs = ['name', 'stage', 'tvl_usd', 'implied_value_usd'];
    for (var j = 0; j < labs.length; j++) { trh.appendChild(h('th', '', labs[j])); }
    thead.appendChild(trh);
    table.appendChild(thead);
    var tb = h('tbody');
    if (!peers.length) {
      var e = h('tr');
      var etd = h('td', 'dim', '\u2014');
      etd.setAttribute('colspan', '4');
      e.appendChild(etd);
      tb.appendChild(e);
    } else {
      for (var k = 0; k < peers.length; k++) {
        var p = peers[k];
        var tr = h('tr', isPre(p) ? 'pre-token' : 'trading');
        tr.appendChild(td(p.name));
        tr.appendChild(td(p.token_status));
        tr.appendChild(td(money(p.tvl_usd), 'num'));
        tr.appendChild(td(money(p.implied_value_usd), 'num strong'));
        tb.appendChild(tr);
      }
    }
    table.appendChild(tb);
    return table;
  }

  function detailView(root) {
    var sorted = allSorted();
    var row = null;
    for (var i = 0; i < sorted.length; i++) {
      if (isPre(sorted[i])) { row = sorted[i]; break; }
    }
    if (!row) { row = sorted[0]; }

    root.appendChild(integrityStrip(sorted));

    var card = h('div', 'detail');
    card.appendChild(h('h2', '', row.name + ' \u2014 ' + row.category + ' \u2014 ' + row.token_status));

    var dl = h('div', 'kv');
    var keys = ['rank', 'name', 'category', 'token_status', 'tvl_usd', 'tvl_band', 'change_7d',
                'age_days', 'token_odds', 'odds_peers', 'implied_value_usd', 'chain_count', 'spark'];
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      var v = row[key];
      var shown;
      if (key === 'tvl_usd' || key === 'implied_value_usd') { shown = money(v); }
      else if (key === 'change_7d') { shown = pct(v); }
      else if (key === 'spark') { shown = (v && v.length) ? v.join(', ') : '\u2014'; }
      else { shown = dash(v); }
      var kvrow = h('div', 'kvrow');
      kvrow.appendChild(h('span', 'kvk', key));
      kvrow.appendChild(h('span', 'kvv', shown));
      dl.appendChild(kvrow);
    }
    card.appendChild(dl);
    root.appendChild(card);

    var fs = h('div', 'farmsteps');
    fs.appendChild(h('h3', '', 'farm steps'));
    var ol = h('ol');
    var steps = farmSteps(row);
    for (var s = 0; s < steps.length; s++) { ol.appendChild(h('li', '', steps[s])); }
    fs.appendChild(ol);
    root.appendChild(fs);

    var pw = h('div', 'peerwrap');
    pw.appendChild(h('h3', '', 'peers in ' + row.category));
    pw.appendChild(peerTable(row));
    root.appendChild(pw);
  }

  /* --------------------------- filtered ---------------------------- */

  function uniq(field) {
    var seen = {}, out = [];
    for (var i = 0; i < ROWS.length; i++) {
      var v = ROWS[i][field];
      if (v !== undefined && v !== null && !seen[v]) { seen[v] = 1; out.push(v); }
    }
    out.sort();
    return out;
  }

  function filterControls(root) {
    var box = h('div', 'controls');

    function select(label, field, value, opts) {
      var w = h('label', 'ctl');
      w.appendChild(h('span', 'ctlab', label));
      var sel = h('select');
      var o0 = h('option', '', 'all');
      o0.value = '';
      sel.appendChild(o0);
      for (var i = 0; i < opts.length; i++) {
        var o = h('option', '', opts[i]);
        o.value = opts[i];
        if (opts[i] === value) { o.selected = true; }
        sel.appendChild(o);
      }
      sel.onchange = function () {
        STATE.filter[field] = sel.value;
        render();
      };
      w.appendChild(sel);
      return w;
    }

    box.appendChild(select('stage', 'status', STATE.filter.status, ['pre-token', 'trading']));
    box.appendChild(select('category', 'category', STATE.filter.category, uniq('category')));
    box.appendChild(select('tvl_band', 'band', STATE.filter.band, uniq('tvl_band')));

    var qw = h('label', 'ctl');
    qw.appendChild(h('span', 'ctlab', 'query'));
    var input = h('input');
    input.type = 'text';
    input.value = STATE.filter.q || '';
    input.setAttribute('placeholder', 'name / category');
    input.oninput = function () {
      STATE.filter.q = input.value;
      render();
    };
    qw.appendChild(input);
    box.appendChild(qw);

    var reset = h('button', 'reset', 'reset');
    reset.onclick = function () {
      STATE.filter = { status: '', category: '', band: '', q: '' };
      render();
    };
    box.appendChild(reset);

    root.appendChild(box);
  }

  function categoryPanel(root) {
    var counts = {};
    var order = [];
    for (var i = 0; i < ROWS.length; i++) {
      var r = ROWS[i];
      if (!isPre(r)) { continue; }
      if (!counts[r.category]) { counts[r.category] = 0; order.push(r.category); }
      counts[r.category]++;
    }
    order.sort();
    var panel = h('div', 'catpanel');
    panel.appendChild(h('h3', '', 'pre-token per category'));
    var ul = h('ul', 'cats');
    if (!order.length) {
      ul.appendChild(h('li', 'dim', '\u2014'));
    } else {
      for (var j = 0; j < order.length; j++) {
        ul.appendChild(h('li', '', order[j] + ' \u2014 ' + counts[order[j]]));
      }
    }
    panel.appendChild(ul);
    root.appendChild(panel);
  }

  function filteredView(root) {
    var sorted = selected();
    root.appendChild(integrityStrip(allSorted()));
    filterControls(root);
    categoryPanel(root);

    var pre = 0, trading = 0;
    for (var i = 0; i < sorted.length; i++) { if (isPre(sorted[i])) { pre++; } else { trading++; } }
    root.appendChild(h('div', 'countline',
      pre + ' pre-token protocols ranked above; ' + trading + ' trading protocols below'));

    var tiles = h('div', 'tiles');
    var lastPre = -1;
    for (var r = 0; r < sorted.length; r++) { if (isPre(sorted[r])) { lastPre = r; } }
    for (var s = 0; s < sorted.length; s++) {
      var row = sorted[s];
      var tile = h('div', 'tile ' + (isPre(row) ? 'pre-token' : 'trading'));
      tile.appendChild(h('div', 'tname', row.name));
      tile.appendChild(h('div', 'tcat', dash(row.category) + ' \u2014 ' + dash(row.tvl_band)));
      tile.appendChild(h('div', 'tstage', dash(row.token_status)));
      tile.appendChild(h('div', 'tval', money(row.implied_value_usd)));
      tiles.appendChild(tile);
      if (s === lastPre && sorted.length - 1 > lastPre) {
        var sep = h('div', 'groupline');
        sep.textContent = 'trading \u2014 already has a token, listed below for reference only';
        tiles.appendChild(sep);
      }
    }
    if (!sorted.length) {
      tiles.appendChild(h('div', 'empty', '\u2014'));
    }
    root.appendChild(tiles);
  }

  /* ------------------------------------------------------------------ *
   * 9. ROOT RENDER
   * ------------------------------------------------------------------ */

  function rootNode() {
    var el = document.getElementById('main');
    if (!el) {
      el = h('main');
      (document.body || document.documentElement).appendChild(el);
    }
    return el;
  }

  /* ---------------------------------------------------------------- *
   * METHOD VIEW - explains how the ranking was produced. Keyed rows come
   * from method.js (window.METHOD) if it loaded; otherwise a one-line
   * notice is shown. No CSS lives in here: grading is exposed only as the
   * class names grade-measured / grade-weak / grade-not-measurable.
   * ---------------------------------------------------------------- */
  function renderMethod(root, DATA) {
    if (typeof window.METHOD !== 'function') {
      root.appendChild(h('p', 'mnote', 'method.js not loaded'));
      return;
    }

    var out = window.METHOD(DATA) || {};
    var rows = out.rows || [];

    root.appendChild(h('div', 'mheadline', dash(out.headline)));

    for (var i = 0; i < rows.length; i++) {
      var item = rows[i] || {};
      var grade = item.grade || 'not-measurable';
      var line = h('div', 'mrow grade-' + grade);

      line.appendChild(h('span', 'mlabel', dash(item.label)));
      line.appendChild(h('span', 'mvalue', dash(item.value)));
      line.appendChild(h('span', 'mnote', dash(item.note)));

      root.appendChild(line);
    }
  }

  function render() {
    var root = rootNode();
    root.innerHTML = '';                      // drop the "Loading board..." placeholder
    root.className = 'radar-root view-' + STATE.view;
    dropLegacyTabBars();
    if (!bindTabs()) { STATE.view = 'board'; }   // no #tabs in the page -> board only
    if (STATE.view === 'detail') {
      detailView(root);
    } else if (STATE.view === 'filtered') {
      filteredView(root);
    } else if (STATE.view === 'method') {
      renderMethod(root, DATA);
    } else {
      boardView(root);
    }
    root.setAttribute('aria-busy', 'false');
  }

  function boot() {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', render, false);
    } else {
      render();
    }
  }

  window.__RADAR_RENDER__ = render;
  window.__RADAR_STATE__ = STATE;
  window.__RADAR_COMPARE__ = compare;
  window.__RADAR_MONEY__ = money;

  boot();
})();
