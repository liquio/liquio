import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import { SelectEditorMode } from './SelectEditorMode';

describe('SelectEditorMode', () => {
  it('exposes accessible tab names and switches mode', () => {
    const onChange = vi.fn();
    renderWithTheme(<SelectEditorMode value="visual" onChange={onChange} />);
    expect(screen.getByRole('tab', { name: 'Visual editor' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'JSON editor' }));
    expect(onChange).toHaveBeenCalledWith('code');
  });

  it('disables the visual tab when there are errors', () => {
    renderWithTheme(<SelectEditorMode value="code" errors={[{}]} onChange={vi.fn()} />);
    expect(screen.getByRole('tab', { name: 'Visual editor' }).hasAttribute('disabled')).toBe(true);
  });

  it('keeps the icon test ids', () => {
    renderWithTheme(<SelectEditorMode value="visual" onChange={vi.fn()} />);
    expect(screen.getByTestId('FormatShapesIcon')).toBeTruthy();
    expect(screen.getByTestId('DataObjectIcon')).toBeTruthy();
  });
});
