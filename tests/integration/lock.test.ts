import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { lockFolder } from '../../apps/api/src/db/client.ts'

it('lets only one program open the local database', async () => {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'safesos-lock-')), 'pg')
  const unlock = await lockFolder(dir)
  await expect(lockFolder(dir, 400)).rejects.toThrow(/in use by another program/)
  unlock(); expect(existsSync(`${dir}.lock`)).toBe(false)
  writeFileSync(`${dir}.lock`, '999999999')                       // left behind by a program that crashed
  ;(await lockFolder(dir, 400))()
})
