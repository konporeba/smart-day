import { describe, expect, it } from 'vitest';
import { sameWord, twinsOf } from '@/lib/twins';
import { home, task } from './desk';

const have = (...titles: string[]) => titles.map((t) => task(t, home));
const found = (title: string, ...titles: string[]) => twinsOf(title, have(...titles)).map((t) => t.title);

describe('a task that is there already', () => {
  it('is found whatever its order, case, accents and small words', () => {
    expect(found('buy milk', 'Buy the milk')).toHaveLength(1);
    expect(found('zaplacic za prad', 'Zapłacić za prąd')).toHaveLength(1);
    expect(found('Library books: return', 'Return the library books')).toHaveLength(1);
    expect(found('Buy milk and bread', 'Buy milk')).toHaveLength(1);
  });
  it('is found when Polish words end differently', () => {
    expect(found('Zadzwoń do mamy', 'Zadzwonić do mamy')).toHaveLength(1);
    expect(found('Wysłać fakturę Kowalski', 'Wyślij faktury Kowalski')).toHaveLength(1);
    expect(found('Umówić wizytę u dentysty', 'Umów wizytę dentysta')).toHaveLength(1);
  });
  it('is not found when only the kind of task is the same', () => {
    expect(found('Call Anna', 'Call Marek')).toEqual([]);
    expect(
      found('Zadzwonić do klienta Nowak w sprawie faktury', 'Zadzwonić do klienta Lis w sprawie faktury'),
    ).toEqual([]);
    expect(found('Pay invoice 12', 'Pay invoice 13')).toEqual([]);
    expect(found('Buy milk', 'Buy milk, bread, eggs, butter and cheese')).toEqual([]);
    expect(found('do', 'do')).toEqual([]);
  });
  it('comes with the most alike first, and never as itself', () => {
    const [a, b] = have('Return the library books today', 'Return library books') as [
      ReturnType<typeof task>,
      ReturnType<typeof task>,
    ];
    expect(twinsOf('Return the library books', [a, b])).toEqual([b, a]);
    expect(twinsOf(b.title, [a, b], b.id)).toEqual([a]);
    expect(twinsOf('Notes', [task('Notes', home, { kind: 'note' })])).toEqual([]);
  });
  it('does not take short words for the same', () => {
    expect(sameWord('kot', 'kod')).toBe(false);
    expect(sameWord('mama', 'mamy')).toBe(true);
    expect(sameWord('praca', 'pranie')).toBe(false);
  });
});
