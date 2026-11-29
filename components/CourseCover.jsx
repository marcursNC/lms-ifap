'use client'
import { useEffect, useState } from 'react'
import { createClient } from '../lib/supabase-browser'

// Adresses temporaires des images de couverture, demandées en une fois.
export function useCoverUrls(paths) {
  const key = [...new Set(paths.filter(Boolean))].sort().join('|')
  const [urls, setUrls] = useState({})
  useEffect(() => {
    if (!key) return
    let live = true
    ;(async () => {
      const { data } = await createClient().storage.from('course-covers').createSignedUrls(key.split('|'), 3600)
      if (live) setUrls(Object.fromEntries((data || []).filter(x => x.signedUrl).map(x => [x.path, x.signedUrl])))
    })()
    return () => { live = false }
  }, [key])
  return urls
}

// L'image est décorative : le titre est écrit à côté.
export function CoverImage({ url }) {
  return url ? <img className="cover-img" src={url} alt="" /> : null
}
