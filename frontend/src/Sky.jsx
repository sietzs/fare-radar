import { useEffect, useRef, useState } from 'react'

// The background is drawn in a worker (skyWorker.js), so the page itself never waits on it.
export default function Sky() {
  const ref = useRef(null)
  const [place, setPlace] = useState(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas.transferControlToOffscreen) return   // very old browser: the plain sky colour stays
    let off
    try { off = canvas.transferControlToOffscreen() } catch { return }   // (a dev-mode remount: it was handed over already)
    const worker = new Worker(new URL('./skyWorker.js', import.meta.url), { type: 'module' })
    const size = () => ({ w: innerWidth, h: innerHeight })
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    worker.postMessage({ canvas: off, size: size(), still }, [off])
    worker.onmessage = ({ data }) => data.place && setPlace(data.place)
    const resize = () => worker.postMessage({ size: size() })
    addEventListener('resize', resize)
    return () => { removeEventListener('resize', resize); worker.terminate() }
  }, [])
  return (
    <>
      <canvas ref={ref} className="sky" aria-hidden="true" />
      {place && <div className="sky-place" aria-hidden="true"><b>{place.name}</b><span>{place.en}</span></div>}
    </>
  )
}
