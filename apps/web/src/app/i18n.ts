import type { Category, IncidentStatus, Lang } from '@safesos/shared'
import { CATEGORY_LABEL, STATUS_LABEL } from '@safesos/shared'
import { useUi } from './ui.ts'

/** The strings someone needs in an emergency. Hindi and Marathi still need review by a fluent emergency professional. */
const S = {
  vision: ['Vision copilot', 'विज़न सहायक', 'व्हिजन सहाय्यक'], home: ['Home', 'होम', 'मुख्यपृष्ठ'], escapePlan: ['Escape plan', 'बचाव मार्ग', 'सुटकेचा मार्ग'], myArea: ['My area', 'मेरा क्षेत्र', 'माझा परिसर'], sos: ['SOS', 'SOS', 'SOS'], shelters: ['Shelters', 'आश्रय', 'निवारा'], evacuate: ['Evacuate', 'निकासी', 'स्थलांतर'], safety: ['Safety', 'सुरक्षा', 'सुरक्षा'], alerts: ['Alerts', 'चेतावनियाँ', 'इशारे'], reports: ['My reports', 'मेरी रिपोर्ट', 'माझे अहवाल'], profile: ['Profile', 'प्रोफ़ाइल', 'प्रोफाइल'],
  needHelp: ['Need help now?', 'अभी मदद चाहिए?', 'आत्ता मदत हवी आहे?'], sendSos: ['Send an SOS', 'SOS भेजें', 'SOS पाठवा'], sosHint: ['Works without a connection. Your phone sends it as soon as it can.', 'बिना नेटवर्क के भी काम करता है। नेटवर्क मिलते ही फ़ोन इसे भेज देगा।', 'नेटवर्क नसतानाही चालते. नेटवर्क मिळताच फोन ते पाठवेल.'],
  call112: ['Call 112', '112 पर कॉल करें', '112 वर कॉल करा'], whatHappened: ['What is happening?', 'क्या हो रहा है?', 'काय घडत आहे?'], whereAreYou: ['Where are you?', 'आप कहाँ हैं?', 'तुम्ही कुठे आहात?'], howMany: ['People who need help', 'कितने लोगों को मदद चाहिए', 'किती लोकांना मदत हवी'], medical: ['Someone needs medical care', 'किसी को इलाज चाहिए', 'कोणाला तरी वैद्यकीय मदत हवी'],
  describe: ['Tell responders more', 'बचाव दल को और बताएँ', 'बचाव पथकाला अधिक सांगा'], describeHint: ['Floor, landmark, injuries, water level. Optional.', 'मंज़िल, पहचान, चोट, पानी का स्तर। ज़रूरी नहीं।', 'मजला, खूण, दुखापत, पाण्याची पातळी. ऐच्छिक.'], photo: ['Add a photo', 'फ़ोटो जोड़ें', 'फोटो जोडा'], useLocation: ['Use my location', 'मेरा स्थान लें', 'माझे स्थान वापरा'],
  saved: ['Saved on this phone', 'इस फ़ोन पर सहेजा गया', 'या फोनवर जतन केले'], queued: ['Waiting for a connection', 'नेटवर्क का इंतज़ार', 'नेटवर्कची प्रतीक्षा'], sending: ['Sending', 'भेजा जा रहा है', 'पाठवत आहे'], submitted: ['Received by SafeSOS', 'SafeSOS को मिल गया', 'SafeSOS ला मिळाले'], failed: ['Not sent', 'नहीं भेजा गया', 'पाठवले नाही'],
  notSentYet: ['Authorities have not received this yet.', 'यह अभी अधिकारियों तक नहीं पहुँचा है।', 'हे अद्याप अधिकाऱ्यांपर्यंत पोहोचलेले नाही.'], online: ['Online', 'ऑनलाइन', 'ऑनलाइन'], offline: ['Offline', 'ऑफ़लाइन', 'ऑफलाइन'], doNow: ['Do this now', 'अभी यह करें', 'आत्ता हे करा'], beReady: ['Be ready', 'तैयार रहें', 'तयार राहा'],
  findWay: ['Find a way out', 'बाहर निकलने का रास्ता खोजें', 'बाहेर पडण्याचा मार्ग शोधा'], nearShelters: ['Shelters near you', 'आपके पास के आश्रय', 'तुमच्या जवळचे निवारे'], localRisk: ['Risk where you are', 'आपके स्थान पर ख़तरा', 'तुमच्या ठिकाणचा धोका'], contacts: ['Emergency contacts', 'आपातकालीन संपर्क', 'आपत्कालीन संपर्क'],
} satisfies Record<string, [string, string, string]>
export type Key = keyof typeof S
const at = (l: Lang) => (l === 'hi' ? 1 : l === 'mr' ? 2 : 0)

const CAT: Record<Category, [string, string]> = { flood: ['बाढ़', 'पूर'], trapped: ['फँसा हुआ व्यक्ति', 'अडकलेली व्यक्ती'], medical: ['मेडिकल इमरजेंसी', 'वैद्यकीय आणीबाणी'], fire: ['आग', 'आग'], collapse: ['इमारत गिरना', 'इमारत कोसळणे'], landslide: ['भूस्खलन', 'दरड कोसळणे'], electrical: ['बिजली का ख़तरा', 'विजेचा धोका'], road_blocked: ['सड़क बंद', 'रस्ता बंद'], other: ['अन्य', 'इतर'] }
const STAT: Record<IncidentStatus, [string, string]> = { submitted: ['सर्वर को मिला', 'सर्व्हरला मिळाले'], triaged: ['जाँच हुई', 'तपासले'], acknowledged: ['अधिकारियों ने देखा', 'अधिकाऱ्यांनी पाहिले'], assigned: ['बचाव दल तय हुआ', 'बचाव पथक नेमले'], en_route: ['बचाव दल रास्ते में', 'बचाव पथक वाटेत'], on_site: ['बचाव दल पहुँच गया', 'बचाव पथक पोहोचले'], resolved: ['पूरा हुआ', 'पूर्ण झाले'], rejected: ['बिना कार्रवाई बंद', 'कार्यवाहीशिवाय बंद'] }

export function useT() {
  const lang = useUi((s) => s.lang), i = at(lang)
  return { lang, t: (k: Key) => S[k][i], cat: (c: Category) => (i ? CAT[c][i - 1] : CATEGORY_LABEL[c]), status: (s: IncidentStatus) => (i ? STAT[s][i - 1] : STATUS_LABEL[s]) }
}
