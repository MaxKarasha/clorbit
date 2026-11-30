// Zoom and pan of an SVG through its viewBox: wheel zooms at the cursor, dragging moves, fit shows the whole box.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export interface Box { x: number; y: number; w: number; h: number }

export interface ViewBox {
  vb: Box;
  /** Screen pixels per map unit. */
  scale: number;
  zoomIn(): void;
  zoomOut(): void;
  fit(): void;
  /** True right after a drag, so the click that ends it is not taken as a click on a star. */
  wasDrag(): boolean;
  dragging: boolean;
}

function fitted(box: Box, w: number, h: number): Box {
  const ar = w > 0 && h > 0 ? w / h : 1.6;
  let bw = box.w;
  let bh = box.h;
  if (bw / bh < ar) bw = bh * ar;
  else bh = bw / ar;
  return { x: box.x - (bw - box.w) / 2, y: box.y - (bh - box.h) / 2, w: bw, h: bh };
}

export function useViewBox(ref: RefObject<SVGSVGElement | null>, box: Box, zoomable = true): ViewBox {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [vb, setVb] = useState<Box>(box);
  const [dragging, setDragging] = useState(false);
  const vbRef = useRef(vb);
  vbRef.current = vb;
  const dragRef = useRef<{ x: number; y: number; vb: Box; moved: boolean } | null>(null);
  const draggedAt = useRef(0);

  // Track the element's size; refit when the box or the size changes.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  const boxKey = `${box.x}|${box.y}|${box.w}|${box.h}`;
  useEffect(() => {
    setVb(fitted(box, size.w, size.h));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxKey, size.w, size.h]);

  const zoomAt = useCallback(
    (f: number, cx?: number, cy?: number) => {
      const el = ref.current;
      if (!el) return;
      const W = el.clientWidth || 1;
      const H = el.clientHeight || 1;
      const v = vbRef.current;
      const px = v.x + ((cx ?? W / 2) / W) * v.w;
      const py = v.y + ((cy ?? H / 2) / H) * v.h;
      const nw = Math.min(Math.max(v.w * f, 150), fitted(box, W, H).w * 3);
      const k = nw / v.w;
      setVb({ x: px - (px - v.x) * k, y: py - (py - v.y) * k, w: nw, h: v.h * k });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ref, boxKey],
  );

  useEffect(() => {
    const el = ref.current;
    if (!el || !zoomable) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      dragRef.current = { x: e.clientX, y: e.clientY, vb: vbRef.current, moved: false };
    };
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.abs(dx) + Math.abs(dy) > 3) {
        d.moved = true;
        setDragging(true);
      }
      if (d.moved) {
        const W = el.clientWidth || 1;
        const H = el.clientHeight || 1;
        setVb({ ...d.vb, x: d.vb.x - (dx * d.vb.w) / W, y: d.vb.y - (dy * d.vb.h) / H });
      }
    };
    const up = () => {
      if (dragRef.current?.moved) draggedAt.current = performance.now();
      dragRef.current = null;
      setDragging(false);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [ref, zoomable, zoomAt]);

  return {
    vb,
    scale: size.w ? size.w / vb.w : 1,
    zoomIn: () => zoomAt(0.7),
    zoomOut: () => zoomAt(1 / 0.7),
    fit: () => setVb(fitted(box, ref.current?.clientWidth ?? 0, ref.current?.clientHeight ?? 0)),
    wasDrag: () => performance.now() - draggedAt.current < 250,
    dragging,
  };
}
