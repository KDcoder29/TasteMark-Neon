import { useEffect, useState } from 'react'
import Icon from '@/components/ui/Icons'
import { useEscape, useScrollLock } from '@/hooks/layers'
import { supabase } from '@/lib/supabase'
import { askConfirm } from '@/lib/dialogs'
import { useUnsaved, guardClose } from '@/hooks/unsaved'
import { optimistic } from '@/lib/optimistic'

const fmt = c => (c ? c.slice(0, 4) + '-' + c.slice(4) : '')
const hue = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h }
const tint = s => `hsl(${hue(s)} 38% 42%)`           // a calm, distinct color per group / person
const initial = s => ((s || '?').trim()[0] || '?').toUpperCase()

function Avatar({ text, color, size = 40, round = false }) {
  return (
    <span className="grid shrink-0 place-items-center font-bold text-white"
      style={{ width: size, height: size, background: color, borderRadius: round ? '50%' : 12, fontSize: size * 0.42 }}>{initial(text)}</span>
  )
}

export default function Groups({ me, groups: allGroups, onClose, onChanged, onOpen }) {
  const [gone, setGone] = useState(() => new Set())     // groups just deleted / left (server catching up)
  const groups = allGroups.filter(g => !gone.has(g.id))
  const hide = (id, on) => setGone(s => { const n = new Set(s); on ? n.add(id) : n.delete(id); return n })
  const close = guardClose('groups', onClose)   // asks first when a name or code was typed but not saved
  useEscape(close)
  useScrollLock()
  const [tab, setTab] = useState(groups.length ? 'mine' : 'create')   // 'mine' | 'create'
  const [selectedId, setSelectedId] = useState(null)                   // group opened in the detail view
  const [mode, setMode] = useState('new')                              // inside Create: 'new' | 'join'
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [myName, setMyName] = useState('')
  const [editName, setEditName] = useState(false)
  const [members, setMembers] = useState([])
  const [peopleReady, setPeopleReady] = useState(false)   // until then, no "0 members"
  const count = n => (peopleReady ? `${n} member${n === 1 ? '' : 's'}` : 'Loading members…')
  const [names, setNames] = useState({})
  const [msg, setMsg] = useState({ type: '', text: '' })
  const [busy, setBusy] = useState('')
  const [copied, setCopied] = useState('')

  async function loadPeople() {
    const [m, p] = await Promise.all([
      supabase.from('group_members').select('group_id, user_id, role'),
      supabase.from('profiles').select('id, display_name'),
    ])
    setMembers(m.data || [])
    setPeopleReady(true)
    const map = {}
    ;(p.data || []).forEach(r => { map[r.id] = r.display_name })
    setNames(map)
    setMyName(prev => prev || map[me] || '')
  }
  // keyed on the ids: `groups` is a new array on every render, and loadPeople renders again, so depending
  // on the array itself re-fetched members and names without end (about 3 times a second) while open
  const groupIds = groups.map(g => g.id).join()
  useEffect(() => { loadPeople() }, [groupIds])

  const say = (type, text) => setMsg({ type, text })
  // unsaved: a new group's name, an invite code, or your name in groups being edited
  const nameEdited = editName && myName.trim() !== (names[me] || '').trim()
  // Save in the dialog saves whatever is typed: the new group, the code to join, your name
  const saveTyped = async () => (name.trim() ? create() : code.trim() ? join() : saveName())
  useUnsaved({ scope: 'groups', changed: !!(name.trim() || code.trim() || nameEdited), save: saveTyped, close: onClose,
    what: name.trim() ? 'the new group’s name' : code.trim() ? 'the invite code' : 'your name in groups' })
  const openGroup = id => guardClose('groups', () => { onOpen(id); onClose() })()
  const switchTab = t => { setTab(t); setSelectedId(null); say('', '') }
  const selected = groups.find(g => g.id === selectedId) || null

  async function create(e) {
    e?.preventDefault()
    if (!name.trim()) return say('err', 'Give your group a name.')
    setBusy('create'); say('', '')
    const { data, error } = await supabase.rpc('create_group', { gname: name })
    setBusy('')
    if (error) return say('err', error.message)
    setName('')
    await onChanged(data)
    setTab('mine'); setSelectedId(null)
    say('ok', 'Group created. Open it to get the invite code.')
    return true
  }

  async function join(e) {
    e?.preventDefault()
    if (!code.trim()) return say('err', 'Enter an invite code.')
    setBusy('join'); say('', '')
    const { data, error } = await supabase.rpc('join_group', { code })
    setBusy('')
    if (error) return say('err', error.message)
    setCode('')
    const already = groups.find(g => g.id === data)
    if (already) return say('info', `You're already in "${already.name}". Find it under Your groups.`)
    await onChanged(data)
    setTab('mine'); setSelectedId(null)
    say('ok', 'You joined the group.')
    return true
  }

  async function saveName(e) {
    e?.preventDefault()
    if (!myName.trim()) return say('err', 'Name cannot be empty.')
    setBusy('name'); say('', '')
    const { error } = await supabase.from('profiles').update({ display_name: myName.trim() }).eq('id', me)
    setBusy('')
    if (error) return say('err', error.message)
    setEditName(false)
    say('ok', 'Name saved.')
    loadPeople()
    return true
  }

  async function leave(g) {
    if (!(await askConfirm({ title: `Leave “${g.name}”?`, message: 'Your entries stay in the group for the others.', confirmLabel: 'Leave', danger: true }))) return
    await dropGroup(g, () => supabase.from('group_members').delete().eq('group_id', g.id).eq('user_id', me), `You left “${g.name}”.`)
  }

  // leaving / deleting: the group vanishes from the list at once; it comes back if the server says no
  async function dropGroup(g, run, done) {
    const ok = await optimistic({
      apply: () => { hide(g.id, true); setSelectedId(null) },
      run,
      undo: () => hide(g.id, false),
      fail: e => say('err', e.message || 'Please try again.'),
    })
    if (ok) { say('ok', done); onChanged() }
  }

  async function removeGroup(g) {
    if (!(await askConfirm({ title: `Delete “${g.name}” for everyone?`, message: 'All entries in this group are deleted permanently.', confirmLabel: 'Delete group', danger: true }))) return
    await dropGroup(g, () => supabase.from('groups').delete().eq('id', g.id), `“${g.name}” was deleted.`)
  }

  async function removeMember(g, uid) {
    if (!(await askConfirm({ title: `Remove ${names[uid] || 'this member'}?`, message: `They leave “${g.name}”. Their entries stay in the group.`, confirmLabel: 'Remove', danger: true }))) return
    const before = members
    const ok = await optimistic({
      apply: () => setMembers(ms => ms.filter(m => !(m.group_id === g.id && m.user_id === uid))),
      run: () => supabase.from('group_members').delete().eq('group_id', g.id).eq('user_id', uid),
      undo: () => setMembers(before),
      fail: e => say('err', e.message || 'Please try again.'),
    })
    if (ok) loadPeople()
  }

  async function regenerate(g) {
    if (!(await askConfirm({ title: 'Create a new invite code?', message: `The old code for “${g.name}” stops working. Current members stay in the group.`, confirmLabel: 'New code' }))) return
    const { error } = await supabase.rpc('regenerate_invite', { gid: g.id })
    if (error) return say('err', error.message)
    await onChanged()
    say('ok', 'New invite code created. The old one no longer works.')
  }

  async function makeOwner(g, uid) {
    if (!(await askConfirm({ title: `Make ${names[uid] || 'this member'} the owner?`, message: `You become a regular member of “${g.name}”, and can then leave it if you want.`, confirmLabel: 'Make owner' }))) return
    const { error } = await supabase.rpc('transfer_ownership', { gid: g.id, new_owner: uid })
    if (error) return say('err', error.message)
    await onChanged()
    loadPeople()
    say('ok', `${names[uid] || 'The member'} is now the owner.`)
  }

  async function copy(g) {
    try { await navigator.clipboard.writeText(fmt(g.invite_code)); setCopied(g.id); setTimeout(() => setCopied(''), 1500) }
    catch { say('err', 'Could not copy. Select the code and copy it manually.') }
  }

  const label = 'mb-1 block text-xs font-medium'
  const mute = { color: 'var(--mute)' }
  const tabs = [['mine', `Your groups${groups.length ? ` (${groups.length})` : ''}`], ['create', 'Create group']]

  return (
    <div role="dialog" aria-modal="true" aria-label="Groups" className="fade fixed inset-0 z-[45] overflow-y-auto" style={{ background: '#0b120f80', backdropFilter: 'blur(3px)' }}
      onMouseDown={e => e.target === e.currentTarget && close()}>
      <div className="sheet mx-auto my-6 w-[calc(100%-24px)] max-w-xl rounded-3xl p-5 shadow-2xl" style={{ background: 'var(--surface)' }}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">Groups</h2>
          <button type="button" onClick={close} className="iconbtn ghost" style={mute} aria-label="Close"><Icon name="x" size={18} /></button>
        </div>

        {/* Tabs */}
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl p-1" style={{ background: 'var(--head)' }} role="tablist">
          {tabs.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => switchTab(k)}
              className="rounded-lg px-3 py-2 text-sm font-semibold transition"
              style={tab === k ? { background: 'var(--surface)', color: 'var(--ink)', boxShadow: '0 1px 3px #0f172a1f' } : mute}>{l}</button>
          ))}
        </div>

        {msg.text && (
          <p className="fade mb-4 rounded-lg px-3 py-2 text-sm" role={msg.type === 'err' ? 'alert' : 'status'}
            style={msg.type === 'ok' ? { background: 'var(--okbg)', color: 'var(--ok)' }
              : msg.type === 'info' ? { background: 'var(--soft)', color: 'var(--pri)' }
              : { background: 'var(--errbg)', color: 'var(--bad)' }}>{msg.text}</p>
        )}

        <div key={tab + (selected?.id || '')} className="fade min-h-[340px]">

          {/* ---------- TAB 1a: tiles ---------- */}
          {tab === 'mine' && !selected && (
            <div>
              {groups.length === 0 ? (
                <div className="py-10 text-center">
                  <span className="qicon mx-auto mb-3 !h-14 !w-14" style={{ background: 'var(--pri-soft)', color: 'var(--pri)' }}><Icon name="users" size={26} /></span>
                  <p className="font-semibold">No groups yet</p>
                  <p className="mb-4 mt-1 text-sm" style={mute}>Create one, or join with a friend's invite code.</p>
                  <button onClick={() => switchTab('create')} className="btn btn-pri">Create or join a group</button>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {groups.map((g, i) => {
                    const list = members.filter(m => m.group_id === g.id)
                    const owner = g.role === 'owner'
                    const color = tint(g.id)
                    return (
                      <div key={g.id} className="rise overflow-hidden rounded-2xl border transition duration-300 hover:-translate-y-0.5 hover:shadow-lg"
                        style={{ borderColor: 'var(--line)', background: 'var(--surface)', animationDelay: `${i * 50}ms` }}>
                        <div style={{ height: 6, background: color }} />
                        <div className="p-3.5">
                          <div className="flex items-center gap-3">
                            <Avatar text={g.name} color={color} size={44} />
                            <div className="min-w-0">
                              <div className="truncate font-semibold leading-snug">{g.name}</div>
                              <span className={`pill ${owner ? '' : 'pill-ok'} mt-0.5`}>{owner ? 'Owner' : 'Member'}</span>
                            </div>
                          </div>

                          <div className="mt-3 flex items-center justify-between">
                            <div className="flex -space-x-2">
                              {list.slice(0, 4).map(m => (
                                <span key={m.user_id} style={{ boxShadow: '0 0 0 2px var(--surface)', borderRadius: '50%' }}>
                                  <Avatar text={names[m.user_id]} color={tint(m.user_id)} size={26} round />
                                </span>
                              ))}
                              {list.length > 4 && (
                                <span className="grid place-items-center rounded-full text-[10px] font-semibold"
                                  style={{ width: 26, height: 26, background: 'var(--head)', color: 'var(--mute)', boxShadow: '0 0 0 2px var(--surface)' }}>+{list.length - 4}</span>
                              )}
                            </div>
                            <span className="text-xs" style={mute}>{count(list.length)}</span>
                          </div>

                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <button onClick={() => openGroup(g.id)} className="btn btn-pri !py-2 !text-sm">Open</button>
                            <button onClick={() => { setSelectedId(g.id); say('', '') }} className="btn !py-2 !text-sm">Manage</button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {groups.length > 0 && (
                <div className="mt-4 rounded-xl px-3 py-2.5 text-sm" style={{ background: 'var(--bg)' }}>
                  {editName ? (
                    <form onSubmit={saveName} className="flex gap-2">
                      <input autoFocus value={myName} maxLength={40} onChange={e => setMyName(e.target.value)} aria-label="Your name in groups" className="input !py-2" />
                      <button disabled={busy === 'name'} className="btn !py-2 shrink-0">{busy === 'name' ? '…' : 'Save'}</button>
                    </form>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <span style={mute}>Your name in groups: <b style={{ color: 'var(--ink)' }}>{myName || '…'}</b></span>
                      <button onClick={() => setEditName(true)} className="hit text-xs font-semibold" style={{ color: 'var(--pri)' }} aria-label="Edit your name in groups">Edit</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ---------- TAB 1b: one group's details ---------- */}
          {tab === 'mine' && selected && (() => {
            const g = selected
            const list = members.filter(m => m.group_id === g.id)
            const owner = g.role === 'owner'
            const color = tint(g.id)
            return (
              <div>
                <button onClick={() => setSelectedId(null)} className="hit mb-3 text-sm font-semibold" style={{ color: 'var(--pri)' }}>‹ All groups</button>

                <div className="flex items-center gap-3 rounded-2xl p-3" style={{ background: 'var(--head)', borderLeft: `6px solid ${color}` }}>
                  <Avatar text={g.name} color={color} size={48} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-lg font-bold leading-snug">{g.name}</div>
                    <div className="text-xs" style={mute}>{count(list.length)} · you are {owner ? 'the owner' : 'a member'}</div>
                  </div>
                  <button onClick={() => openGroup(g.id)} className="btn btn-pri !py-2 !text-sm shrink-0">Open</button>
                </div>

                <div className="mt-4">
                  <label className={label} style={mute}>Invite code. Share it so friends can join.</label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 select-all rounded-lg border px-3 py-2.5 text-center text-lg font-semibold tracking-widest"
                      style={{ borderColor: 'var(--line)', background: 'var(--dish)' }}>{fmt(g.invite_code)}</code>
                    <button onClick={() => copy(g)} className="btn !px-4 !py-2.5 !text-sm">{copied === g.id ? 'Copied' : 'Copy'}</button>
                  </div>
                  {owner && (
                    <button onClick={() => regenerate(g)} className="tbtn mt-2 text-xs font-semibold" style={{ color: 'var(--pri)' }}>
                      Code leaked? Create a new one
                    </button>
                  )}
                </div>

                <div className="mt-4 text-xs font-medium" style={mute}>Members</div>
                <ul className="mt-1">
                  {list.map(m => (
                    <li key={m.user_id} className="flex items-center justify-between gap-2 py-1.5">
                      <span className="flex min-w-0 items-center gap-2.5 text-sm">
                        <Avatar text={names[m.user_id]} color={tint(m.user_id)} size={30} round />
                        <span className="truncate">{names[m.user_id] || 'Member'}{m.user_id === me && ' (you)'}</span>
                        {m.role === 'owner' && <span className="pill">Owner</span>}
                      </span>
                      {owner && m.user_id !== me && (
                        <span className="flex shrink-0 gap-3">
                          <button onClick={() => makeOwner(g, m.user_id)} className="tbtn text-xs font-medium" style={{ color: 'var(--pri)' }}>Make owner</button>
                          <button onClick={() => removeMember(g, m.user_id)} className="tbtn text-xs font-medium" style={{ color: 'var(--bad)' }}>Remove</button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>

                <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--line)' }}>
                  {owner
                    ? <button onClick={() => removeGroup(g)} className="tbtn text-sm font-medium" style={{ color: 'var(--bad)' }}>Delete group and its entries</button>
                    : <button onClick={() => leave(g)} className="tbtn text-sm font-medium" style={{ color: 'var(--bad)' }}>Leave group</button>}
                </div>
              </div>
            )
          })()}

          {/* ---------- TAB 2: create / join ---------- */}
          {tab === 'create' && (
            <div>
              <div className="mb-4 flex gap-2">
                <button className={`chip ${mode === 'new' ? 'on' : ''}`} onClick={() => { setMode('new'); say('', '') }}>New group</button>
                <button className={`chip ${mode === 'join' ? 'on' : ''}`} onClick={() => { setMode('join'); say('', '') }}>Join with a code</button>
              </div>

              {mode === 'new' ? (
                <form onSubmit={create}>
                  <label className={label} style={mute}>Group name</label>
                  <input autoFocus placeholder="e.g. Friends, Family, Office" aria-label="Group name" maxLength={60} value={name}
                    onChange={e => setName(e.target.value)} className="input mb-2" />
                  <p className="mb-4 text-xs" style={mute}>You become the owner and get an invite code to share. Entries in a group are visible only to its members.</p>
                  <button disabled={busy === 'create'} className="btn btn-pri w-full">{busy === 'create' ? 'Creating…' : 'Create group'}</button>
                </form>
              ) : (
                <form onSubmit={join}>
                  <label className={label} style={mute}>Invite code</label>
                  <input autoFocus placeholder="XXXX-XXXX" aria-label="Invite code" value={code} onChange={e => setCode(e.target.value)}
                    className="input mb-2 text-center text-base uppercase tracking-widest" />
                  <p className="mb-4 text-xs" style={mute}>Ask a group member for their 8-character invite code. You'll see the group's shared entries right after joining.</p>
                  <button disabled={busy === 'join'} className="btn btn-pri w-full">{busy === 'join' ? 'Joining…' : 'Join group'}</button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
