/* route-paths.js · 对手路径（决策空间 + 可调配）
 *
 * 展示：每个阶段他有哪些策略、每个策略导向什么动作
 * 调配：勾选/取消策略，实时看「组合数」变化
 * 推演：把启用的策略折算成节奏系数，喂给对局引擎
 */
(function () {
  var SP = window.STRATEGY_SPACE || { PHASES: [], STRATS: [] };
  var PHASES = SP.PHASES, STRATS = SP.STRATS;
  var ACT_CN = { attack: '攻击', charge: '聚能', counter: '应对', switch: '换人' };
  var ROLE_CN = { info: '情报', tank: '联防', sweep: '收割' };
  var KEY = 'route.strats.disabled';

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  function actOf(s) { return (s && s.acts && s.acts[0]) || 'attack'; }

  // 禁用集合
  function loadOff() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; }
  }
  function saveOff(arr) {
    try { localStorage.setItem(KEY, JSON.stringify(arr)); } catch (e) {}
  }
  function isOff(id, off) { return off.indexOf(id) >= 0; }

  function render(host) {
    host.innerHTML = '';
    var off = loadOff();

    // 标题
    var hd = el('div', 'hd');
    hd.appendChild(el('h1', '', '对手路径'));
    hd.appendChild(el('span', 'sub', '每个阶段他能选什么 · 勾选来调配'));
    host.appendChild(hd);

    // 每阶段的启用策略
    function activeOf(p) {
      return STRATS.filter(function (s) { return s.phase === p.key && !isOff(s.id, off); });
    }

    // 统计
    var sum = el('div', 'sum');
    function stat(k, v, d) {
      var c = el('div', 'c');
      c.appendChild(el('div', 'k', k));
      c.appendChild(el('div', 'v', v));
      if (d) c.appendChild(el('div', 'd', d));
      return c;
    }

    function combos() {
      var n = 1;
      PHASES.forEach(function (p) { n *= Math.max(1, activeOf(p).length); });
      return n;
    }
    function totalActive() {
      var n = 0;
      PHASES.forEach(function (p) { n += activeOf(p).length; });
      return n;
    }

    var statCombo = stat('当前组合', String(combos()));
    var statActive = stat('启用策略', totalActive() + ' / ' + STRATS.length);
    sum.appendChild(stat('阶段', String(PHASES.length)));
    sum.appendChild(statActive);
    sum.appendChild(statCombo);
    sum.appendChild(stat('实际路径', '树', '每回合按局面重选'));
    host.appendChild(sum);

    // 阶段卡片
    var phases = el('div', 'rp-phases');
    PHASES.forEach(function (p) {
      var list = STRATS.filter(function (s) { return s.phase === p.key; });
      var card = el('div', 'rp-phase');

      var ph = el('div', 'rp-ph-hd');
      var dot = el('span', 'dot'); dot.style.background = p.color || '#4a9eff';
      ph.appendChild(dot);
      ph.appendChild(el('span', 't', p.label));
      ph.appendChild(el('span', 'r', (p.from ?? '?') + '–' + (p.to ?? '?') + ' 回合'));
      ph.appendChild(el('span', 'n', list.length + ' 条'));

      // 全选/全不选
      var allOn = list.every(function (s) { return !isOff(s.id, off); });
      var btnAll = el('button', 'rp-all', allOn ? '全不选' : '全选');
      btnAll.onclick = function () {
        var cur = loadOff();
        if (allOn) {
          list.forEach(function (s) { if (cur.indexOf(s.id) < 0) cur.push(s.id); });
        } else {
          cur = cur.filter(function (id) { return list.every(function (s) { return s.id !== id; }); });
        }
        saveOff(cur);
        render(host);
      };
      ph.appendChild(btnAll);

      // 动作分布
      var act = activeOf(p);
      var dist = {};
      act.forEach(function (s) { var a = actOf(s); dist[a] = (dist[a] || 0) + 1; });
      var distTxt = Object.keys(dist).map(function (a) { return ACT_CN[a] + ' ' + dist[a]; }).join(' · ');
      ph.appendChild(el('span', 'dist', distTxt || '全部禁用'));
      card.appendChild(ph);

      // 策略行
      var rows = el('div', 'rp-rows');
      list.forEach(function (s) {
        var on = !isOff(s.id, off);
        var row = el('div', 'rp-row' + (on ? '' : ' off'));

        var cb = el('input', 'rp-cb');
        cb.type = 'checkbox';
        cb.checked = on;
        cb.onchange = function () {
          var cur = loadOff();
          if (cb.checked) cur = cur.filter(function (x) { return x !== s.id; });
          else if (cur.indexOf(s.id) < 0) cur.push(s.id);
          saveOff(cur);
          render(host);
        };
        row.appendChild(cb);

        row.appendChild(el('span', 'tag', s.l || ''));
        row.appendChild(el('span', 'nm', s.name || ''));

        var actsBox = el('span', 'acts');
        (s.acts || []).forEach(function (a) {
          actsBox.appendChild(el('span', 'act', ACT_CN[a] || a));
        });
        row.appendChild(actsBox);

        row.appendChild(el('span', 'role', ROLE_CN[s.role] || s.role || ''));
        if (s.prim) row.appendChild(el('span', 'prim', '主'));
        rows.appendChild(row);
      });
      card.appendChild(rows);
      phases.appendChild(card);
    });
    host.appendChild(phases);

    // 推演按钮
    var bar = el('div', 'rp-bar');
    var btn = el('button', 'rp-go', '⚔ 用这套决策推演对局');
    var out = el('div', 'rp-out');
    btn.onclick = function () {
      if (!out.dataset.done) {
        out.dataset.done = '1';
        var r = runWithCurrent();
        if (!r) {
          out.appendChild(el('div', 'ln', '对局引擎未加载'));
        } else {
          out.appendChild(el('div', 'ln', '最优首发：' + r.leadName));
          out.appendChild(el('div', 'ln', '胜 ' + r.wins + '/' + r.total + ' 种对方开局'));
          out.appendChild(el('div', 'ln dim',
            '节奏：对手攻击 ×' + r.mods.atkF.toFixed(2) + '，我方 ×' + r.mods.atkM.toFixed(2) +
            '（按启用策略的角色比例推算）'));
        }
      }
      out.style.display = out.style.display === 'block' ? 'none' : 'block';
      btn.classList.toggle('on', out.style.display === 'block');
    };
    bar.appendChild(btn);
    bar.appendChild(out);
    host.appendChild(bar);

    // 说明
    var note = el('div', 'rp-note');
    note.appendChild(el('div', 'nt', '这个页在算什么'));
    note.appendChild(el('div', 'nd',
      '「当前组合」= 每个阶段启用策略数的乘积。它是理论上限，不是真实路径数。'));
    note.appendChild(el('div', 'nd',
      '真实对手每回合都按局面重选，所以路径是一棵树。勾选/取消策略，就是在缩小或扩大这棵树。'));
    note.appendChild(el('div', 'nd',
      '点「推演对局」会把启用策略的角色比例折算成节奏系数，喂给 core.js 算首发对位。'));
    host.appendChild(note);
  }

  /** 用启用策略的角色比例算节奏 */
  function runWithCurrent() {
    try {
      if (!window.Core || typeof window.Core.leadReport !== 'function') return null;
      var off = loadOff();
      var act = STRATS.filter(function (s) { return off.indexOf(s.id) < 0; });
      if (!act.length) return null;

      var info = act.filter(function (s) { return s.role === 'info'; }).length;
      var sweep = act.filter(function (s) { return s.role === 'sweep'; }).length;
      var tank = act.filter(function (s) { return s.role === 'tank'; }).length;
      var n = act.length;

      // 前期试探多 → 对手杀伤低；后期收割多 → 对手杀伤高
      var atkF = 1
        + (sweep / n) * 0.18
        - (info / n) * 0.06
        - (tank / n) * 0.04;
      var atkM = 1 - (tank / n) * 0.04;

      var rep = window.Core.leadReport({ atkF: atkF, atkM: atkM });
      if (!rep || !rep.best) return null;
      var b = rep.best;
      var data = (window.Core.getData && window.Core.getData()) || null;
      var leadName = (data && data.my && data.my[b.L]) ? (data.my[b.L].n || ('我' + (b.L + 1))) : ('我' + (b.L + 1));
      return { leadName: leadName, wins: b.wins, total: b.total, mods: { atkF: atkF, atkM: atkM } };
    } catch (e) { return null; }
  }

  window.RoutePaths = { render: render };
})();
