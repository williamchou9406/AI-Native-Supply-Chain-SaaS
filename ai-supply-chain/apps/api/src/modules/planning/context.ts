/**
 * P4 人-场-货节假日时段上下文：不绑定具体节日名称，依据泛化为通用「节假日时段」：
 * 节前备货期 / 节假日高峰 / 节后回归期。方案依据 = 实时标准对象数据 + 业态业务需求 + 节假日时段。
 */

export interface HolidayPhase {
  id: 'pre' | 'peak' | 'post'
  name: string
  /** 通用节假日时段标签 */
  label: string
  trafficLevel: string
  /** 相对平峰的需求系数 */
  demandMultiplier: number
  /** 预测覆盖天数 */
  horizonDays: number
  preparation: string
  focus: string
  marketingThemes: string[]
  staffingNote: string
}

export const HOLIDAY_PHASES: HolidayPhase[] = [
  {
    id: 'pre', name: '节前备货期', label: '节假日时段 · 节前', trafficLevel: 'L4 蓄水期', demandMultiplier: 1.5, horizonDays: 5,
    preparation: '提前 3–5 天完成核心品类备货、人员排班与运力锁定，聚焦礼赠与家庭消费前置',
    focus: '备货前置、预订蓄客、库存与排班校准',
    marketingThemes: ['节前预订与早鸟优惠', '礼赠与家庭组合预售', '会员蓄客与到店提醒'],
    staffingNote: '节前逐步加配理货/备餐/配送人力，避免假期首日集中缺人',
  },
  {
    id: 'peak', name: '节假日高峰', label: '节假日时段 · 节中', trafficLevel: 'L5 峰值', demandMultiplier: 2.1, horizonDays: 3,
    preparation: '节假日期间客流与需求集中爆发，重点保障核心品类、峰值人力与即时履约',
    focus: '峰值承载、核心品类保供、高峰服务时效',
    marketingThemes: ['节假日主推组合', '高峰时段限时权益', '家庭/聚会套餐满赠'],
    staffingNote: '按峰值窗口增配高峰岗与通岗人员，关键岗位前置备勤',
  },
  {
    id: 'post', name: '节后回归期', label: '节假日时段 · 节后', trafficLevel: 'L2 回归期', demandMultiplier: 0.95, horizonDays: 4,
    preparation: '节后需求回落，控制补货、消化临期与积压库存，恢复常规安全水位',
    focus: '库存回收、临期消化、排班回归常态',
    marketingThemes: ['节后清仓与临期专区', '复购回访与会员留存', '常规主推恢复'],
    staffingNote: '逐步恢复基础编制，保留必要值守与盘点人力',
  },
]

/** 每日营业窗口（用于人员排班细化；风险与需求预测以节假日时段为依据）。 */
export interface ShiftWindow {
  id: string
  label: string
  hours: string
  traffic: number
  focus: string
}

export const SHIFT_WINDOWS: ShiftWindow[] = [
  { id: 'morning', label: '早班', hours: '08:00–10:00', traffic: 1.0, focus: '补货上架 / 开店准备' },
  { id: 'lunch', label: '午高峰', hours: '11:00–13:30', traffic: 1.6, focus: '到店客流 / 即时履约拣货' },
  { id: 'afternoon', label: '下午班', hours: '14:00–16:30', traffic: 1.1, focus: '陈列整理 / 预约自提 / 盘点' },
  { id: 'evening', label: '晚高峰', hours: '17:00–20:30', traffic: 1.9, focus: '家庭采购 / 晚市高峰 / 急用需求' },
  { id: 'night', label: '夜间班', hours: '21:00–00:30', traffic: 1.3, focus: '夜间履约 / 值守补货' },
]

export const PEAK_WINDOW: ShiftWindow = SHIFT_WINDOWS.reduce((max, slot) => (slot.traffic > max.traffic ? slot : max), SHIFT_WINDOWS[0])

export interface IndustryStandardParams {
  /** 安全库存天数（用户可按业态覆盖为历史参数） */
  safetyStockDays: number
  /** 峰值人力系数 */
  staffFactor: number
  /** 场地承载系数（用于按面积估算库容/负载） */
  venueCapacityFactor: number
  /** 补货/调拨提前期（小时） */
  leadTimeHours: number
  /** 损耗率基线 */
  lossRate: number
  /** 目标服务水平（0-1） */
  serviceLevel: number
}

export interface IndustryPlanProfile {
  id: string
  name: string
  desc: string
  focusCategories: string[]
  categoryMultipliers: Record<string, number>
  defaultMultiplier: number
  staffRoles: string[]
  staffFactor: number
  standardParams: IndustryStandardParams
  /** 各节假日时段的业态营销/运营动作，key 为 phase id（pre/peak/post）。 */
  phaseStrategies: Record<'pre' | 'peak' | 'post', string[]>
  venueTips: string[]
  logisticsTips: string[]
  businessNeed: string
}

export const PLANNING_INDUSTRIES: IndustryPlanProfile[] = [
  {
    id: 'supermarket', name: '商超便利',
    desc: '大卖场、社区超市与便利店',
    focusCategories: ['礼盒', '酒水饮料', '生鲜蔬果', '常温乳品', '冷冻食品', '民生商品'],
    categoryMultipliers: { 礼盒: 2.1, 酒水饮料: 1.8, 生鲜蔬果: 1.6, 常温乳品: 1.3, 冷冻食品: 1.4, 民生商品: 1.2 },
    defaultMultiplier: 1.2,
    staffRoles: ['收银', '理货', '生鲜加工', '即时拣货'],
    staffFactor: 1.0,
    standardParams: { safetyStockDays: 3, staffFactor: 1.0, venueCapacityFactor: 0.18, leadTimeHours: 12, lossRate: 0.04, serviceLevel: 0.92 },
    phaseStrategies: {
      pre: ['核心礼盒/酒水提前备货与堆头规划', '节前预订与早鸟价蓄客', '重点品类库存与效期校准'],
      peak: ['礼盒与酒水主通道前置', '生鲜/熟食高频补货与分拣', '高峰前收银全开与即时履约专岗'],
      post: ['节后礼盒与生鲜清仓专区', '控制补货、回收高库存资金', '恢复常规陈列与安全库存'],
    },
    venueTips: ['热销与礼盒堆头前置到主通道', '生鲜区补货与分拣频次加倍', '高峰前开放全部收银通道'],
    logisticsTips: ['冷链生鲜晨配加车', '中心仓到店高频补货', '高峰日安排即时配送值守'],
    businessNeed: '节假日分阶段备货、礼盒与家庭餐厨品类保供、生鲜损耗控制',
  },
  {
    id: 'restaurant', name: '餐饮连锁',
    desc: '正餐、火锅与套餐连锁',
    focusCategories: ['时段套餐', '招牌菜', '冷链食材', '酒水饮料'],
    categoryMultipliers: { 时段套餐: 2.4, 招牌菜: 1.5, 冷链食材: 1.8, 酒水饮料: 1.6 },
    defaultMultiplier: 1.3,
    staffRoles: ['前厅服务', '后厨', '备餐通岗', '外卖打包'],
    staffFactor: 1.15,
    standardParams: { safetyStockDays: 1, staffFactor: 1.15, venueCapacityFactor: 1.2, leadTimeHours: 6, lossRate: 0.06, serviceLevel: 0.93 },
    phaseStrategies: {
      pre: ['套餐预订与锁座蓄客', '中央厨房备货与冷链食材锁量', '排班与设备巡检前置'],
      peak: ['高峰套餐主推与翻台提速', '热区备餐前置、等位与打包区分流', '高峰岗增配与跨店支援'],
      post: ['节后食材盘点与临期消化', '恢复常规菜单与排班', '复盘客流与备货偏差'],
    },
    venueTips: ['打包区与等位区提前扩容', '热区备餐前置避免出餐拥堵', '高峰前完成设备与燃气巡检'],
    logisticsTips: ['中央厨房按节假日节奏加频配送', '冷链食材日配不积压', '高峰日备用物流伙伴待命'],
    businessNeed: '节假日分时段翻台率与出餐时效、套餐食材保供、冷链断链防控',
  },
  {
    id: 'health', name: '医药健康',
    desc: '药店、健康品与慢病服务门店',
    focusCategories: ['季节性OTC', '慢病用药', '冷链药品', '礼盒'],
    categoryMultipliers: { 季节性OTC: 1.9, 慢病用药: 1.3, 冷链药品: 1.5, 礼盒: 1.6 },
    defaultMultiplier: 1.1,
    staffRoles: ['执业药师', '慢病服务', '收银', '配送'],
    staffFactor: 0.85,
    standardParams: { safetyStockDays: 3, staffFactor: 0.85, venueCapacityFactor: 0.9, leadTimeHours: 12, lossRate: 0.02, serviceLevel: 0.95 },
    phaseStrategies: {
      pre: ['季节性非处方药与慢病常用药提前备货', '慢病续方提醒与会员回访', '冷链设备与温控巡检'],
      peak: ['药师高峰值守与慢病服务台增开', '急用药品即时配送', '季节性专区前置陈列'],
      post: ['节后库存与效期盘点', '恢复常规排班与补货水位', '复盘非处方药与慢病用药需求'],
    },
    venueTips: ['季节性非处方药专区前置', '冷链柜温控巡检加倍', '高峰时段慢病服务台增开'],
    logisticsTips: ['冷链药品到货温控复核', '急用药品即时配送', '中心仓向门店前置慢病常用药'],
    businessNeed: '节假日季节性非处方药与慢病用药保供、冷链合规、药师服务效率',
  },
  {
    id: 'automotive', name: '汽车门店',
    desc: '整车销售、保养维修与道路救援',
    focusCategories: ['热门车型', '快修备件', '试驾车辆'],
    categoryMultipliers: { 热门车型: 1.5, 快修备件: 1.35, 试驾车辆: 1.7 },
    defaultMultiplier: 1.25,
    staffRoles: ['销售顾问', '试驾专员', '技师', '救援'],
    staffFactor: 1.05,
    standardParams: { safetyStockDays: 2, staffFactor: 1.05, venueCapacityFactor: 0.12, leadTimeHours: 24, lossRate: 0.02, serviceLevel: 0.9 },
    phaseStrategies: {
      pre: ['预约蓄客与热门车型锁单', '快修备件与试驾车整备', '技师与工位排期校准'],
      peak: ['试驾与交付分时预约', '快修工位与救援值守加密', '高价值车型/备件前置'],
      post: ['节后保养承接与回访', '恢复常规库存与工位', '复盘试驾转化与交付偏差'],
    },
    venueTips: ['展厅交付区与试驾路线分时预约', '快修工位预留复检缓冲', '高峰前完成车辆与设备巡检'],
    logisticsTips: ['整车调拨与备件紧急通道并行', '高价值车辆双人交接', '备用拖车与救援承运待命'],
    businessNeed: '节假日到店预约与试驾转化、快修备件保供、交付与救援时效',
  },
  {
    id: 'laundry', name: '洗衣连锁',
    desc: '门店收衣与中央洗护工厂',
    focusCategories: ['大件洗护', '洗涤耗材', '包装袋'],
    categoryMultipliers: { 大件洗护: 2.0, 洗涤耗材: 1.3, 包装袋: 1.2 },
    defaultMultiplier: 1.2,
    staffRoles: ['收衣', '分拣', '质检', '打包'],
    staffFactor: 1.1,
    standardParams: { safetyStockDays: 4, staffFactor: 1.1, venueCapacityFactor: 0.5, leadTimeHours: 12, lossRate: 0.03, serviceLevel: 0.9 },
    phaseStrategies: {
      pre: ['大件洗护预约与产能公告', '耗材两周量备货与袋型齐套', '收衣/工厂班次加密'],
      peak: ['加急分级与交付时效看板', '待处理区与成品挂区扩容', '质检与打包通岗增援'],
      post: ['节后积压单清理与回访', '设备维护与耗材盘点', '恢复常规收发班次'],
    },
    venueTips: ['收衣/待处理/成品三区分流', '高峰前扩容挂衣区', '设备故障备用方案上墙'],
    logisticsTips: ['门店到工厂收发班次加密', '高峰期专线运输', '衣物交接双人复核防混淆'],
    businessNeed: '节假日收衣产能与交付时效、耗材备货、衣物防混淆与设备保障',
  },
  {
    id: 'apparel', name: '服饰鞋帽',
    desc: '服装、鞋履与配饰连锁',
    focusCategories: ['爆款服饰', '尺码补货', '搭配套装'],
    categoryMultipliers: { 爆款服饰: 1.9, 尺码补货: 1.35, 搭配套装: 1.55 },
    defaultMultiplier: 1.25,
    staffRoles: ['导购', '试衣间引导', '收银', '陈列'],
    staffFactor: 1.0,
    standardParams: { safetyStockDays: 5, staffFactor: 1.0, venueCapacityFactor: 0.25, leadTimeHours: 24, lossRate: 0.05, serviceLevel: 0.89 },
    phaseStrategies: {
      pre: ['爆款与主推款前置陈列', '按尺码曲线补货与调拨', '会员预热与搭配预售'],
      peak: ['试衣间动线与导购分区', '爆款追单与跨店调尺码', '高峰收银与打包分流'],
      post: ['节后尾货折扣清库', '恢复尺码结构与陈列', '复盘爆款售罄与库存'],
    },
    venueTips: ['主推款陈列与试衣间动线优化', '高峰前整理陈列与补货车', '收银/打包分区减少排队'],
    logisticsTips: ['仓到店小批量高频补货', '跨店调尺码绿色通道', '节后返仓与尾货调拨'],
    businessNeed: '节假日爆款与尺码保供、试衣与收银体验、节后尾货清理',
  },
  {
    id: 'beauty', name: '美妆个护',
    desc: '美妆集合店、护肤与香水连锁',
    focusCategories: ['礼盒套装', '爆品小样', '会员礼遇'],
    categoryMultipliers: { 礼盒套装: 2.0, 爆品小样: 1.5, 会员礼遇: 1.3 },
    defaultMultiplier: 1.2,
    staffRoles: ['美容顾问', '收银', '直播客服', '试妆服务'],
    staffFactor: 1.0,
    standardParams: { safetyStockDays: 4, staffFactor: 1.0, venueCapacityFactor: 0.35, leadTimeHours: 18, lossRate: 0.03, serviceLevel: 0.91 },
    phaseStrategies: {
      pre: ['礼盒组合与会员预热', '爆品小样与赠品齐套', '高价值库存防损交接'],
      peak: ['礼盒/体验区前置与预约试妆', '爆品补货与直播客服联动', '收银排队分流'],
      post: ['会员复购跟进与余盒处理', '恢复常规陈列与库存', '复盘礼盒组合与转化'],
    },
    venueTips: ['礼盒区/体验台/会员权益区前置', '试妆与收银动线分离', '高价值商品防损巡检'],
    logisticsTips: ['高价值商品专柜配送与双人交接', '礼盒与小样齐套配送', '高峰日实时补货'],
    businessNeed: '节假日礼盒与爆品保供、到店体验与会员复购、高价值库存防损',
  },
  {
    id: 'digital', name: '数码电子',
    desc: '手机、电脑与智能设备门店',
    focusCategories: ['爆款机型', '配件', '以旧换新'],
    categoryMultipliers: { 爆款机型: 1.8, 配件: 1.4, 以旧换新: 1.55 },
    defaultMultiplier: 1.2,
    staffRoles: ['产品专家', '体验引导', '售后工程师', '收银'],
    staffFactor: 0.95,
    standardParams: { safetyStockDays: 2, staffFactor: 0.95, venueCapacityFactor: 0.2, leadTimeHours: 18, lossRate: 0.01, serviceLevel: 0.92 },
    phaseStrategies: {
      pre: ['爆款机型预约锁机与额度准备', '配件与以旧换新流程演练', '高价值库存防损检查'],
      peak: ['体验台/交付台分时预约', '以旧换新检测与数据迁移提速', '收银与售后分流'],
      post: ['售后回访与配件补货', '库存盘点与高价值对账', '复盘缺机与体验排队'],
    },
    venueTips: ['体验台/交付台/旧机检测区分离', '高峰前完成演示机与配件陈列', '排队预约屏与分流指引'],
    logisticsTips: ['高价值商品专车配送与双人签收', '爆款机型紧急补货通道', '旧机回收防损交接'],
    businessNeed: '节假日爆款机型保供、到店体验与以旧换新效率、高价值库存防损',
  },
  {
    id: 'mompet', name: '母婴宠物',
    desc: '母婴用品、宠物食品与洗护',
    focusCategories: ['刚需复购品', '寄养洗护', '节日礼盒'],
    categoryMultipliers: { 刚需复购品: 1.3, 寄养洗护: 1.65, 节日礼盒: 1.5 },
    defaultMultiplier: 1.2,
    staffRoles: ['导购', '寄养护理', '洗护技师', '收银'],
    staffFactor: 1.1,
    standardParams: { safetyStockDays: 4, staffFactor: 1.1, venueCapacityFactor: 0.4, leadTimeHours: 12, lossRate: 0.04, serviceLevel: 0.9 },
    phaseStrategies: {
      pre: ['刚需品按会员周期备货', '寄养/洗护预约与档期确认', '节日礼盒与会员社群预热'],
      peak: ['寄养区/洗护区容量与值守', '刚需品补货与会员优先购', '高峰收银与预约核销分流'],
      post: ['寄养离店与洗护交付回访', '刚需复购提醒与库存校准', '恢复常规预约档期'],
    },
    venueTips: ['奶粉纸尿裤堆头与礼盒前置', '寄养区/洗护区分区与消毒', '高峰预约核销分流'],
    logisticsTips: ['大包装商品预约配送', '冷链食品单独校验', '刚需品高频补货'],
    businessNeed: '节假日刚需复购与寄养洗护档期、会员社群运营、礼盒保供',
  },
  {
    id: 'home', name: '家居建材',
    desc: '家具、建材与家装门店',
    focusCategories: ['热销款', '安装配件', '安装档期'],
    categoryMultipliers: { 热销款: 1.5, 安装配件: 1.3, 安装档期: 1.6 },
    defaultMultiplier: 1.15,
    staffRoles: ['导购', '量房设计', '安装师傅', '配送协调'],
    staffFactor: 1.0,
    standardParams: { safetyStockDays: 6, staffFactor: 1.0, venueCapacityFactor: 0.15, leadTimeHours: 48, lossRate: 0.04, serviceLevel: 0.88 },
    phaseStrategies: {
      pre: ['热销款与安装配件前置备货', '量房/安装档期排期', '大件配送线路与暂存区规划'],
      peak: ['样板间体验与方案预约', '安装/配送同日排程', '缺件补发绿色通道'],
      post: ['安装验收回执与售后回访', '尾货与样品处理', '复盘延期与破损原因'],
    },
    venueTips: ['样板间动线与大件暂存区规划', '安装配件按订单齐套', '大件搬运通道与防损'],
    logisticsTips: ['大件配送与安装同日排程', '避开高峰车次与限行', '破损/缺件快速补发'],
    businessNeed: '节假日预约转化与安装交付、大件配送与备件齐套、破损缺件控制',
  },
]

function localDate(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function localTime(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`
}

export function resolvePhase(phaseInput?: string): HolidayPhase {
  return HOLIDAY_PHASES.find((item) => item.id === phaseInput) || HOLIDAY_PHASES[1]
}

export interface PlanningContext {
  date: string
  time: string
  asOf: string
  timezone: string
  phase: HolidayPhase
  phases: HolidayPhase[]
  shiftWindows: ShiftWindow[]
  peakWindow: ShiftWindow
  industries: Array<{ id: string; name: string; desc: string; focusCategories: string[]; businessNeed: string }>
}

export function buildPlanningContext(dateInput?: string, phaseInput?: string, timeInput?: string): PlanningContext {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateInput || '')) ? String(dateInput) : localDate()
  const time = /^\d{2}:\d{2}$/.test(String(timeInput || '')) ? String(timeInput) : localTime()
  return {
    date,
    time,
    asOf: new Date().toISOString(),
    timezone: '北京时间',
    phase: resolvePhase(phaseInput),
    phases: HOLIDAY_PHASES,
    shiftWindows: SHIFT_WINDOWS,
    peakWindow: PEAK_WINDOW,
    industries: PLANNING_INDUSTRIES.map((item) => ({
      id: item.id, name: item.name, desc: item.desc, focusCategories: item.focusCategories, businessNeed: item.businessNeed,
    })),
  }
}

export function getIndustryProfile(id?: string): IndustryPlanProfile {
  return PLANNING_INDUSTRIES.find((item) => item.id === id) || PLANNING_INDUSTRIES[0]
}
