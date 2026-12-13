/* style-pack.js · 作战风格包（StylePack）
 *
 * 设计决定（见 docs/对局路径-架构设计.md §0-D2）：
 *   风格不调数值，只改「怎么选」。
 *   风格永远不许改 T 表（几击）—— 伤害只在 core.js 里算。
 *
 * 结构：
 *   { id, name, basedOn, rules:[{id,pri,when,do,note}], mods, forks }
 *   when / do 都是纯数据枚举，能 JSON 序列化、能贴 URL、能给装配台读。
 *
 * 这一版只做一件事：规则影响 route() 的岔路取舍。
 * 需要真正的「每回合按规则决策」要等 Core.duel 支持 style 参数（下一步）。
 */
(function () {
  // ---- 谓词（和数据反推出来的 10 个一致） ----
  var PREDS = {
    phase:    { label: '阶段',          vals: ['probe','press','build','kill','end'] },
    energy:   { label: '能量',          vals: ['low','mid','high','full'] },
    hp:       { label: '血线',          vals: ['low','mid','high'] },
    hits:     { label: '几击/斩杀线',   vals: ['canKill','notYet','close'] },
    first:    { label: '先手权',        vals: ['me','foe','even'] },
    role:     { label: '定位',          vals: ['core','tank','sweep'] },
    type:     { label: '属性克制',      vals: ['advantage','disadvantage','neutral'] },
    mark:     { label: '印记/层数',     vals: ['none','some','many'] },
    score:    { label: '比分/魔力值',   vals: ['lead','tie','behind'] },
    intent:   { label: '对手换人意图',  vals: ['likely','unlikely'] }
  };

  // ---- 动作（do 的枚举） ----
  var ACTIONS = {
    'press-on':     '继续压（不换）',
    'panic-swap':   '撤下止损',
    'safe-swap':    '换入能赢的',
    'hold-energy':  '保留能量',
    'burst':        '交大招兑现',
    'test-weak':    '试探弱点',
    'bait-swap':    '诱导换人',
    'chase-kill':   '追斩杀线'
  };

  // ---- 预设（6 个） ----
  var PRESETS = [
    {
      id: 'attr-counter', name: '消耗反制', short: '反制',
      desc: '先看属性克制，不主动交高费，等对方先亮底牌',
      pick: ['probe-hide','probe-sell','press-drain','press-tank','build-hold','kill-cover','end-hold'],
      rules: [
        { id:'r0', pri:10, when:{}, do:'press-on', note:'没条件命中，先压一手' },
        { id:'r1', pri:90, when:{ hp:'low', hits:'close' }, do:'panic-swap', note:'两击内会被带走就撤' },
        { id:'r2', pri:70, when:{ type:'advantage' }, do:'press-on', note:'克制关系在我这边，继续压' },
        { id:'r3', pri:50, when:{ energy:'low' }, do:'hold-energy', note:'能量见底，先聚能' }
      ]
    },
    {
      id: 'rush', name: '速攻压制', short: '速攻',
      desc: '抢先手，开局就压血线，不留后手',
      pick: ['probe-low','press-drain','press-trigger','build-open','build-line','kill-exec','end-line'],
      rules: [
        { id:'r0', pri:10, when:{}, do:'press-on', note:'没条件命中，直接压' },
        { id:'r1', pri:95, when:{ first:'me' }, do:'burst', note:'我先手，直接交大招' },
        { id:'r2', pri:75, when:{ hits:'canKill' }, do:'chase-kill', note:'能杀就杀，不等' },
        { id:'r3', pri:40, when:{ energy:'high' }, do:'press-on', note:'能量满，继续压' }
      ]
    },
    {
      id: 'first-strike', name: '先手抢场', short: '抢场',
      desc: '优先拿先手，谁快谁定节奏',
      pick: ['probe-switch','press-signal','build-window','kill-cover','kill-exec','end-line'],
      rules: [
        { id:'r0', pri:10, when:{}, do:'press-on', note:'没条件命中，先手压' },
        { id:'r1', pri:85, when:{ first:'me' }, do:'press-on', note:'我先手就压' },
        { id:'r2', pri:65, when:{ first:'foe' }, do:'safe-swap', note:'他先手，换能扛的' },
        { id:'r3', pri:45, when:{ phase:'probe' }, do:'test-weak', note:'开局先试探' }
      ]
    },
    {
      id: 'trade', name: '换血兑子', short: '兑子',
      desc: '用血换回合，兑掉对方核心',
      pick: ['probe-sell','press-break','build-open','build-cash','kill-sac','kill-margin','end-comeback'],
      rules: [
        { id:'r0', pri:10, when:{}, do:'press-on', note:'没条件命中，换血起步' },
        { id:'r1', pri:88, when:{ role:'sweep', hits:'close' }, do:'chase-kill', note:'他的收割位快死了，兑掉' },
        { id:'r2', pri:60, when:{ hp:'mid' }, do:'press-on', note:'血够，继续换' },
        { id:'r3', pri:35, when:{ mark:'many' }, do:'bait-swap', note:'印记堆够了，诱导他换' }
      ]
    },
    {
      id: 'target-lead', name: '针对首发', short: '针对',
      desc: '盯着对方首发配克制，一套打穿',
      pick: ['probe-low','press-trigger','build-bait','build-line','kill-exec','end-window'],
      rules: [
        { id:'r0', pri:10, when:{}, do:'press-on', note:'没条件命中，试探一手' },
        { id:'r1', pri:92, when:{ type:'advantage', role:'core' }, do:'press-on', note:'首发被我克，直接压' },
        { id:'r2', pri:70, when:{ intent:'likely' }, do:'bait-swap', note:'他大概率会换，先埋' },
        { id:'r3', pri:40, when:{ score:'lead' }, do:'hold-energy', note:'领先，保能量' }
      ]
    },
    {
      id: 'balanced', name: '均衡', short: '均衡',
      desc: '不偏科，按局面给最优解',
      pick: ['probe-low','press-drain','build-hold','build-line','kill-exec','end-hold'],
      rules: [
        { id:'r0', pri:10, when:{}, do:'press-on', note:'没条件命中，按最优打' },
        { id:'r1', pri:80, when:{ hits:'canKill' }, do:'chase-kill', note:'能杀就杀' },
        { id:'r2', pri:60, when:{ hp:'low' }, do:'panic-swap', note:'血少就撤' },
        { id:'r3', pri:40, when:{ energy:'low' }, do:'hold-energy', note:'能量少就攒' }
      ]
    }
  ];

  // ---- 存储 ----
  var KEY = 'luoke.style.pack';

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      return (d && Array.isArray(d.rules)) ? d : null;
    } catch (e) { return null; }
  }

  function save(pack) {
    try {
      pack.v = (Number(pack.v) || 0) + 1;
      pack.at = Date.now();
      localStorage.setItem(KEY, JSON.stringify(pack));
      return true;
    } catch (e) { return false; }
  }

  function fromPreset(id) {
    var p = PRESETS.filter(function (x) { return x.id === id; })[0] || PRESETS[0];
    return {
      id: p.id, name: p.name, basedOn: 'preset',
      pick: p.pick ? p.pick.slice() : [],          // 这套风格偏好的策略子集
      rules: JSON.parse(JSON.stringify(p.rules)),
      mods: {},
      forks: { maxForks: 3 },
      v: 0
    };
  }

  // ---- 编译器：把 rule 的 when 翻成可读条件 ----
  function describeWhen(when) {
    if (!when) return '无';
    var parts = [];
    Object.keys(when).forEach(function (k) {
      var p = PREDS[k];
      var label = p ? p.label : k;
      parts.push(label + ' = ' + when[k]);
    });
    return parts.join(' 且 ') || '无';
  }

  /** 策略 → 规则（编译器）
   * 每条策略必须能编出「至少一条可执行规则」，否则算表达不了。
   * 映射：
   *   phase  → when.phase
   *   role   → when.role
   *   prim   → pri +10（主策略优先）
   *   acts[] → do（取第一个动作）
   */
  var ACT_TO_DO = {
    'attack':  'press-on',
    'charge':  'hold-energy',
    'counter': 'safe-swap',
    'switch':  'panic-swap',
  };

  function compileStrategy(s) {
    if (!s || !s.id) return null;
    var when = {};
    if (s.phase) when.phase = s.phase;
    if (s.role) when.role = s.role;

    // 从 desc 里补更多条件（关键词 → 谓词）
    var desc = s.desc || '';
    if (/能量|聚能|高费|低费/.test(desc)) when.energy = /低费/.test(desc) ? 'low' : 'high';
    if (/血|止损|压穿/.test(desc)) when.hp = 'low';
    if (/斩杀|兑现|收割/.test(desc)) when.hits = 'canKill';
    if (/先手|后手/.test(desc)) when.first = 'me';
    if (/换人|反制/.test(desc)) when.intent = 'likely';
    if (/克制|属性|穿透/.test(desc)) when.type = 'advantage';
    if (/印记|星陨|冻结|层/.test(desc)) when.mark = 'some';
    if (/魔力值|领先|落后|赛点/.test(desc)) when.score = 'lead';

    var act = (s.acts && s.acts[0]) || 'attack';
    return {
      id: 'auto-' + s.id,
      strategyId: s.id,
      pri: 50 + (s.prim ? 10 : 0) + (when.phase === 'kill' ? 15 : 0),
      when: when,
      do: ACT_TO_DO[act] || 'press-on',
      note: s.name,
    };
  }

  /** 把一组策略编译成 StylePack 规则集 */
  function compileStrategies(stratIds) {
    var SP = window.STRATEGY_SPACE;
    if (!SP || !SP.STRATS) return { ok: false, rules: [], failed: [] };
    // 不传就全编；传了只编指定的（空数组也当全编）
    var ids = (Array.isArray(stratIds) && stratIds.length)
      ? stratIds
      : SP.STRATS.map(function (s) { return s.id; });
    var rules = [], failed = [];
    ids.forEach(function (id) {
      var s = SP.STRATS.filter(function (x) { return x.id === id; })[0];
      if (!s) { failed.push(id); return; }
      var r = compileStrategy(s);
      if (r && r.when && Object.keys(r.when).length) rules.push(r);
      else failed.push(id);
    });
    rules.sort(function (a, b) { return b.pri - a.pri; });
    return { ok: failed.length === 0, rules: rules, failed: failed };
  }

  /** 规则 → 对 route() 的影响（这一版只影响岔路取舍） */
  function compile(pack) {
    var rules = (pack && pack.rules) || [];
    return {
      ruleCount: rules.length,
      // 有多少条规则「和当前岔路相关」
      relevant: rules.filter(function (r) {
        return r.when && (r.when.type || r.when.first || r.when.intent);
      }).length,
      // 岔路数量：规则越多越保守
      maxForks: Math.max(1, Math.min(5, (pack && pack.forks && pack.forks.maxForks) || 3)),
      // 排序偏好：针对首发的风格，更关注结局变化
      preferOutcome: rules.some(function (r) { return r.when && r.when.type; }),
    };
  }

  window.StylePack = {
    PREDS: PREDS,
    ACTIONS: ACTIONS,
    PRESETS: PRESETS,
    KEY: KEY,
    load: load,
    save: save,
    fromPreset: fromPreset,
    describeWhen: describeWhen,
    compile: compile,
    compileStrategy: compileStrategy,
    compileStrategies: compileStrategies,
  };
})();
