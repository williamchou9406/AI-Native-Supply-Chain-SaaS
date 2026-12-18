import { sceneGroups, sceneInfo, sceneOrder } from './catalogFixtures'

export interface CalendarHoliday {
  name: string
  month: number
  date: string
  daysLeft: number
  level: string
  description: string
  upcoming: boolean
}

export interface SceneMonthGroup {
  month: number
  label: string
  holidays: CalendarHoliday[]
}

export interface SceneCalendar {
  today: string
  currentMonth: number
  months: SceneMonthGroup[]
  monthHolidays: CalendarHoliday[]
  nextHoliday: CalendarHoliday | null
  sceneMonths: Record<string, number>
}

const FIXED_DATES: Record<string, { month: number; day: number }> = {
  元旦: { month: 1, day: 1 }, 年货节: { month: 1, day: 20 }, 情人节: { month: 2, day: 14 },
  妇女节: { month: 3, day: 8 }, 春日焕新: { month: 3, day: 15 }, 清明: { month: 4, day: 5 },
  五一: { month: 5, day: 1 }, 母亲节: { month: 5, day: 10 }, '520': { month: 5, day: 20 },
  六一: { month: 6, day: 1 }, 618: { month: 6, day: 18 }, 父亲节: { month: 6, day: 21 },
  暑期档: { month: 7, day: 15 }, 开学季: { month: 9, day: 1 }, 国庆: { month: 10, day: 1 },
  双十一: { month: 11, day: 11 }, 感恩节: { month: 11, day: 26 }, 黑色星期五: { month: 11, day: 27 },
  圣诞节: { month: 12, day: 25 },
}

// 农历节日日期表（2026–2028）；其他年份使用固定月日回退
const LUNAR_DATES: Record<string, Record<number, string>> = {
  春节: { 2026: '2026-02-17', 2027: '2027-02-06', 2028: '2028-01-26' },
  元宵节: { 2026: '2026-03-03', 2027: '2027-02-20', 2028: '2028-02-09' },
  端午: { 2026: '2026-06-19', 2027: '2027-06-09', 2028: '2028-05-28' },
  七夕: { 2026: '2026-08-19', 2027: '2027-08-08', 2028: '2028-08-26' },
  中秋: { 2026: '2026-09-25', 2027: '2027-09-15', 2028: '2028-10-03' },
  重阳: { 2026: '2026-10-18', 2027: '2027-10-08', 2028: '2028-10-26' },
}
const LUNAR_FALLBACK: Record<string, { month: number; day: number }> = {
  春节: { month: 2, day: 1 }, 元宵节: { month: 2, day: 15 }, 端午: { month: 6, day: 19 },
  七夕: { month: 8, day: 19 }, 中秋: { month: 9, day: 25 }, 重阳: { month: 10, day: 18 },
}

const pad2 = (n: number) => String(n).padStart(2, '0')

function localDate(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

export function sceneMonthOf(name: string): number {
  for (const group of sceneGroups) if (group.scenes.includes(name)) return group.month
  return 0
}

/** 计算某个场景在指定年份的日期（YYYY-MM-DD）。 */
export function sceneDateInYear(name: string, year: number): string | null {
  if (LUNAR_DATES[name]) {
    if (LUNAR_DATES[name][year]) return LUNAR_DATES[name][year]
    const fb = LUNAR_FALLBACK[name]
    return fb ? `${year}-${pad2(fb.month)}-${pad2(fb.day)}` : null
  }
  const fixed = FIXED_DATES[name]
  return fixed ? `${year}-${pad2(fixed.month)}-${pad2(fixed.day)}` : null
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** 取不早于基准日的最近一次节假日日期。 */
export function nextSceneDate(name: string, today: string): string | null {
  const year = Number(today.slice(0, 4))
  for (const offset of [0, 1]) {
    const date = sceneDateInYear(name, year + offset)
    if (date && date >= today) return date
  }
  return sceneDateInYear(name, year + 2)
}

/** 场景标签（1–12 月）与节假日日历；默认以 today 所在月份为当前月并计算临近下一个节假日。 */
export function buildSceneCalendar(dateInput?: string, monthInput?: number): SceneCalendar {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(dateInput || '')) ? String(dateInput) : localDate()
  const currentMonth = Number(today.slice(5, 7))
  const selectedMonth = Number.isInteger(monthInput) && (monthInput as number) >= 1 && (monthInput as number) <= 12
    ? Number(monthInput) : currentMonth

  const holidaysByName = new Map<string, CalendarHoliday>()
  for (const name of sceneOrder) {
    if (name === '首开日' || name === '会员日') continue
    const date = nextSceneDate(name, today)
    if (!date) continue
    const info = sceneInfo[name]
    const daysLeft = Math.max(0, daysBetween(today, date))
    holidaysByName.set(name, {
      name,
      month: sceneMonthOf(name) || Number(date.slice(5, 7)),
      date,
      daysLeft,
      level: info?.[2] || 'L2 常规',
      description: info?.[1] || '',
      upcoming: daysLeft >= 0,
    })
  }

  const months: SceneMonthGroup[] = sceneGroups
    .filter((group) => group.month >= 1 && group.month <= 12)
    .map((group) => ({
      month: group.month,
      label: group.label,
      holidays: group.scenes
        .map((name) => holidaysByName.get(name))
        .filter((item): item is CalendarHoliday => Boolean(item)),
    }))

  const allUpcoming = [...holidaysByName.values()].sort((a, b) => a.daysLeft - b.daysLeft || a.date.localeCompare(b.date))
  const nextHoliday = allUpcoming[0] || null
  const monthHolidays = months.find((group) => group.month === selectedMonth)?.holidays || []
  const sceneMonths: Record<string, number> = {}
  for (const group of sceneGroups) for (const name of group.scenes) sceneMonths[name] = group.month

  return { today, currentMonth, months, monthHolidays, nextHoliday, sceneMonths }
}
