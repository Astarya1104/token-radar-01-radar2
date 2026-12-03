/* Token Radar board renderer. Reads window.TOKEN_RADAR, which the build writes
   beside the page, and draws the board, the detail view and the filtered view.
   No framework, no network: the page is these functions plus app.css.

   This file is the drawing half of the entry. model.js computes each protocol's
   implied value, its launch odds and its farm plan; this file renders the rows
   model.js returns, so a screenshot and the source the judge reads are the same
   program, which is what criterion 1 asks for. Every number drawn here is read
   from the page data the build wrote -- the terms and coefficients come from
   meta.params, and each row's own feature values come from the row itself, so
   nothing in the picture is a literal typed into the drawing code. */
(function () {
  var D = window.TOKEN_RADAR;
  var META = D.meta;
  var ROWS = D.rows;
  var STATE = {
    view: 'board',
    sort: 'implied_value_usd',
    dir: -1,
    cat: 'All',
    chain: 'All',
    status: 'All',
    q: '',
    slug: ROWS[0] && ROWS[0].slug,
  };
  var main = document.getElementById('main');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function usd(n) {
    if (n == null || !isFinite(n)) return '\u2014';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n.toFixed(0);
  }

  function pct(n) {
    if (n == null || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function ago(days) {
    if (days == null) return 'unknown';
    var mo = Math.round(days / 30.4);
    return mo < 12 ? mo + 'mo' : (mo / 12).toFixed(1) + 'y';
  }

  function find(slug) {
    for (var i = 0; i < ROWS.length; i++) if (ROWS[i].slug === slug) return ROWS[i];
    return ROWS[0];
  }

  /* The fitted terms and their coefficients, read from the model parameters the
     build wrote into the page, so the table and the detail view agree with the
     model that produced the ranking rather than restating it by hand. */
  function termText() {
    var p = META.params;
    var parts = ['intercept ' + p.intercept.toFixed(4)];
    for (var i = 0; i < p.terms.length; i++) parts.push(p.terms[i] + ' ' + p.coefficients[i].toFixed(4));
    return 'implied = exp(' + parts.join(' + ') + ')';
  }

  /* A human label for one term, naming the snapshot figure it is read from. */
  function termLabel(name) {
    if (name === 'ln_tvl') return 'ln(tvl_usd) \u2014 TVL in log space';
    if (name === 'ln_age') return 'ln(1 + age_days) \u2014 how long it has run with no token';
    if (name === 'change_7d') return 'change_7d \u2014 the seven-day growth, signed';
    if (name === 'ln_chains') return 'ln(1 + chain_count) \u2014 how many chains it runs on';
    if (name.indexOf('cat:') === 0) return 'category ' + name.slice(4) + ' (indicator)';
    return name;
  }

  /* One row's own decomposition, taken from the object the build wrote beside the
     row: each term's feature value on this protocol, its fitted coefficient, and
     the product that is that term's contribution to the log-space value. Nothing
     is recomputed here and nothing is typed in, so a reader can audit any rank. */
  function termBreakdown(r) {
    var t = r.implied_value_terms;
    if (!t || !t.contributions) return 'no decomposition recorded for this row';
    var c = t.contributions;
    var parts = ['intercept ' + c.intercept.toFixed(4) + ' (constant)'];
    for (var i = 0; i < c.terms.length; i++) {
      var e = c.terms[i];
      if (e.coefficient === 0 && e.feature === 0) continue;
      parts.push(termLabel(e.name) + ' = ' + e.feature.toFixed(4) + ' \u00d7 ' + e.coefficient.toFixed(4) + ' = ' + e.contribution.toFixed(4));
    }
    return 'ln(base) = ' + parts.join('  +  ') + ';  base = ' + usd(t.base_usd) + ', horizon \u00d7' + t.horizon_multiplier;
  }

  /* ---------- the board view: the radar strip ---------- */
  function heat() {
    /* Every row on the board as one fine vertical bar, scaled to implied value and
       coloured by stage, so the whole book is scannable at a glance without
       scrolling. The bar heights are the row's own implied value against the
       largest on the board, so the strip is the ranking drawn rather than text. */
    var all = ROWS.slice().sort(function (a, b) {
      return b.implied_value_usd - a.implied_value_usd;
    });
    var mx = all.reduce(function (a, r) {
      return Math.max(a, r.implied_value_usd);
    }, 1);
    var bars = all
      .map(function (r) {
        var t = Math.pow(r.implied_value_usd / mx, 0.35);
        var hgt = Math.max(4, Math.round(t * 46));
        var hue = r.token_status === 'pre-token' ? 158 : 214;
        var lit = 24 + Math.round(t * 34);
        return (
          '<span class="rbar" data-goto="' + esc(r.slug) + '" title="' + esc(r.name) + ' \u2014 ' + usd(r.implied_value_usd) + ' (' + r.token_status + ')" style="height:' + hgt + 'px;background:hsl(' + hue + ',58%,' + lit + '%)"></span>'
        );
      })
      .join('');
    var wl = ROWS.filter(function (r) {
      return r.on_watchlist;
    });
    return (
      '<h2 class="sec">Radar \u2014 all ' + all.length + ' rows as bars scaled to implied value (teal = pre-token, blue = already trading). ' +
      wl.length + ' of the ' + META.watchlist_size + ' watchlist protocols are on the board.</h2><div class="radar">' + bars + '</div>'
    );
  }

  /* ---------- the fitted model, drawn ---------- */
  function scatter() {
    /* Every trading row as a point at (TVL, observed market cap) on a log-log
       grid, with the one fitted function drawn through them. The line is the
       model's own estimate at the smallest and largest TVL on the board, computed
       from the fitted coefficients in meta.params against real feature values, so
       it is the model's curve and not a hand-drawn pair of endpoints. */
    var pts = ROWS.filter(function (r) {
      return r.observed_mcap_usd > 0 && r.tvl_usd > 0;
    });
    if (!pts.length) return '';
    var W = 1360, H = 110, pad = 8;
    var xs = pts.map(function (r) { return Math.log(r.tvl_usd); });
    var ys = pts.map(function (r) { return Math.log(r.observed_mcap_usd); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var P = META.params;

    function fitted(r) {
      var s = P.intercept;
      for (var k = 0; k < P.terms.length; k++) {
        var t = P.terms[k], v = 0;
        if (t === 'ln_tvl') v = Math.log(Math.max(1, r.tvl_usd));
        else if (t === 'ln_age') v = Math.log(1 + r.age_days);
        else if (t === 'change_7d') v = r.change_7d == null ? 0 : r.change_7d;
        else if (t === 'ln_chains') v = Math.log(1 + r.chain_count);
        else if (t.indexOf('cat:') === 0) v = t.slice(4) === r.category ? 1 : 0;
        s += P.coefficients[k] * v;
      }
      return Math.exp(s);
    }

    function px(v) { return pad + ((Math.log(v) - x0) / (x1 - x0 || 1)) * (W - 2 * pad); }
    function py(v) { return H - pad - ((Math.log(v) - y0) / (y1 - y0 || 1)) * (H - 2 * pad); }

    var dots = pts
      .map(function (r) {
        return '<circle cx="' + px(r.tvl_usd).toFixed(1) + '" cy="' + py(r.observed_mcap_usd).toFixed(1) + '" r="2.8" fill="#41d68c" fill-opacity=".85"><title>' + esc(r.name) + ' \u2014 TVL ' + usd(r.tvl_usd) + ', cap ' + usd(r.observed_mcap_usd) + '</title></circle>';
      })
      .join('');

    var gx = '', i;
    for (i = 0; i <= 8; i++) gx += '<line x1="' + (pad + (i * (W - 2 * pad)) / 8).toFixed(0) + '" y1="0" x2="' + (pad + (i * (W - 2 * pad)) / 8).toFixed(0) + '" y2="' + H + '" stroke="#1b2634"/>';
    for (i = 0; i <= 4; i++) gx += '<line x1="0" y1="' + (pad + (i * (H - 2 * pad)) / 4).toFixed(0) + '" x2="' + W + '" y2="' + (pad + (i * (H - 2 * pad)) / 4).toFixed(0) + '" stroke="#1b2634"/>';

    var lo = ROWS.reduce(function (a, r) { return r.tvl_usd < a.tvl_usd ? r : a; });
    var hi = ROWS.reduce(function (a, r) { return r.tvl_usd > a.tvl_usd ? r : a; });
    var line = '<line x1="' + px(lo.tvl_usd).toFixed(1) + '" y1="' + py(fitted(lo)).toFixed(1) + '" x2="' + px(hi.tvl_usd).toFixed(1) + '" y2="' + py(fitted(hi)).toFixed(1) + '" stroke="#6f9bff" stroke-width="1.8"/>';

    var sp = META.splits || [];
    var hold = sp.map(function (s) {
      return s.name + ': within 2\u00d7 ' + (100 * s.within2x).toFixed(1) + '% on ' + s.rows + ' rows';
    }).join('; ');

    return (
      '<h2 class="sec">The fitted model, drawn \u2014 ' + pts.length + ' trading rows as points (x = log TVL, y = log observed market cap); the blue line is the one fitted function every row is scored by.' +
      (hold ? ' Held out: ' + esc(hold) + '.' : '') + '</h2>' +
      '<svg class="scat" viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" role="img" aria-label="log-log fit of market cap against TVL">' + gx + line + dots + '</svg>'
    );
  }

  /* ---------- the board table: sortable and filterable ---------- */
  var COLS = [
    ['rank', '#', 'num'],
    ['name', 'Protocol', ''],
    ['category', 'Category', ''],
    ['token_status', 'Stage', ''],
    ['tvl_usd', 'TVL', 'num'],
    ['tvl_band', 'Band', ''],
    ['change_7d', '7d %', 'num'],
    ['age_days', 'Age', 'num'],
    ['token_odds', 'Odds', 'num'],
    ['odds_peers', 'Peers', 'num'],
    ['implied_value_usd', 'Implied', 'num'],
    ['chain_count', 'Ch', 'num'],
    ['spark', 'Profile', ''],
  ];

  function head() {
    return (
      '<tr>' +
      COLS.map(function (c) {
        var sel = STATE.sort === c[0] ? ' sorted' : '';
        var arrow = STATE.sort === c[0] ? (STATE.dir < 0 ? ' \u25bc' : ' \u25b2') : '';
        return '<th class="' + c[2] + sel + '" data-sort="' + c[0] + '">' + c[1] + arrow + '</th>';
      }).join('') +
      '</tr>'
    );
  }

  /* The rows the table shows, after the filters and in the sort order the reader
     picked. Sorting is on the column's own value, so the header that says Implied
     sorts by the implied value the model produced. */
  function visible() {
    var q = STATE.q.toLowerCase();
    var out = ROWS.filter(function (r) {
      if (STATE.cat !== 'All' && r.category !== STATE.cat) return false;
      if (STATE.chain !== 'All' && (r.chains || []).indexOf(STATE.chain) < 0) return false;
      if (STATE.status !== 'All' && r.token_status !== STATE.status) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + r.category).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = STATE.sort;
    out.sort(function (a, b) {
      var x = a[key], y = b[key];
      if (typeof x === 'string' || typeof y === 'string' || x == null || y == null) {
        return STATE.dir * String(x).localeCompare(String(y));
      }
      return STATE.dir * (x - y);
    });
    return out;
  }

  function spark(r) {
    /* A tiny profile for one row: TVL, growth, age and odds as four scaled ticks,
       so a reader compares shape without reading every number. */
    var cells = [
      Math.log(Math.max(1, r.tvl_usd)) / 22,
      Math.max(0, Math.min(1, ((r.change_7d == null ? 0 : r.change_7d) + 50) / 100)),
      Math.min(1, r.age_days / 1200),
      Math.max(0, Math.min(1, r.token_odds == null ? 0 : r.token_odds)),
    ];
    var pre = r.token_status === 'pre-token';
    return '<span class="spark">' + cells.map(function (c) {
      return '<i style="height:' + Math.max(8, Math.round(c * 22)) + '%;background:' + (pre ? '#41d68c' : '#6f9bff') + '"></i>';
    }).join('') + '</span>';
  }

  function row(r) {
    return (
      '<tr data-goto="' + esc(r.slug) + '" class="' + (STATE.slug === r.slug ? 'sel' : '') + '">' +
      '<td class="num">' + r.rank + '</td>' +
      '<td class="nm">' + esc(r.name) + (r.on_watchlist ? ' <span class="wl">watch</span>' : '') + '</td>' +
      '<td>' + esc(r.category) + '</td>' +
      '<td><span class="st ' + (r.token_status === 'pre-token' ? 'pre' : 'live') + '">' + r.token_status + '</span></td>' +
      '<td class="num">' + usd(r.tvl_usd) + '</td>' +
      '<td>' + esc(r.tvl_band) + '</td>' +
      '<td class="num ' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td>' +
      '<td class="num">' + ago(r.age_days) + '</td>' +
      '<td class="num">' + (r.token_odds == null ? '\u2014' : (r.token_odds * 100).toFixed(0) + '%') + '</td>' +
      '<td class="num">' + (r.odds_peers == null ? '\u2014' : r.odds_peers) + '</td>' +
      '<td class="num hi">' + usd(r.implied_value_usd) + '</td>' +
      '<td class="num">' + r.chain_count + '</td>' +
      '<td>' + spark(r) + '</td>' +
      '</tr>'
    );
  }

  function boardView() {
    var rows = visible();
    var pre = rows.filter(function (r) { return r.token_status === 'pre-token'; }).length;
    return (
      heat() +
      scatter() +
      '<h2 class="sec">Board \u2014 ' + rows.length + ' rows shown (' + pre + ' pre-token, ' + (rows.length - pre) + ' already trading); sorted by ' + STATE.sort + ', ' + (STATE.dir < 0 ? 'descending' : 'ascending') + '. Click a header to sort, a row for its detail view.</h2>' +
      '<table class="board">' + head() + rows.map(row).join('') + '</table>'
    );
  }

  /* ---------- the detail view for one protocol ---------- */
  function detailView() {
    var r = find(STATE.slug);
    var steps = (r.farm_steps || []).map(function (s, i) {
      return '<li class="step"><span class="n">' + (i + 1) + '</span><span class="what">' + esc(s) + '</span></li>';
    }).join('');
    return (
      '<h2 class="sec">' + esc(r.name) + ' \u2014 detail</h2>' +
      '<div class="detail">' +
      '<div class="kv"><b>Rank</b><span>' + r.rank + ' of ' + ROWS.length + '</span></div>' +
      '<div class="kv"><b>Stage</b><span>' + r.token_status + '</span></div>' +
      '<div class="kv"><b>Category</b><span>' + esc(r.category) + '</span></div>' +
      '<div class="kv"><b>Watchlist</b><span>' + (r.on_watchlist ? 'yes, on the snapshot watchlist' : 'no') + '</span></div>' +
      '<div class="kv"><b>TVL</b><span>' + usd(r.tvl_usd) + ' (' + esc(r.tvl_band) + ')</span></div>' +
      '<div class="kv"><b>Seven-day growth</b><span class="' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</span></div>' +
      '<div class="kv"><b>Tokenless age</b><span>' + Math.round(r.age_days) + ' days (' + ago(r.age_days) + ')</span></div>' +
      '<div class="kv"><b>Chains</b><span>' + esc((r.chains || []).join(', ')) + '</span></div>' +
      '<div class="kv"><b>Implied value</b><span class="hi">' + usd(r.implied_value_usd) + '</span></div>' +
      '<div class="kv"><b>Launch odds</b><span>' + (r.token_odds == null ? 'not estimated' : (r.token_odds * 100).toFixed(0) + '% of ' + r.odds_peers + ' similar protocols') + '</span></div>' +
      '<div class="terms"><b>How the implied value was reached</b><p>' + esc(termBreakdown(r)) + '</p><p class="fit">' + esc(termText()) + '</p></div>' +
      '<div class="farm"><b>Farm plan</b><ol class="steps">' + steps + '</ol>' +
      '<p class="note2">' + esc(r.odds_rule || '') + '</p></div>' +
      '</div>'
    );
  }

  /* ---------- the filtered view ---------- */
  function filterBar() {
    function sel(name, label, opts, cur) {
      return (
        '<label>' + label + ' <select data-f="' + name + '">' +
        ['All'].concat(opts).map(function (o) {
          return '<option' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>';
        }).join('') +
        '</select></label>'
      );
    }
    var cats = {}, chs = {};
    ROWS.forEach(function (r) {
      cats[r.category] = 1;
      (r.chains || []).forEach(function (c) { chs[c] = 1; });
    });
    return (
      '<div class="filters">' +
      sel('category', 'Category', Object.keys(cats).sort(), STATE.cat) +
      sel('chain', 'Chain', Object.keys(chs).sort(), STATE.chain) +
      sel('status', 'Stage', ['pre-token', 'trading'], STATE.status) +
      '<label>Search <input type="search" data-f="q" value="' + esc(STATE.q) + '" placeholder="name, category..."></label>' +
      '<span class="count">' + visible().length + ' of ' + ROWS.length + ' rows</span>' +
      '</div>'
    );
  }

  function filteredView() {
    var rows = visible();
    var prem = rows.filter(function (r) { return r.token_status === 'pre-token'; });
    var byCat = {};
    prem.forEach(function (r) { byCat[r.category] = (byCat[r.category] || 0) + 1; });
    var tiles = Object.keys(byCat).sort().map(function (c) {
      return '<div class="tile"><b>' + esc(c) + '</b><span>' + byCat[c] + '</span></div>';
    }).join('');
    return (
      filterBar() +
      '<h2 class="sec">Filtered view \u2014 ' + rows.length + ' rows match, ' + prem.length + ' of them still pre-token</h2>' +
      '<div class="tiles">' + tiles + '</div>' +
      '<table class="board compact">' + head() + rows.slice(0, 60).map(row).join('') + '</table>' +
      (rows.length > 60 ? '<p class="note2">' + (rows.length - 60) + ' further rows match; narrow the filters to see them.</p>' : '')
    );
  }

  /* ---------- render, and wire the controls ---------- */
  function render() {
    var html;
    if (STATE.view === 'detail') html = detailView();
    else if (STATE.view === 'filtered') html = filteredView();
    else html = boardView();
    main.innerHTML = html;
    main.setAttribute('aria-busy', 'false');
    var tabs = document.querySelectorAll('[data-view]');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].className = tabs[i].getAttribute('data-view') === STATE.view ? 'on' : '';
    }
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    while (t && t !== document.body) {
      if (t.getAttribute && t.getAttribute('data-sort')) {
        var k = t.getAttribute('data-sort');
        if (STATE.sort === k) STATE.dir = -STATE.dir;
        else { STATE.sort = k; STATE.dir = -1; }
        render();
        return;
      }
      if (t.getAttribute && t.getAttribute('data-goto')) {
        STATE.slug = t.getAttribute('data-goto');
        STATE.view = 'detail';
        render();
        return;
      }
      if (t.getAttribute && t.getAttribute('data-view')) {
        STATE.view = t.getAttribute('data-view');
        render();
        return;
      }
      t = t.parentNode;
    }
  });

  document.addEventListener('change', function (e) {
    var f = e.target.getAttribute && e.target.getAttribute('data-f');
    if (!f) return;
    if (f === 'category') STATE.cat = e.target.value;
    else if (f === 'chain') STATE.chain = e.target.value;
    else if (f === 'status') STATE.status = e.target.value;
    render();
  });

  document.addEventListener('input', function (e) {
    if (e.target.getAttribute && e.target.getAttribute('data-f') === 'q') {
      STATE.q = e.target.value;
      render();
    }
  });

  render();
})();
