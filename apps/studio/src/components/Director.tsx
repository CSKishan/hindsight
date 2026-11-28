import { type DirectorTransform, hitTestDirector, renderDirector } from '@hindsight/render';
import { useCallback, useRef } from 'react';
import type { DeriveResult } from '../derive.ts';
import { live } from '../live.ts';
import { jumpTo } from '../player.ts';
import { useStudio } from '../store.ts';
import { fitCanvas, useCanvasRedraw } from './canvas.ts';

interface Pointer {
  hover: number | null;
  from: number | null;
  over: number | null;
  x0: number;
  y0: number;
  moved: boolean;
}

/**
 * The director's view (SPEC §11). Click a tile to seek to its beat; drag a tile onto another to
 * swap their slots, which pins both beats.
 */
export function Director({ result }: { result: DeriveResult }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const tr = useRef<DirectorTransform | null>(null);
  const ptr = useRef<Pointer>({ hover: null, from: null, over: null, x0: 0, y0: 0, moved: false });
  const notice = useStudio((s) => s.notice);
  const derived = result.derived;

  const draw = useCallback((canvas: HTMLCanvasElement) => {
    const { w, h, dpr } = fitCanvas(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const d = live.result?.derived;
    const project = live.project;
    if (!d || !project) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      tr.current = null;
      return;
    }
    const st = useStudio.getState();
    tr.current = renderDirector(ctx, { ...project, pins: st.pins }, d, st.t, {
      width: w,
      height: h,
      pixelRatio: dpr,
      showPath: st.showPath,
      hoverTile: ptr.current.hover,
      dragFrom: ptr.current.from,
      dragOver: ptr.current.over,
    });
  }, []);
  useCanvasRedraw(ref, draw);
  const redraw = () => {
    if (ref.current) draw(ref.current);
  };

  const hit = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = live.result?.derived;
    const canvas = ref.current;
    if (!d || !canvas || !tr.current) return null;
    const r = canvas.getBoundingClientRect();
    const dpr = canvas.width / Math.max(1, r.width);
    return hitTestDirector(d, tr.current, (e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr);
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const id = hit(e);
    ptr.current = {
      ...ptr.current,
      from: id,
      over: id,
      x0: e.clientX,
      y0: e.clientY,
      moved: false,
    };
    if (id !== null) e.currentTarget.setPointerCapture(e.pointerId);
    redraw();
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const id = hit(e);
    const p = ptr.current;
    if (p.from !== null) {
      if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 4) p.moved = true;
      p.over = id;
    }
    p.hover = id;
    e.currentTarget.style.cursor =
      id === null ? 'default' : p.from !== null ? 'grabbing' : 'pointer';
    redraw();
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = ptr.current;
    const d = live.result?.derived;
    const from = p.from;
    const over = hit(e);
    ptr.current = { ...p, from: null, over: null };
    if (d && from !== null) {
      const kFrom = d.path.order.indexOf(from);
      if (!p.moved || over === from || over === null) {
        // Click: seek to the tile's beat.
        const arrival = d.timeline.arrivals[kFrom] ?? 0;
        jumpTo(Number.isFinite(arrival) ? (kFrom === 0 ? 0 : arrival) : d.timeline.pullStart);
      } else {
        const kOver = d.path.order.indexOf(over);
        const a = d.beats[kFrom];
        const b = d.beats[kOver];
        if (a && b) {
          const st = useStudio.getState();
          st.swapTiles({ beatId: a.id, tileId: from }, { beatId: b.id, tileId: over });
          st.setNotice(`Swapped beats ${a.number} and ${b.number}; both are now pinned.`);
        }
      }
    }
    redraw();
  };
  const onLeave = () => {
    ptr.current.hover = null;
    redraw();
  };

  return (
    <>
      <div className="dirwrap">
        <canvas
          ref={ref}
          id="director-canvas"
          role="img"
          aria-label="Overview of the whole board with the camera path. Click a tile to jump to its beat; drag a tile onto another to swap them."
          hidden={!derived}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={onLeave}
        />
        {!derived && <p className="empty">The board and camera path appear here.</p>}
      </div>
      {derived && (
        <div className="legend">
          {derived.acts.map((a, i) => (
            <span key={a.id}>
              <i style={{ background: a.colourHex }} />
              {i + 1} {a.name}
            </span>
          ))}
          <span>
            <i style={{ background: '#151a22' }} />
            camera frame
          </span>
        </div>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
    </>
  );
}
