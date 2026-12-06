/* route-paths.js · 对手路径（策略空间枚举）
 * 数据源：strategy-space.js 的 PHASES + STRATS（27 条策略 × 5 阶段）
 * 视觉：和 route.html 一致
 */
(function () {
  var SP = window.STRATEGY_SPACE || { PHASES: [], STRATS: [] };
  var PHASES = SP.PHASES, STRATS = SP.STRATS;
  var ROLE_CN = { info: '情报', tank: '联防', sweep: '收割' };
  var ACT_CN = { attack: '攻击', charge: '聚能', counter: '应对', switch: '换人' };

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  /** 每阶段的策略池 */
  function pools() {
    return PHASES.map(function (p) {
      return STRATS.filter(function (s) { return s.phase === p.key; });
    });
  }

  /** 笛卡尔积（上限保护） */
  function enumerate(limit) {
    var ps = pools();
    var combos = [];
    var total = 1;
    ps.forEach(function (p) { total *= Math.max(1, p.length); });
    (function rec(i, acc) {
      if (combos.length >= limit) return;
      if (i >= ps.length) { combos.push(acc.slice()); return; }
      var pool = ps[i];
      if (!pool.length) { acc.push(null); rec(i + 1, acc); acc.pop(); return; }
      for (var k = 0; k < pool.length; k++) {
        acc.push(pool[k]);
        rec(i + 1, acc);
        acc.pop();
        if (combos.length >= limit) return;
      }
    })(0, []);
    return { total: total, combos: combos, phases: PHASES };
  }

  /** 一句话概括这条路径的打法 */
  function title(steps) {
    var roles = steps.map(function (s) { return s ? s.role : '?'; });
    var n = roles.length;
    var first = roles.slice(0, Math.ceil(n / 2));
    var last = roles.slice(Math.floor(n / 2));
    var allInfo = roles.every(function (r) { return r === 'info'; });
    var allTank = roles.every(function (r) { return r === 'tank'; });
    var allSweep = roles.every(function (r) { return r === 'sweep'; });
    if (allInfo) return '全程试探';
    if (allTank) return '全程联防';
    if (allSweep) return '全程收割';
    var earlyInfo = first.filter(function (r) { return r === 'info'; }).length >= first.length / 2;
    var earlyTank = first.filter(function (r) { return r === 'tank'; }).length >= first.length / 2;
    var lateSweep = last.filter(function (r) { return r === 'sweep'; }).length > last.length / 2;
    var lateTank = last.filter(function (r) { return r === 'tank'; }).length > last.length / 2;
    if (earlyInfo && lateSweep) return '前期试探 · 后期收割';
    if (earlyTank && lateSweep) return '前期联防 · 后期收割';
    if (earlyInfo && lateTank) return '前期试探 · 后期联防';
    if (earlyTank && lateTank) return '全程联防';
    if (lateSweep) return '偏后期收割';
    if (earlyInfo) return '偏前期试探';
    return '混合打法';
  }

  /** 渲染整个区块 */
  function render(host) {
    host.innerHTML = '';
    var info = enumerate(20000);

    // 标题
    var hd = el('div', 'hd');
    hd.appendChild(el('h1', '', '对手路径'));
    hd.appendChild(el('span', 'sub', '枚举对手所有可能的打法组合 · 按角色序列聚类'));
    host.appendChild(hd);

    // 统计
    var sum = el('div', 'sum');
    function stat(k, v, d) {
      var c = el('div', 'c');
      c.appendChild(el('div', 'k', k));
      c.appendChild(el('div', 'v', v));
      if (d) c.appendChild(el('div', 'd', d));
      return c;
    }
    // 聚类
    var groups = {};
    info.combos.forEach(function (combo) {
      var key = combo.map(function (s) { return s ? s.role : '?'; }).join('>');
      if (!groups[key]) groups[key] = { key: key, steps: combo, count: 0 };
      groups[key].count++;
    });
    var glist = Object.keys(groups).map(function (k) { return groups[k]; })
      .sort(function (a, b) { return b.count - a.count; });

    sum.appendChild(stat('路径总数', String(info.total)));
    sum.appendChild(stat('聚类', glist.length + ' 类'));
    sum.appendChild(stat('阶段数', String(PHASES.length)));
    sum.appendChild(stat('策略数', String(STRATS.length) + ' 条'));
    host.appendChild(sum);

    // 路径列表
    var list = el('div', 'steps');
    glist.slice(0, 12).forEach(function (g, i) {
      var roles = g.steps.map(function (s) { return s ? s.role : '?'; });
      var early = roles.slice(0, 2).filter(function (r) { return r === 'info'; }).length >= 1;
      var late = roles.slice(-2).filter(function (r) { return r === 'sweep'; }).length >= 1;
      var cls = early && late ? 'both' : early ? 'early' : late ? 'late' : '';

      var card = el('div', 'step ' + cls);
      card.style.borderLeftColor = '';

      var top = el('div', 'top');
      top.appendChild(el('span', 'idx', String(i + 1)));
      top.appendChild(el('span', 'who', title(g.steps)));
      var bad = el('span', 'res', g.count + ' 条');
      bad.style.background = 'rgba(74,158,255,.12)';
      bad.style.color = '#8fb8ff';
      bad.style.marginLeft = 'auto';
      top.appendChild(bad);
      card.appendChild(top);

      g.steps.forEach(function (s) {
        if (!s) return;
        var row = el('div', 'hpb');
        row.style.marginTop = '3px';
        row.appendChild(el('span', '', (PHASES.find(function (p) { return p.key === s.phase; }) || {}).label || ''));
        var mid = el('span', '', '　' + (s.l || '') + ' ' + (s.name || ''));
        mid.style.color = 'var(--mu)';
        row.appendChild(mid);
        var act = el('span', '', ACT_CN[s.acts ? s.acts[0] : 'attack'] || '攻击');
        act.style.cssText = 'margin-left:auto;font-size:10px;padding:0 7px;border-radius:4px;background:rgba(74,158,255,.1);color:#7fbaff;border:1px solid rgba(74,158,255,.2)';
        row.appendChild(act);
        card.appendChild(row);
      });

      list.appendChild(card);
    });
    host.appendChild(list);
  }

  window.RoutePaths = { render: render, enumerate: enumerate };
})();
