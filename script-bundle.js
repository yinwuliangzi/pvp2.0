/* 洛克装配台 · 脚本引擎（自动生成，勿手改）
 * 源：luoke-pilot/src/assembly/*.js
 * 生成：node tools/build-calc-script.mjs
 */
(function (root) {
  'use strict';
  var __mods = {};

  __mods["assembly-schema"] = (function () {

    // 装配图（AssemblyGraph）：策略层 + 脚本层的可组装数据格式
    //
    // 设计目标
    //   1. 「设计态」唯一真源：可视化工作台只读写这一个 JSON。
    //   2. 三层同构：phase(阶段) / strategy(策略) / logic(判定规则) 是逻辑积木，
    //      action(动作) 是脚本积木，asset(场景/元素) 是契约积木。
    //   3. 每一块积木都带 source，标明它来自现有代码的哪一处 —— 装配图能「照进」真实代码。
    //
    // 本文件只放常量与纯函数，不依赖 DOM，Node 与浏览器都能直接 import。

    const SCHEMA_ID = 'luoke.assembly';
    const SCHEMA_VERSION = 1;

    /** 积木种类。tier = 该种类所在的层，用于类型校验。 */
    const KINDS = {
      scene: {
        tier: 'contract',
        label: '场景',
        desc: '视觉层能判定的画面状态（决定此刻该不该出手）',
        input: [],
        output: ['scene'],
      },
      element: {
        tier: 'contract',
        label: '元素',
        desc: '视觉层识别出的一个可查询字段（血条 / 文本 / 模板 / 色块）',
        input: [],
        output: ['element'],
      },
      phase: {
        tier: 'strategy',
        label: '阶段',
        desc: '按回合区间划分的时间段，策略按阶段归集',
        input: ['ctx'],
        output: ['phase'],
      },
      strategy: {
        tier: 'strategy',
        label: '策略',
        desc: '某个阶段某个角色该出的招，挂一个动作当输出',
        input: ['phase'],
        output: ['plan'],
      },
      logic: {
        tier: 'strategy',
        label: '判定',
        desc: '一条纯函数规则：条件成立就改判到目标阶段，先命中先得',
        input: ['ctx', 'phase'],
        output: ['phase'],
      },
      action: {
        tier: 'script',
        label: '动作',
        desc: 'ActionScript 的一个 op（op 白名单来自 src/core/action-script.js）',
        input: ['frame'],
        output: ['action'],
      },
      branch: {
        tier: 'script',
        label: '分支',
        desc: '一个场景对应的一段动作序列（IF 场景 THEN 脚本），整体派发器',
        input: ['scene', 'ctx'],
        output: ['action'],
      },
      // 贯穿三层的「流水线阶段」指示器：帧 → 阶段 → 策略 → 脚本 → 恢复。
      // 不参与任何计算，只是把数据流方向画清楚，工作台上读得懂。
      overview: {
        tier: 'overview',
        label: '流程',
        desc: '流水线阶段指示器（只做导航，不参与决策）',
        input: [],
        output: [],
      },
    };

    const TIER_LABEL = {
      contract: '契约',
      strategy: '策略',
      script: '脚本',
    };

    /** 与 src/core/action-script.js 的 OPS 保持一致（该文件是权威来源）。 */
    const OP_WHITELIST = [
      'tap', 'long_press', 'swipe', 'key', 'text',
      'wait', 'waitfor', 'waituntil_gone', 'assert', 'recover', 'log',
    ];

    /** 与 src/core/feature-frame.js 的 SCENES 保持一致。 */
    const SCENE_KEYS = [
      'unknown', 'lobby', 'battle', 'battle_skill', 'result', 'team', 'backpack',
    ];

    /** 与 src/core/feature-frame.js 的元素构造器保持一致。 */
    const ELEMENT_TYPES = ['bar', 'text', 'template', 'blob'];

    /** 与 src/strategy/engine.js 的 ACT_SLOT 保持一致。 */
    const ACT_SLOT = { attack: 1, charge: 2, counter: 3, switch: 4 };
    const ROLES = ['info', 'tank', 'sweep'];

    /**
     * 判定上下文（ctx）字段的默认值 —— 与 engine.js frameToCtx 里的硬编码默认值逐项对齐。
     * 这是 handoff 第十一节「阻断性问题 1」的显式化：哪几个字段还没有识别来源。
     */
    const CTX_FIELDS = [
      { key: 'turn',      type: 'number',  def: 1,      source: 'text:turn',          known: true,  desc: '回合数' },
      { key: 'myHpPct',   type: 'number',  def: 100,    source: 'bar:my_hp_1 ×100',   known: true,  desc: '我方当前血量百分比' },
      { key: 'foeHpPct',  type: 'number',  def: 100,    source: 'bar:foe_hp_1 ×100',  known: true,  desc: '对手当前血量百分比' },
      { key: 'myMana',    type: 'number',  def: 3,      source: '⚠ 默认值，未识别',    known: false, desc: '我方魔力' },
      { key: 'foeMana',   type: 'number',  def: 3,      source: '⚠ 默认值，未识别',    known: false, desc: '对手魔力' },
      { key: 'myEnergy',  type: 'number',  def: 5,      source: '⚠ 默认值，未识别',    known: false, desc: '我方能量' },
      { key: 'foeEnergy', type: 'number',  def: 5,      source: '⚠ 默认值，未识别',    known: false, desc: '对手能量' },
      { key: 'foeForced', type: 'boolean', def: false,  source: '⚠ 默认值，未识别',    known: false, desc: '对手是否被迫聚能' },
    ];

    /** 条件运算符白名单：全部是纯函数，便于编译和校验。 */
    const COND_OPS = {
      '==':  { args: 1, label: '等于',   test: (v, [b]) => v === b },
      '!=':  { args: 1, label: '不等于', test: (v, [b]) => v !== b },
      '>':   { args: 1, label: '大于',   test: (v, [b]) => v > b },
      '>=':  { args: 1, label: '大于等于', test: (v, [b]) => v >= b },
      '<':   { args: 1, label: '小于',   test: (v, [b]) => v < b },
      '<=':  { args: 1, label: '小于等于', test: (v, [b]) => v <= b },
      'and': { args: 2, variadic: true, label: '且', test: (v, a) => a.every(Boolean) },
      'or':  { args: 2, variadic: true, label: '或', test: (v, a) => a.some(Boolean) },
      'not': { args: 0, label: '非',     test: (v) => !v },
      // 特殊算子：读「按回合兜底的阶段 key」，对应 engine.js 的 byTurn.key === 'build'
      'phaseIs': { args: 1, label: '按回合段是', test: (v, [key]) => v === key, special: 'phase' },
    };

    /** 三组默认数据：分别对应 handoff 里描述的策略层 / 脚本层 / 契约层。 */
    const DEFAULT_ENV = {
      turnMin: 1,
      turnMax: 50,
      defaultWaitMs: 600,
      pollMs: 300,
      idleWaitMs: 500,
      // 用户「认领」为已识别的 ctx 字段（默认空 = 与 handoff 现状一致：5 个字段未识别）
      knownFields: [],
    };

    /** 上下文字段 → 帧里的元素名（见 assembly-validate.js 的 CTX_TO_ELEMENT，两处保持一致） */
    const CTX_TO_ELEMENT = {
      turn: 'turn',
      myHpPct: 'my_hp_1',
      foeHpPct: 'foe_hp_1',
      myMana: 'my_mana',
      foeMana: 'foe_mana',
      myEnergy: 'my_energy',
      foeEnergy: 'foe_energy',
      foeForced: 'foe_forced',
    };

    function emptyGraph(name = '未命名装配图') {
      return {
        schema: SCHEMA_ID,
        version: SCHEMA_VERSION,
        name,
        updated_ms: Date.now(),
        env: { ...DEFAULT_ENV },
        nodes: [],
        links: [],
      };
    }

    // ---- 纯函数辅助 ----

    const isNode = (x) => !!x && typeof x === 'object' && typeof x.id === 'string' && !!KINDS[x.kind];

    // 索引缓存：装配图 65 个节点 × 成千上万次查找，线性 find 太慢。
    // 用 WeakMap 缓存，图对象被替换（工作台编辑时会产生新对象）时自动失效。
    const _index = new WeakMap();

    function indexOf(graph) {
      if (!graph || !Array.isArray(graph.nodes)) return null;
      let idx = _index.get(graph);
      if (idx && idx.size === graph.nodes.length && idx.ref === graph.nodes) return idx;
      const byId = new Map();
      const byKind = new Map();
      for (const n of graph.nodes) {
        if (!n || typeof n.id !== 'string') continue;
        byId.set(n.id, n);
        if (!byKind.has(n.kind)) byKind.set(n.kind, []);
        byKind.get(n.kind).push(n);
      }
      idx = { byId, byKind, size: graph.nodes.length, ref: graph.nodes };
      _index.set(graph, idx);
      return idx;
    }

    function nodeById(graph, id) {
      const idx = indexOf(graph);
      if (idx) return idx.byId.get(id) || null;
      return (graph?.nodes || []).find(n => n.id === id) || null;
    }

    function nodesOfKind(graph, kind) {
      const idx = indexOf(graph);
      if (idx) return [...(idx.byKind.get(kind) || [])];
      return (graph?.nodes || []).filter(n => n.kind === kind);
    }

    function linksInto(graph, toId, kind = null) {
      return (graph.links || []).filter(l => l.to === toId && (!kind || l.kind === kind));
    }

    function linksOutof(graph, fromId, kind = null) {
      return (graph.links || []).filter(l => l.from === fromId && (!kind || l.kind === kind));
    }

    /** 从根节点沿 link 下钻（用于生成 action 序列），带环检测。 */
    function walk(graph, fromId, kind = null, seen = new Set()) {
      const out = [];
      if (seen.has(fromId)) return out;
      seen.add(fromId);
      for (const l of linksOutof(graph, fromId, kind)) {
        const n = nodeById(graph, l.to);
        if (n) out.push({ node: n, link: l });
      }
      return out;
    }

    /** 节点在画布上的兜底位置（没有 pos 时按 kind 自动排版）。 */
    function posOf(node, index = 0) {
      if (node && node.pos && Number.isFinite(node.pos.x) && Number.isFinite(node.pos.y)) {
        return { x: node.pos.x, y: node.pos.y };
      }
      const col = { contract: 0, strategy: 1, script: 2 }[KINDS[node?.kind]?.tier] ?? 1;
      return { x: 40 + col * 320, y: 60 + index * 92 };
    }


    return {
    SCHEMA_ID: SCHEMA_ID,
    SCHEMA_VERSION: SCHEMA_VERSION,
    KINDS: KINDS,
    TIER_LABEL: TIER_LABEL,
    OP_WHITELIST: OP_WHITELIST,
    SCENE_KEYS: SCENE_KEYS,
    ELEMENT_TYPES: ELEMENT_TYPES,
    ACT_SLOT: ACT_SLOT,
    ROLES: ROLES,
    CTX_FIELDS: CTX_FIELDS,
    COND_OPS: COND_OPS,
    DEFAULT_ENV: DEFAULT_ENV,
    CTX_TO_ELEMENT: CTX_TO_ELEMENT,
    emptyGraph: emptyGraph,
    isNode: isNode,
    indexOf: indexOf,
    nodeById: nodeById,
    nodesOfKind: nodesOfKind,
    linksInto: linksInto,
    linksOutof: linksOutof,
    walk: walk,
    posOf: posOf
    };
  })();

  __mods["frame-fixture"] = (function () {

    // 从装配图构造 FeatureFrame（设计态用，不经过视觉层）
    //
    // 帧形状严格对齐 src/core/feature-frame.js：
    //   { frame_id, timestamp_ms, platform, resolution, scene, elements, context }
    // 只有这里会「假装」视觉层已经跑完；判定/选策略/出脚本全部走真实逻辑的镜像实现。

    /** 元素规格：{ name, value } → FeatureFrame 元素对象 */
    function makeElement(name, value) {
      if (name === 'turn') return { type: 'text', name, value: String(value), bbox: [900, 30, 40, 30], confidence: 1 };
      if (/_hp_\d+$/.test(name) || /_bar$/.test(name)) {
        const v = Math.max(0, Math.min(1, Number(value)));
        return { type: 'bar', name, value: v, bbox: [100, 700, 400, 10] };
      }
      if (/^skill_\d+$/.test(name)) return { type: 'template', name, score: Number(value) || 0.9, bbox: [1400, 900, 80, 80] };
      if (/_energy$/.test(name) || /_mana$/.test(name)) return { type: 'text', name, value: String(value), bbox: [0, 0, 10, 10], confidence: 1 };
      return { type: 'text', name, value: String(value), bbox: [0, 0, 10, 10], confidence: 1 };
    }

    /**
     * @param {object} spec  { scene, elements: { name: value }, frame_id }
     * @returns FeatureFrame
     */
    function buildFrame(spec) {
      const elements = Object.entries(spec.elements || {}).map(([name, value]) => makeElement(name, value));
      return {
        frame_id: spec.frame_id ?? 0,
        timestamp_ms: Date.now(),
        platform: 'pc',
        resolution: [1920, 1080],
        scene: spec.scene || 'unknown',
        elements,
        context: {},
      };
    }

    /** 帧里的字段 → 判定上下文（与 src/strategy/engine.js frameToCtx 完全一致，包括硬编码默认值） */
    function frameToCtx(frame) {
      const get = (n) => frame.elements.find(x => x.name === n) || null;
      const bar = (n, def = 1) => {
        const e = get(n);
        return e && typeof e.value === 'number' ? e.value : def;
      };
      const text = (n, def = '') => {
        const e = get(n);
        return e ? e.value : def;
      };
      return {
        turn: Number(text('turn', '1')) || 1,
        myHpPct: bar('my_hp_1', 1) * 100,
        foeHpPct: bar('foe_hp_1', 1) * 100,
        // 血条是否真的测到（与 engine.js 保持一致，缺失时上面的 100% 只是占位）
        myHpKnown: !!get('my_hp_1'),
        foeHpKnown: !!get('foe_hp_1'),
        myMana: 3,      // ⚠ 未识别
        foeMana: 3,     // ⚠ 未识别
        myEnergy: 5,    // ⚠ 未识别
        foeEnergy: 5,   // ⚠ 未识别
        foeForced: false, // ⚠ 未识别
      };
    }

    /** 四个开箱可用的演示帧（第 1 个是战斗帧，后面是不同阶段） */
    function demoFrames() {
      const mk = (label, scene, elements) => ({ label, frame: buildFrame({ scene, elements }) });
      return [
        mk('第 1 回合 · 开局', 'battle', { turn: '1', my_hp_1: 1, foe_hp_1: 1 }),
        mk('第 8 回合 · 压制', 'battle', { turn: '8', my_hp_1: 0.85, foe_hp_1: 0.72 }),
        mk('第 14 回合 · 发育', 'battle', { turn: '14', my_hp_1: 0.66, foe_hp_1: 0.61 }),
        mk('第 20 回合 · 斩杀', 'battle', { turn: '20', my_hp_1: 0.55, foe_hp_1: 0.24 }),
        mk('第 30 回合 · 残局', 'battle', { turn: '30', my_hp_1: 0.31, foe_hp_1: 0.28 }),
      ];
    }

    const DEMO_CTX = {
      turn: 20,
      myHpPct: 55,
      foeHpPct: 24,
      myMana: 3,
      foeMana: 3,
      myEnergy: 5,
      foeEnergy: 5,
      foeForced: false,
    };


    return {
    makeElement: makeElement,
    buildFrame: buildFrame,
    frameToCtx: frameToCtx,
    demoFrames: demoFrames,
    DEMO_CTX: DEMO_CTX
    };
  })();

  __mods["assembly-sim"] = (function () {
  var { CTX_FIELDS, COND_OPS, ACT_SLOT, DEFAULT_ENV, nodeById, linksOutof, linksInto } = __mods["assembly-schema"];

    // 设计态模拟器：在装配图（纯 JSON）上跑一遍 帧 → 阶段 → 策略 → 动作
    //
    // 这相当于 src/strategy/engine.js + src/calculator/bridge.js + src/script/interpreter.js
    // 的「无副作用」版本，供工作台实时预览，不需要协议层、不需要平台输入。
    //
    // 语义对齐（很重要）：
    //   phaseOf      → PHASES 按回合兜底，然后 4 条规则按顺序「先命中先得」；见 engine.js 27-41 行
    //   frameToCtx   → 缺失字段用默认值；默认值表见 assembly-schema.js 的 CTX_FIELDS
    //   pickStrategy → prim+角色 → 任意 prim → 角色匹配 → 该阶段第一条
    //   strategyToScript → log + tap(skill_槽位) + wait(waitMs)
    //
    // 本文件不 import engine.js —— 设计态必须能脱离真实代码独立跑（后续接运行时再做适配层）。



    const CTX_DEF = Object.fromEntries(CTX_FIELDS.map(f => [f.key, f.def]));

    // 条件表达式只有一种语法（对应 COND_OPS 里 test(v, args) 的签名）：
    //   { field: 'foeEnergy', op: '<=', args: [2] }                  读 ctx.foeEnergy，与常量 2 比较
    //   { field: 'foeForced', op: '==', args: [true] }
    //   { op: 'and', args: [ {field:'turn',op:'>=',args:[17]}, {...} ] }   嵌套子表达式
    // `field` 就写在最外层，args 里永远是「常量或子表达式」，不允许再出现 field。
    // 求值需要一个「按回合兜底阶段」的上下文，phaseIs 算子要读它。
    // 为保持 evalExpr 是纯函数，phaseKey 通过第二参数显式传入。
    function evalExpr(expr, ctx, phaseKey = null) {
      if (!expr || typeof expr !== 'object') return false;
      // 宽容解析：允许现场手写的 { and: [..] } / { or: [..] }（工作台导出与人工编辑更顺手），
      // 内部一律归一到 { op, args } 规范形。
      const node = normalizeExpr(expr);
      const spec = COND_OPS[node.op];
      if (!spec) return false;

      if (spec.special === 'phase') {
        return !!spec.test(phaseKey, node.args || []);
      }

      if (spec.args === 0) {
        // not：作用于 expr.arg
        return !evalExpr(node.arg, ctx, phaseKey);
      }
      const args = (node.args || []).map(a => (a && typeof a === 'object' ? evalExpr(a, ctx, phaseKey) : a));

      if (node.field !== undefined) {
        const v = ctx[node.field];
        return !!spec.test(v, args);
      }
      // 无 field：布尔组合
      return !!spec.test(undefined, args);
    }

    /** 把 {and:[...]} / {or:[...]} 归一成 {op:'and',args:[...]} */
    function normalizeExpr(e) {
      if (!e || typeof e !== 'object') return e;
      if (e.op) return e;
      if (Array.isArray(e.and)) return { ...e, op: 'and', args: e.and };
      if (Array.isArray(e.or)) return { ...e, op: 'or', args: e.or };
      return e;
    }

    /** 静默版本：求值失败一律当 false（防止一条坏规则炸掉整个面板） */
    function safeEval(expr, ctx, phaseKey = null) {
      try {
        return !!evalExpr(expr, ctx, phaseKey);
      } catch {
        return false;
      }
    }

    /** 表达式读了哪些 ctx 字段（判定规则用它做「依赖了哪些默认值」的检查） */
    function fieldsOfExpr(e, out = new Set()) {
      e = normalizeExpr(e);
      if (!e || typeof e !== 'object') return [...out];
      if (e.field) out.add(e.field);
      for (const a of e.args || []) if (a && typeof a === 'object') fieldsOfExpr(a, out);
      if (e.arg) fieldsOfExpr(e.arg, out);
      return [...out];
    }

    /** 找到 phaseOf 的「按回合兜底」结果：from <= turn <= to 的第一个；越界则用最后一个 */
    function phaseByTurn(graph, turn) {
      const phases = graph.nodes.filter(n => n.kind === 'phase').sort((a, b) => (a.from ?? 0) - (b.from ?? 0));
      if (!phases.length) return null;
      for (const p of phases) if (turn >= p.from && turn <= p.to) return p;
      return phases[phases.length - 1];
    }

    /**
     * 判定阶段：复刻 engine.js phaseOf 的执行顺序。
     * 返回 { phase, byTurn, hit }，hit 标明是哪一条规则改写了结果（null = 按回合兜底）。
     */
    function phaseOfGraph(graph, turn, ctx) {
      const byTurn = phaseByTurn(graph, turn);
      const rules = graph.nodes
        .filter(n => n.kind === 'logic')
        .sort((a, b) => (b.pri ?? 0) - (a.pri ?? 0));

      for (const g of rules) {
        // 与 engine.js 相同：规则自带自己的前提条件（例如 turn >= 5），不是无条件全局生效
        let ok = false;
        try {
          ok = typeof g.cond === 'function' ? !!g.cond(turn, ctx) : safeEval(g.expr, ctx, byTurn?.key ?? null);
        } catch {
          ok = false;
        }
        if (!ok) continue;
        const goto = linksOutof(graph, g.id, 'goto')[0];
        const target = goto ? nodeById(graph, goto.to) : null;
        // 只允许「改判到某个已注册阶段」；goto 指向不存在的阶段时跳过该规则，不中断后续规则
        if (target && target.kind === 'phase') return { phase: target, byTurn, hit: g };
      }
      return { phase: byTurn, byTurn, hit: null };
    }

    /** 某阶段下的策略，按声明顺序 */
    function strategiesOfPhase(graph, phaseNode) {
      if (!phaseNode) return [];
      // 优先用 toPhase（显式挂接），其次用 contains（画布上拖进阶段）—— 两种挂法等价
      const fromLinks = (kind) => linksInto(graph, phaseNode.id, kind).map(l => nodeById(graph, l.from));
      const list = [...fromLinks('toPhase'), ...fromLinks('contains')];
      const seen = new Set();
      return list.filter(n => n && n.kind === 'strategy' && !seen.has(n.id) && seen.add(n.id));
    }

    /** 选策略：复刻 engine.js pickStrategy 的四档优先级，并返回命中的是哪一档 */
    function pickStrategyGraph(graph, phaseNode, role = 'info') {
      const list = strategiesOfPhase(graph, phaseNode);
      if (!list.length) return { strat: null, tier: 0, list };
      let hit = list.find(s => s.prim && s.role === role);
      if (hit) return { strat: hit, tier: 1, list };
      hit = list.find(s => s.prim);
      if (hit) return { strat: hit, tier: 2, list };
      hit = list.find(s => s.role === role);
      if (hit) return { strat: hit, tier: 3, list };
      return { strat: list[0], tier: 4, list };
    }

    /** 从 FeatureFrame 提取判定上下文（对齐 engine.js frameToCtx） */
    function frameToCtxGraph(frame, extra = {}) {
      const el = (name) => (frame?.elements || []).find(e => e.name === name) || null;
      // 数值字段：血条是 bar（number），而能量/魔力是 OCR 出来的 text（字符串）。
      // 这里两种都要能吃 —— 否则视觉层补上 text 元素后依然读不到，是个隐形坑。
      const num = (name, def) => {
        const e = el(name);
        if (!e) return def;
        if (typeof e.value === 'number') return e.value;
        const n = Number(String(e.value).trim());
        return Number.isFinite(n) ? n : def;
      };
      const txt = (name) => {
        const e = el(name);
        return e ? e.value : undefined;
      };
      const turn = txt('turn');
      return {
        turn: extra.turn ?? (Number(turn) || CTX_DEF.turn),
        myHpPct: extra.myHpPct ?? num('my_hp_1', 1) * 100,
        foeHpPct: extra.foeHpPct ?? num('foe_hp_1', 1) * 100,
        // 血条是否真的测到 —— 与 engine.js 保持一致。
        // 缺失时上面的 100% 只是占位，不能当成"敌人满血"来做决策
        // （实测敌方血条被特效遮挡时会因此把"该斩杀"误判成"信息试探"）。
        myHpKnown: extra.myHpKnown ?? !!el('my_hp_1'),
        foeHpKnown: extra.foeHpKnown ?? !!el('foe_hp_1'),
        // 以下 5 个字段在 engine.js 里是硬编码默认值 —— 但先从帧里尝试读取，
        // 这样将来视觉层补上 *_energy / *_mana / foe_forced 元素时，装配图不用改就能用。
        // 帧里没有该元素（或值解析不出数字）时，行为与 engine.js 完全一致。
        myMana: extra.myMana ?? num('my_mana', CTX_DEF.myMana),
        foeMana: extra.foeMana ?? num('foe_mana', CTX_DEF.foeMana),
        myEnergy: extra.myEnergy ?? num('my_energy', CTX_DEF.myEnergy),
        foeEnergy: extra.foeEnergy ?? num('foe_energy', CTX_DEF.foeEnergy),
        foeForced: extra.foeForced ?? boolFromFrame(el('foe_forced'), CTX_DEF.foeForced),
      };
    }

    function boolFromFrame(e, def) {
      if (!e) return def;
      const v = e.value;
      if (typeof v === 'boolean') return v;
      const s = String(v).trim().toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(s)) return true;
      if (['false', '0', 'no', 'off'].includes(s)) return false;
      return def;
    }

    /** 动作 → ActionScript 的 op 对象（屏幕坐标由运行时解析，这里不带坐标） */
    function actionToOp(n) {
      switch (n.op) {
        case 'tap': return { op: 'tap', target: { ...(n.target || {}) }, randomize: n.randomize ?? true };
        case 'long_press': return { op: 'long_press', target: { ...(n.target || {}) }, ms: n.ms ?? 800 };
        case 'swipe': return { op: 'swipe', x1: n.x1, y1: n.y1, x2: n.x2, y2: n.y2, duration_ms: n.duration_ms ?? 300 };
        case 'key': return { op: 'key', code: n.code };
        case 'text': return { op: 'text', value: n.value };
        case 'wait': return { op: 'wait', ms: n.ms ?? 100 };
        case 'waitfor': return { op: 'waitfor', target: { ...(n.target || {}) }, timeout_ms: n.timeout_ms ?? 2000 };
        case 'waituntil_gone': return { op: 'waituntil_gone', target: { ...(n.target || {}) }, timeout_ms: n.timeout_ms ?? 2000 };
        case 'assert': return { op: 'assert', target: { ...(n.target || {}) }, on_fail: n.on_fail ?? 'recover' };
        case 'recover': return { op: 'recover' };
        case 'log': return { op: 'log', message: n.message ?? '' };
        default: return { op: 'wait', ms: 100 };
      }
    }

    /** 从某个动作开始把 after 链展开成动作数组 */
    function chainOf(graph, startId) {
      const out = [];
      const seen = new Set();
      let cur = startId;
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        const n = nodeById(graph, cur);
        if (!n) break;
        out.push(n);
        cur = linksOutof(graph, cur, 'after')[0]?.to ?? null;
      }
      return out;
    }

    /**
     * 每个上下文分量的来源（问题 2 的最小版：不再「读不到就静默用默认值」）：
     *   'vis' 视觉识别到了（帧里有对应元素且值合法）
     *   'inj' 外部显式注入（state/extra 传了值，模拟面板手动改的那类）
     *   'def' 读不到，回落硬编码默认值 —— ⚠ 这类字段会让依赖它的规则静默失效
     *
     * @returns {Record<string,'vis'|'inj'|'def'>}
     */
    function ctxSources(frame, extra = {}) {
      const el = (name) => (frame?.elements || []).find(e => e.name === name) || null;
      const numeric = (name) => {
        const e = el(name);
        if (!e) return false;
        if (typeof e.value === 'number') return true;
        return Number.isFinite(Number(String(e.value).trim()));
      };
      const injected = (k) => extra[k] !== undefined && extra[k] !== null;
      const pick = (k, fromFrame) => (injected(k) ? 'inj' : fromFrame ? 'vis' : 'def');
      return {
        turn: pick('turn', Number.isFinite(Number(el('turn')?.value)) && el('turn') != null),
        myHpPct: pick('myHpPct', numeric('my_hp_1')),
        foeHpPct: pick('foeHpPct', numeric('foe_hp_1')),
        myMana: pick('myMana', numeric('my_mana')),
        foeMana: pick('foeMana', numeric('foe_mana')),
        myEnergy: pick('myEnergy', numeric('my_energy')),
        foeEnergy: pick('foeEnergy', numeric('foe_energy')),
        foeForced: pick('foeForced', el('foe_forced') != null),
      };
    }

    /**
     * 主体：跑一帧。
     * @param {object} frame  FeatureFrame 形状 { scene, elements, frame_id }
     * @param {object} state  { role, waitMs, ...ctx 覆盖 }
     */
    /**
     * 按策略意图，从「当前 4 个技能」里挑一格真正该点的。
     *
     * moves 形如 [{ n: '岩脉崩毁', p: 204, c: 4, r: 0, t: '物攻', e: '地' }, ...]（最多 4 个）。
     * 装配图里写死的 act-skill-N 只是「作者意图」，实际点哪一格要看玩家配了什么。
     *
     * 返回 { idx: 1..4, n: 技能名 } 或 null（null = 该动作不是技能，比如换人）。
     */
    function pickSkillSlot(act, moves) {
      const list = (moves || [])
        .map((m, i) => (m && m.n ? {
          idx: i + 1, n: m.n,
          p: Number(m.p) || 0, c: Number(m.c) || 0, r: Number(m.r) || 0,
          t: m.t || '', e: m.e || '',
          // 计算器算好的实战数据（可选）：打到对手多少、够不够一击带走
          dmg: Number(m.dmg) || 0,
          canKill: !!m.canKill,
        } : null))
        .filter(Boolean);
      if (!list.length) return null;

      // 「攻击技」= 有威力、且不是聚能/增益类
      const isAttack = (m) => m.p > 0 && !/聚能|充能|蓄力|强化|鼓舞|战意|护盾|回复|治疗/i.test(m.n);
      const isCharge = (m) => /聚能|充能|蓄力|强化|鼓舞|战意|蓄势/i.test(m.n);
      const isCounter = (m) => m.r > 0;

      switch (act) {
        case 'attack': {
          const c = list.filter(isAttack);
          if (!c.length) break;
          // ① 能一击带走就先带走（多个能杀选最省能量的）
          const kills = c.filter((m) => m.canKill);
          if (kills.length) {
            kills.sort((a, b) => a.c - b.c || b.p - a.p);
            return kills[0];
          }
          // ② 都杀不了：威力优先，同威力取耗能低的（省能量）
          c.sort((a, b) => b.p - a.p || a.c - b.c);
          return c[0];
        }
        case 'charge': {
          const c = list.filter(isCharge);
          if (c.length) return c[0];
          // 没有聚能技：取耗能最低的那格当「省着打」
          return [...list].sort((a, b) => a.c - b.c)[0];
        }
        case 'counter': {
          const c = list.filter(isCounter);
          if (c.length) return c[0];
          break;
        }
        case 'switch':
          return null;   // 换人不是技能槽
      }

      // 兜底：按 ACT_SLOT 的语义槽（attack=1 charge=2 counter=3 switch=4）
      const idx = ACT_SLOT[act] || 1;
      return list[idx - 1] || list[0];
    }

    function simulate(graph, frame, state = {}) {
      const env = { ...DEFAULT_ENV, ...(graph.env || {}) };
      const ctx = frameToCtxGraph(frame, state);
      const sources = ctxSources(frame, state);
      const trace = [];
      const script = { frame_id: frame?.frame_id ?? 0, created_ms: 0, actions: [] };
      const branch = graph.nodes.find(n => n.kind === 'branch' && n.on === frame?.scene) || null;

      trace.push({ step: 'scene', msg: `场景 = ${frame?.scene ?? 'unknown'}`, hit: !!branch });

      // 1) 非战斗：走该场景自己的分支，没有就空转等待
      const isBattle = frame?.scene === 'battle' || frame?.scene === 'battle_skill';
      if (!isBattle) {
        const idle = env.idleWaitMs ?? 500;
        if (branch) {
          const heads = linksOutof(graph, branch.id, 'branchTo');
          if (heads.length) {
            const chain = chainOf(graph, heads[0].to);
            script.actions.push(...chain.map(actionToOp));
            trace.push({ step: 'branch', msg: `场景分支 ${branch.id} → ${chain.length} 个动作`, hit: true });
          }
        }
        if (!script.actions.length) {
          script.actions.push({ op: 'wait', ms: idle });
          trace.push({ step: 'branch', msg: `无分支可用 → 空转等待 ${idle}ms`, hit: false });
        }
        return finish();
      }

      // 2) 阶段判定
      const turn = Math.max(1, ctx.turn);
      const { phase, byTurn, hit } = phaseOfGraph(graph, turn, ctx);
      if (!phase) {
        trace.push({ step: 'phase', msg: '装配图里没有任何阶段', hit: false });
        script.actions.push({ op: 'wait', ms: env.idleWaitMs ?? 500 });
        return finish();
      }
      trace.push({
        step: 'phase',
        msg: hit
          ? `回合 ${turn} 兜底 = ${byTurn?.label}(${byTurn?.key}) → 命中规则 ${hit.id} → ${phase.label}(${phase.key})`
          : `回合 ${turn} 按回合兜底 = ${phase.label}(${phase.key})`,
        hit: !!hit,
        phase: phase.key,
        rule: hit?.id ?? null,
        // 这条命中规则读了哪些「其实是默认值」的字段 —— 这类判定不可信，必须让使用者看见
        defaultDeps: hit ? fieldsOfExpr(hit.expr).filter((f) => sources[f] === 'def') : [],
      });
      if (hit) {
        const deps = fieldsOfExpr(hit.expr).filter((f) => sources[f] === 'def');
        if (deps.length) {
          trace.push({
            step: 'phase',
            warn: true,
            // 中性表述：只陈述「这条规则读了抓不到的字段」这个事实。
            // 不判断「结论对不对」—— 规则可能碰巧是由可见字段命中的（如 or 里的一支）。
            msg: `规则 ${hit.id} 依赖未识别字段 [${deps.join(', ')}]（恒为默认值），该判定需人工复核`,
          });
        }
      }

      // 3) 选策略
      const role = state.role || 'info';
      const picked = pickStrategyGraph(graph, phase, role);
      if (!picked.strat) {
        trace.push({ step: 'pick', msg: `阶段 ${phase.label} 下没有策略`, hit: false });
        script.actions.push({ op: 'wait', ms: env.idleWaitMs ?? 500 });
        return finish();
      }
      const TIER = {
        1: '主推 + 角色匹配',
        2: '主推（借用其它角色）',
        3: '角色匹配（非主推）',
        4: '退化：该阶段第一条',
      };
      trace.push({ step: 'pick', msg: `角色 ${role} → ${picked.strat.id} ${picked.strat.name}（${TIER[picked.tier]}）`, hit: picked.tier <= 2 });
      if (picked.tier >= 3) trace.push({ step: 'pick', warn: true, msg: TIER[picked.tier] + '：建议给该阶段补一条主推' });

      // 4) 生成 ActionScript：log + 策略输出 + wait
      const s = picked.strat;
      script.actions.push({ op: 'log', message: `阶段=${s.phase_key || phase.key} 策略=${s.tag || s.id} ${s.name} → ${s.act}` });

      const outs = linksOutof(graph, s.id, 'output');
      if (outs.length) {
        for (const l of outs) {
          const chain = chainOf(graph, l.to);
          script.actions.push(...chain.map(actionToOp));
        }
      } else {
        const slot = ACT_SLOT[s.act] || 1;
        script.actions.push({ op: 'tap', target: { template: 'skill_' + slot }, randomize: true });
        trace.push({ step: 'output', warn: true, msg: `策略 ${s.id} 没有 output 动作，按 ACT_SLOT 兜底为 skill_${slot}` });
      }

      // 4.5) 技能槽重映射：把装配图里写死的 skill_N 换成「当前 4 个技能里最合适的那一格」
      // 装配图管的是「用攻击技/用聚能技」这种意图，具体点第几格要看玩家配了什么。
      if (Array.isArray(state.moves) && state.moves.length) {
        const chosen = pickSkillSlot(s.act, state.moves);
        if (chosen) {
          let hit = 0;
          for (const a of script.actions) {
            if (a.op !== 'tap' || !a.target) continue;
            if (!/^skill_\d$/.test(String(a.target.template || ''))) continue;
            a.target = { ...a.target, template: 'skill_' + chosen.idx };
            a.skillSlot = chosen.idx;
            a.skillName = chosen.n;
            if (chosen.dmg > 0) a.skillDmg = chosen.dmg;
            if (chosen.canKill) a.skillCanKill = true;
            hit++;
          }
          if (hit) {
            const why = chosen.canKill
              ? '能一击带走'
              : (chosen.dmg > 0 ? '打 ' + chosen.dmg + ' 伤害' : '');
            trace.push({ step: 'slot', msg: `技能槽 ${chosen.idx}「${chosen.n}」← ${s.act}` + (why ? '（' + why + '）' : ''), hit: true });
          }
        }
      }

      // 4.6) 换人：按钮坐标还没标定，默认跳过（乱点会白打一个技能）
      if (s.act === 'switch') {
        const swTarget = state.uiTargets && state.uiTargets.switch;
        if (swTarget && swTarget.template) {
          let hit = 0;
          for (const a of script.actions) {
            if (a.op !== 'tap' || !a.target) continue;
            if (!/^skill_\d$/.test(String(a.target.template || ''))) continue;
            a.target = { ...a.target, template: swTarget.template };
            hit++;
          }
          if (hit) trace.push({ step: 'slot', msg: '换人 → ' + swTarget.template, hit: true });
        } else {
          let skipped = 0;
          for (const a of script.actions) {
            if (a.op !== 'tap') continue;
            a.skip = true;
            skipped++;
          }
          if (skipped) {
            trace.push({
              step: 'slot',
              warn: true,
              msg: '换人按钮坐标未标定，已标记跳过（配置 uiTargets.switch 后才会点）',
            });
          }
        }
      }

      const waitMs = state.waitMs ?? env.defaultWaitMs;
      if (waitMs > 0) script.actions.push({ op: 'wait', ms: waitMs });

      return finish(phase, picked, role);

      function finish(phaseNode = null, pickedResult = null, roleVal = null) {
        return {
          script,
          trace,
          phase: phaseNode ? { key: phaseNode.key, label: phaseNode.label, color: phaseNode.color, id: phaseNode.id } : null,
          strategy: pickedResult?.strat
            ? {
                id: pickedResult.strat.id,
                tag: pickedResult.strat.tag,
                name: pickedResult.strat.name,
                role: pickedResult.strat.role,
                act: pickedResult.strat.act,
                tier: pickedResult.tier,
              }
            : null,
          role: roleVal,
          ctx,
          sources,
          // 哪些 ctx 字段这次是「读不到、用了默认值」—— 工作台据此标红
          defaultFields: Object.entries(sources).filter(([, v]) => v === 'def').map(([k]) => k),
          branch: branch?.id ?? null,
          ok: trace.every(t => !t.warn),
        };
      }
    }

    /** 把模拟结果格式化成给人看的文本（CLI 与工作台共用） */
    function formatTrace(result) {
      const lines = [];
      for (const t of result.trace) lines.push(`${t.warn ? '⚠ ' : '· '}${t.msg}`);
      lines.push('');
      lines.push(JSON.stringify(result.script.actions, null, 2));
      return lines.join('\n');
    }


    return {
    evalExpr: evalExpr,
    normalizeExpr: normalizeExpr,
    safeEval: safeEval,
    fieldsOfExpr: fieldsOfExpr,
    phaseByTurn: phaseByTurn,
    phaseOfGraph: phaseOfGraph,
    strategiesOfPhase: strategiesOfPhase,
    pickStrategyGraph: pickStrategyGraph,
    frameToCtxGraph: frameToCtxGraph,
    actionToOp: actionToOp,
    chainOf: chainOf,
    ctxSources: ctxSources,
    pickSkillSlot: pickSkillSlot,
    simulate: simulate,
    formatTrace: formatTrace
    };
  })();

  __mods["assembly-graph"] = (function () {
  var { ACT_SLOT, DEFAULT_ENV, SCHEMA_ID, SCHEMA_VERSION } = __mods["assembly-schema"];

    // 默认装配图：把 handoff 里的 5 阶段 × 27 策略 × 判定规则 × 脚本动作 落成可编辑的 JSON
    //
    // 每一块积木的 source 字段标明它的原始出处（文件:行），方便工作台上鼠标悬停时「溯源」。
    // 改这份文件 = 改默认装配；真实的 engine.js / phases.js 不受影响（设计态）。



    // ---------------------------------------------------------------- 原始数据

    // 与 src/strategy/phases.js 的 PHASES 逐项一致
    const PHASES = [
      { key: 'probe', label: '信息试探', color: '#3f6fa8', from: 1, to: 4 },
      { key: 'press', label: '能量压制', color: '#3f8f6a', from: 5, to: 10 },
      { key: 'build', label: '发育破局', color: '#c99a3f', from: 11, to: 16 },
      { key: 'kill', label: '兑现斩杀', color: '#c9503c', from: 17, to: 24 },
      { key: 'end', label: '残局收束', color: '#6a4a9c', from: 25, to: 50 },
    ];

    // 与 src/strategy/phases.js 的 STRATS 逐项一致（顺序即 pickStrategy 的兜底顺序）
    const STRATS = [
      { id: 'probe-low', l: 'L02', phase: 'probe', role: 'info', prim: true, name: '低费混合试探', acts: ['attack'], desc: '交替用不同费用技能，观察回应以更新对手类型信念' },
      { id: 'probe-sell', l: 'L04', phase: 'probe', role: 'info', prim: false, name: '卖血换信息', acts: ['attack', 'counter'], desc: '只换能改变下一段换人/压能量决策的信息' },
      { id: 'probe-keep', l: 'L06', phase: 'probe', role: 'info', prim: false, name: '保留能量余量', acts: ['attack', 'charge'], desc: '不交高费，留住下一段的行动空间' },
      { id: 'probe-hide', l: 'L05', phase: 'probe', role: 'tank', prim: false, name: '不暴露联防轴', acts: ['attack', 'counter'], desc: '先观察克制关系，不提前亮出联防位' },
      { id: 'probe-switch', l: 'L11', phase: 'probe', role: 'tank', prim: false, name: '换入止损', acts: ['switch'], desc: '首发被压穿就早换，不硬吃一轮' },
      { id: 'probe-hold', l: 'L05', phase: 'probe', role: 'sweep', prim: false, name: '藏入场条件', acts: ['charge', 'switch'], desc: '保能量、不空能入场、不承担伤害任务' },

      { id: 'press-drain', l: 'L07', phase: 'press', role: 'info', prim: true, name: '压能量逼聚能', acts: ['attack'], desc: '低费/状态技压对手能量，配合地刺、打断' },
      { id: 'press-signal', l: 'L07', phase: 'press', role: 'info', prim: false, name: '传递“我知道你在聚能”', acts: ['attack', 'counter'], desc: '让对手知道空过他这一轮是亏的' },
      { id: 'press-trigger', l: 'L08', phase: 'press', role: 'info', prim: false, name: '触发策略', acts: ['attack'], desc: '压到断档就转逼聚能，形成条件反射式压制' },
      { id: 'press-tank', l: 'L28', phase: 'press', role: 'tank', prim: true, name: '切入吃伤害', acts: ['switch'], desc: '在克制形成前切入，替核心挡这一轮' },
      { id: 'press-break', l: 'L09', phase: 'press', role: 'tank', prim: false, name: '打断能量循环', acts: ['attack', 'counter'], desc: '把对手推向被迫聚能或被动换人' },
      { id: 'press-save', l: 'L06', phase: 'press', role: 'sweep', prim: false, name: '能量向 5–7 靠拢', acts: ['charge'], desc: '为兑现段留出 2–3 次击杀的储备' },

      { id: 'build-pierce', l: 'L12', phase: 'build', role: 'info', prim: false, name: '印记穿透联防', acts: ['attack'], desc: '让对手轮转从获益变成送回合差' },
      { id: 'build-window', l: 'L07', phase: 'build', role: 'info', prim: false, name: '创造安全入场', acts: ['attack', 'switch'], desc: '为收割位铺一个不吃伤害的上场口' },
      { id: 'build-bait', l: 'L17', phase: 'build', role: 'info', prim: false, name: '诱骗聚能或换人', acts: ['attack'], desc: '用假压力诱发对手错误决策' },
      { id: 'build-hold', l: 'L14', phase: 'build', role: 'tank', prim: true, name: '维持联防轴', acts: ['counter', 'switch'], desc: '不让己方核心被压穿' },
      { id: 'build-open', l: 'L14', phase: 'build', role: 'tank', prim: false, name: '一轮破局行动', acts: ['attack'], desc: '打穿对手联防，制造结构性缺口' },
      { id: 'build-line', l: 'L18', phase: 'build', role: 'sweep', prim: true, name: '确认斩杀线', acts: ['attack'], desc: '星陨 10 层、冻结 6–8 层这类可兑现的线' },
      { id: 'build-cash', l: 'L16', phase: 'build', role: 'sweep', prim: false, name: '提前兑现判断', acts: ['switch', 'attack'], desc: '进线就兑现，不因发育未满而错过窗口' },

      { id: 'kill-sac', l: 'L19', phase: 'kill', role: 'info', prim: false, name: '牺牲保先手', acts: ['counter', 'attack'], desc: '用一只换收割位的出手顺序' },
      { id: 'kill-cover', l: 'L21', phase: 'kill', role: 'tank', prim: true, name: '先手联防夺回顺序', acts: ['counter', 'switch'], desc: '后手不强行兑现，先用联防抢回顺序' },
      { id: 'kill-exec', l: 'L19', phase: 'kill', role: 'sweep', prim: true, name: '先手兑现', acts: ['attack'], desc: '每击先问：能不能在他反应前完成击杀' },
      { id: 'kill-margin', l: 'L18', phase: 'kill', role: 'sweep', prim: false, name: '斩杀留余量', acts: ['attack'], desc: '给伤害波动与残留血量留缓冲' },

      { id: 'end-window', l: 'L25', phase: 'end', role: 'info', prim: true, name: '制造错误聚能窗口', acts: ['attack', 'counter'], desc: '残局里一次被先手打断的聚能等于送赛点' },
      { id: 'end-hold', l: 'L20', phase: 'end', role: 'tank', prim: false, name: '领先先消耗', acts: ['counter', 'switch'], desc: '领先 1 点魔力值时，用联防消耗而不是对攻' },
      { id: 'end-comeback', l: 'L11', phase: 'end', role: 'tank', prim: false, name: '换人反杀', acts: ['switch'], desc: '落后时用换人先手权制造反杀窗口' },
      { id: 'end-line', l: 'L27', phase: 'end', role: 'sweep', prim: true, name: '拼速前定线', acts: ['attack', 'charge'], desc: '把胜负推到确定线，别交给同速随机' },
    ];

    // 与 src/strategy/engine.js 的 phaseOf 四条规则逐条一致。
    //
    // engine.js 的真实执行顺序（按源码行号，先命中先返回）：
    //   engine.js:33  魔力告急   → end
    //   engine.js:35  被迫聚能   → press
    //   engine.js:37  斩杀线     → kill
    //   engine.js:39  能量断档   → press
    // 即：mana → forced → kill → dry。
    //
    // 装配图里用 pri 表达同一顺序（pri 降序 = 执行顺序）：
    //   mana=4 → forced=3 → kill=2 → dry=1
    // 两者完全一致，没有任何「故意不同」。2100 组输入逐一对齐
    // （见 test/assembly.js 第 3 节）；若把任一 pri 调反，等价性测试会立刻变红。
    //
    // ⚠ 曾经有一版注释写成「engine.js 里斩杀线判在被迫聚能之前」，那是错的 ——
    //   当时调试中途为了绕开差异而临时改过 pri，忘了同步注释。以源码行为准。
    const RULES = [
      {
        id: 'rule-mana', pri: 4, goto: 'end', label: '后段魔力告急 → 残局',
        trivial: false,
        expr: { op: 'and', args: [
          { field: 'turn', op: '>=', args: [17] },
          { op: 'or', args: [
            { field: 'myMana', op: '<=', args: [1] },
            { field: 'foeMana', op: '<=', args: [1] },
          ] },
        ] },
        source: 'engine.js:33',
      },
      {
        id: 'rule-forced', pri: 3, goto: 'press', label: '对手被迫聚能 → 能量压制',
        trivial: false,
        // engine.js:35 —— if (c.foeForced && turn >= 5) return PHASES[1];
        // 排在斩杀线之前，与源码一致，因此不需要任何「尚未进斩杀线」的额外收窄条件。
        expr: { op: 'and', args: [
          { field: 'foeForced', op: '==', args: [true] },
          { field: 'turn', op: '>=', args: [5] },
        ] },
        source: 'engine.js:35',
      },
      {
        id: 'rule-kill', pri: 2, goto: 'kill', label: '对手进斩杀线 → 兑现斩杀',
        trivial: false,
        expr: { op: 'or', args: [
          { field: 'foeHpPct', op: '<=', args: [30] },
          { field: 'foeMana', op: '<=', args: [1] },
        ] },
        source: 'engine.js:37',
      },
      {
        id: 'rule-dry', pri: 1, goto: 'press', label: '发育段能量断档 → 能量压制',
        trivial: false,
        expr: { op: 'and', args: [
          { op: 'phaseIs', args: ['build'] },
          { field: 'foeEnergy', op: '<=', args: [2] },
        ] },
        source: 'engine.js:39',
      },
    ];

    // 契约层：帧里会出现的元素（与 feature-frame.js 的命名约定一致）
    const ELEMENTS = [
      { id: 'el-turn', name: 'turn', el: 'text', show: '18' },
      { id: 'el-my-hp', name: 'my_hp_1', el: 'bar', show: '0.70' },
      { id: 'el-foe-hp', name: 'foe_hp_1', el: 'bar', show: '0.20' },
      { id: 'el-skill-1', name: 'skill_1', el: 'template', show: '0.95' },
      { id: 'el-skill-2', name: 'skill_2', el: 'template', show: '0.92' },
      { id: 'el-skill-3', name: 'skill_3', el: 'template', show: '0.90' },
      { id: 'el-skill-4', name: 'skill_4', el: 'template', show: '0.88' },
      // 以下 6 个是「没有识别来源」的字段占位符：帧里没有它们，规则会退化为默认值。
      // 补上视觉识别后，只要在 env.knownFields 里勾掉对应字段，W231 警告就会消失。
      { id: 'el-my-energy', name: 'my_energy', el: 'text', show: '5', missing: true },
      { id: 'el-foe-energy', name: 'foe_energy', el: 'text', show: '5', missing: true },
      { id: 'el-my-mana', name: 'my_mana', el: 'text', show: '3', missing: true },
      { id: 'el-foe-mana', name: 'foe_mana', el: 'text', show: '3', missing: true },
      { id: 'el-foe-forced', name: 'foe_forced', el: 'text', show: 'false', missing: true },
    ];

    const SCENES = [
      { id: 'sc-battle', key: 'battle', label: '战斗中', exits: true },
      { id: 'sc-battle-skill', key: 'battle_skill', label: '战斗-选技能', exits: true },
      { id: 'sc-result', key: 'result', label: '结算', exits: false },
      { id: 'sc-lobby', key: 'lobby', label: '大厅', exits: true },
      { id: 'sc-unknown', key: 'unknown', label: '未识别', exits: true },
    ];

    /** 帧模拟器里可直接选的场景 */
    const FEATURE_SCENES = ['battle', 'battle_skill', 'result', 'lobby', 'unknown'];

    /** 三个预置帧，覆盖「按回合」「斩杀线」「残局」三种典型判定 */
    const DEMO_FRAMES = [
      {
        id: 'demo-probe',
        label: '第 2 回合 · 开局',
        scene: 'battle',
        elements: { turn: '2', my_hp_1: 0.95, foe_hp_1: 0.92 },
        expect: 'probe',
      },
      {
        id: 'demo-kill',
        label: '第 18 回合 · 对面残血',
        scene: 'battle',
        elements: { turn: '18', my_hp_1: 0.70, foe_hp_1: 0.20 },
        expect: 'kill',
      },
      {
        id: 'demo-end',
        label: '第 26 回合 · 残局',
        scene: 'battle',
        elements: { turn: '26', my_hp_1: 0.50, foe_hp_1: 0.50 },
        expect: 'end',
      },
      {
        id: 'demo-build',
        label: '第 13 回合 · 发育',
        scene: 'battle',
        elements: { turn: '13', my_hp_1: 0.75, foe_hp_1: 0.78 },
        expect: 'build',
      },
      {
        id: 'demo-lobby',
        label: '大厅（不需出手）',
        scene: 'lobby',
        elements: {},
        expect: null,
      },
    ];

    // ---------------------------------------------------------------- 排版

    /** 固定排版：数据层在左、策略层居中、脚本层在右。改动后工作台会自动保存新位置。 */
    function layout() {
      const pos = {};
      // ---- 策略层主区（x 960~1500）----
      // 每个阶段一条横带：阶段卡片在左，策略在其右 3 列
      PHASES.forEach((p, pi) => {
        const y = 70 + pi * 300;
        pos['ph-' + p.key] = { x: 960, y: y + 30 };
        const list = STRATS.filter(s => s.phase === p.key);
        list.forEach((s, si) => {
          const row = Math.floor(si / 3);
          const col = si % 3;
          pos[s.id] = { x: 1200 + col * 190, y: y - 40 + row * 118 };
        });
      });

      // ---- 判定规则：主区左侧一列 ----
      RULES.forEach((r, i) => { pos[r.id] = { x: 700, y: 70 + i * 108 }; });

      // ---- 脚本层：最右 ----
      pos['act-battle-log'] = { x: 1820, y: 70 };
      pos['act-battle-assert'] = { x: 1820, y: 160 };
      pos['act-battle-tap'] = { x: 1820, y: 250 };
      pos['act-battle-wait'] = { x: 1820, y: 340 };
      pos['act-recover'] = { x: 1820, y: 430 };
      pos['act-idle-wait'] = { x: 1820, y: 520 };
      pos['br-battle'] = { x: 1560, y: 70 };
      pos['br-battle-skill'] = { x: 1560, y: 160 };
      pos['br-lobby'] = { x: 1560, y: 250 };
      pos['br-unknown'] = { x: 1560, y: 340 };
      // 策略共用的技能格动作，放在策略区下沿
      for (let slot = 1; slot <= 4; slot++) pos['act-skill-' + slot] = { x: 1200 + (slot - 1) * 190, y: 1620 };

      // ---- 数据层：最左两列 ----
      // 流程指示器竖排，间隔大一些，避免和下面的场景/元素挤在一起
      pos['oc-stage'] = { x: 40, y: 20 };
      pos['oc-reply'] = { x: 40, y: 110 };
      pos['oc-plan'] = { x: 40, y: 200 };
      pos['oc-script'] = { x: 40, y: 290 };
      pos['oc-recover'] = { x: 40, y: 380 };
      SCENES.forEach((s, i) => { pos[s.id] = { x: 40, y: 500 + i * 78 }; });
      ELEMENTS.forEach((e, i) => { pos[e.id] = { x: 250, y: 500 + i * 56 }; });
      return pos;
    }

    // ---------------------------------------------------------------- 组装

    function defaultGraph(name = '洛克 PVP · 默认装配') {
      const pos = layout();
      const nodes = [];
      const links = [];
      const at = (id) => pos[id] || { x: 200, y: 200 };

      // ---- 流程指示器（贯穿三层，纯导航）----
      // 注意：指示器之间不连线——校验器只管类动作的 after 链。
      // 它们的位置本身就按左→右排列，读图时自然形成流水线。
      const OVERVIEW = [
        { id: 'oc-stage', label: '① 帧 → 阶段判定' },
        { id: 'oc-reply', label: '② 阶段 → 选策略' },
        { id: 'oc-plan', label: '③ 策略 → 生成脚本' },
        { id: 'oc-script', label: '④ 脚本 → 平台输入' },
        { id: 'oc-recover', label: '⑤ 失败 → 恢复' },
      ];
      for (const o of OVERVIEW) {
        nodes.push({ id: o.id, kind: 'overview', label: o.label, pos: at(o.id), source: 'handoff §1 分层图' });
      }

      // ---- 契约层 ----
      for (const s of SCENES) {
        nodes.push({ id: s.id, kind: 'scene', label: s.label, key: s.key, pos: at(s.id), source: 'core/feature-frame.js SCENES' });
      }
      for (const e of ELEMENTS) {
        nodes.push({
          id: e.id, kind: 'element', label: e.name, name: e.name, el: e.el, show: e.show,
          pos: at(e.id),
          source: e.missing ? '⚠ 未识别（handoff §11.1）' : 'core/feature-frame.js 命名约定',
        });
      }

      // ---- 策略层：阶段 ----
      for (const p of PHASES) {
        nodes.push({ id: 'ph-' + p.key, kind: 'phase', key: p.key, label: p.label, color: p.color, from: p.from, to: p.to, pos: at('ph-' + p.key), source: 'strategy/phases.js PHASES' });
      }

      // ---- 策略层：策略 + 它的输出动作 ----
      for (const s of STRATS) {
        const nodeId = s.id;
        nodes.push({
          id: nodeId, kind: 'strategy', label: s.l + ' ' + s.name, name: s.name, tag: s.l,
          role: s.role, prim: s.prim, act: s.acts[0], acts: s.acts, desc: s.desc,
          phase_key: s.phase, pos: at(nodeId), source: 'strategy/phases.js STRATS',
        });
        links.push({ from: nodeId, to: 'ph-' + s.phase, kind: 'toPhase' });

        // 每个策略挂一个 tap(skill_N)，N 由 ACT_SLOT 决定。27 条策略里很多招式相同，
        // 这里让它们共用同一个动作节点，工作台上能直接看出「哪些策略在点同一格」。
        const slot = ACT_SLOT[s.acts[0]] || 1;
        const actId = 'act-skill-' + slot;
        const fresh = !nodes.some(n => n.id === actId);
        if (fresh) {
          nodes.push({
            id: actId, kind: 'action', label: 'tap skill_' + slot, op: 'tap',
            target: { template: 'skill_' + slot }, randomize: true,
            pos: { x: 700 + slot * 190, y: 1330 }, source: 'strategy/engine.js ACT_SLOT',
          });
        }
        links.push({ from: nodeId, to: actId, kind: 'output' });
        const elId = 'el-skill-' + slot;
        if (fresh && ELEMENTS.some(e => e.id === elId)) links.push({ from: actId, to: elId, kind: 'targets' });
      }

      // ---- 策略层：判定规则 ----
      for (const r of RULES) {
        nodes.push({
          id: r.id, kind: 'logic', label: r.label, pri: r.pri, expr: r.expr,
          trivial: r.trivial, pos: at(r.id), source: r.source,
        });
        links.push({ from: r.id, to: 'ph-' + r.goto, kind: 'goto' });
        for (const f of readsOf(r.expr)) {
          const map = { turn: 'el-turn', myHpPct: 'el-my-hp', foeHpPct: 'el-foe-hp', myMana: 'el-my-mana', foeMana: 'el-foe-mana', foeEnergy: 'el-foe-energy', myEnergy: 'el-my-energy' };
          if (map[f]) links.push({ from: r.id, to: map[f], kind: 'reads' });
        }
      }

      // ---- 脚本层：动作 ----
      const ACTIONS = [
        { id: 'act-battle-log', label: 'log 阶段/策略', op: 'log', message: '阶段=battle 出手' },
        { id: 'act-battle-assert', label: 'assert 场景=battle', op: 'assert', target: { scene: 'battle' }, on_fail: 'recover' },
        { id: 'act-battle-tap', label: 'tap（键位由策略决定）', op: 'tap', target: { template: 'skill_1' }, randomize: true },
        { id: 'act-battle-wait', label: 'wait 600ms', op: 'wait', ms: 600 },
        { id: 'act-recover', label: 'recover 按 BACK', op: 'recover' },
        { id: 'act-idle-wait', label: 'wait 500ms 空转', op: 'wait', ms: 500 },
      ];
      for (const a of ACTIONS) {
        nodes.push({ ...a, kind: 'action', pos: at(a.id), source: 'script/interpreter.js' });
      }
      links.push({ from: 'act-battle-log', to: 'act-battle-assert', kind: 'after' });
      links.push({ from: 'act-battle-assert', to: 'act-battle-tap', kind: 'after' });
      links.push({ from: 'act-battle-tap', to: 'act-battle-wait', kind: 'after' });
      links.push({ from: 'act-battle-wait', to: 'act-recover', kind: 'after' });

      // ---- 脚本层：分支 ----
      const BRANCHES = [
        { id: 'br-battle', on: 'battle', head: 'act-battle-log', label: '战斗 → 出手链' },
        { id: 'br-battle-skill', on: 'battle_skill', head: 'act-battle-log', label: '选技能 → 出手链' },
        { id: 'br-lobby', on: 'lobby', head: 'act-idle-wait', label: '大厅 → 空转' },
        { id: 'br-unknown', on: 'unknown', head: 'act-idle-wait', label: '未识别 → 空转' },
      ];
      for (const b of BRANCHES) {
        nodes.push({ id: b.id, kind: 'branch', label: b.label, on: b.on, pos: at(b.id), source: 'calculator/bridge.js decide()' });
        links.push({ from: b.id, to: b.head, kind: 'branchTo' });
      }
      links.push({ from: 'br-battle', to: 'sc-battle', kind: 'reads' });
      links.push({ from: 'br-battle-skill', to: 'sc-battle-skill', kind: 'reads' });
      links.push({ from: 'br-lobby', to: 'sc-lobby', kind: 'reads' });
      links.push({ from: 'br-unknown', to: 'sc-unknown', kind: 'reads' });

      return {
        schema: SCHEMA_ID,
        version: SCHEMA_VERSION,
        name,
        updated_ms: Date.now(),
        env: { ...DEFAULT_ENV },
        nodes,
        links,
      };
    }

    function readsOf(expr, out = new Set()) {
      if (!expr || typeof expr !== 'object') return out;
      if (expr.field) out.add(expr.field);
      (expr.args || []).forEach(a => readsOf(a, out));
      if (expr.arg) readsOf(expr.arg, out);
      return [...out];
    }


    return {
    FEATURE_SCENES: FEATURE_SCENES,
    DEMO_FRAMES: DEMO_FRAMES,
    defaultGraph: defaultGraph
    };
  })();

  __mods["assembly-run"] = (function () {
  var { buildFrame } = __mods["frame-fixture"];
  var { simulate } = __mods["assembly-sim"];

    // 装配图 + 帧规格 → 模拟运行的便捷封装（测试与工作台共用）




    /**
     * @param {object} graph 装配图
     * @param {{id?:string, scene:string, elements?:object}} frameSpec 帧规格
     * @param {{role?:string, waitMs?:number, overrides?:object}} opts
     *   overrides：显式覆盖 ctx 字段，用来测「如果有识别来源，规则会怎样」
     */
    function runSpec(graph, frameSpec, opts = {}) {
      const frame = buildFrame(frameSpec);
      return simulate(graph, frame, { ...(opts.overrides || {}), role: opts.role || 'info', waitMs: opts.waitMs, moves: opts.moves });
    }

    /** 批量跑若干帧 → 汇总表 */
    function runBatch(graph, specs, opts = {}) {
      return specs.map((s) => {
        const spec = s.frame || s;
        const r = runSpec(graph, spec, opts);
        return {
          id: s.id || s.label || String(spec.scene ?? ''),
          scene: spec.scene,
          phase: r.phase?.key ?? null,
          label: r.phase?.label ?? null,
          strategy: r.strategy ? `${r.strategy.tag || r.strategy.id} ${r.strategy.name}` : null,
          tier: r.strategy?.tier ?? null,
          ops: r.script.actions.map(a => a.op).join(' → '),
          ok: r.ok,
          warnings: r.trace.filter(t => t.warn).map(t => t.msg),
          result: r,
        };
      });
    }


    return {
    runSpec: runSpec,
    runBatch: runBatch
    };
  })();

  // 对外接口：计算器只需要这几个
  root.LKScript = {
    CTX_FIELDS: __mods["assembly-schema"].CTX_FIELDS,
    COND_OPS: __mods["assembly-schema"].COND_OPS,
    ACT_SLOT: __mods["assembly-schema"].ACT_SLOT,
    DEFAULT_ENV: __mods["assembly-schema"].DEFAULT_ENV,
    SCHEMA_ID: __mods["assembly-schema"].SCHEMA_ID,
    SCHEMA_VERSION: __mods["assembly-schema"].SCHEMA_VERSION,
    KINDS: __mods["assembly-schema"].KINDS,
    ROLES: __mods["assembly-schema"].ROLES,
    nodeById: __mods["assembly-schema"].nodeById,
    linksOutof: __mods["assembly-schema"].linksOutof,
    linksInto: __mods["assembly-schema"].linksInto,
    SCENE_KEYS: __mods["assembly-schema"].SCENE_KEYS,
    ELEMENT_TYPES: __mods["assembly-schema"].ELEMENT_TYPES,
    OP_WHITELIST: __mods["assembly-schema"].OP_WHITELIST,
    TIER_LABEL: __mods["assembly-schema"].TIER_LABEL,
    buildFrame: __mods["frame-fixture"].buildFrame,
    frameToCtx: __mods["frame-fixture"].frameToCtx,
    makeElement: __mods["frame-fixture"].makeElement,
    simulate: __mods["assembly-sim"].simulate,
    formatTrace: __mods["assembly-sim"].formatTrace,
    evalExpr: __mods["assembly-sim"].evalExpr,
    normalizeExpr: __mods["assembly-sim"].normalizeExpr,
    safeEval: __mods["assembly-sim"].safeEval,
    fieldsOfExpr: __mods["assembly-sim"].fieldsOfExpr,
    frameToCtxGraph: __mods["assembly-sim"].frameToCtxGraph,
    phaseOfGraph: __mods["assembly-sim"].phaseOfGraph,
    pickStrategyGraph: __mods["assembly-sim"].pickStrategyGraph,
    strategiesOfPhase: __mods["assembly-sim"].strategiesOfPhase,
    pickSkillSlot: __mods["assembly-sim"].pickSkillSlot,
    defaultGraph: __mods["assembly-graph"].defaultGraph,
    FEATURE_SCENES: __mods["assembly-graph"].FEATURE_SCENES,
    DEMO_FRAMES: __mods["assembly-graph"].DEMO_FRAMES,
    runSpec: __mods["assembly-run"].runSpec,
    runBatch: __mods["assembly-run"].runBatch
  };
})(typeof window !== 'undefined' ? window : globalThis);