/* strategy-compiler.js · 策略 → 逐回合动作
 *
 * 补的这段翻译：
 *   策略 { phase, role, acts, prim }
 *     ↓ compileStrategy()（StylePack 已有）
 *   规则 { pri, when, do }
 *     ↓ decideTurn()（本文件）
 *   动作 { act, slot, strategyId, why }
 *     ↓ buildPlan()
 *   脚本 [{ turn, act, slot, strategyId, why, dmg, hp }]
 *
 * 和 StylePack 的分工：
 *   StylePack 负责「策略怎么变成规则」（纯数据）
 *   本文件负责「规则怎么在真实局面上求值」（有状态）
 */
(function () {
  // ---- 阶段判定 ----
  var PHASES = [
    { key: 'probe', from: 1,  to: 4,  label: '信息试探' },
    { key: 'press', from: 5,  to: 10, label: '能量压制' },
    { key: 'build', from: 11, to: 16, label: '发育破局' },
    { key: 'kill',  from: 17, to: 24, label: '兑现斩杀' },
    { key: 'end',   from: 25, to: 50, label: '残局收束' },
  ];

  function phaseOfTurn(turn) {
    var t = Math.max(1, Number(turn) || 1);
    for (var i = 0; i < PHASES.length; i++) {
      if (t >= PHASES[i].from && t <= PHASES[i].to) return PHASES[i];
    }
    return PHASES[PHASES.length - 1];
  }

  // ---- 抽象动作 → 游戏动作 → 技能槽 ----
  var DO_TO_ACT = {
    'press-on':    'attack',
    'chase-kill':  'attack',
    'burst':       'attack',
    'test-weak':   'attack',
    'safe-swap':   'switch',
    'panic-swap':  'switch',
    'bait-swap':   'switch',
    'hold-energy': 'charge',
  };
  var ACT_SLOT = { attack: 1, charge: 2, counter: 3, switch: 4 };
  var ACT_CN = { attack: '攻击', charge: '聚能', counter: '应对', switch: '换人' };

  // ---- 谓词求值 ----
  // state: { turn, phase, myHpPct, foeHpPct, energy, foeEnergy, canKill, first, typeMult, fieldRole, score }
  function matchWhen(when, st) {
    if (!when) return true;
    if (when.phase && when.phase !== st.phase) return false;
    // fieldRole 为 null 表示「不知道当前是哪只的定位」，此时不过滤 role
    if (when.role && st.fieldRole && when.role !== st.fieldRole) return false;

    if (when.hp === 'low'  && st.myHpPct > 0.4) return false;
    if (when.hp === 'mid'  && (st.myHpPct <= 0.4 || st.myHpPct > 0.75)) return false;
    if (when.hp === 'high' && st.myHpPct <= 0.75) return false;

    if (when.energy === 'low'  && st.energy > 3) return false;
    if (when.energy === 'mid'  && (st.energy <= 3 || st.energy > 6)) return false;
    if (when.energy === 'high' && st.energy < 7) return false;

    if (when.hits === 'canKill' && !st.canKill) return false;
    if (when.hits === 'notYet'  && st.canKill) return false;

    if (when.first === 'me'  && !st.first) return false;
    if (when.first === 'foe' && st.first) return false;

    if (when.type === 'advantage'    && !(st.typeMult > 1.2)) return false;
    if (when.type === 'disadvantage' && !(st.typeMult < 0.8)) return false;

    if (when.intent === 'likely'   && !st.foeLikelySwap) return false;
    if (when.intent === 'unlikely' && st.foeLikelySwap) return false;

    if (when.score === 'lead'   && !(st.score > 0)) return false;
    if (when.score === 'behind' && !(st.score < 0)) return false;

    if (when.mark === 'some' && !(st.mark >= 3)) return false;
    if (when.mark === 'many' && !(st.mark >= 8)) return false;

    return true;
  }

  /** 单回合决策：过滤 → 按 pri 排序 → 取第一条 */
  function decideTurn(st, rules) {
    var hit = (rules || []).filter(function (r) { return matchWhen(r.when, st); });
    if (!hit.length) {
      return {
        act: 'attack', slot: 1, strategyId: 'fallback',
        why: '阶段 ' + st.phase + ' 无规则命中 · 默认最强攻击',
        matched: 0, isFallback: true,
      };
    }
    hit.sort(function (a, b) { return (b.pri || 0) - (a.pri || 0); });
    var pick = hit[0];
    var act = DO_TO_ACT[pick.do] || 'attack';
    return {
      act: act,
      slot: ACT_SLOT[act] || 1,
      strategyId: pick.strategyId || pick.id,
      why: pick.note || pick.do,
      matched: hit.length,
      rule: pick,
    };
  }

  /** 从 StrategyPack 拿编译好的规则；没有就现编 */
  function rulesOf(stylePack) {
    if (!stylePack) return [];
    if (Array.isArray(stylePack.rules) && stylePack.rules.length) {
      // 确保有 strategyId（StylePack 编译产物带）
      return stylePack.rules;
    }
    return [];
  }

  /**
   * 生成逐回合脚本。
   * 用 Core.duel 的 log 当骨架（它已经算了每回合双方打多少），
   * 本函数只负责给每回合贴「该出什么招」。
   *
   * @param {number} ai 我方第几只
   * @param {number} aj 对方第几只
   * @param {object} opts { rules, maxTurns }
   */
  function buildPlan(ai, aj, opts) {
    opts = opts || {};
    var Core = window.Core;
    if (!Core) return { ok: false, why: 'Core 未加载', plan: [] };

    var D = Core.getData();
    if (!D || !D.my || !D.foe) return { ok: false, why: '数据不全', plan: [] };

    var A = D.my[ai], B = D.foe[aj];
    if (!A || !B) return { ok: false, why: '精灵不存在', plan: [] };

    var rules = opts.rules || [];
    var maxTurns = opts.maxTurns || 20;
    var turnOffset = Number(opts.turnOffset) || 0;   // 前面已经打了多少回合

    // 单场推演（T 表就够，不需要 skills）
    var d;
    try { d = Core.duel(ai, aj, 1, 1, { variance: 0 }); } catch (e) { return { ok: false, why: 'duel 失败', plan: [] }; }
    if (!d || !d.log) return { ok: false, why: 'duel 无 log', plan: [] };

    var myHpMax = Number(A.hp) || 0;
    var foeHpMax = Number(B.hp) || 0;
    var hasHp = !!(myHpMax && foeHpMax);
    var myEnergy = 5;
    var plan = [];
    var first = (A.spd || 0) > (B.spd || 0);

    d.log.slice(0, maxTurns).forEach(function (row) {
      var turn = row.r;
      var globalTurn = turnOffset + turn;              // 全局回合号（决定阶段）
      var st = {
        turn: globalTurn,
        localTurn: turn,
        phase: phaseOfTurn(globalTurn).key,
        myHpPct: row.m,      // 0-1 比例，永远有（不受有没有真实 hp 影响）
        foeHpPct: row.f,
        energy: myEnergy,
        foeEnergy: 5,
        // 「下一击能杀」：对方剩余血量 ≤ 一次伤害
        canKill: row.f > 0.001 && row.dM > 0 && row.f <= row.dM * 1.05,
        first: first,
        typeMult: 1,
        fieldRole: A.role || null,
        score: 0,
        mark: 0,
        foeLikelySwap: row.f < 0.3,
      };

      var dec = decideTurn(st, rules);
      plan.push({
        turn: globalTurn,
        localTurn: turn,
        phase: phaseOfTurn(globalTurn).key,
        act: dec.act,
        slot: dec.slot,
        actCn: ACT_CN[dec.act] || dec.act,
        strategyId: dec.strategyId,
        why: dec.why,
        matched: dec.matched,
        // 有真实血量就出绝对值，没有就出百分比
        dmg:   hasHp ? Math.round(row.dM * foeHpMax) : Math.round(row.dM * 100) + '%',
        myHp:  hasHp ? Math.round(row.m * myHpMax)   : Math.round(row.m * 100) + '%',
        foeHp: hasHp ? Math.round(row.f * foeHpMax)  : Math.round(row.f * 100) + '%',
        myHpPct: row.m,
        foeHpPct: row.f,
      });

      // 能量：攻击耗 4，聚能回 2（每回合基础 +2）
      myEnergy = Math.min(10, myEnergy + 2 - (dec.act === 'attack' ? 4 : 0));
      if (myEnergy < 0) myEnergy = 0;
    });

    return {
      ok: true,
      plan: plan,
      A: { n: A.n, hp: myHpMax, spd: A.spd },
      B: { n: B.n, hp: foeHpMax, spd: B.spd },
      hasHp: hasHp,
      win: d.win,
      rounds: d.rounds,
    };
  }

  window.StrategyCompiler = {
    PHASES: PHASES,
    ACT_SLOT: ACT_SLOT,
    ACT_CN: ACT_CN,
    DO_TO_ACT: DO_TO_ACT,
    phaseOfTurn: phaseOfTurn,
    matchWhen: matchWhen,
    decideTurn: decideTurn,
    buildPlan: buildPlan,
  };
})();
