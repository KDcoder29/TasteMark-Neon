import { useState } from 'react'
import Icon from '@/components/ui/Icons'
import { useEscape, useScrollLock } from '@/hooks/layers'
import { supabase } from '@/lib/supabase'
import { CATEGORIES, priceInput, priceProps, StarPicker, OrderAgain, GroupBadge } from '@/components/ui/shared'
import { findGroupPlace, addDishWithRating } from '@/lib/groupApi'
import { blankDish, mergeScannedDishes, mergeSpokenDishes, newScannedDishes, placeFormError, wishFormError, tryDishesRow, dishesFromWish, sameNamed, areaSuggestions } from '@/lib/placeRules'
import VoiceAdd from '@/components/add/VoiceAdd'
import LocationField from '@/components/add/LocationField'
import PhoneField from '@/components/add/PhoneField'
import { locationRow, locationOf, saveLocation } from '@/lib/locationValue'
import { autoLocate } from '@/lib/autoLocate'
import { useLocationReady } from '@/hooks/locationReady'
import { skipUnknownMaps } from '@/lib/mapsSave'
import BillScan from '@/components/add/BillScan'
import { saveBills } from '@/lib/billApi'
import { askConfirm, showAlert } from '@/lib/dialogs'
import { isChanged } from '@/lib/unsaved'
import { useUnsaved, guardClose } from '@/hooks/unsaved'

const dishRow = d => ({ name: d.name, price: d.price ?? '', rating: d.rating || 0, order_again: d.order_again || '', note: d.note || '' })

// place      = existing place being edited (null when adding); with wish, the Want to try entry being edited
// wish       = a Want to try entry (table wishlist): the same form, but only the name is needed, and the
//              dishes are "dishes to try" (name and price: stars and comments come after you've been)
// prefill    = starting values when adding from the wishlist; wishId = that wishlist item
// groups     = my groups; defaultGroupId = the open space ('' = Personal)
// initialBill = a bill photo picked from the + menu; it is scanned as soon as the form opens
// initialVoice = opened with "Say it" from the + menu: start listening at once
// knownPlaces = the space's places (voice: "Sankalp" -> offer to add to that card, no duplicate);
// knownWishes = its Want to try list (wish: "already on your list"); areas = places and wishes whose areas the Area box suggests
export default function PlaceForm({ me, place, cities, groups = [], defaultGroupId = '', prefill, wishId, wish = false, initialBill, initialVoice,
  knownPlaces = [], knownWishes = [], areas = [], onUseExisting, onClose, onSaved, onDelete }) {
  const scope = wish ? 'wishForm' : 'placeForm'
  const close = guardClose(scope, onClose)   // asks first when something was changed
  useEscape(close)
  useScrollLock()
  const editing = !!place
  const editingGroup = !wish && editing && !!place.group_id
  const start = place || prefill || {}
  const extra = wish ? 'note' : 'directions'      // the free-text line under the location

  const [f, setF] = useState({
    name: start.name || '', city: start.city || '', area: start.area || '', [extra]: start[extra] || '', maps_url: start.maps_url || '', phone: start.phone || '',
  })
  const [dishes, setDishes] = useState(() =>
    wish ? dishesFromWish(start.try_dishes)
      : editing && place.dishes?.length ? place.dishes.map(dishRow)
        : prefill?.dishes?.length ? prefill.dishes.map(dishRow)      // "We went": the dishes you planned to try
          : [blankDish()])
  const [cats, setCats] = useState(start.categories || [])
  const [loc, setLoc] = useState(() => locationOf(start))   // position { lat, lng, loc_source } or null
  const locReady = useLocationReady({ strict: true })
  const [target, setTarget] = useState(defaultGroupId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [billFiles, setBillFiles] = useState([])   // bill photos scanned here, saved with the place
  const toggleCat = c => setCats(cats.includes(c) ? cats.filter(x => x !== c) : [...cats, c])

  // unsaved changes: anything different from how the form opened (a scanned bill or spoken dishes count)
  const now = { f, dishes, cats, loc, target }
  const [opened] = useState(now)
  useUnsaved({ scope, changed: isChanged(opened, now) || billFiles.length > 0,
    what: editing ? `“${place.name}”` : wish ? 'this place to try' : 'this new place', save: () => save(), close: onClose })

  const setField = k => e => setF({ ...f, [k]: e.target.value })
  const setDish = (i, k, v) => setDishes(dishes.map((d, j) => (j === i ? { ...d, [k]: v } : d)))

  // a name you already have in this space (typed, spoken or read off a bill): a place in the journal
  // is offered as "add these dishes there instead"; a wish says it is on the list already
  const here = !editing && !wishId && target === defaultGroupId
  const existing = here && !wish && !target ? sameNamed(knownPlaces, f.name) : null
  const listed = here && wish ? sameNamed(knownWishes, f.name) : null
  const been = here && wish && !listed ? sameNamed(knownPlaces, f.name) : null

  // what was said -> the form. The place name is only filled when empty; a place you already have
  // also brings its city, area and categories.
  function spoken({ place: said, dishes: heard }) {
    const match = sameNamed(knownPlaces, said)
    if (said && !f.name.trim()) {
      setF(v => ({ ...v, name: match?.name || said, city: v.city || match?.city || '', area: v.area || match?.area || '' }))
      if (match && !cats.length) setCats(match.categories || [])
    }
    setDishes(ds => mergeSpokenDishes(ds, heard))
  }

  // true when saved (the form then closes), nothing when it stays open with an error
  async function save(e) {
    e?.preventDefault()
    const bad = wish ? wishFormError({ f, dishes }) : placeFormError({ f, cats, dishes, editingGroup })
    setError(bad)
    if (bad) return
    setBusy(true)
    let savedId = editing ? place.id : null
    try {
      const clean = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null]))
      if (!clean.maps_url && !place?.maps_url) delete clean.maps_url    // nothing to save or clear
      if (!clean.phone && !place?.phone) delete clean.phone             // (so saves work before its migration too)
      clean.categories = cats
      const where = saveLocation(loc, place, f)        // a changed landmark drops the old area-level spot
      Object.assign(clean, where.row)

      if (wish) {
        const tried = tryDishesRow(dishes)
        if (tried.length || place?.try_dishes?.length) clean.try_dishes = tried   // (same: works before its migration)
        if (editing) {
          // .select: an update RLS refuses changes no row and isn't an error, so check one came back
          const { data, error: e1 } = await skipUnknownMaps(row => supabase.from('wishlist').update(row).eq('id', place.id).select('id'), clean)
          if (e1) throw e1
          if (!data?.length) throw new Error('Only the person who added it, or the group owner, can change it.')
        } else {
          const { data, error: e1 } = await skipUnknownMaps(row => supabase.from('wishlist').insert(row).select('id').single(), { ...clean, group_id: target || null })
          if (e1) throw e1
          savedId = data.id
        }
      } else if (editing) {
        const { error: e1 } = await skipUnknownMaps(row => supabase.from('places').update(row).eq('id', place.id), clean)
        if (e1) throw e1
        if (!editingGroup) {                       // personal place: dishes are edited here
          await supabase.from('dishes').delete().eq('place_id', place.id)
          const rows = dishes.filter(d => d.name.trim()).map(d => ({
            place_id: place.id, name: d.name.trim(), price: d.price === '' ? null : +d.price,
            rating: d.rating || null, order_again: d.order_again || null, note: d.note.trim() || null,
          }))
          if (rows.length) { const { error: e2 } = await supabase.from('dishes').insert(rows); if (e2) throw e2 }
        }
      } else if (target) {
        // GROUP: reuse the group's card for this place if it already exists
        let existing = await findGroupPlace(target, f.name, f.city)
        let placeId = existing?.id
        let created = false
        if (!placeId) {
          const { data, error: e1 } = await skipUnknownMaps(row => supabase.from('places').insert(row).select('id').single(), { ...clean, group_id: target })
          if (e1) throw e1
          placeId = data.id; created = true
        }
        savedId = placeId
        // the group already had this card: give it your exact location if it has none yet
        // (a filter on loc_source, so someone else's pin is never replaced)
        if (!created && locationOf(loc)) {
          const { data: moved, error: eL } = await supabase.from('places').update(locationRow(loc, false))
            .eq('id', placeId).is('loc_source', null).select('id')
          if (eL || !moved?.length) showAlert({ tone: 'info', title: 'Location not changed',
            message: `Your dishes are added to the group’s “${existing.name}” card. Its location stays as it is: it already has one, or only the person who added it can change it.` })
        }
        const known = existing ? [...existing.dishes] : []
        let saved = 0
        try {
          for (const d of dishes.filter(x => x.name.trim())) {
            const r = await addDishWithRating(placeId, d, me, known, { overwrite: true })
            saved++
            if (!known.some(k => k.id === r.dishId)) known.push({ id: r.dishId, name: d.name, dish_ratings: [{ user_id: me }] })
          }
        } catch (err) {
          if (created && saved === 0) await supabase.from('places').delete().eq('id', placeId)  // no empty place left behind
          throw err
        }
      } else {
        // PERSONAL
        const { data, error: e1 } = await skipUnknownMaps(row => supabase.from('places').insert(row).select('id').single(), { ...clean, group_id: null })
        if (e1) throw e1
        savedId = data.id
        const rows = dishes.filter(d => d.name.trim()).map(d => ({
          place_id: data.id, name: d.name.trim(), price: d.price === '' ? null : +d.price,
          rating: d.rating || null, order_again: d.order_again || null, note: d.note.trim() || null,
        }))
        if (rows.length) { const { error: e2 } = await supabase.from('dishes').insert(rows); if (e2) throw e2 }
      }

      if (wishId) await supabase.from('wishlist').update({ went_at: new Date().toISOString() }).eq('id', wishId)
      // no exact spot chosen: place it by its landmark and city in the background (shown as "≈")
      if (locReady && savedId && where.lookup) autoLocate([{ table: wish ? 'wishlist' : 'places', id: savedId, name: f.name, area: f.area, city: f.city }], { now: true })
      // the place is saved either way; a failed bill upload must not undo it
      try { await saveBills(savedId, billFiles) }
      catch (err) { console.error(err); showAlert({ title: 'Place saved, bill photo not saved', message: err.message || 'Please add the bill again from Edit.' }) }
      setBusy(false)
      onSaved({ target: editing ? null : target, name: f.name.trim() })
      return true
    } catch (err) {
      setBusy(false)
      showAlert({ title: 'Couldn’t save', message: err.message || 'Please try again.' })
    }
  }

  async function remove() {
    const ok = await askConfirm({
      title: `Delete “${place.name}”?`,
      message: editingGroup ? 'All its dishes, ratings and comments are deleted for everyone in the group.' : 'All its dishes are deleted too. This can’t be undone.',
      confirmLabel: 'Delete', danger: true,
    })
    // the journal removes it from the screen at once and deletes it in the background
    if (ok) onDelete(place)
  }

  const label = 'mb-1 block text-xs font-medium'
  const mute = { color: 'var(--mute)' }
  const req = wish ? '' : ' *'                     // Want to try: only the name is needed
  const title = wish ? (editing ? 'Edit place to try' : 'Add to Want to try')
    : editing ? 'Edit place' : wishId ? 'We went! Add your visit' : 'Add place'
  const note = text => <p className="fade m-0 mb-3 rounded-xl px-3 py-2.5 text-sm" style={{ background: 'var(--accent-soft)' }}>{text}</p>

  return (
    <>
    <div className="scrim" onMouseDown={close} />
    <form onSubmit={save} className="drawer" role="dialog" aria-modal="true" aria-label={title}>
      <div className="grabber" />
      <div className="flex-1 overflow-y-auto px-5 pb-8 pt-2 lg:pt-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="m-0 text-xl font-extrabold">{title}</h2>
          <button type="button" onClick={close} className="iconbtn ghost" style={mute} aria-label="Close"><Icon name="x" size={18} /></button>
        </div>

        {!editing && groups.length > 0 && (
          <div className="mb-3">
            <label className={label} style={mute}>Save to</label>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Save to">
              <button type="button" role="radio" aria-checked={!target} className={`chip ${!target ? 'on' : ''}`} onClick={() => setTarget('')}>
                <Icon name="user" size={15} /> Personal
              </button>
              {groups.map(g => (
                <button key={g.id} type="button" role="radio" aria-checked={target === g.id} className={`chip ${target === g.id ? 'on' : ''}`} onClick={() => setTarget(g.id)}>
                  <GroupBadge g={g} size={18} /> {g.name}
                </button>
              ))}
            </div>
            {target && !wish && <p className="mt-1 text-xs" style={mute}>If this place is already in the group, your dishes and ratings are added to the existing card.</p>}
          </div>
        )}

        {!editingGroup && <VoiceAdd auto={initialVoice} knownPlaces={knownPlaces.map(p => p.name)} onResult={spoken}
          example={wish ? '“Karma Cafe, masala dosa, 180 rupees”' : undefined} />}

        <label className={label} style={mute} htmlFor="pf-name">Place name *</label>
        <input id="pf-name" required autoFocus={!initialVoice} placeholder={wish ? 'e.g. Karma Cafe' : 'e.g. Coffea: Brew on the Rocks'} value={f.name} onChange={setField('name')} className="input mb-3" autoComplete="off" maxLength={120} />
        {existing && onUseExisting && (
          <div className="fade mb-3 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm" style={{ background: 'var(--accent-soft)' }}>
            <p className="m-0 flex-1"><b>{existing.name}</b>{existing.area ? `, ${existing.area},` : ''} is already in your journal.</p>
            <button type="button" className="btn btn-pri !px-3 !py-1.5 !text-sm"
              onClick={() => onUseExisting(existing, dishes.filter(d => String(d.name).trim()))}>Add dishes there</button>
          </div>
        )}
        {listed && note(<><b>{listed.name}</b> is already on your Want to try list.</>)}
        {been && note(<><b>{been.name}</b> is already in {defaultGroupId ? 'this group’s places' : 'your journal'}.</>)}
        <div className="mb-3 grid grid-cols-2 gap-2">
          <div><label className={label} style={mute} htmlFor="pf-city">City{req}</label>
            <input id="pf-city" required={!wish} list="cities" placeholder="Vadodara" value={f.city} onChange={setField('city')} className="input" maxLength={120} /></div>
          <div><label className={label} style={mute} htmlFor="pf-area">Area / landmark{req}</label>
            <input id="pf-area" required={!wish} list="areas" autoComplete="off" placeholder={wish ? 'Navrangpura' : '13 Canal Rd'} value={f.area} onChange={setField('area')} className="input" maxLength={300} /></div>
        </div>
        <label className={label} style={mute}>Category{req} <span className="font-normal">({wish ? 'any that fit' : 'pick one or more'})</span></label>
        <div className="mb-3 flex flex-wrap gap-2">
          {CATEGORIES.map(c => (
            <button key={c} type="button" aria-pressed={cats.includes(c)} onClick={() => toggleCat(c)} className={`chip ${cats.includes(c) ? 'on' : ''}`}>{c}</button>
          ))}
        </div>
        <LocationField value={loc} onChange={setLoc} place={f} onLink={l => setF(x => ({ ...x, maps_url: l }))} />
        {wish ? (
          <>
            <label className={label} style={mute} htmlFor="pf-note">Why try it?</label>
            <input id="pf-note" placeholder="e.g. Riya recommended it" value={f.note} onChange={setField('note')} className="input mb-3" maxLength={1000} />
          </>
        ) : (
          <>
            <label className={label} style={mute} htmlFor="pf-directions">Directions / timing</label>
            <textarea id="pf-directions" rows={2} placeholder="Optional" value={f.directions} onChange={setField('directions')} className="input mb-3" maxLength={2000} />
          </>
        )}
        <PhoneField value={f.phone} onChange={v => setF(x => ({ ...x, phone: v }))} place={f} className="mb-5"
          onLink={l => setF(x => ({ ...x, maps_url: x.maps_url || l }))} />
        <datalist id="cities">{cities.map(c => <option key={c} value={c} />)}</datalist>
        <datalist id="areas">{areaSuggestions(areas, f.city).map(a => <option key={a} value={a} />)}</datalist>

        {wish ? (
          <>
            <h3 className="mb-1 text-sm font-semibold">Dishes to try</h3>
            <p className="m-0 mb-2.5 text-xs" style={mute}>Optional. When you go, “We went” brings them along to rate.</p>
            {dishes.map((d, i) => (
              <div key={i} className="rise mb-2 flex items-center gap-2">
                <input placeholder="Dish name" aria-label={`Dish to try ${i + 1}`} value={d.name} onChange={e => setDish(i, 'name', e.target.value)} className="input" maxLength={200} />
                <input {...priceProps} placeholder="₹" aria-label={`Price of dish to try ${i + 1}`} value={d.price} onChange={e => setDish(i, 'price', priceInput(e.target.value))} className="input !w-24" />
                <button type="button" onClick={() => setDishes(dishes.filter((_, j) => j !== i))} className="iconbtn ghost shrink-0" style={mute}
                  aria-label={`Remove ${d.name.trim() || 'this dish'}`}><Icon name="x" size={17} /></button>
              </div>
            ))}
            <button type="button" onClick={() => setDishes([...dishes, blankDish()])}
              className="hit mb-5 mt-1 text-sm font-semibold" style={{ color: 'var(--pri)' }}>+ Add a dish to try</button>
          </>
        ) : editingGroup ? (
          <p className="mb-5 rounded-xl px-3 py-2.5 text-sm" style={{ background: 'var(--bg)', color: 'var(--mute)' }}>
            Dishes in a group are added, rated and edited from the place card, so everyone keeps their own rating.
          </p>
        ) : (
          <>
            <h3 className="mb-2 text-sm font-semibold">Dishes</h3>
            {/* the bill's restaurant name fills an empty place name (and offers a place you already have, like voice) */}
            <BillScan initialFile={initialBill} onPhoto={file => setBillFiles(b => [...b, file])}
              onName={name => { if (f.name.trim()) return false; spoken({ place: name, dishes: [] }); return true }} onDishes={found => {
              const fresh = newScannedDishes(dishes, found)
              setDishes(mergeScannedDishes(dishes, fresh))
              return fresh.length
            }} />
            {dishes.map((d, i) => (
              <div key={i} className="rise mb-3 rounded-2xl border p-3" style={{ borderColor: 'var(--line)', background: 'var(--dish)' }}>
                <div className="mb-2 flex gap-2">
                  <input required placeholder="Dish name *" aria-label="Dish name" value={d.name} onChange={e => setDish(i, 'name', e.target.value)} className="input" maxLength={200} />
                  <input required {...priceProps} placeholder="Price ₹ *" aria-label="Price in rupees" value={d.price} onChange={e => setDish(i, 'price', priceInput(e.target.value))} className="input !w-28" />
                </div>
                <div className="mb-1 flex items-center justify-between gap-3">
                  <span className="text-[13px] font-semibold" style={mute}>Your rating *</span>
                  <StarPicker value={d.rating} onChange={n => setDish(i, 'rating', n)} />
                </div>
                <div className="mb-2.5"><OrderAgain value={d.order_again} onChange={v => setDish(i, 'order_again', v)} /></div>
                <input required placeholder="Your comment *" aria-label="Your comment" value={d.note} onChange={e => setDish(i, 'note', e.target.value)} className="input" maxLength={2000} />
                {dishes.length > 1 && (
                  <button type="button" onClick={() => setDishes(dishes.filter((_, j) => j !== i))}
                    className="hit mt-2 text-xs font-semibold" style={{ color: 'var(--bad)' }}>Remove dish</button>
                )}
              </div>
            ))}
            <button type="button" onClick={() => setDishes([...dishes, blankDish()])}
              className="hit mb-5 text-sm font-semibold" style={{ color: 'var(--pri)' }}>+ Add another dish</button>
          </>
        )}

        {error && <p role="alert" className="fade mb-3 rounded-lg px-3 py-2 text-sm" style={{ background: 'var(--errbg)', color: 'var(--bad)' }}>{error}</p>}
        <div className="flex gap-2">
          <button disabled={busy} aria-busy={busy} className="btn btn-pri flex-1">{busy ? 'Saving…' : wish && !editing ? 'Add to Want to try' : 'Save'}</button>
          {editing && !wish && <button type="button" onClick={remove} className="btn btn-danger-soft">Delete</button>}
        </div>
      </div>
    </form>
    </>
  )
}
