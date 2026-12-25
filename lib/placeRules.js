// Rules for the Add / Edit place form, kept apart from the UI so they can be tested.
import { isMapsLink } from '@/lib/mapsLink'
import { isPhone, PHONE_HINT } from '@/lib/phone'

export const MAPS_HINT = 'That isn’t a Google Maps link. In Google Maps tap Share, then Copy link, and paste it here (or leave it empty).'

// (a name read off a bill or heard by voice can be longer than the box allows to type)
const NAME_HINT = 'Keep the place name under 120 characters.'

export const blankDish = () => ({ name: '', price: '', rating: 0, order_again: '', note: '' })

const isBlank = d => !String(d.name).trim() && d.price === ''

const key = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')

// A long bill can be captured in parts; re-photographing the same part must not add the same
// dishes twice. Returns only the scanned dishes not already in the list (or earlier in the scan).
export function newScannedDishes(dishes, scanned) {
  const seen = new Set(dishes.map(d => key(d.name)).filter(Boolean))
  return (scanned || []).filter(s => {
    const k = key(s.name)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

// Bill scan results -> dish rows. Only name and price come from the bill; you add stars and a
// comment yourself. Untouched empty rows are dropped so the list doesn't start with a blank one.
export function mergeScannedDishes(dishes, scanned) {
  if (!scanned?.length) return dishes
  return [
    ...dishes.filter(d => !isBlank(d)),
    ...scanned.map(s => ({ ...blankDish(), name: s.name, price: String(s.price) })),
  ]
}

// '' when the form can be saved, otherwise the message to show
export function placeFormError({ f, cats, dishes, editingGroup }) {
  if (!f.name.trim() || !f.city.trim() || !f.area.trim()) return 'Please fill in place name, city and area.'
  if (f.name.trim().length > 120) return NAME_HINT
  if (!cats.length) return 'Pick at least one category.'
  if (f.maps_url?.trim() && !isMapsLink(f.maps_url.trim())) return MAPS_HINT
  if (f.phone?.trim() && !isPhone(f.phone.trim())) return PHONE_HINT     // optional; when given, a real number
  if (editingGroup) return ''
  for (const d of dishes) {
    if (!String(d.name).trim() || d.price === '') return 'Every dish needs a name and a price.'
    if (!d.rating) return 'Please give every dish a star rating.'
    if (!String(d.note || '').trim()) return 'Please write a comment for every dish.'
  }
  return ''
}

// Add by voice -> dish rows. Unlike a bill, voice brings stars, comment and order-again too.
// A dish you already have in the list only gets its EMPTY parts filled; what you typed stays.
export function mergeSpokenDishes(dishes, spoken) {
  if (!spoken?.length) return dishes
  const out = dishes.filter(d => !isBlank(d)).map(d => ({ ...d }))
  for (const s of spoken) {
    const same = out.find(d => key(d.name) === key(s.name))
    if (!same) { out.push({ ...blankDish(), ...s }); continue }
    if (same.price === '' && s.price !== '') same.price = s.price
    if (!same.rating && s.rating) same.rating = s.rating
    if (!same.order_again && s.order_again) same.order_again = s.order_again
    if (!String(same.note).trim() && s.note) same.note = s.note
  }
  return out
}

// the first entry with the same name (case and extra spaces ignored), for "already in your journal"
export const sameNamed = (items, name) => (key(name) ? (items || []).find(x => key(x.name) === key(name)) : undefined)

// Want to try uses the same form, but only the name is needed: '' when it can be saved
export function wishFormError({ f, dishes }) {
  if (!f.name.trim()) return 'Enter the place name.'
  if (f.name.trim().length > 120) return NAME_HINT
  if (f.maps_url?.trim() && !isMapsLink(f.maps_url.trim())) return MAPS_HINT
  if (f.phone?.trim() && !isPhone(f.phone.trim())) return PHONE_HINT
  if ((dishes || []).some(d => !String(d.name).trim() && d.price !== '')) return 'Give each dish to try a name, or remove it.'
  return ''
}

// form rows -> wishlist.try_dishes: name and price only (no stars or comment before you've been)
export function tryDishesRow(dishes) {
  const seen = new Set()
  return (dishes || []).filter(d => {
    const k = key(d.name)
    if (!k || seen.has(k)) return false
    seen.add(k)
    return true
  }).map(d => ({ name: String(d.name).trim(), price: d.price === '' || d.price == null ? null : +d.price }))
}

// wishlist.try_dishes -> rows of the place form ("We went": rate what you planned to try)
export const dishesFromWish = list => (Array.isArray(list) ? list : [])
  .filter(d => d && typeof d === 'object' && String(d.name || '').trim())
  .map(d => ({ ...blankDish(), name: String(d.name).trim(), price: d.price == null ? '' : String(d.price) }))

// the Area box suggests the areas you already use in that city (every city when none is typed yet),
// most used first, so the same area is spelled the same way (Near me groups and places by it)
export function areaSuggestions(items, city) {
  const c = key(city)
  const count = new Map()
  for (const x of items || []) {
    const a = String(x.area || '').trim()
    if (!/[\p{L}\p{N}]/u.test(a) || (c && key(x.city) !== c)) continue
    const k = key(a)
    const seen = count.get(k)
    count.set(k, { area: seen?.area || a, n: (seen?.n || 0) + 1 })
  }
  return [...count.values()].sort((x, y) => y.n - x.n).slice(0, 40).map(x => x.area)
}
