'use client'
import Wishlist from '@/components/journal/Wishlist'
import { useSpace } from '@/components/journal/SpaceProvider'
import { dishesFromWish } from '@/lib/placeRules'

// Want to try (the /want-to-try pages). "We went" opens the Add place form with the entry and its
// dishes to try filled in; saving marks the entry as visited.
export default function WishlistView() {
  const { me, group, wishlist, names, canEditWish, reload: load, setCreating, setWishing } = useSpace()
  return (
    <Wishlist me={me} group={group} items={wishlist} names={names} canEdit={canEditWish} onChanged={load}
      onAdd={() => setWishing({})} onEdit={w => setWishing({ item: w })}
      onWent={w => setCreating({ prefill: { name: w.name, city: w.city, area: w.area, categories: w.categories || [], maps_url: w.maps_url || '', phone: w.phone || '', lat: w.lat, lng: w.lng, loc_source: w.loc_source, dishes: dishesFromWish(w.try_dishes) }, wishId: w.id })} />
  )
}
