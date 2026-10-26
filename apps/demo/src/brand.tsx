import ring from './assets/mark-ring.png';
import letter from './assets/mark-a.png';

/**
 * The Aurum Grid mark: the lotus/yantra ring and the central "A" are separate layers.
 * On first load the ring turns a full 360°, then the A rises into place and a glint
 * sweeps across it. The glint repeats occasionally and on hover/focus.
 * Everything is disabled under prefers-reduced-motion.
 */
export function BrandMark({ size = 34, spin = true }: { size?: number; spin?: boolean }) {
  const style = { width: size, height: size, ['--mark-a' as string]: `url(${letter})` };
  return (
    <span className={`mark ${spin ? 'mark-intro' : ''}`} style={style} aria-hidden="true">
      <img className="mark-ring" src={ring} alt="" width={size} height={size} draggable={false} />
      <span className="mark-a" />
    </span>
  );
}

export function Brand() {
  return (
    <a className="brand" href="#/trades" aria-label="Aurum Grid home">
      <BrandMark />
      <span className="brand-word"><span className="brand-name">Aurum</span><span className="brand-sub">Grid</span></span>
    </a>
  );
}
