import { describe, expect, test } from 'vitest'
import { blankDish, mergeScannedDishes, mergeSpokenDishes, newScannedDishes, placeFormError, wishFormError, tryDishesRow, dishesFromWish, sameNamed, areaSuggestions } from '@/lib/placeRules'

const dish = over => ({ ...blankDish(), ...over })
const goodPlace = { f: { name: 'Coffea', city: 'Vadodara', area: 'Canal Rd' }, cats: ['Cafe'], editingGroup: false }
const rated = dish({ name: 'Cold Coffee', price: 200, rating: 4, note: 'Less sweet' })

describe('mergeScannedDishes', () => {
  test('replaces the single empty starter row with the scanned dishes', () => {
    const out = mergeScannedDishes([blankDish()], [{ name: 'Masala Dosa', price: 120 }, { name: 'Filter Coffee', price: 40 }])
    expect(out).toEqual([dish({ name: 'Masala Dosa', price: '120' }), dish({ name: 'Filter Coffee', price: '40' })])
  })

  test('keeps dishes you already typed and adds the scanned ones after them', () => {
    const typed = dish({ name: 'Vada Pav', price: '30', rating: 5 })
    const out = mergeScannedDishes([typed, blankDish()], [{ name: 'Masala Dosa', price: 120 }])
    expect(out).toEqual([typed, dish({ name: 'Masala Dosa', price: '120' })])
  })

  test('fills only name and price, leaving stars, order-again and comment blank', () => {
    const [d] = mergeScannedDishes([blankDish()], [{ name: 'Masala Dosa', price: 120 }])
    expect(d.rating).toBe(0)
    expect(d.order_again).toBe('')
    expect(d.note).toBe('')
  })

  test('leaves the rows untouched when nothing was scanned', () => {
    const rows = [blankDish()]
    expect(mergeScannedDishes(rows, [])).toBe(rows)
  })
})

describe('newScannedDishes', () => {
  test('drops scanned dishes whose name is already in the list, ignoring case and spaces', () => {
    const rows = [dish({ name: 'Masala Dosa', price: '120' })]
    const scanned = [{ name: 'masala  dosa ', price: 120 }, { name: 'Filter Coffee', price: 40 }]
    expect(newScannedDishes(rows, scanned)).toEqual([{ name: 'Filter Coffee', price: 40 }])
  })

  test('drops repeats within the same scan', () => {
    const scanned = [{ name: 'Vada Pav', price: 30 }, { name: 'VADA PAV', price: 30 }]
    expect(newScannedDishes([blankDish()], scanned)).toEqual([{ name: 'Vada Pav', price: 30 }])
  })

  test('keeps everything when nothing overlaps', () => {
    const scanned = [{ name: 'Vada Pav', price: 30 }]
    expect(newScannedDishes([blankDish()], scanned)).toEqual(scanned)
  })
})

describe('placeFormError', () => {
  test('accepts a place whose dishes all have name, price, stars and comment', () => {
    expect(placeFormError({ ...goodPlace, dishes: [rated] })).toBe('')
  })

  test('requires a star rating on every dish', () => {
    expect(placeFormError({ ...goodPlace, dishes: [{ ...rated, rating: 0 }] })).toBe('Please give every dish a star rating.')
  })

  test('requires a comment on every dish', () => {
    expect(placeFormError({ ...goodPlace, dishes: [{ ...rated, note: '' }] })).toBe('Please write a comment for every dish.')
  })

  test('treats a whitespace-only comment as missing', () => {
    expect(placeFormError({ ...goodPlace, dishes: [{ ...rated, note: '   ' }] })).toBe('Please write a comment for every dish.')
  })

  test('requires name and price on every dish', () => {
    expect(placeFormError({ ...goodPlace, dishes: [{ ...rated, price: '' }] })).toBe('Every dish needs a name and a price.')
    expect(placeFormError({ ...goodPlace, dishes: [{ ...rated, name: ' ' }] })).toBe('Every dish needs a name and a price.')
  })

  test('still checks the place fields first', () => {
    expect(placeFormError({ ...goodPlace, f: { ...goodPlace.f, area: '' }, dishes: [rated] })).toBe('Please fill in place name, city and area.')
    expect(placeFormError({ ...goodPlace, cats: [], dishes: [rated] })).toBe('Pick at least one category.')
  })

  test('skips dish checks when editing a group place (dishes are edited on the card)', () => {
    expect(placeFormError({ ...goodPlace, editingGroup: true, dishes: [blankDish()] })).toBe('')
  })
})

describe('mergeSpokenDishes (voice -> dish rows)', () => {
  test('replaces the empty starter row and keeps stars, comment and order-again', () => {
    const spoken = [dish({ name: 'Masala Dosa', price: '180', rating: 5, note: 'Crispy', order_again: 'yes' })]
    expect(mergeSpokenDishes([blankDish()], spoken)).toEqual(spoken)
  })

  test('saying a dish already in the list fills its empty parts, never overwrites typed ones', () => {
    const typed = dish({ name: 'Masala dosa', price: '170', rating: 0, note: '' })
    const out = mergeSpokenDishes([typed], [dish({ name: 'Masala Dosa', price: '180', rating: 4, note: 'Crispy' })])
    expect(out).toEqual([dish({ name: 'Masala dosa', price: '170', rating: 4, note: 'Crispy' })])
  })

  test('new dishes go after the ones you typed', () => {
    const typed = dish({ name: 'Vada Pav', price: '30', rating: 5, note: 'Spicy' })
    expect(mergeSpokenDishes([typed], [dish({ name: 'Chai', price: '20' })]).map(d => d.name)).toEqual(['Vada Pav', 'Chai'])
  })

  test('nothing said, nothing changes', () => {
    const list = [blankDish()]
    expect(mergeSpokenDishes(list, [])).toBe(list)
  })
})

describe('placeFormError: the optional Google Maps link', () => {
  const base = { f: { name: 'Coffea', city: 'Vadodara', area: 'Canal Rd' }, cats: ['Cafe'], editingGroup: false,
    dishes: [{ ...blankDish(), name: 'Cold Coffee', price: '200', rating: 4, note: 'Nice' }] }

  test('empty is fine (Maps searches the name and area instead)', () => {
    expect(placeFormError({ ...base, f: { ...base.f, maps_url: '' } })).toBe('')
  })

  test('a real Google Maps link is fine', () => {
    expect(placeFormError({ ...base, f: { ...base.f, maps_url: 'https://maps.app.goo.gl/AbC123' } })).toBe('')
  })

  test('any other link is refused with a hint', () => {
    expect(placeFormError({ ...base, f: { ...base.f, maps_url: 'https://zomato.com/x' } })).toMatch(/Google Maps link/)
  })
})

describe('wishFormError: Want to try asks only for the name', () => {
  const f = over => ({ name: 'Karma Cafe', city: '', area: '', maps_url: '', phone: '', note: '', ...over })

  test('a name alone is enough (city, area, category and dishes are optional)', () => {
    expect(wishFormError({ f: f(), dishes: [] })).toBe('')
  })

  test('no name, no save', () => {
    expect(wishFormError({ f: f({ name: '  ' }), dishes: [] })).toMatch(/place name/)
  })

  test('a link or number, when given, must be a real one', () => {
    expect(wishFormError({ f: f({ maps_url: 'https://zomato.com/x' }), dishes: [] })).toMatch(/Google Maps link/)
    expect(wishFormError({ f: f({ phone: 'call me' }), dishes: [] })).not.toBe('')
  })

  test('an empty dish row is ignored, a price without a dish name is not', () => {
    expect(wishFormError({ f: f(), dishes: [blankDish()] })).toBe('')
    expect(wishFormError({ f: f(), dishes: [dish({ price: '180' })] })).toMatch(/name/)
  })
})

describe('tryDishesRow: the dishes to try as saved', () => {
  test('keeps name and price only, trimmed; a missing price is null', () => {
    expect(tryDishesRow([dish({ name: ' Masala Dosa ', price: '180', rating: 5, note: 'x' }), dish({ name: 'Filter coffee' })]))
      .toEqual([{ name: 'Masala Dosa', price: 180 }, { name: 'Filter coffee', price: null }])
  })

  test('drops nameless rows and the same dish twice', () => {
    expect(tryDishesRow([blankDish(), dish({ name: 'Chai' }), dish({ name: ' chai ', price: '20' })])).toEqual([{ name: 'Chai', price: null }])
  })
})

describe('dishesFromWish: "We went" starts the visit with the dishes you planned', () => {
  test('each dish to try becomes a row to rate, with its price', () => {
    expect(dishesFromWish([{ name: 'Masala Dosa', price: 180 }, { name: 'Chai', price: null }]))
      .toEqual([dish({ name: 'Masala Dosa', price: '180' }), dish({ name: 'Chai', price: '' })])
  })

  test('nothing planned (or old rows without the column) gives no rows', () => {
    expect(dishesFromWish(undefined)).toEqual([])
    expect(dishesFromWish([{ price: 20 }, null, 'x'])).toEqual([])
  })
})

describe('sameNamed', () => {
  test('finds an entry with the same name, ignoring case and extra spaces', () => {
    const list = [{ id: 1, name: 'Sankalp' }, { id: 2, name: 'Karma  Cafe' }]
    expect(sameNamed(list, ' karma cafe')?.id).toBe(2)
    expect(sameNamed(list, 'Sankalp Grand')).toBeUndefined()
    expect(sameNamed(list, '  ')).toBeUndefined()
  })
})

describe('areaSuggestions: the areas you already use, for the form’s Area box', () => {
  const items = [
    { city: 'Vadodara', area: 'Alkapuri' }, { city: 'vadodara ', area: 'alkapuri' }, { city: 'Vadodara', area: 'Akota' },
    { city: 'Ahmedabad', area: 'Navrangpura' }, { city: 'Vadodara', area: '-' }, { city: 'Vadodara', area: '' }, { city: 'Vadodara' },
  ]
  test('the city’s areas, most used first, one spelling each, no placeholders', () => {
    expect(areaSuggestions(items, 'VADODARA')).toEqual(['Alkapuri', 'Akota'])
  })
  test('no city typed yet: every area', () => {
    expect(areaSuggestions(items, '')).toEqual(['Alkapuri', 'Akota', 'Navrangpura'])
  })
})

describe('long names get a plain message (the database caps a place name at 120 characters)', () => {
  test('place form and Want to try both say so', () => {
    const name = 'x'.repeat(121)
    expect(placeFormError({ ...goodPlace, f: { ...goodPlace.f, name }, dishes: [rated] })).toMatch(/120/)
    expect(wishFormError({ f: { name, maps_url: '', phone: '' }, dishes: [] })).toMatch(/120/)
  })
})
