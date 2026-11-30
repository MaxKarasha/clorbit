// Keyboard model of the profile menu: arrows wrap, Home/End jump, Escape closes.
export function menuKeyNav(index: number, key: string, count: number): number | 'close' | null {
  if (count <= 0) return key === 'Escape' ? 'close' : null;
  switch (key) {
    case 'ArrowDown': return (index + 1) % count;
    case 'ArrowUp': return (index - 1 + count) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    case 'Escape': return 'close';
    default: return null;
  }
}
