export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  const src = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += c }
    else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((x) => x.trim())) rows.push(row); row = [] }
    else cell += c
  }
  row.push(cell)
  if (row.some((x) => x.trim())) rows.push(row)
  return rows
}
export const csvRecords = (text: string): Record<string, string>[] => {
  const [head = [], ...rows] = parseCsv(text)
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])))
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
export interface RainRow { region: string; year: number; month: number; rainfall_mm: number }
/** Turns a wide IMD table (region, year, one column per month) into rows. "NA" stays missing; it never becomes 0. */
export function normaliseRainfall(records: Record<string, unknown>[], year = new Date().getFullYear()) {
  const rows: RainRow[] = [], seen = new Set<string>()
  let rejected = 0
  for (const rec of records) {
    const r = Object.fromEntries(Object.entries(rec).map(([k, v]) => [k.trim().toLowerCase(), v]))
    const region = String(r.subdivision ?? r.subdiv ?? r.sd_name ?? r.state ?? '').trim().replace(/\s+/g, ' ')
    const y = Number(r.year)
    if (!region || !Number.isInteger(y) || y < 1850 || y > year) { rejected++; continue }
    for (let m = 0; m <= 12; m++) {
      const raw = m === 0 ? r.annual ?? r.ann : r[MONTHS[m - 1]]
      if (raw === undefined || raw === null || /^\s*(na|n\/a|null|-)?\s*$/i.test(String(raw))) continue
      const mm = Number(raw), id = `${region}|${y}|${m}`
      if (!Number.isFinite(mm) || mm < 0 || mm > 20000 || seen.has(id)) { rejected++; continue }
      seen.add(id)
      rows.push({ region, year: y, month: m, rainfall_mm: mm })
    }
  }
  return { rows, rejected }
}
