import React, { useRef, useState } from 'react';

interface VirtualJoypadProps {
  label: string;
  subLabel?: string;
  accentColor?: string;
  size?: number;
  onVectorChange: (dx: number, dy: number, active: boolean) => void;
  onPressStart?: () => void;
  onRelease?: (dx: number, dy: number) => void;
}

export function VirtualJoypad({
  label,
  subLabel,
  accentColor = '#38bdf8',
  size = 92,
  onVectorChange,
  onPressStart,
  onRelease,
}: VirtualJoypadProps) {
  const padRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const lastVecRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [knob, setKnob] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const maxRadius = size * 0.34;

  const updateFromClient = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > maxRadius && d > 0) {
      dx = (dx / d) * maxRadius;
      dy = (dy / d) * maxRadius;
    }
    const nx = dx / maxRadius;
    const ny = dy / maxRadius;
    lastVecRef.current = { dx: nx, dy: ny };
    setKnob({ x: dx, y: dy, active: true });
    onVectorChange(nx, ny, true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (pointerIdRef.current !== null) return;
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (onPressStart) onPressStart();
    updateFromClient(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (pointerIdRef.current !== e.pointerId) return;
    updateFromClient(e.clientX, e.clientY);
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (pointerIdRef.current !== e.pointerId) return;
    pointerIdRef.current = null;
    const { dx, dy } = lastVecRef.current;
    lastVecRef.current = { dx: 0, dy: 0 };
    setKnob({ x: 0, y: 0, active: false });
    onVectorChange(0, 0, false);
    if (onRelease) onRelease(dx, dy);
  };

  return (
    <div
      ref={padRef}
      role="application"
      aria-label={label}
      data-testid={label.toLowerCase().replace(/\s+/g, '-')}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      className="relative rounded-full flex items-center justify-center touch-none cursor-grab active:cursor-grabbing shrink-0"
      style={{
        width: size,
        height: size,
        background: knob.active ? 'rgba(20, 26, 34, 0.72)' : 'rgba(18, 22, 28, 0.48)',
        border: `2px solid ${knob.active ? accentColor : 'rgba(255, 255, 255, 0.22)'}`,
        boxShadow: '0 4px 18px rgba(0, 0, 0, 0.45), inset 0 0 18px rgba(0, 0, 0, 0.4)',
      }}
    >
      {/* Directional notch ticks */}
      <span className="absolute top-1.5 w-1 h-2 rounded-full bg-white/25 pointer-events-none" />
      <span className="absolute bottom-1.5 w-1 h-2 rounded-full bg-white/25 pointer-events-none" />
      <span className="absolute left-1.5 w-2 h-1 rounded-full bg-white/25 pointer-events-none" />
      <span className="absolute right-1.5 w-2 h-1 rounded-full bg-white/25 pointer-events-none" />

      {/* Center Thumb Knob */}
      <div
        className="rounded-full flex items-center justify-center pointer-events-none"
        style={{
          width: size * 0.44,
          height: size * 0.44,
          transform: `translate(${knob.x}px, ${knob.y}px)`,
          transition: knob.active ? 'none' : 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1)',
          background: knob.active ? accentColor : 'rgba(215, 226, 238, 0.26)',
          border: `1.5px solid ${knob.active ? '#ffffff' : 'rgba(255,255,255,0.42)'}`,
          boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
        }}
      >
        {subLabel && (
          <span
            className="text-[10px] font-bold tracking-wider uppercase hud-text-shadow"
            style={{ fontFamily: 'var(--font-display)', color: '#ffffff' }}
          >
            {subLabel}
          </span>
        )}
      </div>
    </div>
  );
}
