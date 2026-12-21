import type { Lang } from './index.ts'

/**
 * Safety guidance shown to citizens and appended to every advisory. AI never writes or edits this text.
 * English follows the linked Ready.gov pages, read on 2026-12-21, with India's emergency number.
 * The Hindi and Marathi versions were translated for this project and still need review by a fluent emergency professional.
 */
type Text = Record<Lang, string>
export interface Guide { key: string; title: Text; now: Text[]; prepare: Text[]; source: { name: string; url: string } }

export const GUIDES: Guide[] = [
  {
    key: 'flood', title: { en: 'Flood', hi: 'बाढ़', mr: 'पूर' }, source: { name: 'Ready.gov, Floods', url: 'https://www.ready.gov/floods' },
    now: [
      { en: 'Move to a higher floor or higher ground.', hi: 'ऊँची मंज़िल या ऊँची जगह पर जाएँ।', mr: 'वरच्या मजल्यावर किंवा उंच जागी जा.' },
      { en: 'Do not walk, swim or drive through flood water.', hi: 'बाढ़ के पानी में न चलें, न तैरें और न गाड़ी चलाएँ।', mr: 'पुराच्या पाण्यातून चालू नका, पोहू नका आणि वाहन चालवू नका.' },
      { en: 'Stay off bridges over fast-moving water.', hi: 'तेज़ बहते पानी के ऊपर बने पुलों पर न जाएँ।', mr: 'वेगाने वाहणाऱ्या पाण्यावरील पुलांवर जाऊ नका.' },
      { en: 'If you are trapped, go to the highest level. Do not climb into a closed attic.', hi: 'फँस जाएँ तो सबसे ऊँची जगह पर जाएँ। बंद अटारी में न चढ़ें।', mr: 'अडकल्यास सर्वात उंच मजल्यावर जा. बंद पोटमाळ्यात चढू नका.' },
    ],
    prepare: [
      { en: 'Keep documents in a waterproof bag.', hi: 'ज़रूरी कागज़ वॉटरप्रूफ़ बैग में रखें।', mr: 'महत्त्वाची कागदपत्रे जलरोधक पिशवीत ठेवा.' },
      { en: 'Store food and water for several days.', hi: 'कई दिनों का खाना और पानी रखें।', mr: 'अनेक दिवस पुरेल इतके अन्न आणि पाणी ठेवा.' },
    ],
  },
  {
    key: 'fire', title: { en: 'Fire', hi: 'आग', mr: 'आग' }, source: { name: 'Ready.gov, Home fires', url: 'https://www.ready.gov/home-fires' },
    now: [
      { en: 'Get low and crawl under the smoke to your exit.', hi: 'झुककर धुएँ के नीचे से रेंगते हुए बाहर निकलें।', mr: 'खाली वाकून धुराखालून सरपटत बाहेर पडा.' },
      { en: 'Feel the door first. If it is hot, use another way out.', hi: 'पहले दरवाज़ा छूकर देखें। गरम हो तो दूसरे रास्ते से निकलें।', mr: 'आधी दाराला स्पर्श करून पाहा. गरम असल्यास दुसऱ्या मार्गाने बाहेर पडा.' },
      { en: 'If you cannot get out, close the door, seal the gaps with cloth and signal from a window.', hi: 'बाहर न निकल सकें तो दरवाज़ा बंद करें, दरारें कपड़े से बंद करें और खिड़की से इशारा करें।', mr: 'बाहेर पडता येत नसल्यास दार बंद करा, फटी कापडाने बंद करा आणि खिडकीतून इशारा करा.' },
      { en: 'Once you are out, call 112 and say if anyone is still inside.', hi: 'बाहर निकलकर 112 पर कॉल करें और बताएँ कि कोई अंदर तो नहीं है।', mr: 'बाहेर आल्यावर 112 वर कॉल करा आणि आत कोणी आहे का ते सांगा.' },
    ],
    prepare: [
      { en: 'Know two ways out of every room.', hi: 'हर कमरे से निकलने के दो रास्ते जानें।', mr: 'प्रत्येक खोलीतून बाहेर पडण्याचे दोन मार्ग माहीत ठेवा.' },
      { en: 'Keep a fire extinguisher in the kitchen.', hi: 'रसोई में अग्निशामक रखें।', mr: 'स्वयंपाकघरात अग्निशामक ठेवा.' },
    ],
  },
  {
    key: 'earthquake', title: { en: 'Earthquake', hi: 'भूकंप', mr: 'भूकंप' }, source: { name: 'Ready.gov, Earthquakes', url: 'https://www.ready.gov/earthquakes' },
    now: [
      { en: 'Drop, cover your head and neck, and hold on until the shaking stops.', hi: 'झुकें, सिर और गर्दन ढकें और झटके रुकने तक पकड़े रहें।', mr: 'खाली वाका, डोके व मान झाका आणि हादरे थांबेपर्यंत धरून राहा.' },
      { en: 'If you are inside, stay inside. Do not run out.', hi: 'अंदर हों तो अंदर ही रहें। बाहर न भागें।', mr: 'आत असाल तर आतच राहा. बाहेर पळू नका.' },
      { en: 'If you are outside, move to open ground away from buildings and power lines.', hi: 'बाहर हों तो इमारतों और बिजली के तारों से दूर खुली जगह में जाएँ।', mr: 'बाहेर असाल तर इमारती व विजेच्या तारांपासून दूर मोकळ्या जागी जा.' },
      { en: 'If you are trapped, cover your mouth and bang on a pipe or wall.', hi: 'फँस जाएँ तो मुँह ढकें और पाइप या दीवार पर ठोकें।', mr: 'अडकल्यास तोंड झाका आणि पाईप किंवा भिंतीवर ठोका.' },
    ],
    prepare: [
      { en: 'Practise drop, cover and hold on with your family.', hi: 'परिवार के साथ झुकने, ढकने और पकड़ने का अभ्यास करें।', mr: 'कुटुंबासोबत वाकणे, झाकणे आणि धरून राहण्याचा सराव करा.' },
      { en: 'Expect aftershocks. Leave damaged buildings and do not go back in.', hi: 'बाद के झटकों के लिए तैयार रहें। क्षतिग्रस्त इमारत से निकलें और वापस न जाएँ।', mr: 'नंतरच्या धक्क्यांसाठी तयार राहा. खराब झालेल्या इमारतीतून बाहेर पडा आणि परत जाऊ नका.' },
    ],
  },
  {
    key: 'landslide', title: { en: 'Landslide', hi: 'भूस्खलन', mr: 'भूस्खलन' }, source: { name: 'Ready.gov, Landslides and debris flow', url: 'https://www.ready.gov/landslides-debris-flow' },
    now: [
      { en: 'Move away from the path of the slide, uphill, as quickly as you can.', hi: 'भूस्खलन के रास्ते से हटकर जल्दी से ऊपर की ओर जाएँ।', mr: 'भूस्खलनाच्या मार्गातून दूर, शक्य तितक्या लवकर चढाच्या दिशेने जा.' },
      { en: 'Avoid river valleys and low-lying ground.', hi: 'नदी घाटियों और निचले इलाकों से दूर रहें।', mr: 'नदीच्या खोऱ्या आणि सखल भाग टाळा.' },
      { en: 'Stay away from the slide area. More slides can follow.', hi: 'भूस्खलन वाली जगह से दूर रहें। और भूस्खलन हो सकता है।', mr: 'भूस्खलन झालेल्या भागापासून दूर राहा. आणखी भूस्खलन होऊ शकते.' },
    ],
    prepare: [
      { en: 'Watch for new cracks, leaning trees and doors that suddenly stick.', hi: 'नई दरारें, झुकते पेड़ और अचानक अटकते दरवाज़ों पर ध्यान दें।', mr: 'नवीन भेगा, झुकलेली झाडे आणि अचानक अडकणारी दारे यांकडे लक्ष द्या.' },
      { en: 'Stay awake during a storm if you live near a slope.', hi: 'ढलान के पास रहते हों तो तूफ़ान के दौरान जागते रहें।', mr: 'उताराजवळ राहत असाल तर वादळात जागे राहा.' },
    ],
  },
  {
    key: 'prepare', title: { en: 'Be prepared', hi: 'तैयारी', mr: 'पूर्वतयारी' }, source: { name: 'Ready.gov, Build a kit', url: 'https://www.ready.gov/kit' },
    now: [
      { en: 'Save 112 in your phone. It reaches police, fire and medical help.', hi: 'फ़ोन में 112 सेव करें। इससे पुलिस, दमकल और चिकित्सा मदद मिलती है।', mr: 'फोनमध्ये 112 जतन करा. यावर पोलीस, अग्निशमन आणि वैद्यकीय मदत मिळते.' },
      { en: 'Agree on a meeting place with your household.', hi: 'परिवार के साथ मिलने की एक जगह तय करें।', mr: 'कुटुंबासोबत भेटण्याचे एक ठिकाण ठरवा.' },
      { en: 'Add emergency contacts in your SafeSOS profile.', hi: 'SafeSOS प्रोफ़ाइल में आपातकालीन संपर्क जोड़ें।', mr: 'SafeSOS प्रोफाइलमध्ये आपत्कालीन संपर्क जोडा.' },
    ],
    prepare: [
      { en: 'Pack water, food, medicines, a torch, a power bank and copies of documents.', hi: 'पानी, खाना, दवाइयाँ, टॉर्च, पावर बैंक और कागज़ों की प्रतियाँ रखें।', mr: 'पाणी, अन्न, औषधे, टॉर्च, पॉवर बँक आणि कागदपत्रांच्या प्रती ठेवा.' },
      { en: 'Keep your phone charged when heavy rain is expected.', hi: 'भारी बारिश की संभावना हो तो फ़ोन चार्ज रखें।', mr: 'मुसळधार पावसाची शक्यता असल्यास फोन चार्ज ठेवा.' },
    ],
  },
]
export const guide = (key: string) => GUIDES.find((g) => g.key === key)
