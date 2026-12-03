/* board.js - renderer untuk entri bounty make.fun token-radar-01.
   ES5 only: var, function, tanpa arrow, tanpa template literal.
   Data masuk dari window.TOKEN_RADAR (dimuat ../data.js). */
(function () {
  'use strict';

  var STATE = {
    view: 'board',
    sortKey: 'implied_value_usd',
    sortDir: -1,
    selected: null,
    filters: { category: '', chain: '', status: '', q: '' }
  };

  /* ---------------------------------------------------------------- utils */

  function data() {
    var d = window.TOKEN_RADAR;
    if (!d || !d.rows) { return { meta: {}, rows: [] }; }
    return d;
  }

  function esc(v) {
    if (v === null || v === undefined) { return ''; }
    return String(v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  /* $1.23B / $456.7M / $89.0K. Bila pembulatan melimpah (999.96K), naik ke satuan
     berikutnya supaya tidak pernah muncul "1000.0K". */
  function money(v) {
    if (!isNum(v)) { return '\u2014'; }
    var sign = v < 0 ? '-' : '';
    var a = Math.abs(v);
    var units = [[1e12, 'T', 2], [1e9, 'B', 2], [1e6, 'M', 1], [1e3, 'K', 1]];
    for (var i = 0; i < units.length; i++) {
      var div = units[i][0], suf = units[i][1], dp = units[i][2];
      if (a >= div) {
        var txt = (a / div).toFixed(dp);
        if (parseFloat(txt) >= 1000 && i > 0) {
          var up = units[i - 1];
          return sign + '$' + (a / up[0]).toFixed(up[2]) + up[1];
        }
        return sign + '$' + txt + suf;
      }
    }
    return sign + '$' + a.toFixed(2);
  }

  function pct(v) {
    if (!isNum(v)) { return '\u2014'; }
    return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
  }

  function odds(v) {
    if (!isNum(v)) { return '\u2014'; }
    return (v * 100).toFixed(1) + '%';
  }

  function intfmt(v) {
    if (!isNum(v)) { return '\u2014'; }
    return String(Math.round(v));
  }

  function clamp01(v) {
    if (!isNum(v) || v < 0) { return 0; }
    if (v > 1) { return 1; }
    return v;
  }

  function num(v) {
    return isNum(v) ? v : null;
  }

  function el(id) {
    return document.getElementById(id);
  }

  function escAttr(v) {
    return esc(v);
  }

  /* --------------------------------------------------------- fitted model */

  function featureOf(row, name) {
    if (name === 'log_tvl') {
      var t = num(row.tvl_usd);
      return t && t > 0 ? Math.log(t) : 0;
    }
    if (name === 'log_age') {
      var a = num(row.age_days);
      return a && a > 0 ? Math.log(a) : 0;
    }
    if (name === 'chain_count') { return isNum(row.chain_count) ? row.chain_count : 0; }
    if (name === 'change_7d') { return isNum(row.change_7d) ? row.change_7d : 0; }
    if (name === 'watchlist') { return row.on_watchlist ? 1 : 0; }
    if (Object.prototype.hasOwnProperty.call(row, name) && isNum(row[name])) { return row[name]; }
    return 0;
  }

  function fittedLn(row, meta) {
    var p = (meta && meta.params) || {};
    var terms = p.terms || [];
    var coefs = p.coefficients || [];
    var out = isNum(p.intercept) ? p.intercept : 0;
    for (var i = 0; i < terms.length; i++) {
      out += featureOf(row, terms[i]) * (isNum(coefs[i]) ? coefs[i] : 0);
    }
    return out;
  }

  function fittedValue(row, meta) {
    return Math.exp(fittedLn(row, meta));
  }

  /* nilai feature untuk ditampilkan: feature bisa nama terdaftar (log_tvl, log_age)
     atau nama field langsung di row; baris juga bisa membawa nilai mentahnya. */
  function featureDisplay(row, feature) {
    if (!feature) { return '\u2014'; }
    var n;
    if (feature === 'log_tvl') {
      n = num(row.tvl_usd);
      return n && n > 0 ? Math.log(n).toFixed(4) + ' (log ' + money(n) + ')' : '0';
    }
    if (feature === 'log_age') {
      n = num(row.age_days);
      return n && n > 0 ? Math.log(n).toFixed(4) + ' (log ' + intfmt(n) + 'd)' : '0';
    }
    if (feature === 'watchlist') { return row.on_watchlist ? '1' : '0'; }
    n = num(row[feature]);
    if (n !== null) { return String(n); }
    return '\u2014';
  }

  function formulaText(meta) {
    var p = (meta && meta.params) || {};
    var s = 'ln(implied_value_usd) = ' + (isNum(p.intercept) ? p.intercept : 0).toFixed(4);
    var terms = p.terms || [];
    var coefs = p.coefficients || [];
    for (var i = 0; i < terms.length; i++) {
      var c = isNum(coefs[i]) ? coefs[i] : 0;
      s += ' ' + (c < 0 ? '-' : '+') + ' ' + Math.abs(c).toFixed(4) + ' * ' + terms[i];
    }
    return s;
  }

  /* ------------------------------------------------------------ bar radar */

  function radarStrip(meta) {
    var rows = data().rows;
    var maxV = 0;
    var i, v;
    for (i = 0; i < rows.length; i++) {
      v = num(rows[i].implied_value_usd);
      if (v && v > maxV) { maxV = v; }
    }
    if (maxV <= 0) { maxV = 1; }
    var ref = Math.pow(maxV, 0.35);
    var html = '<div class="strip">';
    for (i = 0; i < rows.length; i++) {
      var r = rows[i];
      var val = num(r.implied_value_usd);
      var h = val && val > 0 ? Math.pow(val, 0.35) / ref * 100 : 0.6;
      if (h < 0.6) { h = 0.6; }
      var cls = r.token_status === 'trading' ? 'bar trading' : 'bar pre-token';
      var title = (r.name || r.slug) + ' \u2014 ' + (r.token_status || '') +
        ' \u2014 ' + money(r.implied_value_usd) + ' \u2014 rank ' + intfmt(r.rank);
      html += '<span class="' + cls + '" data-goto="' + escAttr(r.slug) + '"' +
        ' style="height:' + h.toFixed(2) + '%"' +
        ' title="' + escAttr(title) + '"></span>';
    }
    html += '</div>';
    return html;
  }

  /* -------------------------------------------------------- scatter loglog */

  function scatter(meta) {
    var rows = data().rows;
    var pts = [];
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    var i, r, x, y;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (r.token_status !== 'trading') { continue; }
      var tvl = num(r.tvl_usd);
      var mc = num(r.observed_mcap_usd);
      if (!tvl || tvl <= 0 || !mc || mc <= 0) { continue; }
      x = Math.log(tvl);
      y = Math.log(mc);
      if (x < minX) { minX = x; }
      if (x > maxX) { maxX = x; }
      if (y < minY) { minY = y; }
      if (y > maxY) { maxY = y; }
      pts.push({ row: r, x: x, y: y });
    }
    if (!pts.length) { return '<p class="muted">tidak ada row trading dengan TVL dan market cap teramati.</p>'; }
    if (minX === maxX) { maxX = minX + 0.001; }
    if (minY === maxY) { maxY = minY + 0.001; }

    /* garis fitted: dari row TVL terkecil & terbesar, pakai meta.params */
    var lowRow = pts[0].row, highRow = pts[0].row;
    for (i = 0; i < pts.length; i++) {
      if (pts[i].row.tvl_usd < lowRow.tvl_usd) { lowRow = pts[i].row; }
      if (pts[i].row.tvl_usd > highRow.tvl_usd) { highRow = pts[i].row; }
    }
    var fl = fittedValue(lowRow, meta), fh = fittedValue(highRow, meta);
    var lx1 = Math.log(lowRow.tvl_usd), lx2 = Math.log(highRow.tvl_usd);
    var ly1 = fl > 0 ? Math.log(fl) : null, ly2 = fh > 0 ? Math.log(fh) : null;
    if (ly1 !== null && (ly1 < minY)) { minY = ly1; }
    if (ly1 !== null && (ly1 > maxY)) { maxY = ly1; }
    if (ly2 !== null && (ly2 < minY)) { minY = ly2; }
    if (ly2 !== null && (ly2 > maxY)) { maxY = ly2; }

    var W = 1400, H = 170, P = 34;
    function sx(v) { return P + (v - minX) / (maxX - minX) * (W - 2 * P); }
    function sy(v) { return H - P - (v - minY) / (maxY - minY) * (H - 2 * P); }

    var s = '<svg class="scatter" viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" role="img">';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#0d1117"/>';
    /* grid */
    var g;
    for (g = 0; g <= 4; g++) {
      var gy = P + g * (H - 2 * P) / 4;
      s += '<line x1="' + P + '" y1="' + gy.toFixed(1) + '" x2="' + (W - P) + '" y2="' + gy.toFixed(1) +
        '" stroke="#21262d" stroke-width="1"/>';
      var gx = P + g * (W - 2 * P) / 4;
      s += '<line x1="' + gx.toFixed(1) + '" y1="' + P + '" x2="' + gx.toFixed(1) + '" y2="' + (H - P) +
        '" stroke="#21262d" stroke-width="1"/>';
    }
    /* axes */
    s += '<line x1="' + P + '" y1="' + (H - P) + '" x2="' + (W - P) + '" y2="' + (H - P) + '" stroke="#485" stroke-width="1.5"/>';
    s += '<line x1="' + P + '" y1="' + P + '" x2="' + P + '" y2="' + (H - P) + '" stroke="#485" stroke-width="1.5"/>';
    s += '<text x="' + (W / 2) + '" y="' + (H - 10) + '" fill="#8b949e" font-size="11" text-anchor="middle">log TVL (USD)</text>';
    s += '<text x="12" y="' + (H / 2) + '" fill="#8b949e" font-size="11" transform="rotate(-90 12 ' + (H / 2) + ')" text-anchor="middle">log market cap (USD)</text>';
    /* ticks */
    for (g = 0; g <= 4; g++) {
      var frac = g / 4;
      var xv = minX + frac * (maxX - minX);
      var yv = minY + frac * (maxY - minY);
      s += '<text x="' + sx(xv).toFixed(1) + '" y="' + (H - P + 14) + '" fill="#8b949e" font-size="9" text-anchor="middle">' +
        esc(money(Math.exp(xv))) + '</text>';
      s += '<text x="' + (P - 6) + '" y="' + (sy(yv) + 3).toFixed(1) + '" fill="#8b949e" font-size="9" text-anchor="end">' +
        esc(money(Math.exp(yv))) + '</text>';
    }
    /* fitted line */
    if (ly1 !== null && ly2 !== null && lx2 !== lx1) {
      s += '<line x1="' + sx(lx1).toFixed(1) + '" y1="' + sy(ly1).toFixed(1) + '" x2="' + sx(lx2).toFixed(1) +
        '" y2="' + sy(ly2).toFixed(1) + '" stroke="#f0883e" stroke-width="2" stroke-dasharray="6 4"/>';
    }
    /* points */
    for (i = 0; i < pts.length; i++) {
      var p = pts[i];
      var t = (p.row.name || p.row.slug) + ' \u2014 TVL ' + money(p.row.tvl_usd) +
        ' \u2014 mcap ' + money(p.row.observed_mcap_usd) + ' \u2014 implied ' + money(p.row.implied_value_usd);
      s += '<circle cx="' + sx(p.x).toFixed(1) + '" cy="' + sy(p.y).toFixed(1) + '" r="3.4" fill="#58a6ff" fill-opacity="0.75" stroke="#58a6ff">' +
        '<title>' + esc(t) + '</title></circle>';
    }
    s += '</svg>';
    return s;
  }

  /* ----------------------------------------------------------- spark mini */

  function spark(r) {
    var tvl = num(r.tvl_usd) || 0;
    var ch = num(r.change_7d) || 0;
    var age = num(r.age_days) || 0;
    var od = isNum(r.token_odds) ? r.token_odds : 0;
    var vals = [
      clamp01(Math.log10(tvl + 1) / 9),
      clamp01((ch + 50) / 100),
      clamp01(age / 1095),
      clamp01(od)
    ];
    var names = ['TVL', 'growth', 'age', 'odds'];
    var s = '<span class="spark">';
    for (var i = 0; i < vals.length; i++) {
      var h = 2 + vals[i] * 14;
      s += '<i class="tick" style="height:' + h.toFixed(1) + 'px" title="' + esc(names[i] + ': ' + vals[i].toFixed(2)) + '"></i>';
    }
    s += '</span>';
    return s;
  }

  /* --------------------------------------------------------------- tabel */

  var COLS = [
    { key: 'rank', label: 'rank' },
    { key: 'name', label: 'name' },
    { key: 'category', label: 'category' },
    { key: 'token_status', label: 'stage' },
    { key: 'tvl_usd', label: 'tvl_usd' },
    { key: 'tvl_band', label: 'tvl_band' },
    { key: 'change_7d', label: 'change_7d' },
    { key: 'age_days', label: 'age_days' },
    { key: 'token_odds', label: 'token_odds' },
    { key: 'odds_peers', label: 'odds_peers' },
    { key: 'implied_value_usd', label: 'implied_value_usd' },
    { key: 'chain_count', label: 'chain_count' },
    { key: 'spark', label: 'spark' }
  ];

  function getVal(r, key) {
    var v = r[key];
    return v === undefined ? null : v;
  }

  function sortRows(rows, key, dir) {
    var out = rows.slice();
    out.sort(function (a, b) {
      var av = getVal(a, key), bv = getVal(b, key);
      if (av === null && bv === null) { return 0; }
      if (av === null) { return 1; }
      if (bv === null) { return -1; }
      if (typeof av === 'number' && typeof bv === 'number') {
        return (av - bv) * dir;
      }
      var as = String(av).toLowerCase(), bs = String(bv).toLowerCase();
      if (as < bs) { return -1 * dir; }
      if (as > bs) { return 1 * dir; }
      return 0;
    });
    return out;
  }

  function cell(r, key) {
    switch (key) {
      case 'rank': return esc(intfmt(r.rank));
      case 'name': return esc(r.name);
      case 'category': return '<span class="cat">' + esc(r.category) + '</span>';
      case 'token_status': return '<span class="stage ' + (r.token_status === 'trading' ? 'trading' : 'pre') + '">' + esc(r.token_status) + '</span>';
      case 'tvl_usd': return esc(money(r.tvl_usd));
      case 'tvl_band': return esc(r.tvl_band);
      case 'change_7d': return '<span class="' + (num(r.change_7d) >= 0 ? 'up' : 'down') + '">' + esc(pct(r.change_7d)) + '</span>';
      case 'age_days': return esc(intfmt(r.age_days));
      case 'token_odds': return esc(odds(r.token_odds));
      case 'odds_peers': return esc(intfmt(r.odds_peers));
      case 'implied_value_usd': return '<b>' + esc(money(r.implied_value_usd)) + '</b>';
      case 'chain_count': return esc(intfmt(r.chain_count));
      case 'spark': return spark(r);
      default: return '';
    }
  }

  function table(rows, max) {
    var list = rows;
    if (max && list.length > max) { list = list.slice(0, max); }
    var sorted = sortRows(list, STATE.sortKey, STATE.sortDir);
    var h = '<div class="tablewrap"><table class="board"><thead><tr>';
    for (var i = 0; i < COLS.length; i++) {
      var c = COLS[i];
      var mark = STATE.sortKey === c.key ? (STATE.sortDir > 0 ? ' \u25B2' : ' \u25BC') : '';
      h += '<th data-sort="' + escAttr(c.key) + '">' + esc(c.label) + mark + '</th>';
    }
    h += '</tr></thead><tbody>';
    for (var j = 0; j < sorted.length; j++) {
      var r = sorted[j];
      h += '<tr data-goto="' + escAttr(r.slug) + '" class="rowhit">';
      for (var k = 0; k < COLS.length; k++) {
        h += '<td>' + cell(r, COLS[k].key) + '</td>';
      }
      h += '</tr>';
    }
    h += '</tbody></table></div>';
    return h;
  }

  /* ------------------------------------------------------------ view: board */

  function viewBoard() {
    var d = data();
    var meta = d.meta || {};
    return '<h2>Board <span class="muted">' + esc(meta.model || '') + ' \u2014 as_of ' + esc(meta.as_of || '') + '</span></h2>' +
      '<div class="panel"><h3>radar</h3>' + radarStrip(meta) +
      '<p class="muted">' + esc(String(d.rows.length)) + ' bar \u2014 teal = pre-token, biru = trading. tinggi = implied value ^ 0.35</p></div>' +
      '<div class="panel"><h3>scatter log-log \u2014 trading rows</h3>' + scatter(meta) +
      '<p class="muted">garis oranye putus-putus = fitted ln(implied value) di TVL terkecil dan terbesar.</p></div>' +
      '<div class="panel"><h3>tabel</h3>' + table(d.rows, 0) + '</div>';
  }

  /* ----------------------------------------------------------- view: detail */

  function viewDetail() {
    var d = data();
    var meta = d.meta || {};
    if (!STATE.selected) {
      return '<h2>Detail</h2><p class="muted">belum ada row terpilih. buka view board lalu klik satu baris.</p>';
    }
    var r = null;
    for (var i = 0; i < d.rows.length; i++) {
      if (d.rows[i].slug === STATE.selected) { r = d.rows[i]; break; }
    }
    if (!r) { return '<h2>Detail</h2><p class="muted">row tidak ditemukan: ' + esc(STATE.selected) + '</p>'; }

    var terms = (r.implied_value_terms && r.implied_value_terms.contributions && r.implied_value_terms.contributions.terms) || [];
    var sum = 0;
    var termRows = '';
    for (var t = 0; t < terms.length; t++) {
      var tm = terms[t];
      if (isNum(tm.contribution) && Math.abs(tm.contribution) < 1e-12) { continue; }
      sum += isNum(tm.contribution) ? tm.contribution : 0;
      termRows += '<tr><td>' + esc(tm.name) + '</td><td>' + esc(tm.feature) +
        '</td><td>' + esc(featureDisplay(r, tm.feature)) + '</td>' +
        '<td>' + esc(isNum(tm.coefficient) ? tm.coefficient.toFixed(4) : '\u2014') + '</td>' +
        '<td>' + esc(isNum(tm.contribution) ? tm.contribution.toFixed(4) : '\u2014') + '</td></tr>';
    }

    var steps = r.farm_steps || [];
    var stepList = '';
    for (var s = 0; s < steps.length; s++) {
      stepList += '<li>' + esc(steps[s]) + '</li>';
    }

    var chains = r.chains || [];
    var chainText = [];
    for (var c = 0; c < chains.length; c++) { chainText.push(esc(chains[c])); }

    var it = r.implied_value_terms || {};

    return '<h2>' + esc(r.name) + ' <span class="muted">' + esc(r.slug) + '</span></h2>' +
      '<div class="kv">' +
      kv('rank', intfmt(r.rank)) +
      kv('stage', r.token_status) +
      kv('category', r.category) +
      kv('watchlist', r.on_watchlist ? 'yes (' + intfmt(r.odds_peers) + ' peers)' : 'no') +
      kv('TVL', money(r.tvl_usd) + ' [' + (r.tvl_band || '\u2014') + ']') +
      kv('7d growth', pct(r.change_7d)) +
      kv('age tanpa token', intfmt(r.age_days) + ' hari') +
      kv('chain count', intfmt(r.chain_count)) +
      kv('chains', chainText.join(', ')) +
      kv('observed mcap', money(r.observed_mcap_usd)) +
      kv('implied value', money(r.implied_value_usd)) +
      kv('launch odds', odds(r.token_odds) + ' (rule: ' + (r.odds_rule || '\u2014') + ')') +
      '</div>' +
      '<div class="panel"><h3>rincian istilah \u2014 ln(implied) = ln(base) + horizon</h3>' +
      '<table class="terms"><thead><tr><th>term</th><th>feature</th><th>nilai</th><th>coef</th><th>kontribusi</th></tr></thead><tbody>' +
      termRows +
      '<tr class="totsum"><td colspan="4">jumlah kontribusi = ln(base)</td><td>' + esc(sum.toFixed(4)) + '</td></tr>' +
      '</tbody></table>' +
      '<div class="kv">' +
      kv('ln(base)', isNum(it.base_usd) && it.base_usd > 0 ? Math.log(it.base_usd).toFixed(4) : '\u2014') +
      kv('base_usd', money(it.base_usd)) +
      kv('horizon multiplier', isNum(it.horizon_multiplier) ? it.horizon_multiplier.toFixed(4) : '\u2014') +
      kv('implied_value_usd', money(r.implied_value_usd)) +
      '</div>' +
      '<p class="muted">rumus meta: ' + esc(formulaText(meta)) + '</p>' +
      '</div>' +
      '<div class="panel"><h3>langkah farm (' + esc(String(steps.length)) + ')</h3>' +
      (steps.length ? '<ol class="steps">' + stepList + '</ol>' : '<p class="muted">tidak ada langkah.</p>') +
      '</div>';
  }

  function kv(k, v) {
    return '<div class="k"><b>' + esc(k) + '</b><span>' + (v === null || v === undefined ? '\u2014' : esc(v)) + '</span></div>';
  }

  /* --------------------------------------------------------- view: filtered */

  function uniq(vals) {
    var seen = {}, out = [];
    for (var i = 0; i < vals.length; i++) {
      var v = vals[i];
      if (v === null || v === undefined || v === '') { continue; }
      var k = String(v);
      if (!seen[k]) { seen[k] = 1; out.push(k); }
    }
    out.sort();
    return out;
  }

  function categoryCounts(rows) {
    var m = {}, list = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.token_status !== 'pre-token') { continue; }
      var c = r.category || '(none)';
      if (!m[c]) { m[c] = 0; list.push(c); }
      m[c] += 1;
    }
    list.sort();
    return { order: list, counts: m };
  }

  function option(v, cur) {
    return '<option value="' + escAttr(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(v) + '</option>';
  }

  function applyFilters(rows) {
    var f = STATE.filters;
    var out = [];
    var q = (f.q || '').toLowerCase();
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (f.category && String(r.category) !== f.category) { continue; }
      if (f.status && String(r.token_status) !== f.status) { continue; }
      if (f.chain) {
        var cs = r.chains || [];
        var hit = false;
        for (var j = 0; j < cs.length; j++) { if (String(cs[j]) === f.chain) { hit = true; break; } }
        if (!hit) { continue; }
      }
      if (q && String(r.name || '').toLowerCase().indexOf(q) < 0) { continue; }
      out.push(r);
    }
    return out;
  }

  function viewFiltered() {
    var d = data();
    var all = d.rows;
    var cats = uniq(map(all, function (r) { return r.category; }));
    var chains = uniq(flatChains(all));
    var matched = applyFilters(all);
    var cc = categoryCounts(all);
    var f = STATE.filters;

    var grid = '<div class="tiles">';
    for (var i = 0; i < cc.order.length; i++) {
      var c = cc.order[i];
      grid += '<div class="tile" data-goto-cat="' + escAttr(c) + '"><b>' + esc(String(cc.counts[c])) + '</b><span>' + esc(c) + '</span></div>';
    }
    grid += '</div>';

    return '<h2>Filtered <span class="muted">' + esc(String(matched.length)) + ' dari ' + esc(String(all.length)) + ' row cocok</span></h2>' +
      '<div class="panel"><div class="filters">' +
      '<label>category<select data-f="category"><option value="">(semua)</option>' +
      map(cats, function (v) { return option(v, f.category); }).join('') + '</select></label>' +
      '<label>chain<select data-f="chain"><option value="">(semua)</option>' +
      map(chains, function (v) { return option(v, f.chain); }).join('') + '</select></label>' +
      '<label>stage<select data-f="status"><option value="">(semua)</option>' +
      option('pre-token', f.status) + option('trading', f.status) + '</select></label>' +
      '<label>search<input data-f="q" type="text" value="' + escAttr(f.q) + '" placeholder="nama..."/></label>' +
      '<button type="button" data-reset="1">reset</button>' +
      '</div></div>' +
      '<div class="panel"><h3>pre-token per category</h3>' + grid + '</div>' +
      '<div class="panel"><h3>hasil (maks 60)</h3>' + table(matched, 60) +
      '<p class="muted">' + esc(String(Math.min(60, matched.length))) + ' ditampilkan dari ' + esc(String(matched.length)) + ' yang cocok.</p></div>';
  }

  function map(arr, fn) {
    var out = [];
    for (var i = 0; i < arr.length; i++) { out.push(fn(arr[i], i)); }
    return out;
  }

  function flatChains(rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var cs = rows[i].chains || [];
      for (var j = 0; j < cs.length; j++) { out.push(cs[j]); }
    }
    return out;
  }

  /* ---------------------------------------------------------------- render */

  function render() {
    var host = el('main');
    if (!host) { return; }
    var body;
    if (STATE.view === 'detail') { body = viewDetail(); }
    else if (STATE.view === 'filtered') { body = viewFiltered(); }
    else { body = viewBoard(); }
    host.innerHTML = body;
    markTabs();
  }

  function markTabs() {
    var tabs = document.querySelectorAll('[data-view]');
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      if (t.getAttribute('data-view') === STATE.view) { t.className = 'tab on'; }
      else { t.className = 'tab'; }
    }
  }

  function setView(v) {
    if (v !== 'board' && v !== 'detail' && v !== 'filtered') { return; }
    STATE.view = v;
    render();
    toTop();
  }

  function openRow(slug) {
    if (!slug) { return; }
    STATE.selected = slug;
    STATE.view = 'detail';
    render();
    toTop();
  }

  function toTop() {
    try {
      if (window.scrollTo) { window.scrollTo(0, 0); }
    } catch (e) { /* lingkungan tanpa scroll: abaikan */ }
  }

  /* --------------------------------------------------------------- events */

  function bind() {
    document.addEventListener('click', function (ev) {
      var n = ev.target;
      while (n && n !== document.body) {
        if (n.getAttribute) {
          var vv = n.getAttribute('data-view');
          if (vv) { setView(vv); ev.preventDefault(); return; }
          var rs = n.getAttribute('data-reset');
          if (rs) {
            STATE.filters = { category: '', chain: '', status: '', q: '' };
            render(); return;
          }
          var gc = n.getAttribute('data-goto-cat');
          if (gc) {
            STATE.filters.category = gc;
            STATE.filters.q = '';
            STATE.view = 'filtered';
            render(); return;
          }
          var gt = n.getAttribute('data-goto');
          if (gt) { openRow(gt); return; }
          var sk = n.getAttribute('data-sort');
          if (sk) {
            if (STATE.sortKey === sk) { STATE.sortDir = -STATE.sortDir; }
            else { STATE.sortKey = sk; STATE.sortDir = sk === 'name' || sk === 'category' || sk === 'tvl_band' || sk === 'token_status' || sk === 'spark' ? 1 : -1; }
            render(); return;
          }
        }
        n = n.parentNode;
      }
    }, false);

    document.addEventListener('change', function (ev) {
      var t = ev.target;
      if (!t || !t.getAttribute) { return; }
      var f = t.getAttribute('data-f');
      if (!f) { return; }
      STATE.filters[f] = t.value;
      render();
    }, false);

    document.addEventListener('input', function (ev) {
      var t = ev.target;
      if (!t || !t.getAttribute) { return; }
      if (t.getAttribute('data-f') === 'q') {
        var caret = isNum(t.selectionStart) ? t.selectionStart : -1;
        STATE.filters.q = t.value;
        render();
        var box = document.querySelector('[data-f="q"]');
        if (box) {
          try {
            box.focus();
            if (caret >= 0 && box.setSelectionRange) { box.setSelectionRange(caret, caret); }
          } catch (e) { /* lingkungan tanpa selection: abaikan */ }
        }
      }
    }, false);
  }

  function boot() {
    bind();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, false);
  } else {
    boot();
  }

  /* ekspor kecil untuk debugging manual */
  window.BOARD = {
    render: render,
    setView: setView,
    open: openRow,
    state: STATE,
    money: money,
    formula: function () { return formulaText(data().meta || {}); }
  };
}());
