/**
 * P4 人-场-货 模拟数据（开发阶段无第三方系统，统一以模拟数据 + Excel 导入导出验证）：
 * 覆盖全部 10 个连锁业态，依据为通用节假日时段（节前备货期 / 节假日高峰 / 节后回归期）。
 * 所有记录标记 source='simulated'、synthetic=1；不伪装真实业务事实。
 */
import { db } from '../../db'

interface SimLocation { code: string; name: string; type: 'store' | 'warehouse'; area: number; staff: number; tempZones: string[] }
interface SimSku {
  code: string; name: string; category: string; unit: string; purchaseUnit: string; pack: number
  shelfLifeDays: number; tempZone: string; cost: number
}
interface SimIndustry {
  id: string
  name: string
  locations: SimLocation[]
  skus: SimSku[]
  suppliers: string[]
}

export const SIM_INDUSTRIES: SimIndustry[] = [
  {
    id: 'supermarket', name: '商超便利',
    locations: [
      { code: 'SIM-SM-01', name: '上海静安超市', type: 'store', area: 4200, staff: 10, tempZones: ['常温', '冷藏', '冷冻'] },
      { code: 'SIM-SM-02', name: '苏州园区超市', type: 'store', area: 3400, staff: 8, tempZones: ['常温', '冷藏', '冷冻'] },
      { code: 'SIM-SM-03', name: '上海商超中心仓', type: 'warehouse', area: 8600, staff: 14, tempZones: ['常温', '冷藏', '冷冻'] },
    ],
    skus: [
      { code: 'SIM-SM-001', name: '礼盒装坚果 1.2 千克', category: '礼盒', unit: '盒', purchaseUnit: '箱', pack: 6, shelfLifeDays: 180, tempZone: '常温', cost: 58 },
      { code: 'SIM-SM-002', name: '起泡酒 750 毫升', category: '酒水饮料', unit: '瓶', purchaseUnit: '箱', pack: 6, shelfLifeDays: 365, tempZone: '常温', cost: 36 },
      { code: 'SIM-SM-003', name: '进口车厘子 2 千克', category: '生鲜蔬果', unit: '盒', purchaseUnit: '箱', pack: 8, shelfLifeDays: 7, tempZone: '冷藏', cost: 88 },
      { code: 'SIM-SM-004', name: '常温纯牛奶 250 毫升×24', category: '常温乳品', unit: '箱', purchaseUnit: '托盘', pack: 12, shelfLifeDays: 180, tempZone: '常温', cost: 42 },
      { code: 'SIM-SM-005', name: '冷冻水饺 500g', category: '冷冻食品', unit: '袋', purchaseUnit: '箱', pack: 20, shelfLifeDays: 180, tempZone: '冷冻', cost: 12 },
      { code: 'SIM-SM-006', name: '民生米面油组合', category: '民生商品', unit: '组', purchaseUnit: '箱', pack: 4, shelfLifeDays: 365, tempZone: '常温', cost: 69 },
    ],
    suppliers: ['上海商超供应链A', '苏州生鲜直采B'],
  },
  {
    id: 'restaurant', name: '餐饮连锁',
    locations: [
      { code: 'SIM-RS-01', name: '上海外滩餐厅', type: 'store', area: 680, staff: 18, tempZones: ['常温', '冷藏', '冷冻'] },
      { code: 'SIM-RS-02', name: '苏州观前餐厅', type: 'store', area: 520, staff: 14, tempZones: ['常温', '冷藏', '冷冻'] },
      { code: 'SIM-RS-03', name: '上海中央厨房', type: 'warehouse', area: 2600, staff: 20, tempZones: ['常温', '冷藏', '冷冻'] },
    ],
    skus: [
      { code: 'SIM-RS-001', name: '双人烤鸡套餐', category: '时段套餐', unit: '份', purchaseUnit: '箱', pack: 10, shelfLifeDays: 1, tempZone: '冷藏', cost: 78 },
      { code: 'SIM-RS-002', name: '聚餐火锅套餐', category: '时段套餐', unit: '份', purchaseUnit: '箱', pack: 8, shelfLifeDays: 1, tempZone: '冷藏', cost: 128 },
      { code: 'SIM-RS-003', name: '招牌黑椒牛排', category: '招牌菜', unit: '份', purchaseUnit: '箱', pack: 12, shelfLifeDays: 2, tempZone: '冷藏', cost: 46 },
      { code: 'SIM-RS-004', name: '冷链鲜切蔬菜包', category: '冷链食材', unit: '袋', purchaseUnit: '箱', pack: 20, shelfLifeDays: 3, tempZone: '冷藏', cost: 8 },
      { code: 'SIM-RS-005', name: '火锅肥牛卷 500g', category: '冷链食材', unit: '盒', purchaseUnit: '箱', pack: 16, shelfLifeDays: 7, tempZone: '冷冻', cost: 32 },
      { code: 'SIM-RS-006', name: '热饮香料包', category: '酒水饮料', unit: '包', purchaseUnit: '箱', pack: 30, shelfLifeDays: 365, tempZone: '常温', cost: 9 },
    ],
    suppliers: ['中央厨房配送', '上海冷链食材商'],
  },
  {
    id: 'health', name: '医药健康',
    locations: [
      { code: 'SIM-HL-01', name: '宁波海曙药店', type: 'store', area: 260, staff: 6, tempZones: ['常温', '冷藏'] },
      { code: 'SIM-HL-02', name: '南京新街口药店', type: 'store', area: 300, staff: 7, tempZones: ['常温', '冷藏'] },
      { code: 'SIM-HL-03', name: '宁波医药中心仓', type: 'warehouse', area: 1800, staff: 10, tempZones: ['常温', '冷藏'] },
    ],
    skus: [
      { code: 'SIM-HL-001', name: '冬季感冒灵颗粒', category: '季节性OTC', unit: '盒', purchaseUnit: '箱', pack: 40, shelfLifeDays: 730, tempZone: '常温', cost: 15 },
      { code: 'SIM-HL-002', name: '退热贴 6片装', category: '季节性OTC', unit: '盒', purchaseUnit: '箱', pack: 50, shelfLifeDays: 730, tempZone: '常温', cost: 9 },
      { code: 'SIM-HL-003', name: '慢病降压片 30片', category: '慢病用药', unit: '盒', purchaseUnit: '箱', pack: 60, shelfLifeDays: 730, tempZone: '常温', cost: 26 },
      { code: 'SIM-HL-004', name: '血糖试纸 50片', category: '慢病用药', unit: '盒', purchaseUnit: '箱', pack: 30, shelfLifeDays: 365, tempZone: '常温', cost: 58 },
      { code: 'SIM-HL-005', name: '胰岛素注射液（冷链）', category: '冷链药品', unit: '支', purchaseUnit: '箱', pack: 20, shelfLifeDays: 540, tempZone: '冷藏', cost: 68 },
      { code: 'SIM-HL-006', name: '健康礼盒', category: '礼盒', unit: '盒', purchaseUnit: '箱', pack: 6, shelfLifeDays: 365, tempZone: '常温', cost: 108 },
    ],
    suppliers: ['医药配送中心', '宁波冷链药品仓'],
  },
  {
    id: 'automotive', name: '汽车门店',
    locations: [
      { code: 'SIM-AU-01', name: '上海浦东汽车中心', type: 'store', area: 3200, staff: 14, tempZones: ['常温'] },
      { code: 'SIM-AU-02', name: '苏州园区汽车店', type: 'store', area: 2600, staff: 10, tempZones: ['常温'] },
      { code: 'SIM-AU-03', name: '华东整车备件仓', type: 'warehouse', area: 6800, staff: 12, tempZones: ['常温'] },
    ],
    skus: [
      { code: 'SIM-AU-001', name: '热门新能源多用途车', category: '热门车型', unit: '台', purchaseUnit: '台', pack: 1, shelfLifeDays: 3650, tempZone: '常温', cost: 128000 },
      { code: 'SIM-AU-002', name: '城市通勤轿车', category: '热门车型', unit: '台', purchaseUnit: '台', pack: 1, shelfLifeDays: 3650, tempZone: '常温', cost: 88000 },
      { code: 'SIM-AU-003', name: '试驾体验车', category: '试驾车辆', unit: '台', purchaseUnit: '台', pack: 1, shelfLifeDays: 3650, tempZone: '常温', cost: 156000 },
      { code: 'SIM-AU-004', name: '四季轮胎套装', category: '快修备件', unit: '套', purchaseUnit: '箱', pack: 4, shelfLifeDays: 1825, tempZone: '常温', cost: 1680 },
      { code: 'SIM-AU-005', name: '刹车片组件', category: '快修备件', unit: '套', purchaseUnit: '箱', pack: 10, shelfLifeDays: 1825, tempZone: '常温', cost: 320 },
      { code: 'SIM-AU-006', name: '机油滤芯组合', category: '快修备件', unit: '套', purchaseUnit: '箱', pack: 20, shelfLifeDays: 1095, tempZone: '常温', cost: 126 },
    ],
    suppliers: ['华东整车物流', '快修备件中心仓'],
  },
  {
    id: 'laundry', name: '洗衣连锁',
    locations: [
      { code: 'SIM-LA-01', name: '上海静安洗衣店', type: 'store', area: 180, staff: 6, tempZones: ['常温'] },
      { code: 'SIM-LA-02', name: '苏州园区洗衣店', type: 'store', area: 150, staff: 5, tempZones: ['常温'] },
      { code: 'SIM-LA-03', name: '上海中央洗护工厂', type: 'warehouse', area: 1800, staff: 16, tempZones: ['常温'] },
    ],
    skus: [
      { code: 'SIM-LA-001', name: '大件羽绒服洗护', category: '大件洗护', unit: '件', purchaseUnit: '批', pack: 20, shelfLifeDays: 365, tempZone: '常温', cost: 26 },
      { code: 'SIM-LA-002', name: '窗帘地毯洗护', category: '大件洗护', unit: '件', purchaseUnit: '批', pack: 10, shelfLifeDays: 365, tempZone: '常温', cost: 45 },
      { code: 'SIM-LA-003', name: '真丝精致洗护', category: '大件洗护', unit: '件', purchaseUnit: '批', pack: 15, shelfLifeDays: 365, tempZone: '常温', cost: 38 },
      { code: 'SIM-LA-004', name: '环保洗涤剂', category: '洗涤耗材', unit: '桶', purchaseUnit: '箱', pack: 4, shelfLifeDays: 720, tempZone: '常温', cost: 68 },
      { code: 'SIM-LA-005', name: '柔顺护理液', category: '洗涤耗材', unit: '桶', purchaseUnit: '箱', pack: 6, shelfLifeDays: 720, tempZone: '常温', cost: 52 },
      { code: 'SIM-LA-006', name: '加厚防尘包装袋', category: '包装袋', unit: '卷', purchaseUnit: '箱', pack: 20, shelfLifeDays: 1095, tempZone: '常温', cost: 18 },
    ],
    suppliers: ['中央洗护耗材商', '上海包装耗材仓'],
  },
  {
    id: 'apparel', name: '服饰鞋帽',
    locations: [
      { code: 'SIM-AP-01', name: '上海南京路服饰店', type: 'store', area: 520, staff: 10, tempZones: ['常温'] },
      { code: 'SIM-AP-02', name: '苏州观前服饰店', type: 'store', area: 430, staff: 8, tempZones: ['常温'] },
      { code: 'SIM-AP-03', name: '华东服饰区域仓', type: 'warehouse', area: 3600, staff: 12, tempZones: ['常温'] },
    ],
    skus: [
      { code: 'SIM-AP-001', name: '冬季羊毛大衣', category: '爆款服饰', unit: '件', purchaseUnit: '箱', pack: 12, shelfLifeDays: 1095, tempZone: '常温', cost: 268 },
      { code: 'SIM-AP-002', name: '轻羽保暖外套', category: '爆款服饰', unit: '件', purchaseUnit: '箱', pack: 20, shelfLifeDays: 1095, tempZone: '常温', cost: 188 },
      { code: 'SIM-AP-003', name: '基础针织衫（多尺码）', category: '尺码补货', unit: '件', purchaseUnit: '箱', pack: 24, shelfLifeDays: 1095, tempZone: '常温', cost: 98 },
      { code: 'SIM-AP-004', name: '直筒牛仔裤（补码）', category: '尺码补货', unit: '件', purchaseUnit: '箱', pack: 20, shelfLifeDays: 1095, tempZone: '常温', cost: 118 },
      { code: 'SIM-AP-005', name: '节日叠穿套装', category: '搭配套装', unit: '套', purchaseUnit: '箱', pack: 10, shelfLifeDays: 1095, tempZone: '常温', cost: 328 },
      { code: 'SIM-AP-006', name: '通勤鞋履组合', category: '搭配套装', unit: '套', purchaseUnit: '箱', pack: 8, shelfLifeDays: 1095, tempZone: '常温', cost: 298 },
    ],
    suppliers: ['华东服饰供应链', '区域仓配中心'],
  },
  {
    id: 'beauty', name: '美妆个护',
    locations: [
      { code: 'SIM-BE-01', name: '上海淮海路美妆店', type: 'store', area: 280, staff: 8, tempZones: ['常温'] },
      { code: 'SIM-BE-02', name: '杭州湖滨美妆店', type: 'store', area: 240, staff: 7, tempZones: ['常温'] },
      { code: 'SIM-BE-03', name: '华东美妆中心仓', type: 'warehouse', area: 1500, staff: 10, tempZones: ['常温'] },
    ],
    skus: [
      { code: 'SIM-BE-001', name: '节日护肤礼盒', category: '礼盒套装', unit: '盒', purchaseUnit: '箱', pack: 12, shelfLifeDays: 720, tempZone: '常温', cost: 268 },
      { code: 'SIM-BE-002', name: '香氛礼赠套装', category: '礼盒套装', unit: '盒', purchaseUnit: '箱', pack: 10, shelfLifeDays: 720, tempZone: '常温', cost: 328 },
      { code: 'SIM-BE-003', name: '明星精华体验装', category: '爆品小样', unit: '支', purchaseUnit: '箱', pack: 50, shelfLifeDays: 540, tempZone: '常温', cost: 26 },
      { code: 'SIM-BE-004', name: '热门口红小样', category: '爆品小样', unit: '支', purchaseUnit: '箱', pack: 60, shelfLifeDays: 720, tempZone: '常温', cost: 18 },
      { code: 'SIM-BE-005', name: '会员专享护理套装', category: '会员礼遇', unit: '套', purchaseUnit: '箱', pack: 8, shelfLifeDays: 720, tempZone: '常温', cost: 198 },
      { code: 'SIM-BE-006', name: '会员节日礼遇卡', category: '会员礼遇', unit: '张', purchaseUnit: '箱', pack: 100, shelfLifeDays: 1095, tempZone: '常温', cost: 50 },
    ],
    suppliers: ['美妆品牌集合仓', '高价值专柜配送'],
  },
  {
    id: 'digital', name: '数码电子',
    locations: [
      { code: 'SIM-DI-01', name: '上海陆家嘴数码店', type: 'store', area: 220, staff: 8, tempZones: ['常温'] },
      { code: 'SIM-DI-02', name: '苏州中心数码店', type: 'store', area: 190, staff: 7, tempZones: ['常温'] },
      { code: 'SIM-DI-03', name: '华东数码区域仓', type: 'warehouse', area: 1400, staff: 10, tempZones: ['常温'] },
    ],
    skus: [
      { code: 'SIM-DI-001', name: '旗舰智能手机 256G', category: '爆款机型', unit: '台', purchaseUnit: '箱', pack: 6, shelfLifeDays: 1095, tempZone: '常温', cost: 4899 },
      { code: 'SIM-DI-002', name: '轻薄平板电脑', category: '爆款机型', unit: '台', purchaseUnit: '箱', pack: 8, shelfLifeDays: 1095, tempZone: '常温', cost: 2899 },
      { code: 'SIM-DI-003', name: '降噪蓝牙耳机', category: '配件', unit: '副', purchaseUnit: '箱', pack: 20, shelfLifeDays: 1095, tempZone: '常温', cost: 699 },
      { code: 'SIM-DI-004', name: '快充保护套装', category: '配件', unit: '套', purchaseUnit: '箱', pack: 30, shelfLifeDays: 1095, tempZone: '常温', cost: 129 },
      { code: 'SIM-DI-005', name: '以旧换新抵扣额度', category: '以旧换新', unit: '份', purchaseUnit: '批', pack: 50, shelfLifeDays: 365, tempZone: '常温', cost: 200 },
      { code: 'SIM-DI-006', name: '旧机检测服务包', category: '以旧换新', unit: '份', purchaseUnit: '批', pack: 50, shelfLifeDays: 365, tempZone: '常温', cost: 60 },
    ],
    suppliers: ['品牌直供仓', '高价值商品专送'],
  },
  {
    id: 'mompet', name: '母婴宠物',
    locations: [
      { code: 'SIM-MP-01', name: '上海徐汇母婴宠物店', type: 'store', area: 360, staff: 8, tempZones: ['常温', '冷藏'] },
      { code: 'SIM-MP-02', name: '苏州园区母婴宠物店', type: 'store', area: 320, staff: 7, tempZones: ['常温', '冷藏'] },
      { code: 'SIM-MP-03', name: '华东母婴宠物仓', type: 'warehouse', area: 1800, staff: 10, tempZones: ['常温', '冷藏'] },
    ],
    skus: [
      { code: 'SIM-MP-001', name: '婴幼儿配方奶粉', category: '刚需复购品', unit: '罐', purchaseUnit: '箱', pack: 6, shelfLifeDays: 720, tempZone: '常温', cost: 228 },
      { code: 'SIM-MP-002', name: '婴儿纸尿裤 L 码', category: '刚需复购品', unit: '包', purchaseUnit: '箱', pack: 8, shelfLifeDays: 1095, tempZone: '常温', cost: 96 },
      { code: 'SIM-MP-003', name: '宠物主粮 5 千克', category: '刚需复购品', unit: '袋', purchaseUnit: '箱', pack: 4, shelfLifeDays: 540, tempZone: '常温', cost: 158 },
      { code: 'SIM-MP-004', name: '节日寄养服务套餐', category: '寄养洗护', unit: '份', purchaseUnit: '批', pack: 20, shelfLifeDays: 365, tempZone: '常温', cost: 168 },
      { code: 'SIM-MP-005', name: '宠物精洗护理', category: '寄养洗护', unit: '份', purchaseUnit: '批', pack: 20, shelfLifeDays: 365, tempZone: '常温', cost: 88 },
      { code: 'SIM-MP-006', name: '母婴节日礼盒', category: '节日礼盒', unit: '盒', purchaseUnit: '箱', pack: 10, shelfLifeDays: 540, tempZone: '常温', cost: 168 },
    ],
    suppliers: ['母婴品牌直供', '宠物服务供应链'],
  },
  {
    id: 'home', name: '家居建材',
    locations: [
      { code: 'SIM-HM-01', name: '上海家居体验店', type: 'store', area: 1800, staff: 10, tempZones: ['常温'] },
      { code: 'SIM-HM-02', name: '苏州家居建材店', type: 'store', area: 1500, staff: 9, tempZones: ['常温'] },
      { code: 'SIM-HM-03', name: '华东家居大件仓', type: 'warehouse', area: 5200, staff: 12, tempZones: ['常温'] },
    ],
    skus: [
      { code: 'SIM-HM-001', name: '北欧布艺沙发', category: '热销款', unit: '件', purchaseUnit: '件', pack: 1, shelfLifeDays: 3650, tempZone: '常温', cost: 3280 },
      { code: 'SIM-HM-002', name: '实木餐桌组合', category: '热销款', unit: '套', purchaseUnit: '套', pack: 1, shelfLifeDays: 3650, tempZone: '常温', cost: 4280 },
      { code: 'SIM-HM-003', name: '人体工学办公椅', category: '热销款', unit: '把', purchaseUnit: '箱', pack: 2, shelfLifeDays: 3650, tempZone: '常温', cost: 980 },
      { code: 'SIM-HM-004', name: '五金安装配件包', category: '安装配件', unit: '套', purchaseUnit: '箱', pack: 20, shelfLifeDays: 1825, tempZone: '常温', cost: 48 },
      { code: 'SIM-HM-005', name: '照明灯具组合', category: '安装配件', unit: '套', purchaseUnit: '箱', pack: 6, shelfLifeDays: 1825, tempZone: '常温', cost: 268 },
      { code: 'SIM-HM-006', name: '量房设计安装档期', category: '安装档期', unit: '档', purchaseUnit: '批', pack: 10, shelfLifeDays: 365, tempZone: '常温', cost: 199 },
    ],
    suppliers: ['家居大件物流', '安装服务网络'],
  },
]

function isoDate(offsetDays: number): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function id() { return crypto.randomUUID() }

/** 幂等初始化 10 个连锁业态的模拟数据；按业态补齐缺失数据。 */
export async function seedPlanningSimulation(options: { force?: boolean; tenantId?: string } = {}): Promise<number> {
  const tenantRows = options.tenantId
    ? await db.query<{ id: string }>('SELECT id FROM tenants WHERE id=? LIMIT 1', [options.tenantId])
    : await db.query<{ id: string }>('SELECT id FROM tenants ORDER BY created_at LIMIT 1')
  if (!tenantRows.length) return 0
  const tenantId = tenantRows[0].id
  if (options.force) {
    await db.execute("DELETE FROM org_seed_state WHERE tenant_id=? AND kind='p4-sim-v2'", [tenantId])
  }
  const marker = await db.query("SELECT tenant_id FROM org_seed_state WHERE tenant_id=? AND kind='p4-sim-v2'", [tenantId])
  if (marker.length) return 0
  const existingIndustryRows = await db.query<{ industry: string }>(
    "SELECT DISTINCT industry FROM locations WHERE tenant_id=? AND code LIKE 'SIM-%'", [tenantId],
  )
  const existingIndustries = new Set(existingIndustryRows.map((row) => row.industry))

  const today = isoDate(0)
  const now = new Date().toISOString()
  let inserted = 0

  await db.transaction(async (tx) => {
    for (const industry of SIM_INDUSTRIES) {
      if (existingIndustries.has(industry.id)) continue
      const locIds = new Map<string, string>()
      const locNames: string[] = []
      for (const loc of industry.locations) {
        const lid = id()
        locIds.set(loc.code, lid)
        locNames.push(loc.name)
        await tx.execute(
          `INSERT INTO locations(id,tenant_id,name,type,code,org_name,temp_zones,area,status,industry,staff_count)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
          [lid, tenantId, loc.name, loc.type, loc.code, '华东大区', JSON.stringify(loc.tempZones), loc.area, '启用', industry.id, loc.staff],
        )
        inserted += 1
      }
      const storeLocations = industry.locations.filter((l) => l.type === 'store')
      const warehouse = industry.locations.find((l) => l.type === 'warehouse') || industry.locations[0]

      const skuIds = new Map<string, string>()
      const batchIds = new Map<string, string>()
      for (const [skuIndex, sku] of industry.skus.entries()) {
        const sid = id()
        skuIds.set(sku.code, sid)
        await tx.execute(
          `INSERT INTO skus(id,tenant_id,code,name,unit,barcode,category,brand,purchase_unit,storage_unit,sales_unit,conversion,shelf_life_days,temp_zone,supplier_name,status,industry,purchase_cost,supplier_quote,contract_price)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [sid, tenantId, sku.code, sku.name, sku.unit, null, sku.category, `${industry.name}模拟品牌`,
            sku.purchaseUnit, sku.unit, sku.unit, `1 ${sku.purchaseUnit}=${sku.pack} ${sku.unit}`,
            sku.shelfLifeDays, sku.tempZone, industry.suppliers[skuIndex % industry.suppliers.length], '启用', industry.id,
            sku.cost, Math.round(sku.cost * 1.12 * 100) / 100, Math.round(sku.cost * 1.25 * 100) / 100],
        )
        inserted += 1
        const bid = id()
        batchIds.set(sku.code, bid)
        // 部分批次设置临期（用于触发临期风险）：短保品 2 天后到期、冷链品 5 天后到期
        const expiry = skuIndex === 2 ? isoDate(2) : skuIndex === 4 ? isoDate(5) : isoDate(Math.max(sku.shelfLifeDays, 30))
        await tx.execute(
          'INSERT INTO batches(id,sku_id,code,expiry_at,produced_at,status) VALUES(?,?,?,?,?,?)',
          [bid, sid, `SIM-${industry.id.toUpperCase()}-B${String(skuIndex + 1).padStart(3, '0')}`, expiry, isoDate(-10), '启用'],
        )
        inserted += 1
      }

      // 库存快照：门店制造缺货/低库存/临期样本，仓库保持充足可供
      for (const [locIdx, loc] of industry.locations.entries()) {
        for (const [skuIndex, sku] of industry.skus.entries()) {
          const sid = skuIds.get(sku.code)!
          const bid = batchIds.get(sku.code)!
          let qty: number
          if (loc.type === 'warehouse') qty = 180 + ((skuIndex * 37 + locIdx * 19) % 6) * 40
          else if (locIdx === 0 && skuIndex === 0) qty = 5 // 严重缺货样本
          else if (locIdx === 0 && skuIndex === 1) qty = 14 // 偏低库存样本
          else if (locIdx === 1 && skuIndex === 2) qty = 6 // 临期且低库存样本
          else qty = 26 + ((skuIndex * 17 + locIdx * 23) % 5) * 12
          const tempZone = sku.tempZone
          await tx.execute(
            `INSERT INTO snapshots(id,sku_id,location_id,batch_id,quantity,available,locked,in_transit,source,captured_at,synthetic,stock_status,bin_location,unit,import_batch_id,business_date,version)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [id(), sid, locIds.get(loc.code)!, bid, qty, qty, 0, skuIndex === 0 && locIdx === 0 ? 60 : 0,
              'simulated', now, 1, '可售', `${tempZone === '冷藏' ? 'C' : tempZone === '冷冻' ? 'D' : 'A'}-0${locIdx + 1}-0${skuIndex + 1}`,
              sku.unit, '', today, 1],
          )
          inserted += 1
        }
      }

      // 销售事实：近 14 天，门店 × SKU 日销，体现节假日时段前需求爬升
      for (const [storeIdx, store] of storeLocations.entries()) {
        for (const [skuIndex, sku] of industry.skus.entries()) {
          const sid = skuIds.get(sku.code)!
          const baseDaily = 6 + ((skuIndex * 5 + storeIdx * 4) % 8)
          for (let offset = 13; offset >= 0; offset -= 1) {
            const day = isoDate(-offset)
            const ramp = offset < 7 ? 1 + (7 - offset) * 0.08 : 1
            const qty = Math.max(1, Math.round(baseDaily * ramp * (1 + ((offset + skuIndex) % 3) * 0.12)))
            const amount = Math.round(qty * sku.cost * 1.35 * 100) / 100
            await tx.execute(
              `INSERT INTO sales_facts(id,tenant_id,location_id,sku_id,occurred_at,quantity,amount,synthetic,record_type,unit,version,import_batch_id,business_date)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
              [id(), tenantId, locIds.get(store.code)!, sid, `${day}T12:00:00.000Z`, qty, amount, 1,
                '销售', sku.unit, 1, '', day],
            )
            inserted += 1
          }
        }
      }

      // 在途/采购单：覆盖节前备货与节假日高峰到货窗口
      const inboundPlan: Array<{ doc: string; type: string; source: string; skuIdx: number; qty: number; expected: string; status: string }> = [
        { doc: `SIM-${industry.id.toUpperCase()}-PO-01`, type: '采购单', source: industry.suppliers[0], skuIdx: 0, qty: 120, expected: isoDate(3), status: '在途' },
        { doc: `SIM-${industry.id.toUpperCase()}-PO-02`, type: '采购单', source: industry.suppliers[1 % industry.suppliers.length], skuIdx: 2, qty: 80, expected: isoDate(2), status: '部分到货' },
        { doc: `SIM-${industry.id.toUpperCase()}-TR-03`, type: '调拨单', source: warehouse.name, skuIdx: 1, qty: 150, expected: isoDate(10), status: '在途' },
        { doc: `SIM-${industry.id.toUpperCase()}-TR-04`, type: '调拨单', source: warehouse.name, skuIdx: 4, qty: 60, expected: isoDate(4), status: '在途' },
      ]
      for (const plan of inboundPlan) {
        await tx.execute(
          `INSERT INTO inbound_orders(id,tenant_id,doc_no,doc_type,supplier_or_source,sku_id,order_qty,unit,ordered_at,expected_at,status,source,import_batch_id,synthetic,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [id(), tenantId, plan.doc, plan.type, plan.source, skuIds.get(industry.skus[plan.skuIdx].code)!, plan.qty,
            industry.skus[plan.skuIdx].unit, isoDate(-3), plan.expected, plan.status, 'simulated', '', 1, now, now],
        )
        inserted += 1
      }

      // 收货记录：每个业态 1 条短收待复核 + 1 条一致已复核
      for (const [idx, store] of storeLocations.entries()) {
        const sku = industry.skus[idx % industry.skus.length]
        const isShort = idx === 0
        const expectedQty = 60
        const receivedQty = isShort ? 56 : 60
        const receiptId = id()
        const receiptNo = `SIM-${industry.id.toUpperCase()}-RCV-0${idx + 1}`
        await tx.execute(
          `INSERT INTO receipt_records(id,tenant_id,receipt_no,related_doc_no,location_id,sku_id,batch_code,expiry_at,expected_qty,received_qty,unit,diff_type,received_at,receiver,status,reviewed_by,reviewed_at,review_note,source,import_batch_id,synthetic,created_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [receiptId, tenantId, receiptNo, `SIM-${industry.id.toUpperCase()}-PO-01`, locIds.get(store.code)!,
            skuIds.get(sku.code)!, `SIM-${industry.id.toUpperCase()}-RCV-B${idx + 1}`, isoDate(Math.max(sku.shelfLifeDays, 30)),
            expectedQty, receivedQty, sku.unit, isShort ? '短收' : '无', `${today} 09:30`, '模拟收货员',
            isShort ? '待复核' : '已复核', isShort ? '' : '模拟主管', isShort ? '' : now, '', 'simulated', '', 1, now],
        )
        inserted += 1
        if (isShort) {
          await tx.execute(
            `INSERT INTO receipt_exceptions(id,tenant_id,receipt_id,receipt_no,location_id,sku_id,diff_type,expected_qty,received_qty,status,created_at)
             VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
            [id(), tenantId, receiptId, receiptNo, locIds.get(store.code)!, skuIds.get(sku.code)!, '短收', expectedQty, receivedQty, '待复核', now],
          )
          inserted += 1
        }
      }

      // 运单：在途 / 即将到店 / 延误 / 温控超限
      const shipmentStatuses = [
        { status: '在途', progress: 62, temperature: null as number | null, eta: '2.5h' },
        { status: '即将到店', progress: 88, temperature: null as number | null, eta: '1.2h' },
        { status: '延误重算', progress: 41, temperature: null as number | null, eta: '4.8h' },
        { status: '温控超限', progress: 55, temperature: 8.6, eta: '3.1h' },
      ]
      for (const [idx, state] of shipmentStatuses.entries()) {
        const sku = industry.skus[idx % industry.skus.length]
        const toStore = storeLocations[idx % storeLocations.length]
        const code = `SIM-${industry.id.toUpperCase()}-TR-${String(idx + 5).padStart(2, '0')}`
        const qty = 40 + idx * 20
        const items = [{ skuCode: sku.code, skuName: sku.name, category: sku.category, quantity: qty, unit: sku.unit, tempZone: sku.tempZone, temperature: state.temperature }]
        await tx.execute(
          `INSERT INTO shipments(id,tenant_id,code,from_loc,to_loc,sku,quantity,progress,eta,status,temperature,checkpoints,items,synthetic,industry)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [id(), tenantId, code, warehouse.name, toStore.name, `${sku.name} ${sku.code}`, qty, state.progress,
            state.eta, state.status, state.temperature, JSON.stringify([
              { label: '出库', time: '08:10', state: 'done' },
              { label: '承运', time: '08:40', state: 'done' },
              { label: '在途', time: '09:25', state: 'active' },
              { label: '到店', time: state.eta, state: 'pending' },
            ]), JSON.stringify(items), 1, industry.id],
        )
        inserted += 1
      }

      // 多商品运单样例：一票货包含 24 种商品，验证商品明细展示与分页
      const multiItems = Array.from({ length: 24 }, (_, index) => {
        const sku = industry.skus[index % industry.skus.length]
        const qty = 12 + ((index * 7) % 9) * 4
        return {
          skuCode: `${sku.code}-M${String(index + 1).padStart(2, '0')}`,
          skuName: `${sku.name}（批次 ${index + 1}）`, category: sku.category,
          quantity: qty, unit: sku.unit, tempZone: sku.tempZone, temperature: null as number | null,
        }
      })
      const multiQty = multiItems.reduce((sum, item) => sum + item.quantity, 0)
      const prefix = industry.locations[0].code.split('-')[1] || industry.id.toUpperCase().slice(0, 2)
      const multiTo = storeLocations[0]
      await tx.execute(
        `INSERT INTO shipments(id,tenant_id,code,from_loc,to_loc,sku,quantity,progress,eta,status,temperature,checkpoints,items,synthetic,industry)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id(), tenantId, `SIM-${prefix}-TR-09`, warehouse.name, multiTo.name, `${multiItems.length} 种商品`, multiQty, 58,
          '3.4h', '在途', null, JSON.stringify([
            { label: '出库', time: '08:20', state: 'done' },
            { label: '承运', time: '08:50', state: 'done' },
            { label: '在途', time: '09:40', state: 'active' },
            { label: '到店', time: '3.4h', state: 'pending' },
          ]), JSON.stringify(multiItems), 1, industry.id],
      )
      inserted += 1
    }
    await tx.execute(
      "INSERT INTO org_seed_state(tenant_id,kind,created_at) VALUES(?,?,?)",
      [tenantId, 'p4-sim-v2', now],
    )
  })
  console.log(`P4 模拟数据已初始化：${SIM_INDUSTRIES.length} 个连锁业态，节假日时段依据，共 ${inserted} 条`)
  return inserted
}
