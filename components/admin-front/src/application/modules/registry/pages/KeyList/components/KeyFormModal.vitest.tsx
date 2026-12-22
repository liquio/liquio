import React from 'react';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import KeyFormModal from './KeyFormModal';

const { schemaFormProps } = vi.hoisted(() => ({
  schemaFormProps: vi.fn()
}));

vi.mock('react-translate', () => ({
  translate: () => (Component: React.ComponentType<Record<string, unknown>>) => (props: Record<string, unknown>) => (
    <Component {...props} t={(key: string) => key} />
  )
}));
vi.mock('react-redux', () => ({
  connect: () => (Component: React.ComponentType<Record<string, unknown>>) => (props: Record<string, unknown>) => (
    <Component {...props} registryKeyList={{ data: {} }} actions={{ getAllRegistersKeys: vi.fn() }} />
  )
}));
vi.mock('components/JsonSchema', () => ({
  SchemaForm: (props: Record<string, unknown>) => {
    schemaFormProps(props);
    return null;
  },
  handleChangeAdapter: () => () => null,
  validateData: () => []
}));
vi.mock('services/processList', () => ({ default: { hasOrSet: async () => [] } }));
vi.mock('application/actions/registry', () => ({ getAllRegistersKeys: vi.fn() }));
vi.mock('./KeySelect', () => ({ default: () => null }));

const renderModal = (type?: string) => {
  const onClose = vi.fn();
  render(<KeyFormModal open={true} registerId="1" type={type} onClose={onClose} />);
  return { onClose, props: schemaFormProps.mock.lastCall?.[0] };
};

describe('KeyFormModal', () => {
  beforeEach(() => {
    schemaFormProps.mockReset();
  });

  it('keeps the window open when a code editor of the full form closes', () => {
    const { props } = renderModal();

    expect(props.onClose).toBeUndefined();
  });

  it.each(['json', 'stringify', 'indexSearch', 'toExport'])(
    'closes the window together with the %s editor',
    (type) => {
      const { onClose, props } = renderModal(type);

      expect(props.onClose).toBe(onClose);
    }
  );
});
