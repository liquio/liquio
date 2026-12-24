import { describe, expect, it } from 'vitest';

import adminUk from '../../../components/admin-front/src/application/translation/uk-UA';
import de from './de-DE';
import en from './en-GB';
import fr from './fr-FR';
import nl from './nl-NL';
import uk from './uk-UA';

// The server's SQL report names are the translation keys on the statistics page
const reportNames = [
  'Set the event due date to "in 10 minutes"',
  'List of processes with errors (construction processes as an example)',
  'Processes that passed an event without a result, for a period',
  'Committed processes for all time',
  'Committed processes for a period',
  'Sole proprietor processes without a status',
  'Process dynamics'
];

const sections: [string, Record<string, string>][] = [
  ['uk-UA', uk.StatisticsPage],
  ['en-GB', en.StatisticsPage],
  ['de-DE', de.StatisticsPage],
  ['fr-FR', fr.StatisticsPage],
  ['nl-NL', nl.StatisticsPage],
  ['admin-front uk-UA', adminUk.StatisticsPage]
];

describe.each(sections)('StatisticsPage of %s', (_file, section) => {
  it.each(reportNames)('has a text for the report "%s"', (name) => {
    expect(section[name]?.trim()).toBeTruthy();
  });

  it('has no Cyrillic keys', () => {
    expect(Object.keys(section).filter((key) => /\p{Script=Cyrillic}/u.test(key))).toEqual([]);
  });
});
