import { beforeEach, describe, expect, it, vi } from 'vitest';

import customEventAdapter from './CustomEventAdapter';

type Handler = (payload: { element: Record<string, unknown> }) => void;

interface DiagramInstance {
  get: (name: string) => unknown;
  destroy: () => void;
}

interface EventBusLike {
  on: (event: string, handler: Handler) => void;
  fire: (event: string, props?: unknown) => void;
}

type Handlers = Parameters<typeof customEventAdapter.modeler>[0];

// `diagram-js` ships no types in this repo; the module name is kept in a variable so the
// untyped package is loaded at runtime without a module declaration.
const diagramModule = 'diagram-js';

const createDiagram = async (handlers: Handlers) => {
  const { default: Diagram } = await import(/* @vite-ignore */ diagramModule);
  const connectAdapter = (eventBus: EventBusLike) =>
    customEventAdapter.init(handlers)(eventBus as never);
  connectAdapter.$inject = ['eventBus'];

  return new Diagram({
    modules: [{ __init__: ['connectAdapter'], connectAdapter: ['factory', connectAdapter] }]
  }) as DiagramInstance;
};

describe('CustomEventAdapter', () => {
  const onCreate = vi.fn();
  const onDelete = vi.fn();
  const onChange = vi.fn();
  const onSelect = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('describes a module that depends on the diagram-js core module', () => {
    const descriptor = customEventAdapter.modeler({}) as unknown as Record<string, unknown>;
    const [coreModule] = descriptor.__depends__ as Array<Record<string, unknown>>;

    expect(descriptor.__init__).toEqual(['CustomEventAdapter']);
    expect(coreModule.__init__).toEqual(expect.arrayContaining(['canvas']));
    expect(coreModule.eventBus).toBeDefined();
  });

  it('forwards shape lifecycle events from a real diagram to the handlers', async () => {
    const diagram = await createDiagram({ onCreate, onDelete, onChange, onSelect });
    const eventBus = diagram.get('eventBus') as EventBusLike;
    const element = { id: 'shape-1' };

    eventBus.fire('shape.added', { element });
    expect(onCreate).toHaveBeenCalledWith(element);

    eventBus.fire('shape.removed', { element });
    expect(onDelete).toHaveBeenCalledWith(element);

    diagram.destroy();
  });

  it('forwards change and click events fired through the adapter', async () => {
    const diagram = await createDiagram({ onCreate, onDelete, onChange, onSelect });
    const element = { id: 'shape-2' };

    customEventAdapter.fire('element.changed', { element });
    customEventAdapter.fire('element.click', { element });

    expect(onChange).toHaveBeenCalledWith(element);
    expect(onSelect).toHaveBeenCalledWith(element);
    expect(onCreate).not.toHaveBeenCalled();

    diagram.destroy();
  });

  it('ignores events whose handlers are not provided', async () => {
    const diagram = await createDiagram({ onChange });

    expect(() => customEventAdapter.fire('element.click', { element: { id: 'e' } })).not.toThrow();
    expect(onChange).not.toHaveBeenCalled();

    diagram.destroy();
  });
});
