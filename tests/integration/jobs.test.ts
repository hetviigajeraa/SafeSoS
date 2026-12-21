import { beforeAll, expect, it } from 'vitest'
import { JOBS, runDueJobs } from '../../apps/api/src/workers/index.ts'
import { harness } from './harness.ts'

let h: Awaited<ReturnType<typeof harness>>
beforeAll(async () => { h = await harness() }, 60_000)

it('starts each scheduled job once per interval, even when two visits arrive together', async () => {
  const runs: string[] = [], real = JOBS.map((j) => j.run)
  JOBS.forEach((j) => { j.run = async () => { runs.push(j.key); return 1 } })
  try {
    await Promise.all([runDueJobs(h.s), runDueJobs(h.s)])
    expect(runs.sort()).toEqual(['open-meteo', 'risk', 'sachet'])
    await h.db.query(`update source_status set claimed_at = now() - interval '11 minutes'`)
    await runDueJobs(h.s)
    expect(runs.filter((k) => k === 'sachet')).toHaveLength(2)
    expect(runs.filter((k) => k === 'risk')).toHaveLength(1)
  } finally { JOBS.forEach((j, i) => { j.run = real[i] }) }
})
