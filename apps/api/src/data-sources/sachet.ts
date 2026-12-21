/**
 * SACHET, the public Common Alerting Protocol feed run by NDMA. It is the only source in SafeSOS that
 * carries official warnings. The index is an HTML page that lists one CAP 1.2 document per alert.
 */
const HOST = 'https://sachet.ndma.gov.in'
export const SACHET_INDEX = `${HOST}/cap_public_website/rss/rss_india.xml`
const detailUrl = (id: string) => `${HOST}/cap_public_website/FetchXMLFile?identifier=${id}`
/** The operating area. Matched against the text of the alert, because many alerts carry no polygon. */
const AREA = /mumbai|bandra|maharashtra|konkan|thane|raigad|palghar|ratnagiri|मुंबई|महाराष्ट्र|कोकण|कोंकण|ठाणे|रायगड|पालघर|रत्नागिरी/i

export interface CapAlert {
  externalId: string; headline: string; language: string; event: string | null; severity: string | null; urgency: string | null; certainty: string | null
  sender: string | null; area: string | null; instruction: string | null; issuedAt: string; expiresAt: string | null; areaMatch: boolean; link: string
}
export interface AlertFeed { list(): Promise<string[]>; detail(id: string): Promise<CapAlert | null> }

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decode = (t: string) => t.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(e[1].toLowerCase() === 'x' ? 2 : 1), e[1].toLowerCase() === 'x' ? 16 : 10)) : ENTITY[e.toLowerCase()] ?? m)
const tag = (xml: string, name: string) => { const m = new RegExp(`<(?:cap:)?${name}>([\\s\\S]*?)</(?:cap:)?${name}>`).exec(xml); return m ? decode(m[1]).replace(/\s+/g, ' ').trim() || null : null }
const time = (v: string | null) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null)

export const parseIndex = (html: string) => [...new Set([...html.matchAll(/FetchXMLFile\?identifier=(\d{6,25})/g)].map((m) => m[1]))]
/** Returns null for exercises, tests, cancellations and documents that do not parse. */
export function parseCap(xml: string, id: string): CapAlert | null {
  const headline = tag(xml, 'headline') ?? tag(xml, 'description'), issuedAt = time(tag(xml, 'sent'))
  if (tag(xml, 'status') !== 'Actual' || tag(xml, 'msgType') === 'Cancel' || !headline || !issuedAt) return null
  const area = [...xml.matchAll(/<(?:cap:)?areaDesc>([\s\S]*?)<\//g)].map((m) => decode(m[1]).trim()).filter(Boolean).join('; ') || null
  return {
    externalId: id, headline: headline.slice(0, 600), language: tag(xml, 'language') ?? 'und', event: tag(xml, 'event'), severity: tag(xml, 'severity'), urgency: tag(xml, 'urgency'), certainty: tag(xml, 'certainty'),
    sender: tag(xml, 'sender'), area: area?.slice(0, 600) ?? null, instruction: tag(xml, 'instruction')?.slice(0, 900) ?? null, issuedAt, expiresAt: time(tag(xml, 'expires')), areaMatch: AREA.test(`${headline} ${area ?? ''} ${tag(xml, 'sender') ?? ''}`), link: detailUrl(id),
  }
}

async function text(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/xml, text/html' } })
  if (!r.ok) throw new Error(`SACHET answered ${r.status}`)
  return r.text()
}
export const sachet = (): AlertFeed => ({ list: async () => parseIndex(await text(SACHET_INDEX)), detail: async (id) => parseCap(await text(detailUrl(id)), id) })
