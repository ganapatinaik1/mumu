// Keep the blur on the same surface as the page it samples. The native
// ComposeView above this layer supplies all controls and gesture handling.
export function PlayerGlass({cover}:{cover?:string|null}) {
  return <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
    style={{
      backgroundColor:'rgba(18,18,18,.82)',
      backdropFilter:'blur(24px)',
      WebkitBackdropFilter:'blur(24px)',
      border:'1px solid rgba(255,255,255,.08)',
      boxShadow:'0 8px 32px rgba(0,0,0,.45), 0 0 0 1px rgba(255,255,255,.04) inset',
    }}>
    {cover && <img src={cover} alt="" className="w-full h-full object-cover scale-110 opacity-20"
      style={{filter:'blur(20px)'}}/>}
  </div>;
}
