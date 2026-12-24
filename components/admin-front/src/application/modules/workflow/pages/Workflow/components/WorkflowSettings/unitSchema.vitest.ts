import { describe, expect, it } from 'vitest';
import enGB from 'core/translation/en-GB';
import ukUA from 'application/translation/uk-UA';
import unitSchema from './unitSchema';

describe('workflow unit settings', () => {
  it.each([
    [enGB, 'Personal'],
    [ukUA, 'Персональний']
  ])('translates the personal flag label', (translation, expected) => {
    const t = (key: string) => (translation.WorkflowAdminPage as unknown as Record<string, string>)[key];

    expect(unitSchema({ t }).properties.data.properties.isPersonal.description).toBe(expected);
  });
});
