import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ActivityList } from './activity-list';

/** Local time, so the tests never depend on the machine's time zone. */
const NOW = new Date(2026, 2, 10, 15, 0, 0);

interface Item {
  id: string;
  iso: string;
  title: string;
}

function item(id: string, date: Date, title: string): Item {
  return { id, iso: date.toISOString(), title };
}

const OLDER_DAY_HEADING = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
}).format(new Date(2026, 2, 1));

describe('ActivityList', () => {
  it('renders one labelled section per local day with heading, single list and preserved order', () => {
    const items: Item[] = [
      item('t1', new Date(2026, 2, 10, 14, 0), 'Hoje A'),
      item('t2', new Date(2026, 2, 10, 9, 0), 'Hoje B'),
      item('y1', new Date(2026, 2, 9, 23, 30), 'Ontem A'),
      item('o1', new Date(2026, 2, 1, 12, 0), 'Março A'),
    ];

    render(
      <ActivityList
        items={items}
        getKey={(entry) => entry.id}
        getIso={(entry) => entry.iso}
        now={NOW}
        renderItem={(entry) => <li>{entry.title}</li>}
      />,
    );

    const regions = screen.getAllByRole('region');
    expect(regions).toHaveLength(3);

    const expected = [
      { name: 'Hoje', titles: ['Hoje A', 'Hoje B'] },
      { name: 'Ontem', titles: ['Ontem A'] },
      { name: OLDER_DAY_HEADING, titles: ['Março A'] },
    ];
    const headingIds = new Set<string>();

    for (const [index, expectation] of expected.entries()) {
      const region = screen.getByRole('region', { name: expectation.name });
      expect(region).toBe(regions[index]);

      const heading = within(region).getByRole('heading', { level: 2, name: expectation.name });
      expect(heading.id).not.toBe('');
      expect(region).toHaveAttribute('aria-labelledby', heading.id);
      expect(headingIds.has(heading.id)).toBe(false);
      headingIds.add(heading.id);

      const lists = within(region).getAllByRole('list');
      expect(lists).toHaveLength(1);
      expect(
        within(lists[0]!)
          .getAllByRole('listitem')
          .map((entry) => entry.textContent),
      ).toEqual(expectation.titles);
    }
  });

  it('renders no section and no list when there are no items', () => {
    const { container } = render(
      <ActivityList
        items={[]}
        getKey={(entry: Item) => entry.id}
        getIso={(entry: Item) => entry.iso}
        now={NOW}
        renderItem={(entry: Item) => <li>{entry.title}</li>}
      />,
    );

    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(container.querySelector('ul')).toBeNull();
  });
});
