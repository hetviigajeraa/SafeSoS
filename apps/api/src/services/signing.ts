import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { PublicKeyInfo } from '@safesos/shared/broadcast'
import { env, mode } from '../config/env.ts'

export interface Signer { key: PublicKeyInfo; sign: (text: string) => string }

/** ECDSA P-256, because every browser can check it. The private key never leaves the server. */
export function signerFrom(privateKey: KeyObject): Signer {
  const { kty, crv, x, y } = createPublicKey(privateKey).export({ format: 'jwk' }) as Record<string, string>
  const keyId = createHash('sha256').update(JSON.stringify({ crv, kty, x, y })).digest('hex').slice(0, 16)
  return { key: { keyId, jwk: { kty, crv, x, y } }, sign: (text) => sign('sha256', Buffer.from(text, 'utf8'), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64') }
}
const fresh = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey

/** Production must bring its own key. Without one it cannot send alerts, and the API says so. */
export async function loadSigner(memory = false): Promise<Signer | null> {
  if (memory) return signerFrom(fresh())
  if (env.BROADCAST_SIGNING_KEY) return signerFrom(createPrivateKey({ key: Buffer.from(env.BROADCAST_SIGNING_KEY, 'base64'), format: 'der', type: 'pkcs8' }))
  if (mode !== 'local') return null
  const file = path.join(env.DATA_DIR, 'broadcast-key.pem')
  const saved = await readFile(file, 'utf8').catch(() => null)
  if (saved) return signerFrom(createPrivateKey(saved))
  const key = fresh()
  await mkdir(env.DATA_DIR, { recursive: true }); await writeFile(file, key.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 })
  return signerFrom(key)
}
