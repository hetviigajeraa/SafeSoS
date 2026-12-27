/** Cities in every state and union territory. Used to name places, to pick a city, and to tell which official warnings are local. */
export const INDIA_CENTER: [number, number] = [22.8, 80.5]
export const INDIA_ZOOM = 5

/** State name, then other spellings that official alerts use. Alerts often arrive in the state's own language. */
const STATES: Record<string, string[]> = {
  'Andaman and Nicobar Islands': ['Andaman', 'Nicobar'], 'Andhra Pradesh': ['ఆంధ్రప్రదేశ్', 'ఆంధ్ర ప్రదేశ్'], 'Arunachal Pradesh': [], Assam: ['অসম'], Bihar: ['बिहार'], Chandigarh: ['चंडीगढ़'], Chhattisgarh: ['छत्तीसगढ़'],
  'Dadra and Nagar Haveli and Daman and Diu': ['Daman', 'Dadra'], Delhi: ['दिल्ली'], Goa: ['गोवा'], Gujarat: ['ગુજરાત'], Haryana: ['हरियाणा'], 'Himachal Pradesh': ['हिमाचल'], 'Jammu and Kashmir': ['Jammu', 'Kashmir', 'J&K'],
  Jharkhand: ['झारखंड'], Karnataka: ['ಕರ್ನಾಟಕ'], Kerala: ['കേരള'], Ladakh: ['लद्दाख'], Lakshadweep: ['ലക്ഷദ്വീപ'], 'Madhya Pradesh': ['मध्य प्रदेश'], Maharashtra: ['महाराष्ट्र', 'Konkan', 'कोकण'], Manipur: [], Meghalaya: [], Mizoram: [], Nagaland: [],
  Odisha: ['Orissa', 'ଓଡ଼ିଶା'], Puducherry: ['Pondicherry'], Punjab: ['ਪੰਜਾਬ'], Rajasthan: ['राजस्थान'], Sikkim: [], 'Tamil Nadu': ['Tamilnadu', 'தமிழ்நாடு'], Telangana: ['తెలంగాణ'], Tripura: ['ত্রিপুরা'], 'Uttar Pradesh': ['उत्तर प्रदेश'], Uttarakhand: ['उत्तराखंड', 'उत्तराखण्ड'], 'West Bengal': ['পশ্চিমবঙ্গ'],
}
export interface City { name: string; state: string; lat: number; lng: number }
const C = (state: string, ...list: [string, number, number][]): City[] => list.map(([name, lat, lng]) => ({ name, state, lat, lng }))
export const CITIES: City[] = [
  ...C('Andaman and Nicobar Islands', ['Port Blair', 11.67, 92.74]), ...C('Andhra Pradesh', ['Tirupati', 13.63, 79.42], ['Vijayawada', 16.51, 80.65], ['Visakhapatnam', 17.70, 83.25]), ...C('Arunachal Pradesh', ['Itanagar', 27.09, 93.62]),
  ...C('Assam', ['Guwahati', 26.15, 91.75], ['Silchar', 24.82, 92.80]), ...C('Bihar', ['Gaya', 24.79, 85.00], ['Patna', 25.60, 85.13]), ...C('Chandigarh', ['Chandigarh', 30.73, 76.78]), ...C('Chhattisgarh', ['Raipur', 21.25, 81.63]),
  ...C('Dadra and Nagar Haveli and Daman and Diu', ['Daman', 20.41, 72.85]), ...C('Delhi', ['Delhi', 28.63, 77.21]), ...C('Goa', ['Panaji', 15.49, 73.83]), ...C('Gujarat', ['Ahmedabad', 23.03, 72.58], ['Bhuj', 23.25, 69.67], ['Rajkot', 22.30, 70.80], ['Surat', 21.18, 72.83], ['Vadodara', 22.31, 73.18]),
  ...C('Haryana', ['Faridabad', 28.41, 77.31], ['Gurugram', 28.46, 77.03]), ...C('Himachal Pradesh', ['Mandi', 31.71, 76.93], ['Shimla', 31.10, 77.17]), ...C('Jammu and Kashmir', ['Jammu', 32.73, 74.86], ['Srinagar', 34.08, 74.80]), ...C('Jharkhand', ['Jamshedpur', 22.80, 86.20], ['Ranchi', 23.35, 85.32]),
  ...C('Karnataka', ['Bengaluru', 12.97, 77.59], ['Hubballi', 15.36, 75.12], ['Mangaluru', 12.88, 74.85], ['Mysuru', 12.31, 76.65]), ...C('Kerala', ['Kochi', 9.98, 76.28], ['Kozhikode', 11.26, 75.78], ['Thiruvananthapuram', 8.51, 76.95], ['Wayanad', 11.61, 76.08]),
  ...C('Ladakh', ['Leh', 34.16, 77.58]), ...C('Lakshadweep', ['Kavaratti', 10.57, 72.64]), ...C('Madhya Pradesh', ['Bhopal', 23.25, 77.41], ['Gwalior', 26.21, 78.18], ['Indore', 22.72, 75.86], ['Jabalpur', 23.17, 79.94]),
  ...C('Maharashtra', ['Chhatrapati Sambhajinagar', 19.88, 75.33], ['Kolhapur', 16.70, 74.24], ['Mumbai', 19.07, 72.87], ['Nagpur', 21.15, 79.09], ['Nashik', 20.00, 73.78], ['Pune', 18.52, 73.86]), ...C('Manipur', ['Imphal', 24.81, 93.94]), ...C('Meghalaya', ['Shillong', 25.57, 91.89]),
  ...C('Mizoram', ['Aizawl', 23.73, 92.72]), ...C('Nagaland', ['Dimapur', 25.91, 93.73], ['Kohima', 25.67, 94.11]), ...C('Odisha', ['Bhubaneswar', 20.29, 85.83], ['Cuttack', 20.46, 85.88], ['Puri', 19.81, 85.83]), ...C('Puducherry', ['Puducherry', 11.93, 79.82]), ...C('Punjab', ['Amritsar', 31.63, 74.87], ['Ludhiana', 30.90, 75.85]),
  ...C('Rajasthan', ['Jaipur', 26.91, 75.79], ['Jodhpur', 26.27, 73.02], ['Udaipur', 24.58, 73.71]), ...C('Sikkim', ['Gangtok', 27.33, 88.61]), ...C('Tamil Nadu', ['Chennai', 13.06, 80.24], ['Coimbatore', 11.01, 76.96], ['Madurai', 9.92, 78.12], ['Tiruchirappalli', 10.80, 78.69]), ...C('Telangana', ['Hyderabad', 17.40, 78.47], ['Warangal', 17.98, 79.59]),
  ...C('Tripura', ['Agartala', 23.83, 91.28]), ...C('Uttar Pradesh', ['Agra', 27.18, 78.01], ['Kanpur', 26.45, 80.33], ['Lucknow', 26.85, 80.95], ['Prayagraj', 25.44, 81.84], ['Varanasi', 25.32, 82.99]), ...C('Uttarakhand', ['Dehradun', 30.32, 78.03], ['Haridwar', 29.95, 78.16]), ...C('West Bengal', ['Darjeeling', 27.04, 88.26], ['Kolkata', 22.56, 88.36], ['Siliguri', 26.71, 88.43]),
]

interface Point { lat: number; lng: number }
export function metresBetween(a: Point, b: Point) {
  const r = Math.PI / 180, h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2
  return 12_742_000 * Math.asin(Math.sqrt(h))
}
/** The nearest listed city, or null when the point is more than 200 km from all of them. */
export function nearestCity(p: Point): { city: City; metres: number } | null {
  let best: { city: City; metres: number } | null = null
  for (const city of CITIES) { const metres = metresBetween(p, city); if (!best || metres < best.metres) best = { city, metres } }
  return best && best.metres <= 200_000 ? best : null
}
/** "Pune" inside a city, "Near Pune" further out. A rough name for a report, never an address. */
export function areaName(p: Point) {
  const n = nearestCity(p)
  return !n ? 'Unmapped area' : n.metres <= 25_000 ? n.city.name : `Near ${n.city.name}`
}
/** Which officers a report or alert belongs to. Mumbai keeps its own box; elsewhere it is the city, up to 25 km out. */
export function jurisdictionAt(p: Point) {
  if (p.lat >= 18.85 && p.lat <= 19.35 && p.lng >= 72.75 && p.lng <= 73.05) return 'Mumbai'
  const n = nearestCity(p)
  return n && n.metres <= 25_000 && n.city.name !== 'Mumbai' ? n.city.name : 'Unassigned'
}
const has = (text: string, word: string) => (/^[\x20-\x7e]+$/.test(word) ? new RegExp(`(^|[^a-z])${word.replace(/[^a-z ]/gi, '\\$&')}($|[^a-z])`, 'i').test(text) : text.includes(word))
/** Whether an official alert's own text names the person's city or state. Alerts rarely carry a map outline, so this is a text match. */
export function alertCovers(text: string, p: Point) {
  const n = nearestCity(p)
  return !!n && [n.city.state, ...(STATES[n.city.state] ?? []), ...(n.metres <= 60_000 ? [n.city.name] : [])].some((w) => has(text, w))
}
