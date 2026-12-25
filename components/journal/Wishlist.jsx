import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import Icon from '@/components/ui/Icons'
import Toast from '@/components/app/Toast'
import { tileColor } from '@/components/place/PlaceCard'
import { placeWhere } from '@/lib/placeView'
import { createUndo } from '@/lib/undo'
import { MapsButton, MapsWhere } from '@/components/add/MapsLinkField'
import { showAlert } from '@/lib/dialogs'
import { telHref } from '@/lib/phone'
import { dishesFromWish } from '@/lib/placeRules'

// "Want to try" list. In a group everybody sees it; in Personal only you do.
// Adding and editing use the Add place form (SpaceProvider opens it: onAdd / onEdit).
// Remove is instant with a 5-second Undo (no "are you sure?" box); the real delete happens after.
export default function Wishlist({ me, group, items, names, canEdit, onChanged, onWent, onAdd, onEdit }) {
  const [leaving, setLeaving] = useState(null)       // id of the card sliding out
  const [gone, setGone] = useState(null)             // removed, waiting for Undo
  const changed = useRef(onChanged)
  changed.current = onChanged
  const undo = useRef(null)
  if (!undo.current) undo.current = createUndo({
    onChange: setGone,
    commit: async item => {
      const { error: err } = await supabase.from('wishlist').delete().eq('id', item.id)
      if (err) showAlert({ title: 'Couldn’t remove it', message: err.message })
      changed.current()
    },
  })
  useEffect(() => () => undo.current.flush(), [])    // leaving the tab: delete what's waiting now

  const mute = { color: 'var(--mute)' }

  function remove(item) {
    setLeaving(item.id)
    setTimeout(() => { setLeaving(null); undo.current.remove(item) }, 180)
  }

  const shown = items.filter(w => w.id !== gone?.id)

  return (
    <div>
      <button onClick={onAdd} className="btn mb-4 w-full !border-dashed" style={{ color: 'var(--pri)' }}>
        <Icon name="plus" size={18} stroke={2.4} /> Add a place to try
      </button>

      {shown.length === 0 ? (
        <div className="rise py-12 text-center">
          <span className="qicon mx-auto mb-4 !h-16 !w-16" style={{ background: 'var(--pri-soft)', color: 'var(--pri)' }}><Icon name="bookmark" size={28} /></span>
          <p className="m-0 text-lg font-bold">Nothing to try yet</p>
          <p className="mx-auto mt-1 max-w-xs text-sm" style={mute}>Save places you want to visit, and the dishes to order there. When you go, tap “We went” to turn one into a journal entry.</p>
        </div>
      ) : (
        <div className="place-grid">
          {shown.map((w, i) => {
            const where = placeWhere(w)
            const toTry = dishesFromWish(w.try_dishes)
            const mine = canEdit(w)
            const cats = w.categories || []
            return (
              <article key={w.id} className={`wcard rise ${leaving === w.id ? 'out' : ''}`} style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
                <div className="flex gap-3.5">
                  <span className="mono h-12 w-12 text-lg" style={{ background: tileColor(w) }} aria-hidden="true">{w.name.trim()[0]?.toUpperCase()}</span>
                  <div className="min-w-0 flex-1">
                    {/* Edit and Remove sit by the name, so the action row has room for We went, Maps and Call */}
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="m-0 min-w-0 text-[16px] font-bold leading-snug">{w.name}</h3>
                      {mine && (
                        <span className="-mr-1.5 -mt-1.5 flex shrink-0 items-center gap-2">
                          <button onClick={() => onEdit(w)} aria-label={`Edit ${w.name}`} className="iconbtn ghost" style={mute}><Icon name="pencil" size={17} /></button>
                          <button onClick={() => remove(w)} aria-label={`Remove ${w.name}`} className="iconbtn ghost" style={mute}><Icon name="trash" size={18} /></button>
                        </span>
                      )}
                    </div>
                    {(where || cats.length > 0) && (
                      <p className="m-0 mt-0.5 text-[13px]" style={mute}>
                        <MapsWhere place={w} where={where} size={13} />{where && cats.length > 0 && ' · '}{cats.join(' · ')}
                      </p>
                    )}
                    {w.note && <p className="wnote">{w.note}</p>}
                    {toTry.length > 0 && (
                      <p className="wtry"><span style={mute}>To try: </span>
                        {toTry.map((d, j) => <span key={j}>{j > 0 && ', '}{d.name}{d.price !== '' && <span style={mute}> ₹{d.price}</span>}</span>)}
                      </p>
                    )}
                    {group && <p className="m-0 mt-1.5 text-xs" style={mute}>Added by {w.user_id === me ? 'you' : (names[w.user_id] || 'a member')}</p>}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button onClick={() => onWent(w)} className="btn btn-pri whitespace-nowrap !px-3.5 !py-2 !text-sm"><Icon name="check" size={16} stroke={2.6} /> We went</button>
                  <MapsButton place={w} className="whitespace-nowrap !px-3.5 !py-2 !text-sm" />
                  {telHref(w.phone) && <a href={telHref(w.phone)} className="btn whitespace-nowrap !px-3.5 !py-2 !text-sm" aria-label={`Call ${w.name}`}><Icon name="phone" size={16} /> Call</a>}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {gone && <Toast key={gone.id} text={`Removed ${gone.name}`} action="Undo" onAction={() => undo.current.undo()} />}
    </div>
  )
}
