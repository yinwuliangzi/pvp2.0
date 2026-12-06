/* route-paths.js · 对手路径（决策空间模型）
 *
 * 核心：对手不是在走一条预设的路径，而是每个阶段/回合根据局面重新决策。
 * 路径 = 决策树的一条轨迹，不是列表里的一行。
 *
 * 本模块展示的是「决策空间」：
 *   每个阶段，他有哪些策略可选、每个策略会导向什么动作。
 * 组合数 = Π(各阶段策略数)，那是理论上限，不是真实路径数。
 */
(function () {
  var SP = window.STRATEGY_SPACE || { PHASES: [], STRATS: [] };
  var PHASES = SP.PHASES, STRATS = SP.STRATS;
  var ACT_CN = { attack: '攻击', charge: '聚能', counter: '应对', switch: '换人' };
  var ROLE_CN = { info: '情报', tank: '联防', sweep: '收割' };

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  function actOf(s) {
    return (s && s.acts && s.acts[0]) || 'attack';
  }

  function render(host) {
    host.innerHTML = '';

    // 标题
    var hd = el('div', 'hd');
    hd.appendChild(el('h1', '', '对手路径'));
    hd.appendChild(el('span', 'sub', '每个阶段他有哪些选择 · 这些选择连成决策树'));
    host.appendChild(hd);

    // 阶段卡片
    var phases = el('div', 'rp-phases');

    var totalCombos = 1;
    var phaseData = PHASES.map(function (p) {
      var list = STRATS.filter(function (s) { return s.phase === p.key; });
      totalCombos *= Math.max(1, list.length);
      return { phase: p, list: list };
    });

    // 顶部统计
    var sum = el('div', 'sum');
    function stat(k, v, d) {
      var c = el('div', 'c');
      c.appendChild(el('div', 'k', k));
      c.appendChild(el('div', 'v', v));
      if (d) c.appendChild(el('div', 'd', d));
      return c;
    }
    sum.appendChild(stat('阶段', String(PHASES.length)));
    sum.appendChild(stat('策略', String(STRATS.length) + ' 条'));
    sum.appendChild(stat('理论组合', String(totalCombos)));
    sum.appendChild(stat('实际路径', '树', '每回合按局面重选，不是固定序列'));
    host.appendChild(sum);

    // 每个阶段
    phaseData.forEach(function (pd) {
      var p = pd.phase;
      var card = el('div', 'rp-phase');

      var ph = el('div', 'rp-ph-hd');
      var dot = el('span', 'dot');
      dot.style.background = p.color || '#4a9eff';
      ph.appendChild(dot);
      ph.appendChild(el('span', 't', p.label));
      ph.appendChild(el('span', 'r', (p.from ?? '?') + '–' + (p.to ?? '?') + ' 回合'));
      ph.appendChild(el('span', 'n', pd.list.length + ' 条策略'));

      // 动作分布
      var dist = {};
      pd.list.forEach(function (s) { var a = actOf(s); dist[a] = (dist[a] || 0) + 1; });
      var distTxt = Object.keys(dist).map(function (a) {
        return ACT_CN[a] + ' ' + dist[a];
      }).join(' · ');
      ph.appendChild(el('span', 'dist', distTxt));
      card.appendChild(ph);

      // 策略列表
      var rows = el('div', 'rp-rows');
      pd.list.forEach(function (s) {
        var row = el('div', 'rp-row');
        row.appendChild(el('span', 'tag', s.l || ''));
        row.appendChild(el('span', 'nm', s.name || ''));

        var roles = (s.acts || []).map(function (a) {
          return el('span', 'act', ACT_CN[a] || a);
        });
        var actsBox = el('span', 'acts');
        roles.forEach(function (x) { actsBox.appendChild(x); });
        row.appendChild(actsBox);

        row.appendChild(el('span', 'role', ROLE_CN[s.role] || s.role || ''));
        if (s.prim) row.appendChild(el('span', 'prim', '主'));
        rows.appendChild(row);
      });
      card.appendChild(rows);
      phases.appendChild(card);
    });

    host.appendChild(phases);

    // 本质说明
    var note = el('div', 'rp-note');
    note.appendChild(el('div', 'nt', '为什么不是「4032 条路径」'));
    note.appendChild(el('div', 'nd',
      '上面那个「理论组合」是把 5 个阶段的策略独立相乘得到的。' +
      '但真实对手不会按固定序列走 —— 他每回合都会看血量、能量、场上精灵重新选。' +
      '所以真正的对手路径是一棵决策树：每个节点是一个局面，每条边是一个选择。'));
    note.appendChild(el('div', 'nd',
      '要看具体某一局的走向，用左边「对局路径」的逐场推演；' +
      '要看对手有多少种打法可能，就看这里的决策空间。'));
    host.appendChild(note);
  }

  window.RoutePaths = { render: render };
})();
