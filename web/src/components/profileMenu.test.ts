import { describe, expect, it } from 'vitest';
import { menuKeyNav } from './profileMenuNav';

describe('menuKeyNav', () => {
  it('wraps arrows and jumps with Home/End', () => {
    expect(menuKeyNav(0, 'ArrowUp', 4)).toBe(3);
    expect(menuKeyNav(3, 'ArrowDown', 4)).toBe(0);
    expect(menuKeyNav(1, 'ArrowDown', 4)).toBe(2);
    expect(menuKeyNav(1, 'End', 4)).toBe(3);
    expect(menuKeyNav(1, 'Home', 4)).toBe(0);
  });
  it('closes on Escape and ignores other keys', () => {
    expect(menuKeyNav(2, 'Escape', 4)).toBe('close');
    expect(menuKeyNav(1, 'x', 4)).toBeNull();
  });
});
