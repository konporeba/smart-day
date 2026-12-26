import { describe, expect, it } from 'vitest';
import { displayName, iconFor } from '@/lib/list-icons';

describe('icons for lists and tags', () => {
  it('shows a name without the emoji in front', () => {
    expect(displayName('🎯 WORK')).toBe('WORK');
    expect(displayName('👨‍🎓 - Studia')).toBe('Studia');
    expect(displayName('🛠️Repairs')).toBe('Repairs');
    expect(displayName('Plan 2027 🎉')).toBe('Plan 2027 🎉');
    expect(displayName('🎯')).toBe('🎯');
    expect(displayName('2027 goals')).toBe('2027 goals');
  });
  it('takes the picked icon first, then the emoji, then the words', () => {
    expect(iconFor({ name: '🏡 Work', icon: 'rocket' }, 'list')).toBe('rocket');
    expect(iconFor({ name: '🏡 Work', icon: null }, 'list')).toBe('home');
    expect(iconFor({ name: 'Work', icon: '🎨' }, 'list')).toBe('palette');
    expect(iconFor({ name: 'Work' }, 'list')).toBe('briefcase');
    expect(iconFor({ name: '👨‍🎓 X' }, 'tag')).toBe('graduationCap');
  });
  it('reads Polish names too', () => {
    expect(iconFor({ name: 'Zakupy' }, 'list')).toBe('shoppingCart');
    expect(iconFor({ name: 'dom' }, 'tag')).toBe('home');
    expect(iconFor({ name: 'Zdrowie' }, 'list')).toBe('heart');
  });
  it('gives habits an interface icon as well', () => {
    const icon = (name: string, emoji?: string) => iconFor({ name, icon: emoji }, 'habit');
    expect(icon('Languages', '🗣️')).toBe('languages');
    expect(icon('Drink Water', '💧')).toBe('droplets');
    expect(icon('Reduce Screen Time', '📵')).toBe('phoneOff');
    expect(icon('Drink water')).toBe('droplets');
    expect(icon('Qwerty')).toBe('leaf');
  });
  it('has a plain icon for everything else', () => {
    expect(iconFor({ name: 'Qwerty' }, 'list')).toBe('list');
    expect(iconFor({ name: 'Qwerty' }, 'note')).toBe('notes');
    expect(iconFor({ name: 'qwerty', icon: '🦄' }, 'tag')).toBe('hash');
  });
});
