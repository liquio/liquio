import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from '../../../../testHelpers/renderWithTheme';
import ChangeEvent from '../../ChangeEvent';
import CheckboxGroup from '.';

vi.mock('helpers/configLoader', () => ({
  getConfig: () => ({ application: { environment: 'test' } }),
  loadConfig: async () => ({})
}));

vi.mock('detect-browser', () => ({ detect: () => ({ name: 'chrome' }) }));
// Records where the group is put
const placed = vi.hoisted(() => vi.fn());
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ position, children }: { position: unknown; children: React.ReactNode }) => {
    placed(position);
    return <div>{children}</div>;
  }
}));

const items = [{ id: 'yes', title: 'Private house' }];

const Controlled = (props: Record<string, unknown>) => {
  const [value, setValue] = React.useState<Array<string | number> | null>(null);

  return (
    <CheckboxGroup
      {...props}
      secondary={true}
      items={items}
      value={value}
      path={['flag']}
      rootDocument={{ data: {} }}
      onChange={(next: unknown) =>
        setValue((next instanceof ChangeEvent ? next.data : next) as Array<string | number>)
      }
    />
  );
};

describe('secondary checkbox group without positions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['wide', 1400],
    ['medium', 800],
    ['narrow', 400]
  ])('is shown and can be ticked in a %s window', (_name, width) => {
    vi.stubGlobal('innerWidth', width);
    renderWithTheme(<Controlled />);
    const checkbox = screen.getByRole('checkbox', { name: /private house/i });

    fireEvent.click(checkbox);

    expect(checkbox).toBeChecked();
  });

  const defaults = {
    position: { top: { lg: -80, md: -134, xs: -65 } },
    activePosition: { top: { lg: -122, md: -213, xs: -144 } },
    indexInfoHeight: { lg: 38, md: 38, xs: 38 },
    errorTextHeight: { lg: 41, md: 20, xs: 20 }
  };
  const given = {
    position: { top: { lg: -1, md: -2, xs: -3 } },
    activePosition: { top: { lg: -4, md: -5, xs: -6 } },
    indexInfoHeight: { lg: 7, md: 8, xs: 9 },
    errorTextHeight: { lg: 10, md: 11, xs: 12 }
  };

  // Unticked, then ticked; with an error of the parent, which uses `errorTextHeight`
  const positions = (props: Record<string, unknown>) => {
    const view = renderWithTheme(<Controlled {...props} errors={[{ path: 'a.building' }]} />);
    const unticked = placed.mock.lastCall?.[0];
    fireEvent.click(screen.getByRole('checkbox', { name: /private house/i }));
    const ticked = placed.mock.lastCall?.[0];
    view.unmount();
    return [unticked, ticked];
  };

  it.each([
    ['wide', 1400],
    ['medium', 800],
    ['narrow', 400]
  ])('takes the default positions unless given others, %s window', (_name, width) => {
    vi.stubGlobal('innerWidth', width);

    const without = positions({});

    expect(without).toEqual(positions(defaults));
    const own = positions(given);
    expect(own[0]).not.toEqual(without[0]);
    expect(own[1]).not.toEqual(without[1]);
  });
});
