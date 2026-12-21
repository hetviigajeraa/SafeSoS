import type { Lang } from '@safesos/shared'
import { GUIDES, guide } from '@safesos/shared/safety'

/** Reviewed instructions take priority over AI text: the AI may only describe the situation. */
const CALL: Record<Lang, string> = { en: 'If you are in danger, call 112.', hi: 'खतरा हो तो 112 पर कॉल करें।', mr: 'धोका असल्यास 112 वर कॉल करा.' }
const LANG_KEYS: Lang[] = ['en', 'hi', 'mr']
const other: Record<Lang, string> = {
  en: 'Keep away from the affected area and follow instructions from local officials.',
  hi: 'प्रभावित जगह से दूर रहें और स्थानीय अधिकारियों के निर्देश मानें।',
  mr: 'बाधित भागापासून दूर राहा आणि स्थानिक अधिकाऱ्यांच्या सूचना पाळा.',
}
const withCall = (t: Record<Lang, string>) => Object.fromEntries(LANG_KEYS.map((l) => [l, `${t[l]} ${CALL[l]}`])) as Record<Lang, string>

export const INSTRUCTIONS: Record<string, Record<Lang, string>> = { other: withCall(other) }
export const SOURCES: Record<string, { name: string; url: string }[]> = { other: [{ name: 'NDMA India', url: 'https://ndma.gov.in' }] }
for (const g of GUIDES) if (g.key !== 'prepare') {
  INSTRUCTIONS[g.key] = withCall(Object.fromEntries(LANG_KEYS.map((l) => [l, guide(g.key)!.now.slice(0, 3).map((x) => x[l]).join(' ')])) as Record<Lang, string>)
  SOURCES[g.key] = [g.source]
}

/** Who the message speaks to. Chosen by the authority, never by the AI. */
export const AUDIENCE_LINE: Record<'residents' | 'travellers' | 'vulnerable', Record<Lang, string>> = {
  residents: { en: 'For people living in this area:', hi: 'इस क्षेत्र में रहने वालों के लिए:', mr: 'या भागात राहणाऱ्यांसाठी:' },
  travellers: { en: 'For people travelling through this area:', hi: 'इस क्षेत्र से गुज़रने वालों के लिए:', mr: 'या भागातून प्रवास करणाऱ्यांसाठी:' },
  vulnerable: { en: 'For older people, people with disabilities and families with small children, and those who care for them:', hi: 'बुज़ुर्गों, दिव्यांग लोगों, छोटे बच्चों वाले परिवारों और उनकी देखभाल करने वालों के लिए:', mr: 'ज्येष्ठ नागरिक, दिव्यांग व्यक्ती, लहान मुले असलेली कुटुंबे आणि त्यांची काळजी घेणाऱ्यांसाठी:' },
}

const KIND: Record<string, Record<Lang, string>> = {
  flood: { en: 'Flooding', hi: 'बाढ़', mr: 'पूर' }, fire: { en: 'A fire', hi: 'आग', mr: 'आग' }, landslide: { en: 'A landslide', hi: 'भूस्खलन', mr: 'भूस्खलन' },
  cyclone: { en: 'A cyclone', hi: 'चक्रवात', mr: 'चक्रीवादळ' }, collapse: { en: 'A building collapse', hi: 'इमारत गिरने', mr: 'इमारत कोसळल्या' }, other: { en: 'A hazard', hi: 'खतरे', mr: 'धोका' },
}
export const SITUATION = (kind: string, area: string, level: number): Record<Lang, string> => {
  const n = Math.max(1, Math.min(4, level)) - 1, k = KIND[kind] ?? KIND.other
  return {
    en: `${k.en} has been reported near ${area}. Risk level: ${['low', 'moderate', 'high', 'severe'][n]}.`,
    hi: `${area} के पास ${k.hi} की सूचना है। जोखिम स्तर: ${['कम', 'मध्यम', 'अधिक', 'गंभीर'][n]}।`,
    mr: `${area} जवळ ${k.mr} असल्याची माहिती आहे. धोक्याची पातळी: ${['कमी', 'मध्यम', 'जास्त', 'गंभीर'][n]}.`,
  }
}
