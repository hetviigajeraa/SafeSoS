import { CATEGORY_LABEL, type Category, type Priority } from '@safesos/shared'

const RANK: Record<Priority, number> = { P1: 1, P2: 2, P3: 3, P4: 4 }
export const moreUrgent = (a: Priority, b: Priority): Priority => (RANK[a] <= RANK[b] ? a : b)

const SIGNALS: { label: string; priority: Priority; test: RegExp }[] = [
  { label: 'Not breathing or unconscious', priority: 'P1', test: /not breathing|unconscious|unresponsive|no pulse|collapsed? and|(does not|doesn'?t|is not|isn'?t|not|won'?t) (answer(ing)?\b(?! (the|my|his|her|their) (phone|call))|respond|responding|wak(e|ing) up)|होश नहीं|जवाब नहीं दे|शुद्धीत नाही|प्रतिसाद देत नाही|बेहोश|सांस नहीं|बेशुद्ध|श्वास नाही/i },
  { label: 'Drowning or being swept away', priority: 'P1', test: /drown|swept away|डूब|बुड/i },
  { label: 'Severe bleeding', priority: 'P1', test: /(heavy|severe|lot of|won'?t stop) ?bleed|bleeding (heavily|badly|from (the|his|her|my|their) head)|खून बह|रक्तस्त्राव/i },
  { label: 'Water still rising around people', priority: 'P1', test: /water (is )?(still )?(rising|chest|neck|waist)|(chest|neck|waist)[- ](deep|high)|पानी बढ़|पाणी वाढ/i },
  { label: 'People under debris', priority: 'P1', test: /under (the )?(debris|rubble)|buried|मलबे|ढिगार/i },
  { label: 'Trapped or stranded', priority: 'P2', test: /trapped|stranded|stuck|can'?t get out|cannot leave|on (the|a|our|my) roof|फ[ंँ]स|छत पर|अडक|छतावर/i },
  { label: 'Child, older adult, pregnant or disabled person', priority: 'P2', test: /\b(child|children|baby|infant|elderly|old (man|woman|lady)|grand(mother|father)|pregnant|wheelchair|disabled)\b|बच्च|बुज़ुर्ग|गर्भवती|मूल|वृद्ध/i },
  { label: 'Live wire or electric shock', priority: 'P2', test: /live wire|(power|electric(al)?) (line|wire|cable)s? (is |are |has |have )?(down|fell|fallen|broken|snapped|hanging)|fallen (power|electric)|electric(al)? shock|electrocut|करंट|बिजली का तार|विजेचा|विजेची तार/i },
]
const BASE: Record<Category, Priority> = { trapped: 'P2', medical: 'P2', fire: 'P2', collapse: 'P1', landslide: 'P2', electrical: 'P3', flood: 'P3', road_blocked: 'P4', other: 'P4' }
// "no one is trapped", "not drowning" must not trigger the signal
const NEGATED = /\b(no ?one|nobody|not|isn'?t|aren'?t|none)\b[^.,;!?]{0,16}$/i

/** Deterministic safety floor. AI may raise this priority but can never lower it. */
export function ruleTriage(i: { category: Category; description: string; peopleCount: number; medicalNeed: boolean }) {
  const hits = SIGNALS.filter((s) => {
    const m = s.test.exec(i.description)
    return m && (/^(not |is not |isn|does|won)/i.test(m[0]) || !NEGATED.test(i.description.slice(0, m.index)))
  })
  let priority = hits.reduce((p, h) => moreUrgent(p, h.priority), BASE[i.category])
  const signals = hits.map((h) => h.label)
  if (i.medicalNeed) { priority = moreUrgent(priority, 'P2'); signals.push('Medical help requested') }
  if (i.peopleCount >= 5) { priority = moreUrgent(priority, 'P2'); signals.push(`${i.peopleCount} people affected`) }
  const reason = signals.length ? `${signals.join('; ')}.` : `No urgent signals in the report. Default level for this type of incident.`
  return { priority, signals, reason, confidence: signals.length ? 0.8 : i.description.length > 15 ? 0.6 : 0.4 }
}

/** One line for the control room when no AI provider is available. Uses only what the reporter wrote. */
export function ruleSummary(i: { category: Category; area: string; peopleCount: number; description: string }) {
  const first = i.description.split(/[.!?\n।]/)[0].trim().slice(0, 140)
  return `${CATEGORY_LABEL[i.category]} in ${i.area}, ${i.peopleCount} ${i.peopleCount === 1 ? 'person' : 'people'} affected.${first ? ` "${first}"` : ''}`
}
