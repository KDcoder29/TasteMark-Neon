import { showAlert } from '@/lib/dialogs'
// maps_url, lat / lng / loc_source, phone and try_dishes are newer columns. Until their migrations have run
// (db/migrations/2026-10-28-maps-url.sql, 2026-10-30-place-location.sql, 2026-11-01-place-phone.sql,
// 2026-12-25-wishlist-try-dishes.sql) and the Data API schema
// cache is refreshed, the API rejects them: then save everything else instead of failing, and say
// so. run(row) is the insert / update; returns its { data, error }.
const OPTIONAL = [
  { cols: ['maps_url'], test: /maps_url/, title: 'Saved without the map link',
    msg: 'Everything else was saved. The Google Maps link needs a small one-time update on the server first; Maps will search the name and area until then.' },
  { cols: ['lat', 'lng', 'loc_source'], test: /\b(lat|lng|loc_source)\b/, title: 'Saved without the exact location',
    msg: 'Everything else was saved. The exact location needs a small one-time update on the server first.' },
  { cols: ['phone'], test: /\bphone\b/, title: 'Saved without the contact number',
    msg: 'Everything else was saved. The contact number needs a small one-time update on the server first.' },
  { cols: ['try_dishes'], test: /\btry_dishes\b/, title: 'Saved without the dishes to try',
    msg: 'Everything else was saved. The dishes to try need a small one-time update on the server first.' },
]
const MISSING = /could not find .* column|column .* does not exist/i
// an empty list or a cleared value loses nothing, so it needs no message
const lost = v => v != null && !(Array.isArray(v) && !v.length)

export async function skipUnknownMaps(run, row, warn) {
  let r = await run(row)
  for (let tries = 0; r.error && tries < OPTIONAL.length; tries++) {
    const msg = r.error.message || ''
    // only "no such column" (the API's schema cache, or Postgres): a check rule refusing a value also
    // names the column, and must come back as the error it is, not a silent "saved without"
    if (!MISSING.test(msg)) break
    const opt = OPTIONAL.find(o => o.cols.some(c => c in row) && o.test.test(msg))
    if (!opt) break
    const had = opt.cols.some(c => lost(row[c]))
    row = Object.fromEntries(Object.entries(row).filter(([k]) => !opt.cols.includes(k)))
    // (for the developer: run the migration above in Neon)
    if (had) (warn || (msg => showAlert({ title: opt.title, message: msg, tone: 'info' })))(opt.msg)
    r = await run(row)
  }
  return r
}
