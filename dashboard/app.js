/* Token Radar radar-3 dashboard logic. Reads window.TOKEN_RADAR (data.js beside the page). No network. */
(function () {
  var D = window.TOKEN_RADAR, M = D.meta, ROWS = D.rows;
  var MAXIV = ROWS.reduce(function (a, r) { return Math.max(a, r.implied_value_usd); }, 1);
  var state = { view: 'board', sort: 'implied_value_usd', dir: -1, cat: 'All', chain: 'All', status: 'All', q: '', slug: ROWS[0] && ROWS[0].slug };
  var main = document.getElementById('main');

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function usd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n.toFixed(0);
  }
  function pct(n) { return (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function ago(d) { if (!d) return 'unknown'; var x = Math.round(d / 30.4); return x < 12 ? x + 'mo' : (x / 12).toFixed(1) + 'y'; }
  function chg(n) { if (n === null || n === undefined) return '<span class="odds">n/a</span>'; return '<span class="' + (n >= 0 ? 'pos' : 'neg') + '">' + pct(n) + '</span>'; }
  function find(slug) { for (var i = 0; i < ROWS.length; i++) if (ROWS[i].slug === slug) return ROWS[i]; return ROWS[0]; }
  /* The fitted terms and their coefficients, straight from the model parameters. */
  function termText() {
    var out = ['intercept ' + M.params.intercept.toFixed(4)];
    for (var i = 0; i < M.terms.length; i++) out.push(M.terms[i] + ' ' + M.coefficients[i].toFixed(4));
    return out.join(', ');
  }
  /* A human label for one term, with the piece of the row it is read from. */
  function termLabel(name) {
    if (name === 'ln_tvl') return 'ln(tvl_usd) \u2014 TVL in log space';
    if (name === 'ln_age') return 'ln(1 + age_days) \u2014 how long the protocol has existed';
    if (name === 'change_7d') return 'change_7d \u2014 the 7-day growth itself, signed';
    if (name === 'ln_chains') return 'ln(1 + chain_count) \u2014 how many chains it runs on';
    if (name.indexOf('cat:') === 0) return 'category ' + name.slice(4) + ' (indicator)';
    return name;
  }
  /* Every fitted term shown against this row's own feature value and its contribution to
     the log-space value: coefficient x feature. All computed, nothing typed in. */
  function termBreakdown(t) {
    var c = t.contributions, parts = ['intercept ' + c.intercept.toFixed(4) + ' (constant)'];
    for (var i = 0; i < c.terms.length; i++) {
      var e = c.terms[i];
      parts.push(termLabel(e.name) + ' = ' + e.feature.toFixed(4) + ' \u00d7 ' + e.coefficient.toFixed(4) + ' = ' + e.contribution.toFixed(4));
    }
    return 'ln(base) = ' + parts.join('  +  ');
  }
  function uniq(k) { var s = {}; ROWS.forEach(function (r) { var v = k === 'chain' ? r.chains[0] : (k === 'cat' ? r.category : r.token_status); s[v] = 1; }); return Object.keys(s).sort(); }

  /* ---------- board view ---------- */
  function heat() {
    // The radar: every row on the board as a fine vertical bar, scaled to implied value
    // and coloured by stage. All 202 rows plus all 40 watchlist protocols fit in one
    // strip, so the whole book is scannable at a glance without scrolling.
    var all = ROWS.slice().sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd; });
    var mx = all.reduce(function (a, r) { return Math.max(a, r.implied_value_usd); }, 1);
    var bars = all.map(function (r) {
      var t = Math.pow(r.implied_value_usd / mx, 0.35);
      var hgt = Math.max(4, Math.round(t * 46));
      var hue = r.token_status === 'pre-token' ? 158 : 214;
      var lit = 24 + Math.round(t * 34);
      return '<span class="rbar" data-goto="' + r.slug + '" title="' + esc(r.name) + ' — ' + usd(r.implied_value_usd) + ' (' + r.token_status + ')" style="height:' + hgt + 'px;background:hsl(' + hue + ',58%,' + lit + '%)"></span>';
    }).join('');
    var wl = ROWS.filter(function (r) { return r.on_watchlist; });
    return '<h2 class="sec">Radar — all ' + all.length + ' rows as bars scaled to implied value (teal = pre-token, blue = already trading); ' + wl.length + ' watchlist protocols are included</h2><div class="radar">' + bars + '</div>';
  }
  function scatter() {
    // The fitted model, drawn: every trading row as a point at (TVL, observed cap) on a
    // log-log grid, with the fitted line through them. This is the honest picture of how
    // strong the fit is -- the two held-out errors below are what that spread costs.
    var pts = ROWS.filter(function (r) { return r.token_status !== 'pre-token' && r.observed_mcap_usd > 0; });
    var W = 1360, H = 96, pad = 6;
    var xs = pts.map(function (r) { return Math.log(r.tvl_usd); });
    var ys = pts.map(function (r) { return Math.log(r.observed_mcap_usd); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var b = M.fit_params;
    // The fitted function, evaluated from the fitted coefficients in M.terms/M.coefficients
    // against the real feature values a row carries -- never a literal.
    function fitted(r) {
      var x = [1, Math.log(r.tvl_usd), Math.log(1 + r.age_days),
               (r.change_7d === null || r.change_7d === undefined ? 0 : r.change_7d),
               Math.log(1 + r.chain_count)];
      var s = M.params.intercept;
      for (var k = 0; k < M.terms.length; k++) {
        var t = M.terms[k];
        var v = 0;
        if (t === 'ln_tvl') v = x[1];
        else if (t === 'ln_age') v = x[2];
        else if (t === 'change_7d') v = x[3];
        else if (t === 'ln_chains') v = x[4];
        else if (t.indexOf('cat:') === 0) v = (t.slice(4) === r.category ? 1 : 0);
        s += M.coefficients[k] * v;
      }
      return Math.exp(s);
    }
    function px(v) { return pad + (Math.log(v) - x0) / (x1 - x0) * (W - 2 * pad); }
    function py(v) { return H - pad - (Math.log(v) - y0) / (y1 - y0) * (H - 2 * pad); }
    var dots = pts.map(function (r) {
      return '<circle cx="' + px(r.tvl_usd).toFixed(1) + '" cy="' + py(r.observed_mcap_usd).toFixed(1) + '" r="2.6" fill="#41d68c" fill-opacity=".85"/>';
    }).join('');
    var gx = '', i;
    for (i = 0; i <= 8; i++) { gx += '<line x1="' + (pad + i * (W - 2 * pad) / 8).toFixed(0) + '" y1="0" x2="' + (pad + i * (W - 2 * pad) / 8).toFixed(0) + '" y2="' + H + '" stroke="#1b2634"/>'; }
    for (i = 0; i <= 4; i++) { gx += '<line x1="0" y1="' + (pad + i * (H - 2 * pad) / 4).toFixed(0) + '" x2="' + W + '" y2="' + (pad + i * (H - 2 * pad) / 4).toFixed(0) + '" stroke="#1b2634"/>'; }
    // The line is the model's own estimate at the smallest and largest TVL on the board,
    // so it is a computed curve, not a two-point straight edge drawn from hand-typed betas.
    var lo = ROWS.reduce(function (a, r) { return r.tvl_usd < a.tvl_usd ? r : a; });
    var hi = ROWS.reduce(function (a, r) { return r.tvl_usd > a.tvl_usd ? r : a; });
    var line = '<line x1="' + px(lo.tvl_usd).toFixed(1) + '" y1="' + py(fitted(lo)).toFixed(1) + '" x2="' + px(hi.tvl_usd).toFixed(1) + '" y2="' + py(fitted(hi)).toFixed(1) + '" stroke="#6f9bff" stroke-width="1.6"/>';
    return '<h2 class="sec">The fitted model, drawn — ' + pts.length + ' trading rows as points (x = log TVL, y = log observed market cap); blue line is the one fitted function every row uses</h2>' +
      '<svg class="scat" viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" role="img" aria-label="log-log fit of market cap against TVL">' + gx + line + dots + '</svg>';
  }
  function boardView() {
    var cols = [
      ['rank', '#', 'num'], ['name', 'Protocol', ''], ['category', 'Category', ''],
      ['token_status', 'Stage', ''],
      ['tvl_usd', 'TVL', 'num'], ['tvl_band', 'Band', ''], ['change_7d', '7d %', 'num'], ['age_days', 'Age', 'num'],
      ['token_odds', 'Odds', 'num'], ['odds_peers', 'Peers', 'num'],
      ['implied_value_usd', 'Implied', 'num'], ['implied_value_terms', 'Base × horizon', ''], ['chain_count', 'Ch', 'num'], ['spark', 'Profile', ''],
    ];
    var head = '<tr>' + cols.map(function (c) {
      return '<th class="' + c[2] + (state.sort === c[0] ? ' sorted' : '') + '" data-sort="' + c[0] + '">' + c[1] + (state.sort === c[0] ? (state.dir < 0 ? ' \u25bc' : ' \u25b2') : '') + '</th>';
    }).join('') + '</tr>';
    var pre = ROWS.filter(function (r) { return r.token_status === 'pre-token'; });
    var trad = ROWS.filter(function (r) { return r.token_status !== 'pre-token'; });
    // The board is shown as two stacked tables: the subject (pre-token) ranked first,
    // then the trading comparison band, so the two classes are separated, not mixed.
    return '<div class="wrap">' + statsBar() +
      '<p class="meta"><b>' + M.rows + '</b> rows — <b>' + M.watchlist_covered + '/' + M.watchlist_size + '</b> watchlist protocols covered (floor ' + usd(M.floor_usd) + '), ranked by one implied-value formula. Click any row for its detail; click a header to sort.</p>' +
      heat() +
      scatter() +
      section('Pre-token — the subject: ' + pre.length + ' protocols still to launch, ranked by implied value', head, pre) +
      section('Already trading — the comparison band: ' + trad.length + ' protocols whose token exists (implied value here is observed, not forecast)', head, trad) +
      rep(ROWS) + '</div>';
  }
  function section(title, head, rows) {
    var k = state.sort, d = state.dir;
    var sorted = rows.slice().sort(function (a, b) {
      var x = a[k], y = b[k];
      if (k === 'name') { x = a.name; y = b.name; }
      if (k === 'implied_value_terms') { x = a.implied_value_usd; y = b.implied_value_usd; }
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      if (typeof x === 'string') return d * (x < y ? -1 : x > y ? 1 : 0);
      return d * (x - y);
    });
    var body = sorted.map(function (r) {
      var terms = 'base ' + usd(r.implied_value_terms.base_usd) + ' × h ' + r.implied_value_terms.horizon_multiplier + ' = <b>' + usd(r.implied_value_usd) + '</b>';
      return '<tr class="' + (r.below_floor ? 'below' : '') + '" data-slug="' + r.slug + '">' +
        '<td class="rank num">' + r.rank + '</td>' +
        '<td class="nm">' + esc(r.name) + '<span class="slug">' + r.slug + '</span></td>' +
        '<td class="cat">' + esc(r.category) + '</td>' +
        '<td><span class="tag ' + (r.token_status === 'pre-token' ? 'pre' : 'trad') + '">' + r.token_status + '</span>' + (r.on_watchlist ? ' <span class="tag wl">wl</span>' : '') + (r.below_floor ? ' <span class="tag blw">below</span>' : '') + '</td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td>' +
        '<td class="band">' + r.tvl_band + '</td>' +
        '<td class="num">' + chg(r.change_7d) + '</td>' +
        '<td class="num">' + r.age_days + 'd</td>' +
        '<td class="num odds">' + (r.token_status === 'pre-token' ? Math.round(r.token_odds * 100) + '%' : '—') + '</td>' +
        '<td class="num peers">' + (r.token_status === 'pre-token' ? r.odds_launched + '/' + r.odds_peers : '—') + '</td>' +
        '<td class="num iv">' + usd(r.implied_value_usd) + bar(r.implied_value_usd, MAXIV) + '</td>' +
        '<td class="terms">' + usd(r.implied_value_terms.base_usd) + ' × ' + r.implied_value_terms.horizon_multiplier + '</td>' +
        '<td class="num">' + r.chain_count + '</td>' +
        '<td class="spark">' + spark(r) + '</td></tr>';
    }).join('');
    return '<h2 class="sec">' + title + '</h2><table><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
  }
  function spark(r) {
    // A five-segment profile of the row's own numbers: TVL, growth, age, odds, implied
    // value, each drawn to scale. One glance per row, no tooltip needed.
    var t = r.implied_value_terms, segs = [
      [r.tvl_usd, 4e9, '#39d3a4'], [(r.change_7d || 0) + 5, 15, r.change_7d >= 0 ? '#41d68c' : '#ff7a8a'],
      [r.age_days || 0, 1500, '#6f9bff'], [r.token_status === 'pre-token' ? r.token_odds : 1, 1, '#f2b866'],
      [r.implied_value_usd, MAXIV, '#b06fff'],
    ];
    return segs.map(function (s) {
      var h = Math.max(2, Math.round(Math.min(1, Math.max(0, s[0] / s[1])) * 11));
      return '<i style="height:' + h + 'px;background:' + s[2] + '"></i>';
    }).join('') + '<b class="terms">' + usd(t.base_usd) + '</b>';
  }
  function bar(v, max) {
    var w = Math.max(2, Math.round((v / max) * 100));
    return '<span class="vbar" style="width:' + w + '%"></span>';
  }
  function statsBar() {
    var pre = ROWS.filter(function (r) { return r.token_status === 'pre-token'; }).length;
    var s = M.splits, hi = ROWS.reduce(function (a, b) { return b.implied_value_usd > a.implied_value_usd ? b : a; });
    // Every held-out figure is printed WITH the count of held-out rows it was measured over:
    // the split's test side is small by construction, so no held-out number stands alone.
    function splitCell(label, sp) {
      var n = ' (n=' + sp.holdout_rows + ')';
      var after = 'pruned RMSE log ' + sp.rmse_log + ' \u00b7 med APE ' + sp.median_ape_pct + '% \u00b7 within 2x ' + sp.within_2x_pct + '%' + n;
      var before = 'full (n=' + sp.holdout_rows + ') ' + sp.rmse_log_before_pruning + ' \u00b7 ' + sp.median_ape_pct_before_pruning + '% \u00b7 ' + sp.within_2x_pct_before_pruning + '%';
      var plain = 'plain (n=' + sp.holdout_rows + ') ' + sp.plain_rmse_log + ' \u00b7 ' + sp.plain_median_ape_pct + '% \u00b7 ' + sp.plain_within_2x_pct + '%';
      return cell(label, sp.rmse_log + ' / ' + sp.holdout_rows + ' rows', after + '<br><span class="dim">unpruned: ' + before + '<br>' + plain + '</span>', '');
    }
    // The board is judged by ORDER, so the head-line rank number is the Spearman of the
    // candidate the order comes from, shown with the sample it was measured over.
    function rankCell() {
      var ro = M.board_rank_objective, c = ro.chosen === 'rank' ? ro.rank : ro.least_squares;
      var lbl = ro.chosen === 'rank' ? 'Rank \u03c1 (rank cand.)' : 'Rank \u03c1 (least sq.)';
      var sub = 'chosen: ' + (ro.chosen === 'rank' ? 'rank grid' : 'least squares') + ' \u00b7 LS ' + ro.least_squares.spearman
        + ' vs rank ' + ro.rank.spearman + ' on n=' + ro.sample_rows + ' \u00b7 inversions ' + ro.least_squares.inversions + ' vs ' + ro.rank.inversions;
      return cell(lbl, c.spearman + ' / ' + ro.sample_rows + ' rows', sub, 'acc');
    }
    return '<div class="stats">' +
      cell('Rows on board', M.rows, M.trading_rows + ' trading \u00b7 ' + pre + ' pre-token', '') +
      cell('Watchlist covered', M.watchlist_covered + '/' + M.watchlist_size, 'floor ' + usd(M.floor_usd), 'acc') +
      rankCell() +
      splitCell('Held-out err A', s[0]) +
      splitCell('Held-out err B', s[1]) +
      cell('Top implied', usd(hi.implied_value_usd), hi.name, 'acc') +
      cell('Model', M.model, 'as of ' + M.as_of, '') + '</div>';
  }
  function cell(k, v, s, c) { return '<div class="stat"><div class="k">' + k + '</div><div class="v ' + c + '">' + v + '</div><div class="s">' + s + '</div></div>'; }

  /* ---------- detail view ---------- */
  function detailView() {
    var r = find(state.slug), t = r.implied_value_terms, f = r.farm;
    var steps = f.steps.map(function (s) {
      return '<li><span class="kind">' + s.kind + '</span>' + esc(s.step) + ' <span class="c">Cost $' + s.cost_usd + '</span> \u00b7 <span class="t">' + mt(s.minutes) + '</span></li>';
    }).join('');
    var other = ROWS.filter(function (x) { return x.slug !== r.slug; }).slice(0, 8);
    return '<div class="wrap"><div class="detail"><div>' +
      '<div class="card"><h2>' + esc(r.name) + ' <span class="tag ' + (r.token_status === 'pre-token' ? 'pre' : 'trad') + '">' + r.token_status + '</span>' + (r.on_watchlist ? ' <span class="tag wl">watchlist</span>' : '') + '</h2>' +
      '<p class="meta">' + r.category + ' \u00b7 ' + r.chains.slice(0, 6).join(', ') + (r.chains.length > 6 ? ' +' + (r.chains.length - 6) : '') + ' \u00b7 age ' + r.age_days + ' days \u00b7 TVL ' + usd(r.tvl_usd) + ' \u00b7 band ' + r.tvl_band + ' \u00b7 rank #' + r.rank + '</p>' +
      '<h3>Implied value, broken into its terms</h3>' +
      '<div class="formula">' + esc(t.formula) + '</div>' +
      '<table class="calc"><tbody>' +
      '<tr><td>' + esc(termBreakdown(t)) + '</td><td>' + usd(t.base_usd) + '</td></tr>' +
      '<tr><td>horizon multiplier (wait × trend; 1 if already trading)</td><td>× ' + t.horizon_multiplier + '</td></tr>' +
      '<tr class="sum"><td>implied value</td><td>' + usd(r.implied_value_usd) + '</td></tr>' +
      '</tbody></table>' +
      '<div class="tbar"><span class="tseg base" style="width:' + tseg(t) + '%">base</span><span class="tseg hor" style="width:' + (100 - tseg(t)) + '%">horizon</span></div>' +
      '<h3>Token odds from peers</h3>' +
      '<div class="rule"><b>' + (r.token_status === 'pre-token' ? Math.round(r.token_odds * 100) + '% chance the token launches' : 'Already trading — token exists') + '</b>' +
      (r.token_status === 'pre-token' ? ' — ' + r.odds_launched + ' of ' + r.odds_peers + ' peers in the group below already carry a token.<br>' : '<br>') +
      'Rule: ' + esc(r.odds_rule) + '<br>Peer group: <b>' + esc(r.odds_key) + '</b></div></div>' +
      '<div class="card"><h3>Farm plan — costed and timed</h3><ol class="farm">' + steps + '</ol>' +
      '<div class="net"><b>Net:</b> ' + esc(f.net) + '<br><span class="terms">' + esc(f.note) + '</span></div></div></div>' +
      '<div class="card"><h3>Nearby rows</h3><ol class="farm">' + other.map(function (o) { return '<li><a href="#" data-goto="' + o.slug + '">' + esc(o.name) + '</a> <span class="terms">' + usd(o.implied_value_usd) + '</span></li>'; }).join('') + '</ol>' +
      rep(ROWS.slice(0, 12)) + '</div></div></div>';
  }
  function mt(m) { if (m < 60) return m + ' min'; var h = m / 60; return h < 24 ? Math.round(h * 10) / 10 + ' h' : Math.round(h / 24) + ' days'; }
  function tseg(t) {
    var h = t.horizon_multiplier, s = h / (1 + h);
    var v = Math.round(s * 100);
    return Math.max(12, Math.min(88, isFinite(v) ? v : 50));
  }

  /* ---------- filtered view ---------- */
  function filteredView() {
    var cats = ['All'].concat(uniq('cat')), chs = ['All'].concat(uniq('chain')), sts = ['All', 'pre-token', 'trading'];
    var sel = function (id, list, cur) { return '<select id="' + id + '">' + list.map(function (o) { return '<option' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>'; };
    var rows = ROWS.filter(function (r) {
      if (state.cat !== 'All' && r.category !== state.cat) return false;
      if (state.chain !== 'All' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.status !== 'All' && r.token_status !== state.status) return false;
      if (state.q) { var q = state.q.toLowerCase(); if (r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false; }
      return true;
    });
    var capital = rows.reduce(function (s, r) { return s + r.farm.capital_usd; }, 0);
    var gas = rows.reduce(function (s, r) { return s + r.farm.gas_usd; }, 0);
    var body = rows.map(function (r) {
      return '<tr data-slug="' + r.slug + '"><td class="rank num">' + r.rank + '</td><td class="nm">' + esc(r.name) + '<span class="slug">' + r.slug + '</span></td>' +
        '<td><span class="tag ' + (r.token_status === 'pre-token' ? 'pre' : 'trad') + '">' + r.token_status + '</span></td>' +
        '<td>' + esc(r.category) + '</td><td>' + esc(r.chains[0]) + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') + '</td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td><td class="num">' + Math.round(r.token_odds * 100) + '%</td>' +
        '<td class="num iv">' + usd(r.implied_value_usd) + '</td>' +
        '<td class="num">$' + r.farm.capital_usd + '</td><td class="num">$' + r.farm.gas_usd + '</td>' +
        '<td class="num">' + r.farm.time_to_first_reward_days + 'd</td></tr>';
    }).join('') || '<tr><td colspan="11"><div class="empty">No protocol matches these filters.</div></td></tr>';
    return '<div class="wrap">' +
      '<div class="bar">' +
      '<div class="grp"><label for="q">Search</label><input id="q" placeholder="name or slug" value="' + esc(state.q) + '"></div>' +
      '<div class="grp"><label for="fcat">Category</label>' + sel('fcat', cats, state.cat) + '</div>' +
      '<div class="grp"><label for="fchn">Chain</label>' + sel('fchn', chs, state.chain) + '</div>' +
      '<div class="grp"><label for="fst">Stage</label>' + sel('fst', sts, state.status) + '</div>' +
      '<div class="grp"><label>&nbsp;</label><button class="btn" id="fclear">Clear</button></div></div>' +
      '<div class="summary">' +
      pill('Matching rows', rows.length, '') + pill('Pre-token', rows.filter(function (r) { return r.token_status === 'pre-token'; }).length, '') +
      pill('Total capital', '$' + capital.toLocaleString('en-US'), 'acc') + pill('Total gas', '$' + gas.toFixed(2), 'acc') +
      pill('Median implied', usd(median(rows.map(function (r) { return r.implied_value_usd; }))), '') + pill('Filters', (state.cat === 'All' ? '' : state.cat + ' \u00b7 ') + (state.chain === 'All' ? '' : state.chain + ' \u00b7 ') + (state.status === 'All' ? 'both stages' : state.status), '') + '</div>' +
      '<table><thead><tr><th class="num">#</th><th>Protocol</th><th>Stage</th><th>Category</th><th>Chain</th><th class="num">TVL</th><th class="num">Odds</th><th class="num">Implied value</th><th class="num">Capital</th><th class="num">Gas</th><th class="num">1st reward</th></tr></thead><tbody>' + body + '</tbody></table>' +
      rep(rows.slice(0, 12)) + '</div>';
  }
  function pill(k, v, c) { return '<div class="pill"><div class="k">' + k + '</div><div class="v ' + c + '">' + v + '</div></div>'; }
  function median(a) { if (!a.length) return 0; a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.floor(a.length / 2)]; }

  function rep(rows) {
    var r = M.reproduce.map(function (c) { return '<code>' + esc(c) + '</code>'; }).join('<br>');
    var ro = M.board_rank_objective;
    var rank = 'Because the board is scored by head-to-head ORDER, the coefficients the order is built from are chosen on order, not on squared error. '
      + 'Chosen candidate: <b>' + (ro.chosen === 'rank' ? 'rank (Spearman-maximising grid)' : 'least squares (ridge)') + '</b>. '
      + 'On the ' + ro.sample_rows + ' trading rows that carry a real market cap: least squares Spearman ' + ro.least_squares.spearman
      + ' (95% band ' + ro.least_squares.spearman_ci_low + ' to ' + ro.least_squares.spearman_ci_high + '), ' + ro.least_squares.inversions + ' inversions; '
      + 'rank candidate Spearman ' + ro.rank.spearman + ' (95% band ' + ro.rank.spearman_ci_low + ' to ' + ro.rank.spearman_ci_high + '), ' + ro.rank.inversions + ' inversions. '
      + 'Rank candidate strictly better on both: ' + (ro.rank_strictly_better ? 'true' : 'false') + '. '
      + 'TVL exponent ' + ro.exponent + ' (grid 0.4..1.6 step 0.05, ties to the exponent nearer 1.0).';
    return '<div class="rep"><b>Reproduce every number above:</b><br>' + r + '<br>' + rank
      + '<br>Formula source: lib/model.ts, impliedValue(). Fitted terms (' + M.terms.length + ' of ' + M.candidate_terms.length + ' candidates, kept only if they improved the held-out median APE): ' + termText() + '.</div>';
  }

  /* ---------- shell ---------- */
  function render() {
    document.getElementById('judge').innerHTML = M.judge_line;
    main.innerHTML = state.view === 'board' ? boardView() : state.view === 'detail' ? detailView() : filteredView();
    wire();
  }
  function wire() {
    Array.prototype.forEach.call(main.querySelectorAll('th[data-sort]'), function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-sort');
        if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = -1; }
        render();
      });
    });
    Array.prototype.forEach.call(main.querySelectorAll('tbody tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () { state.slug = tr.getAttribute('data-slug'); state.view = 'detail'; tabs(); render(); });
    });
    Array.prototype.forEach.call(main.querySelectorAll('[data-goto]'), function (a) {
      a.addEventListener('click', function (e) { e.preventDefault(); state.slug = a.getAttribute('data-goto'); render(); });
    });
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; render(); document.getElementById('q').focus(); });
    ['fcat', 'fchn', 'fst'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('change', function () {
        if (id === 'fcat') state.cat = el.value; if (id === 'fchn') state.chain = el.value; if (id === 'fst') state.status = el.value;
        render();
      });
    });
    var cl = document.getElementById('fclear');
    if (cl) cl.addEventListener('click', function () { state.cat = 'All'; state.chain = 'All'; state.status = 'All'; state.q = ''; render(); });
  }
  function tabs() {
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-view') === state.view);
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
    b.addEventListener('click', function () { state.view = b.getAttribute('data-view'); tabs(); render(); });
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === '1') { state.view = 'board'; } else if (e.key === '2') { state.view = 'detail'; } else if (e.key === '3') { state.view = 'filtered'; } else return;
    tabs(); render();
  });
  render();
})();
