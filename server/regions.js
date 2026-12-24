// ── Nigerian states, for adverts aimed at a region ───────────────────
// Members give a city, not a state, so an advert for "Lagos State" needs to
// know which cities are in it. Each state lists its larger towns; a city
// that isn't listed simply doesn't match a region (city, country and
// everywhere still work for it). Other countries have no regions yet.
export const STATES = {
  Abia: ['Umuahia', 'Aba'], Adamawa: ['Yola', 'Mubi', 'Jimeta'], 'Akwa Ibom': ['Uyo', 'Eket', 'Ikot Ekpene'],
  Anambra: ['Awka', 'Onitsha', 'Nnewi'], Bauchi: ['Bauchi', 'Azare'], Bayelsa: ['Yenagoa'], Benue: ['Makurdi', 'Gboko', 'Otukpo'],
  Borno: ['Maiduguri'], 'Cross River': ['Calabar', 'Ikom', 'Ogoja'], Delta: ['Asaba', 'Warri', 'Sapele', 'Ughelli', 'Effurun'],
  Ebonyi: ['Abakaliki'], Edo: ['Benin City', 'Benin', 'Auchi', 'Ekpoma'], Ekiti: ['Ado-Ekiti', 'Ado Ekiti', 'Ikere'], Enugu: ['Enugu', 'Nsukka'],
  FCT: ['Abuja', 'Gwagwalada', 'Kubwa', 'Garki', 'Wuse', 'Lugbe'], Gombe: ['Gombe'], Imo: ['Owerri', 'Orlu', 'Okigwe'], Jigawa: ['Dutse', 'Hadejia'],
  Kaduna: ['Kaduna', 'Zaria', 'Kafanchan'], Kano: ['Kano'], Katsina: ['Katsina', 'Funtua', 'Daura'], Kebbi: ['Birnin Kebbi'],
  Kogi: ['Lokoja', 'Okene', 'Kabba'], Kwara: ['Ilorin', 'Offa'], Lagos: ['Lagos', 'Ikeja', 'Lekki', 'Ikorodu', 'Epe', 'Badagry', 'Yaba', 'Surulere', 'Ajah', 'Victoria Island'],
  Nasarawa: ['Lafia', 'Keffi', 'Karu'], Niger: ['Minna', 'Suleja', 'Bida'], Ogun: ['Abeokuta', 'Ijebu Ode', 'Ijebu-Ode', 'Sagamu', 'Ota', 'Sango Ota'],
  Ondo: ['Akure', 'Ondo', 'Owo'], Osun: ['Osogbo', 'Ile-Ife', 'Ife', 'Ilesa', 'Ede'], Oyo: ['Ibadan', 'Ogbomosho', 'Oyo', 'Iseyin'],
  Plateau: ['Jos', 'Bukuru'], Rivers: ['Port Harcourt', 'Bonny', 'Obio-Akpor'], Sokoto: ['Sokoto'], Taraba: ['Jalingo', 'Wukari'],
  Yobe: ['Damaturu', 'Potiskum'], Zamfara: ['Gusau'],
}
export const STATE_NAMES = Object.keys(STATES)
const byCity = new Map()
for (const [state, cities] of Object.entries(STATES)) {
  for (const c of cities) byCity.set(c.toLowerCase(), state)
}
for (const state of STATE_NAMES) if (!byCity.has(state.toLowerCase())) byCity.set(state.toLowerCase(), state)
export const cleanState = (v) => STATE_NAMES.find((s) => s.toLowerCase() === String(v || '').trim().toLowerCase()) || null
export const stateOf = (city) => byCity.get(String(city || '').trim().replace(/\s+state$/i, '').toLowerCase()) || null
