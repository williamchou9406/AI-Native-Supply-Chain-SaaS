import type { VenueData } from '../types'

export const venueData: Record<string, VenueData> = {
  '杭州龙翔桥店': { occ: '87%', batches: '327', pending: '18 / 42', trucks: '14', shelf: [120,86,45,210,18,175,92,130,240,66,12,158,198,74,38,220], zones: ['常温区 A','常温区 B','冷藏区 C','冷冻区 D'] },
  '杭州仓 A': { occ: '72%', batches: '1,284', pending: '46 / 18', trucks: '22', shelf: [240,198,175,220,130,158,240,210,92,175,240,198,240,220,158,240], zones: ['常温区 A','常温区 B','冷藏区 C','冷冻区 D'] },
  '前置仓 · 城东': { occ: '64%', batches: '156', pending: '8 / 26', trucks: '6', shelf: [86,74,66,92,38,45,58,66,92,38,12,74,86,45,38,92], zones: ['常温区 A','常温区 B','冷藏区 C','冷冻区 D'] },
}

export const batchRows = [
  { id: 'B2388', sku: '常温乳品 · SKU-88213', date: '11-28', qty: '46 件', loc: 'A-03-12', exp: '3 天', fifo: '先出 FEFO', cls: '', ship: 'SO-2388' },
  { id: 'B2401', sku: '常温乳品 · SKU-88213', date: '12-15 在途', qty: '200 件', loc: '待上架', exp: '60 天', fifo: '在途待入', cls: 'next', ship: 'TR-2401' },
  { id: 'B2371', sku: '冷藏奶酪 · SKU-77120', date: '11-20', qty: '128 件', loc: 'C-02-04', exp: '45 天', fifo: '先出', cls: '', ship: 'SO-2371' },
  { id: 'B7719', sku: '冷冻牛肉 · SKU-66301', date: '11-02', qty: '82 件', loc: 'D-01-08', exp: '120 天', fifo: '质量锁定', cls: 'lock', ship: 'SO-7719' },
  { id: 'B5510', sku: '短保面包 · SKU-55190', date: '12-12', qty: '18 件', loc: 'A-01-03', exp: '明日', fifo: '临期优先', cls: 'next', ship: 'SO-5510' },
]
