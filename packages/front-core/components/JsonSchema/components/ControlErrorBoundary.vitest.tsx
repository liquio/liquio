import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ControlErrorBoundary from './ControlErrorBoundary';

const Boom = () => {
  throw new Error('boom');
};

describe('ControlErrorBoundary', () => {
  it('contains a throwing child, keeps siblings and logs control and path', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <div>
        <ControlErrorBoundary path="step.field" control="Textarea" resetKey="a">
          <Boom />
        </ControlErrorBoundary>
        <span>sibling</span>
      </div>,
    );

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByText('sibling')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith(
      'Form control failed to render',
      expect.objectContaining({ control: 'Textarea', path: 'step.field' }),
    );
    spy.mockRestore();
  });

  it('retries when resetKey changes', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(
      <ControlErrorBoundary path="p" control="C" resetKey="a">
        <Boom />
      </ControlErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();

    rerender(
      <ControlErrorBoundary path="p" control="C" resetKey="b">
        <span>ok</span>
      </ControlErrorBoundary>,
    );
    expect(screen.getByText('ok')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    spy.mockRestore();
  });
});
