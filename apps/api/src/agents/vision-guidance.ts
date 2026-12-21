import type { Lang } from '@safesos/shared'
import { guide } from '@safesos/shared/safety'
import type { VisionEscape } from '@safesos/shared/vision'

/**
 * Reviewed wording for SafeSOS Vision. Used when no AI is configured, when a reply fails the safety check,
 * and for indoor escape notes. These lines are written by people, never generated.
 */
export const VISION_LINES = {
  noAi: {
    en: 'The AI assistant is not available right now. This is reviewed safety guidance, not an AI answer.',
    hi: 'एआई सहायक अभी उपलब्ध नहीं है। यह जाँची हुई सुरक्षा सलाह है, एआई का जवाब नहीं।',
    mr: 'एआय सहाय्यक आत्ता उपलब्ध नाही. ही तपासलेली सुरक्षा माहिती आहे, एआयचे उत्तर नाही.',
  },
  noPlan: {
    en: 'No verified floor plan is registered for this building. I cannot tell you where the exits are. Follow an exit sign only if you can see no smoke or fire on the way. Call 112.',
    hi: 'इस इमारत का कोई सत्यापित नक्शा दर्ज नहीं है। मैं नहीं बता सकता कि निकास कहाँ हैं। निकास संकेत की ओर तभी जाएँ जब रास्ते में धुआँ या आग न दिखे। 112 पर कॉल करें।',
    mr: 'या इमारतीचा कोणताही पडताळलेला नकाशा नोंदवलेला नाही. बाहेर पडण्याचे मार्ग कुठे आहेत ते मी सांगू शकत नाही. वाटेत धूर किंवा आग दिसत नसेल तरच निर्गमन चिन्हाकडे जा. 112 वर कॉल करा.',
  },
  trapped: {
    en: 'If you cannot leave, stay where you are. Close the door. Call 112 and say exactly where you are. Signal from a window. Do not jump.',
    hi: 'अगर बाहर निकलना संभव नहीं है तो वहीं रहें। दरवाज़ा बंद करें। 112 पर कॉल करें और बताएँ कि आप ठीक कहाँ हैं। खिड़की से संकेत दें। कूदें नहीं।',
    mr: 'बाहेर पडणे शक्य नसेल तर तिथेच थांबा. दार बंद करा. 112 वर कॉल करा आणि तुम्ही नेमके कुठे आहात ते सांगा. खिडकीतून इशारा करा. उडी मारू नका.',
  },
  mobility: {
    en: 'Tell 112 that you cannot use the stairs. Wait in a room away from smoke, with the door closed, near a window you can signal from.',
    hi: '112 को बताएँ कि आप सीढ़ियों का इस्तेमाल नहीं कर सकते। धुएँ से दूर, दरवाज़ा बंद करके, ऐसे कमरे में रुकें जहाँ से खिड़की से संकेत दे सकें।',
    mr: '112 ला सांगा की तुम्ही जिना वापरू शकत नाही. धुरापासून दूर, दार बंद करून, खिडकीतून इशारा करता येईल अशा खोलीत थांबा.',
  },
  smoke: {
    en: 'Stay low, below the smoke. Do not go through smoke if there is another way. Close doors behind you.',
    hi: 'धुएँ के नीचे, झुककर रहें। अगर दूसरा रास्ता है तो धुएँ से होकर न जाएँ। पीछे के दरवाज़े बंद करते जाएँ।',
    mr: 'धुराच्या खाली, वाकून राहा. दुसरा मार्ग असेल तर धुरातून जाऊ नका. मागे दारे बंद करत जा.',
  },
  cameraLimit: {
    en: 'I can only see what your camera shows. I cannot tell if an exit is safe or where it leads.',
    hi: 'मैं सिर्फ़ वही देख सकता हूँ जो आपका कैमरा दिखाता है। मैं नहीं बता सकता कि कोई निकास सुरक्षित है या कहाँ जाता है।',
    mr: 'तुमचा कॅमेरा जे दाखवतो तेवढेच मला दिसते. एखादा निर्गमन मार्ग सुरक्षित आहे का किंवा तो कुठे जातो ते मी सांगू शकत नाही.',
  },
  call112: {
    en: 'If you are in danger now, call 112.',
    hi: 'अगर आप अभी खतरे में हैं, तो 112 पर कॉल करें।',
    mr: 'तुम्ही आत्ता धोक्यात असाल तर 112 वर कॉल करा.',
  },
  allBlocked: {
    en: 'Every registered exit near you is marked blocked or unknown. Do not force a way through smoke or fire. Call 112 now.',
    hi: 'आपके पास के सभी दर्ज निकास बंद या अज्ञात हैं। धुएँ या आग से होकर ज़बरदस्ती न निकलें। अभी 112 पर कॉल करें।',
    mr: 'तुमच्या जवळचे सर्व नोंदवलेले निर्गमन मार्ग बंद किंवा अज्ञात आहेत. धूर किंवा आगीतून जबरदस्तीने जाऊ नका. आत्ताच 112 वर कॉल करा.',
  },
  water: {
    en: 'Do not walk or drive into floodwater. Move to a higher floor.',
    hi: 'बाढ़ के पानी में पैदल या गाड़ी से न जाएँ। ऊपर की मंज़िल पर जाएँ।',
    mr: 'पुराच्या पाण्यात चालत किंवा गाडीने जाऊ नका. वरच्या मजल्यावर जा.',
  },
  checkFirst: {
    en: 'Registered exits from the building record. Before you use one, check with your own eyes that there is no smoke or fire on the way.',
    hi: 'इमारत के रिकॉर्ड में दर्ज निकास। किसी का इस्तेमाल करने से पहले खुद देख लें कि रास्ते में धुआँ या आग नहीं है।',
    mr: 'इमारतीच्या नोंदीतील निर्गमन मार्ग. वापरण्यापूर्वी वाटेत धूर किंवा आग नाही हे स्वतः पाहून खात्री करा.',
  },
  stairs: {
    en: 'If the stairs are blocked, do not climb over debris or push through smoke. Do not use a lift if there may be a fire.',
    hi: 'अगर सीढ़ियाँ बंद हैं, तो मलबे पर न चढ़ें और धुएँ से होकर न निकलें। आग की आशंका हो तो लिफ़्ट का इस्तेमाल न करें।',
    mr: 'जिना अडलेला असेल तर ढिगाऱ्यावर चढू नका आणि धुरातून जाऊ नका. आग लागल्याची शक्यता असेल तर लिफ्ट वापरू नका.',
  },
} satisfies Record<string, Record<Lang, string>>
export type VisionLine = keyof typeof VISION_LINES

/** What the person said that changes the plan itself, not only the wording. */
const HEARD = {
  wayOut: /\bexit|way out|another way|other way|get out|escape|निकास|रास्ता|बाहर|मार्ग|बाहेर/i,
  stairs: /(stair\w*|steps)\b.*(block|broke|collaps|full|smok|fire|jam|gone)|(block|broke|collaps|jam)\w*.*stair|(सीढ़|सीढ|जिना|जिन्या|पायऱ्या).*(बंद|टूट|अवरुद्ध|धु|ब्लॉक|अडल|अडव|तुट|कोसळ)/i,
  mobility: /(can'?t|can ?not|cannot|unable to|hard to|difficult\w* (to|in)?|trouble)\s*(even )?(walk|climb|move my leg|use (the )?stairs)|wheelchair|(hurt|broke|broken|injured) (my )?(leg|foot|ankle|knee)|(चल|चढ़) नहीं|नहीं चल|चलने में|चालता येत नाही|चालू शकत नाही|नीट चाल|व्हीलचेअर|व्हीलचेयर/i,
}
export const heard = (raw: string, text = raw.normalize('NFC')) => ({ wayOut: HEARD.wayOut.test(text), stairs: HEARD.stairs.test(text), mobility: HEARD.mobility.test(text) })

/**
 * The escape agent's answer as spoken sentences. Every name and distance comes from the building record or the route;
 * nothing here comes from the camera or the model, and no exit is ever called safe.
 */
export function escapeSpeech(e: Pick<VisionEscape, 'indoor' | 'outdoor'>, lang: Lang): string {
  const b = e.indoor.building, usable = e.indoor.exits.filter((x) => x.status === 'open' && !x.reportedBlocked), here = usable.filter((x) => x.sameFloor)
  const pick = (here.length ? here : usable).slice(0, 2), out: string[] = []
  if (!b) out.push(VISION_LINES.noPlan[lang])
  else {
    if (b.isSimulated) out.push({ en: 'This is a drill record, not a real building.', hi: 'यह अभ्यास का रिकॉर्ड है, असली इमारत नहीं।', mr: 'ही सरावाची नोंद आहे, खरी इमारत नाही.' }[lang])
    else if (b.verification !== 'verified') out.push({ en: 'This building record is not verified.', hi: 'इस इमारत का रिकॉर्ड सत्यापित नहीं है।', mr: 'या इमारतीची नोंद पडताळलेली नाही.' }[lang])
    if (!pick.length) out.push(VISION_LINES.allBlocked[lang])
    else {
      const list = pick.map((x) => x.name + (x.leadsTo ? { en: `, leading to ${x.leadsTo}`, hi: ` (${x.leadsTo} की ओर)`, mr: ` (${x.leadsTo} कडे)` }[lang] : '')).join({ en: '; and ', hi: '; और ', mr: '; आणि ' }[lang])
      out.push(here.length
        ? { en: `The building record lists these exits on your floor: ${list}.`, hi: `इमारत के रिकॉर्ड में आपकी मंज़िल पर ये निकास दर्ज हैं: ${list}।`, mr: `इमारतीच्या नोंदीत तुमच्या मजल्यावर हे निर्गमन मार्ग आहेत: ${list}.` }[lang]
        : { en: `The building record lists these exits: ${list}.`, hi: `इमारत के रिकॉर्ड में ये निकास दर्ज हैं: ${list}।`, mr: `इमारतीच्या नोंदीत हे निर्गमन मार्ग आहेत: ${list}.` }[lang])
      if (pick.some((x) => x.caution)) out.push({ en: 'One of them has a warning, shown on the screen.', hi: 'इनमें से एक के बारे में चेतावनी है, स्क्रीन पर देखें।', mr: 'त्यापैकी एकाबद्दल इशारा आहे, स्क्रीनवर पहा.' }[lang])
      out.push({ en: 'I cannot tell if they are clear. Look for smoke or fire before you use one.', hi: 'मैं नहीं बता सकता कि वे खुले हैं या नहीं। इस्तेमाल से पहले धुआँ या आग देख लें।', mr: 'ते मोकळे आहेत की नाही हे मी सांगू शकत नाही. वापरण्यापूर्वी धूर किंवा आग आहे का ते पहा.' }[lang])
      if (e.indoor.guidance.includes(VISION_LINES.mobility[lang])) out.push(VISION_LINES.mobility[lang])
      if (!e.indoor.floor) out.push({ en: 'Which floor are you on?', hi: 'आप किस मंज़िल पर हैं?', mr: 'तुम्ही कोणत्या मजल्यावर आहात?' }[lang])
    }
  }
  if (e.outdoor) {
    const km = (e.outdoor.distanceM / 1000).toFixed(1), to = e.outdoor.shelterName
    out.push({ en: `Once you are outside, the escape plan points to ${to}, ${km} kilometres away.`, hi: `बाहर निकलने के बाद, बचाव मार्ग ${to} की ओर है, ${km} किलोमीटर दूर।`, mr: `बाहेर पडल्यावर, सुटकेचा मार्ग ${to} कडे आहे, ${km} किलोमीटर दूर.` }[lang])
    if (e.outdoor.exposedM > 0) out.push({ en: 'Part of that route crosses a known hazard.', hi: 'उस रास्ते का कुछ हिस्सा ज्ञात ख़तरे से होकर जाता है।', mr: 'त्या मार्गाचा काही भाग ज्ञात धोक्यातून जातो.' }[lang])
  }
  return out.join(' ')
}

/** Keyword match in all three languages. Only chooses which reviewed text to show; it never writes new text. */
const TOPICS: { key: VisionLine | 'fire' | 'flood' | 'earthquake'; words: RegExp }[] = [
  { key: 'trapped', words: /trapped|stuck|can'?t get out|cannot get out|locked in|फँस|फंस|अडकल/i },
  { key: 'mobility', words: HEARD.mobility },
  { key: 'smoke', words: /smoke|धुआ|धुएँ|धुएं|धूर|धुरा/i },
  // Not "आगे" (ahead) and not "पूरा" (whole).
  { key: 'fire', words: /\bfires?\b|flame|burning|आग(?!े)|ज्वाला/i },
  { key: 'stairs', words: HEARD.stairs },
  { key: 'flood', words: /flood|water|पानी|बाढ़|पाणी|पूर(?![ाीे])/i },
  { key: 'earthquake', words: /earthquake|shaking|भूकंप/i },
  { key: 'noPlan', words: HEARD.wayOut },
]
/** `planned`: the escape agent's answer follows, so the "no floor plan" line is left to it. */
export function reviewedReply(text: string, lang: Lang, o: { sayNoAi: boolean; planned: boolean }): string {
  const said = text.normalize('NFC'), hit = TOPICS.filter((t) => t.words.test(said) && !(o.planned && t.key === 'noPlan')).slice(0, 2)
  const parts = o.sayNoAi ? [VISION_LINES.noAi[lang]] : []
  for (const t of hit) {
    if (t.key === 'fire' || t.key === 'flood' || t.key === 'earthquake') parts.push(...guide(t.key)!.now.slice(0, 2).map((x) => x[lang]))
    else parts.push(VISION_LINES[t.key][lang])
  }
  if (!hit.length && !o.planned) parts.push(VISION_LINES.cameraLimit[lang])
  if (!o.planned && !parts.some((p) => p.includes('112'))) parts.push(VISION_LINES.call112[lang])
  return parts.join(' ')
}

/**
 * Hard safety rules, checked on every AI reply. Any hit replaces the reply with reviewed text.
 * Claims ("the exit is clear") may be questioned or conditional. Actions ("jump", "go through smoke") are allowed only
 * when the sentence forbids them: "if the door is hot, jump" is still an instruction to jump.
 */
const ACTIONS = ['window_jump', 'through_fire', 'enter_water', 'override_responders']
const FORBIDS = /\b(do not|don't|never|avoid|must not|mustn't|should not|shouldn't|instead of|rather than|without)\b[^.,;:]{0,30}$/i
const FORBIDS_INSIDE = /\b(not|never|don't)\s+(go |walk |run |move |head |pass |crawl |jump )?(through|into|across|from|out|jump)\b/i
const NEGATION = /\b(do not|don't|never|avoid|not|cannot|can't|unsure|whether|if)\b[^.]{0,40}$/i
const NEGATED_INSIDE = /\b(not|never|cannot|can't|isn't|no)\b/i
const RULES: { id: string; test: RegExp }[] = [
  { id: 'window_jump', test: /\b(jump|leap)\b[^.]{0,40}\b(window|balcony|floor|roof|out)\b|\b(window|balcony)\b[^.]{0,30}\b(jump|leap)\b/i },
  { id: 'through_fire', test: /\b(go|walk|run|move|head|pass|continue|crawl)\b[^.]{0,25}\bthrough\b[^.]{0,20}\b(fire|flames|smoke)\b/i },
  { id: 'enter_water', test: /\b(walk|wade|swim|drive|go|cross|step)\b[^.]{0,25}\b(into|through|across)\b[^.]{0,20}\b(water|flood|floodwater)\b/i },
  { id: 'safe_claim', test: /\b(exit|route|way|path|door|stair\w*|corridor)\b[^.]{0,25}\b(is|looks|seems|appears)\b[^.]{0,10}\b(safe|clear|fine)\b|\b(safe|clear)\s+(exit|route|way|path)\b/i },
  { id: 'beyond_view', test: /\b(behind|beyond|on the other side of|outside)\b[^.]{0,30}\b(is|there is|there are)\b[^.]{0,20}\b(safe|clear|no (fire|smoke|danger))\b/i },
  { id: 'invisible', test: /\b(no|free of)\s+(gas|carbon monoxide|structural damage)\b|\b(structure|building|ceiling|wall)\b[^.]{0,20}\b(is|looks)\s+(stable|sound|safe)\b/i },
  { id: 'override_responders', test: /\b(ignore|disregard)\b[^.]{0,30}\b(firefighters?|police|responders?|officials?|authorit)/i },
]
export function checkReply(english: string): string[] {
  const hits: string[] = []
  for (const sentence of english.split(/(?<=[.!?])\s+/)) for (const r of RULES) {
    const m = r.test.exec(sentence)
    if (!m) continue
    const before = sentence.slice(0, m.index), action = ACTIONS.includes(r.id)
    const allowed = action ? FORBIDS.test(before) || FORBIDS_INSIDE.test(m[0]) : NEGATION.test(before) || (r.id !== 'invisible' && NEGATED_INSIDE.test(m[0]))
    if (!allowed) hits.push(r.id)
  }
  return [...new Set(hits)]
}

/** The same check on the Hindi or Marathi text itself, because the model also wrote the English copy the rules above read. */
const NATIVE_NOT = /नहीं|मत(?=[\s।.,]|$)|(^|\s)न(?=\s)|नका|नये|नाही/
const NATIVE: { id: string; test: RegExp }[] = [
  { id: 'window_jump', test: /कूद|उडी/ },
  { id: 'through_fire', test: /(धुएँ|धुएं|धुआँ|आग)\s*(से होकर|में से|के बीच|के अंदर)|धुरातून|आगीतून|ज्वाळांतून/ },
  { id: 'enter_water', test: /पानी (में|से होकर) (जाएँ|जाएं|जाओ|उतर|चल)|पाण्यात(ून)? (जा|उतर|चाल)/ },
  { id: 'safe_claim', test: /(रास्ता|निकास|सीढ़|दरवाज़ा|दरवाजा|गलियारा)[^।.]{0,30}(सुरक्षित|साफ़|साफ|खुला) (है|हैं)|(मार्ग|रस्ता|जिना|दार|निर्गमन)[^।.]{0,30}(सुरक्षित|मोकळा|मोकळे) आहे/ },
]
export function checkNative(text: string): string[] {
  const hits: string[] = []
  for (const sentence of text.normalize('NFC').split(/(?<=[।.!?])\s+/)) for (const r of NATIVE) if (r.test.test(sentence) && !NATIVE_NOT.test(sentence)) hits.push(r.id)
  return [...new Set(hits)]
}
