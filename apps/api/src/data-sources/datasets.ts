import type { Services } from '../services/context.ts'
import { audit } from '../services/context.ts'
import { csvRecords, normaliseRainfall, type RainRow } from '../domain/index.ts'
import { HttpError, notFound } from '../utils/http.ts'

/** Identifiers read from the data.gov.in catalogue "Rainfall in India" on 2026-12-21. */
const OGD = 'https://www.data.gov.in/resource/'
export const RESOURCES = [
  { source: 'data.gov.in', key: '8e0bd482-4aba-4d99-9cb9-ff124f6f1c2f', title: 'Sub Divisional Monthly Rainfall from 1901 to 2017', url: `${OGD}sub-divisional-monthly-rainfall-1901-2017`, coverage: 'India, by meteorological subdivision', from: 1901, to: 2017, updated: '2021-12-12', kind: 'historical', access: 'api_or_csv', limits: 'Historical. Not current rainfall. Mumbai falls in the Konkan and Goa subdivision.' },
  { source: 'data.gov.in', key: '440dbca7-86ce-4bf6-b1af-83af2855757e', title: 'Area weighted monthly, seasonal and annual rainfall for 36 meteorological subdivisions from 1901-2015', url: `${OGD}area-weighted-monthly-seasonal-and-annual-rainfall-mm-36-meteorological-subdivisions-1901`, coverage: 'India, 36 subdivisions', from: 1901, to: 2015, updated: '2021-12-11', kind: 'historical', access: 'api_or_csv', limits: 'Historical. Not current rainfall.' },
  { source: 'Open-Meteo', key: 'open-meteo-era5-bandra', title: 'ERA5 reanalysis rainfall, Bandra grid cell', url: 'https://open-meteo.com/en/docs/historical-weather-api', coverage: 'One grid cell over Bandra, Mumbai', from: 2016, to: 2025, updated: null, kind: 'reanalysis', access: 'api', limits: 'Model reanalysis, not a rain gauge. Each cell averages a wide area, so local cloudbursts look smaller.' },
] as const

export async function seedDatasets(s: Pick<Services, 'db'>) {
  await s.db.query(`insert into dataset_sources(name, publisher, homepage, licence) values
    ('data.gov.in','India Meteorological Department, Ministry of Earth Sciences','https://www.data.gov.in/catalog/rainfall-india','NDSAP / Government Open Data License'),
    ('Open-Meteo','Open-Meteo, using ECMWF ERA5','https://open-meteo.com','CC BY 4.0') on conflict (name) do nothing`)
  for (const r of RESOURCES) await s.db.query(`insert into dataset_resources(source_id, resource_key, title, landing_url, coverage, period_start, period_end, granularity, kind, access, source_updated_at, limitations)
    select id, $2,$3,$4,$5,$6,$7,'Monthly',$8,$9,$10,$11 from dataset_sources where name=$1 on conflict (resource_key) do nothing`, [r.source, r.key, r.title, r.url, r.coverage, r.from, r.to, r.kind, r.access, r.updated, r.limits])
}

async function fetchOgd(resourceKey: string, apiKey: string) {
  const out: Record<string, unknown>[] = []
  for (let offset = 0; offset < 10_000;) {
    const u = new URL(`https://api.data.gov.in/resource/${resourceKey}`)
    u.search = new URLSearchParams({ 'api-key': apiKey, format: 'json', limit: '1000', offset: String(offset) }).toString()
    const r = await fetch(u, { signal: AbortSignal.timeout(30_000) }).catch(() => { throw new Error('data.gov.in could not be reached') })
    const j: any = await r.json().catch(() => null)
    if (!r.ok || !Array.isArray(j?.records)) throw new Error(`data.gov.in answered ${r.status}${typeof j?.error === 'string' ? `: ${j.error}` : ''}`)
    out.push(...j.records)
    if (!j.records.length || out.length >= Number(j.total ?? 0)) break
    offset += j.records.length
  }
  return out
}

export async function importDataset(s: Services, i: { resourceKey: string; csv?: string }, actor: { id: string | null; role: string }) {
  const [res] = await s.db.query('select r.*, d.name source from dataset_resources r join dataset_sources d on d.id=r.source_id where resource_key=$1', [i.resourceKey])
  if (!res) throw notFound('That dataset')
  if (!i.csv && res.source === 'data.gov.in' && !s.dataGovKey) throw new HttpError(409, 'KEY_REQUIRED', 'Add DATA_GOV_API_KEY on the server, or upload the CSV file from data.gov.in.')
  if (i.csv && res.access === 'api') throw new HttpError(409, 'API_ONLY', 'This dataset is imported from its API, not from a file.')
  const [{ id }] = await s.db.query<{ id: string }>(`insert into dataset_import_logs(resource_id, method, status, actor_id) values ($1,$2,'running',$3) returning id`, [res.id, i.csv ? 'csv' : 'api', actor.id])
  try {
    let rows: RainRow[], rejected = 0, read = 0
    if (res.source === 'Open-Meteo') {
      const days = await s.weather.dailyRain({ lat: 19.0596, lng: 72.8395 }, `${res.period_start}-01-01`, `${res.period_end}-12-31`)
      read = days.length
      const sum = new Map<string, RainRow>()
      for (const d of days) for (const month of [Number(d.date.slice(5, 7)), 0]) {
        const year = Number(d.date.slice(0, 4)), k = `${year}|${month}`, row = sum.get(k) ?? { region: 'Bandra grid cell', year, month, rainfall_mm: 0 }
        row.rainfall_mm += d.mm; sum.set(k, row)
      }
      rows = [...sum.values()]
    } else {
      const records = i.csv ? csvRecords(i.csv) : await fetchOgd(res.resource_key, s.dataGovKey!)
      read = records.length
      ;({ rows, rejected } = normaliseRainfall(records))
    }
    if (!rows.length) throw new HttpError(422, 'NO_ROWS', 'No rainfall rows were recognised. The file needs SUBDIVISION, YEAR and month columns.')
    for (let n = 0; n < rows.length; n += 4000) await s.db.query(`insert into rainfall_observations(resource_id, region, year, month, rainfall_mm) select $1, x.region, x.year, x.month, x.rainfall_mm from jsonb_to_recordset($2::jsonb) x(region text, year int, month int, rainfall_mm real)
      on conflict (resource_id, region, year, month) do update set rainfall_mm=excluded.rainfall_mm`, [res.id, JSON.stringify(rows.slice(n, n + 4000))])
    const quality = rejected > read * 0.02 ? 'partial' : 'valid'
    await s.db.query(`update dataset_resources set last_imported_at=now(), quality=$2, record_count=(select count(*) from rainfall_observations where resource_id=$1) where id=$1`, [res.id, quality])
    await s.db.query(`update dataset_import_logs set status=$2, rows_read=$3, rows_written=$4, rows_rejected=$5, finished_at=now() where id=$1`, [id, quality === 'valid' ? 'succeeded' : 'partial', read, rows.length, rejected])
    await audit(s.db, actor, 'dataset.imported', 'dataset', res.id, { rows: rows.length, rejected })
    await s.bus.emit('dataset.updated', { to: 'staff' }, { id: res.id })
    return { rowsRead: read, rowsWritten: rows.length, rowsRejected: rejected, quality }
  } catch (e: any) {
    await s.db.query(`update dataset_import_logs set status='failed', error=$2, finished_at=now() where id=$1`, [id, String(e?.message ?? e).slice(0, 400)])
    if (!res.last_imported_at) await s.db.query(`update dataset_resources set quality='failed' where id=$1`, [res.id])
    throw e instanceof HttpError ? e : new HttpError(502, 'IMPORT_FAILED', `The import failed. ${e?.message ?? ''}`)
  }
}
