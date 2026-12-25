import { describe, expect, test, vi } from 'vitest'
import { skipUnknownMaps } from '@/lib/mapsSave'

const missing = { message: "Could not find the 'maps_url' column of 'places' in the schema cache" }

describe('skipUnknownMaps (before the maps_url migration has run)', () => {
  test('a normal save goes through once', async () => {
    const run = vi.fn(async () => ({ data: { id: 1 }, error: null }))
    expect(await skipUnknownMaps(run, { name: 'X', maps_url: 'https://maps.app.goo.gl/a' })).toEqual({ data: { id: 1 }, error: null })
    expect(run).toHaveBeenCalledTimes(1)
  })

  test('unknown column: saves again without the link, and says so', async () => {
    const run = vi.fn(async row => ('maps_url' in row ? { error: missing } : { data: { id: 2 }, error: null }))
    const warn = vi.fn()
    const r = await skipUnknownMaps(run, { name: 'X', maps_url: 'https://maps.app.goo.gl/a' }, warn)
    expect(r.data).toEqual({ id: 2 })
    expect(run.mock.calls[1][0]).toEqual({ name: 'X' })
    expect(warn).toHaveBeenCalledTimes(1)
  })

  test('clearing a link (null) on an old database is silent', async () => {
    const run = vi.fn(async row => ('maps_url' in row ? { error: missing } : { error: null }))
    const warn = vi.fn()
    await skipUnknownMaps(run, { name: 'X', maps_url: null }, warn)
    expect(warn).not.toHaveBeenCalled()
  })

  test('other errors are returned as they are, without retrying', async () => {
    const run = vi.fn(async () => ({ error: { message: 'permission denied' } }))
    expect((await skipUnknownMaps(run, { name: 'X', maps_url: null })).error.message).toBe('permission denied')
    expect(run).toHaveBeenCalledTimes(1)
  })
})

describe('skipUnknownMaps (before the place-location migration has run)', () => {
  const noLat = { message: 'column "lat" of relation "places" does not exist' }
  test('unknown lat: saves again without lat, lng and loc_source, and says so once', async () => {
    const run = vi.fn(async row => ('lat' in row ? { error: noLat } : { data: { id: 3 }, error: null }))
    const warn = vi.fn()
    const r = await skipUnknownMaps(run, { name: 'X', lat: 22.3, lng: 73.1, loc_source: 'gps' }, warn)
    expect(r.data).toEqual({ id: 3 })
    expect(run.mock.calls[1][0]).toEqual({ name: 'X' })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toMatch(/location/i)
  })

  test('clearing a location on an old database is silent', async () => {
    const run = vi.fn(async row => ('lat' in row ? { error: noLat } : { error: null }))
    const warn = vi.fn()
    await skipUnknownMaps(run, { name: 'X', lat: null, lng: null, loc_source: null }, warn)
    expect(warn).not.toHaveBeenCalled()
  })

  test('neither new column known: both are dropped, the rest is saved', async () => {
    const run = vi.fn(async row => ('maps_url' in row ? { error: missing } : 'lat' in row ? { error: noLat } : { data: { id: 4 }, error: null }))
    const r = await skipUnknownMaps(run, { name: 'X', maps_url: 'https://maps.app.goo.gl/a', lat: 1, lng: 2, loc_source: 'pin' }, () => {})
    expect(r.data).toEqual({ id: 4 })
    expect(run.mock.calls.at(-1)[0]).toEqual({ name: 'X' })
  })
})

describe('skipUnknownMaps: the contact number before its migration (2026-11-01-place-phone.sql)', () => {
  const noPhone = { message: "Could not find the 'phone' column of 'places' in the schema cache" }
  test('saves everything else and says the number needs the server update', async () => {
    const run = vi.fn(async row => ('phone' in row ? { error: noPhone } : { data: { id: 3 }, error: null }))
    const warn = vi.fn()
    const r = await skipUnknownMaps(run, { name: 'X', phone: '079 2640 5900' }, warn)
    expect(r.data).toEqual({ id: 3 })
    expect(run.mock.calls[1][0]).toEqual({ name: 'X' })
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/contact number/))
  })
  test('both newer columns missing: both are left out', async () => {
    const run = vi.fn(async row => ('phone' in row ? { error: noPhone } : 'maps_url' in row ? { error: missing } : { data: { id: 4 }, error: null }))
    const r = await skipUnknownMaps(run, { name: 'X', phone: '079 2640 5900', maps_url: 'https://maps.app.goo.gl/a' }, () => {})
    expect(r.data).toEqual({ id: 4 })
  })
})

describe('skipUnknownMaps: dishes to try before their migration (2026-12-25-wishlist-try-dishes.sql)', () => {
  const noDishes = { message: "Could not find the 'try_dishes' column of 'wishlist' in the schema cache" }
  test('saves the place to try and says the dishes need the server update', async () => {
    const run = vi.fn(async row => ('try_dishes' in row ? { error: noDishes } : { data: { id: 5 }, error: null }))
    const warn = vi.fn()
    const r = await skipUnknownMaps(run, { name: 'X', try_dishes: [{ name: 'Dosa', price: 180 }] }, warn)
    expect(r.data).toEqual({ id: 5 })
    expect(run.mock.calls[1][0]).toEqual({ name: 'X' })
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/dishes to try/))
  })
  test('an empty list loses nothing, so nothing is said', async () => {
    const run = vi.fn(async row => ('try_dishes' in row ? { error: noDishes } : { error: null }))
    const warn = vi.fn()
    await skipUnknownMaps(run, { name: 'X', try_dishes: [] }, warn)
    expect(warn).not.toHaveBeenCalled()
  })
})

describe('skipUnknownMaps: only a missing column is skipped', () => {
  test('a value the database refuses (a check rule) is returned as an error, never silently dropped', async () => {
    const refused = { message: 'new row for relation "wishlist" violates check constraint "wishlist_try_dishes_check"' }
    const run = vi.fn(async () => ({ error: refused }))
    const warn = vi.fn()
    const r = await skipUnknownMaps(run, { name: 'X', try_dishes: [{ name: 'Dosa', price: 180 }] }, warn)
    expect(r.error).toBe(refused)
    expect(run).toHaveBeenCalledTimes(1)
    expect(warn).not.toHaveBeenCalled()
  })
})
