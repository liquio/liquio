import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from 'core/helpers/configLoader';
import { createRoot } from 'react-dom/client';

vi.mock('core/helpers/configLoader', () => ({ loadConfig: vi.fn() }));
vi.mock('react-dom/client', () => ({ createRoot: vi.fn() }));
vi.mock('serviceWorker', () => ({ register: vi.fn(), unregister: vi.fn() }));
vi.mock('App', () => ({ default: function MockApp() { return null; } }));

const mockedLoadConfig = vi.mocked(loadConfig);
const mockedCreateRoot = vi.mocked(createRoot);

const CONFIG = { application: { environment: 'development', name: 'X' } };

describe('index (entry)', () => {
  let root: HTMLDivElement;
  let render: ReturnType<typeof vi.fn>;

  const runEntry = async () => {
    vi.resetModules();
    await import('./index');
  };

  beforeEach(() => {
    root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
    render = vi.fn();
    mockedCreateRoot.mockReset().mockReturnValue({ render, unmount: vi.fn() } as never);
    mockedLoadConfig.mockReset().mockResolvedValue(CONFIG as never);
    document.title = '';
  });

  afterEach(() => {
    root.remove();
    vi.restoreAllMocks();
  });

  it('reports a config failure with the error text', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockedLoadConfig.mockRejectedValue(new Error('boom'));
    await runEntry();
    await vi.waitFor(() => expect(root.textContent).toContain('Failed to load application configuration'));
    expect(root.textContent).toContain('Error: boom');
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    expect(consoleError.mock.calls[0][0]).toContain('(config)');
    expect(render).not.toHaveBeenCalled();
  });

  it('reports an application failure when the App module throws', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render.mockImplementation(() => {
      throw new TypeError('chunk');
    });
    await runEntry();
    await vi.waitFor(() => expect(root.textContent).toContain('Failed to load the application'));
    expect(root.textContent).not.toContain('configuration');
    expect(root.textContent).toContain('TypeError: chunk');
    expect(consoleError.mock.calls[0][0]).toContain('(app)');
  });

  it('renders the error message as text, not markup', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockedLoadConfig.mockRejectedValue(new Error('<img src=x onerror=alert(1)>'));
    await runEntry();
    await vi.waitFor(() => expect(root.textContent).toContain('<img src=x onerror=alert(1)>'));
    expect(root.querySelector('img')).toBeNull();
  });

  it('renders App and sets the title on success', async () => {
    await runEntry();
    await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(1));
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(document.title).toBe('X');
  });
});
