// 从 calc.js 抽取的策略体系（供 Node 使用）
const PHASES = [

    { key: "probe", label: "信息试探", color: "#3f6fa8", from: 1, to: 4 },
    { key: "press", label: "能量压制", color: "#3f8f6a", from: 5, to: 10 },
    { key: "build", label: "发育破局", color: "#c99a3f", from: 11, to: 16 },
    { key: "kill", label: "兑现斩杀", color: "#c9503c", from: 17, to: 24 },
    { key: "end", label: "残局收束", color: "#6a4a9c", from: 25, to: 50 }
  
];

const STRATS = [

    // 1 信息试探
    { id: "probe-low", l: "L02", phase: "probe", role: "info", prim: true, name: "低费混合试探", acts: ["attack"],
      desc: "交替用不同费用技能，观察回应以更新对手类型信念" },
    { id: "probe-sell", l: "L04", phase: "probe", role: "info", prim: false, name: "卖血换信息", acts: ["attack", "counter"],
      desc: "只换能改变下一段换人/压能量决策的信息" },
    { id: "probe-keep", l: "L06", phase: "probe", role: "info", prim: false, name: "保留能量余量", acts: ["attack", "charge"],
      desc: "不交高费，留住下一段的行动空间" },
    { id: "probe-hide", l: "L05", phase: "probe", role: "tank", prim: false, name: "不暴露联防轴", acts: ["attack", "counter"],
      desc: "先观察克制关系，不提前亮出联防位" },
    { id: "probe-switch", l: "L11", phase: "probe", role: "tank", prim: false, name: "换入止损", acts: ["switch"],
      desc: "首发被压穿就早换，不硬吃一轮" },
    { id: "probe-hold", l: "L05", phase: "probe", role: "sweep", prim: false, name: "藏入场条件", acts: ["charge", "switch"],
      desc: "保能量、不空能入场、不承担伤害任务" },

    // 2 能量压制
    { id: "press-drain", l: "L07", phase: "press", role: "info", prim: true, name: "压能量逼聚能", acts: ["attack"],
      desc: "低费/状态技压对手能量，配合地刺、打断" },
    { id: "press-signal", l: "L07", phase: "press", role: "info", prim: false, name: "传递“我知道你在聚能”", acts: ["attack", "counter"],
      desc: "让对手知道空过他这一轮是亏的" },
    { id: "press-trigger", l: "L08", phase: "press", role: "info", prim: false, name: "触发策略", acts: ["attack"],
      desc: "压到断档就转逼聚能，形成条件反射式压制" },
    { id: "press-tank", l: "L28", phase: "press", role: "tank", prim: true, name: "切入吃伤害", acts: ["switch"],
      desc: "在克制形成前切入，替核心挡这一轮" },
    { id: "press-break", l: "L09", phase: "press", role: "tank", prim: false, name: "打断能量循环", acts: ["attack", "counter"],
      desc: "把对手推向被迫聚能或被动换人" },
    { id: "press-save", l: "L06", phase: "press", role: "sweep", prim: false, name: "能量向 5–7 靠拢", acts: ["charge"],
      desc: "为兑现段留出 2–3 次击杀的储备" },

    // 3 发育破局
    { id: "build-pierce", l: "L12", phase: "build", role: "info", prim: false, name: "印记穿透联防", acts: ["attack"],
      desc: "让对手轮转从获益变成送回合差" },
    { id: "build-window", l: "L07", phase: "build", role: "info", prim: false, name: "创造安全入场", acts: ["attack", "switch"],
      desc: "为收割位铺一个不吃伤害的上场口" },
    { id: "build-bait", l: "L17", phase: "build", role: "info", prim: false, name: "诱骗聚能或换人", acts: ["attack"],
      desc: "用假压力诱发对手错误决策" },
    { id: "build-hold", l: "L14", phase: "build", role: "tank", prim: true, name: "维持联防轴", acts: ["counter", "switch"],
      desc: "不让己方核心被压穿" },
    { id: "build-open", l: "L14", phase: "build", role: "tank", prim: false, name: "一轮破局行动", acts: ["attack"],
      desc: "打穿对手联防，制造结构性缺口" },
    { id: "build-line", l: "L18", phase: "build", role: "sweep", prim: true, name: "确认斩杀线", acts: ["attack"],
      desc: "星陨 10 层、冻结 6–8 层这类可兑现的线" },
    { id: "build-cash", l: "L16", phase: "build", role: "sweep", prim: false, name: "提前兑现判断", acts: ["switch", "attack"],
      desc: "进线就兑现，不因发育未满而错过窗口" },

    // 4 兑现斩杀
    { id: "kill-sac", l: "L19", phase: "kill", role: "info", prim: false, name: "牺牲保先手", acts: ["counter", "attack"],
      desc: "用一只换收割位的出手顺序" },
    { id: "kill-cover", l: "L21", phase: "kill", role: "tank", prim: true, name: "先手联防夺回顺序", acts: ["counter", "switch"],
      desc: "后手不强行兑现，先用联防抢回顺序" },
    { id: "kill-exec", l: "L19", phase: "kill", role: "sweep", prim: true, name: "先手兑现", acts: ["attack"],
      desc: "每击先问：能不能在他反应前完成击杀" },
    { id: "kill-margin", l: "L18", phase: "kill", role: "sweep", prim: false, name: "斩杀留余量", acts: ["attack"],
      desc: "给伤害波动与残留血量留缓冲" },

    // 5 残局
    { id: "end-window", l: "L25", phase: "end", role: "info", prim: true, name: "制造错误聚能窗口", acts: ["attack", "counter"],
      desc: "残局里一次被先手打断的聚能等于送赛点" },
    { id: "end-hold", l: "L20", phase: "end", role: "tank", prim: false, name: "领先先消耗", acts: ["counter", "switch"],
      desc: "领先 1 点魔力值时，用联防消耗而不是对攻" },
    { id: "end-comeback", l: "L11", phase: "end", role: "tank", prim: false, name: "换人反杀", acts: ["switch"],
      desc: "落后时用换人先手权制造反杀窗口" },
    { id: "end-line", l: "L27", phase: "end", role: "sweep", prim: true, name: "拼速前定线", acts: ["attack", "charge"],
      desc: "把胜负推到确定线，别交给同速随机" }
];

// 提供给对战路径页用
window.STRATEGY_SPACE = { PHASES, STRATS };
