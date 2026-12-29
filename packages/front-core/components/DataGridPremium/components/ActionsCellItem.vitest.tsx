import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { Tooltip } from '@mui/material';
import { describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import ActionsCellItem from './ActionsCellItem';

const icon = <span aria-hidden="true">*</span>;

describe('DataGridPremium ActionsCellItem', () => {
  it('is a button named by its label that works outside any table', () => {
    const onClick = vi.fn();
    renderWithTheme(<ActionsCellItem icon={icon} label="Delete" onClick={onClick} />);

    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button).not.toHaveTextContent('Delete');
    fireEvent.click(button);

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('does not call the handler when disabled', () => {
    const onClick = vi.fn();
    renderWithTheme(<ActionsCellItem icon={icon} label="Delete" onClick={onClick} disabled />);

    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button).toBeDisabled();
    fireEvent.click(button);

    expect(onClick).not.toHaveBeenCalled();
  });

  it('shows a surrounding tooltip and hands the ref to the button', async () => {
    const ref = React.createRef<HTMLButtonElement>();
    renderWithTheme(
      <Tooltip title="Delete the record">
        <ActionsCellItem ref={ref} icon={icon} label="Delete" />
      </Tooltip>
    );

    const button = screen.getByRole('button', { name: 'Delete' });
    expect(ref.current).toBe(button);
    fireEvent.mouseOver(button);

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Delete the record');
  });
});
