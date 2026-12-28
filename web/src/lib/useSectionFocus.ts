import { useEffect, useRef, type RefObject } from 'react';

/** A settings section opened by a link from elsewhere: brought into view, once its content is there, and lit up briefly. */
export function useSectionFocus(focus: boolean, ready: boolean): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!focus || done.current || !ready || !el) return;
    done.current = true;
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    el.classList.add('set-sec--flash');
    window.setTimeout(() => el.classList.remove('set-sec--flash'), 1800);
  }, [focus, ready]);
  return ref;
}
