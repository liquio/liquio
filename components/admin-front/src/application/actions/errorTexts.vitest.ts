import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from 'services/api';
import enGB from 'core/translation/en-GB';
import ukUA from 'application/translation/uk-UA';
import { getPaymentInfo } from 'actions/task';
import { saveUnit } from 'actions/units';

vi.mock('services/api', () => ({ put: vi.fn(), post: vi.fn() }));
vi.mock('core/helpers/configLoader', () => ({ getConfig: () => ({ application: { environment: 'test' } }), loadConfig: async () => ({}) }));

type PopUp = Error & { data?: Record<string, unknown>; details?: string };

const popUp = (dispatch: ReturnType<typeof vi.fn>): PopUp => dispatch.mock.calls[0][0].payload;

describe('saveUnit errors', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the translated conflict text when the members changed', async () => {
    vi.mocked(api.put).mockRejectedValue(new Error("Can't save - conflicts in fields: members."));
    const dispatch = vi.fn();

    await saveUnit({ id: 1 })(dispatch);

    expect(popUp(dispatch).message).toBe('FailSavingUnitMembersConflict');
    expect(popUp(dispatch).details).toBeUndefined();
    expect(enGB.Errors.FailSavingUnitMembersConflict).toContain('users');
    expect(ukUA.Errors.FailSavingUnitMembersConflict).toBeTruthy();
  });

  it('keeps the server text for another error', async () => {
    vi.mocked(api.put).mockRejectedValue(new Error('Server says no'));
    const dispatch = vi.fn();

    await saveUnit({ id: 1 })(dispatch);

    expect(popUp(dispatch).message).toBe('FailSavingUnit');
    expect(popUp(dispatch).details).toBe('Server says no');
  });
});

describe('payment provider errors', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    [
      { errorMessage: 'Declined', fieldErrors: [{ errorMessage: 'bad phone' }, { errorMessage: 'bad sum' }] },
      'Declined - bad phone\nbad sum'
    ],
    [{ errorMessage: 'Declined' }, 'Declined'],
    [{ code: 7 }, '{"code":7}']
  ])('passes the provider text to the translated pop-up %#', async (response, providerText) => {
    vi.mocked(api.post).mockRejectedValue(new Error(JSON.stringify(response)));
    const dispatch = vi.fn();

    await getPaymentInfo(1, {})(dispatch);

    expect(popUp(dispatch).message).toBe('PaymentProviderError');
    expect(popUp(dispatch).data).toEqual({ message: providerText });
    expect(enGB.Errors.PaymentProviderError).toContain('{{message}}');
    expect(ukUA.Errors.PaymentProviderError).toContain('{{message}}');
  });
});
