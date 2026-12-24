import { createHash } from 'node:crypto';

import { SqlReportsController } from './sql_reports';

interface Param {
  type: string;
  description: string;
  example: string | number;
}

interface Report {
  reportId: string;
  name: string;
  description: string;
  taskId?: number;
  params?: Record<string, Param>;
  sql: string;
}

const SQL_HASHES = {
  dueDateEventUpdate: '3af5f26b2c2d8e1560a6a0fa7f464727b03a2d392f15f3ba7d38d706aa4b25a5',
  processesWithErrors: 'c1479b034157398987eead69caceab53c596438a0f81450840678cb58c75d181',
  processesWithNoResult: '93c085d7bcadc8834101dc88ebb87ffc364c3a1d13467da1f9e224f83c90d666',
  committedWorkflowsTotal: '5e148469eb6ec9d4a8bf511ef216a118af040be4b67da3383a6d5c06974a4cd8',
  committedWorkflows: '75acfe5be405c8f119d264b76867342c8be5dd3926d521a74e12614a0377ce78',
  fopNoStatus: 'e06615361205ed5345b8e76d42610de0769a6af43a4dcde64fb6870987ab8b35',
  processDynamic: 'b2c027fa0c2592fc9004cc0ee8bf127b8184f8e45e10fe21067b3d625b7357e7',
};

describe('SqlReportsController.getAllSqlReports', () => {
  let reports: Report[];

  beforeAll(async () => {
    reports = (await new SqlReportsController({}).getAllSqlReports({}, {})) as Report[];
  });

  it('lists the reports without Cyrillic characters', () => {
    expect(JSON.stringify(reports)).not.toMatch(/\p{Script=Cyrillic}/u);
  });

  it('keeps report IDs, task IDs, parameter keys, types and examples', () => {
    const contract = reports.map(({ reportId, taskId, params = {} }) => [
      reportId,
      taskId,
      Object.entries(params).map(([key, { type, example }]) => [key, type, example]),
    ]);

    expect(contract).toEqual([
      ['dueDateEventUpdate', 8179, [['event_id', 'uuid', '05d02ea0-e0c4-11ec-8e46-874f929dce47']]],
      [
        'processesWithErrors',
        8090,
        [
          ['event_template_id', 'integer', 3004003],
          ['workflow_template_id', 'integer', 31534],
        ],
      ],
      [
        'processesWithNoResult',
        8179,
        [
          ['date_from', 'date', '2022-05-06'],
          ['date_to', 'date', '2022-05-07'],
          ['event_template_id', 'integer', 3004003],
          ['workflow_template_id', 'integer', 31534],
        ],
      ],
      ['committedWorkflowsTotal', undefined, []],
      [
        'committedWorkflows',
        undefined,
        [
          ['date_from', 'date', '2022-05-06'],
          ['date_to', 'date', '2022-05-07'],
        ],
      ],
      [
        'fopNoStatus',
        undefined,
        [
          ['created_at_from', 'date', '2022-05-06'],
          ['created_at_to', 'date', '2022-05-07'],
          ['document_template_id', 'integer', 12100],
        ],
      ],
      [
        'processDynamic',
        undefined,
        [
          ['time_step', 'string', 'day'],
          ['during_this_period', 'string', '1 month'],
          ['until_this_moment', 'date', 'now'],
        ],
      ],
    ]);
  });

  it('names the reports with the translation keys of the admin panel', () => {
    const names = Object.fromEntries(reports.map(({ reportId, name }) => [reportId, name]));

    expect(names).toEqual({
      dueDateEventUpdate: 'Set the event due date to "in 10 minutes"',
      processesWithErrors: 'List of processes with errors (construction processes as an example)',
      processesWithNoResult: 'Processes that passed an event without a result, for a period',
      committedWorkflowsTotal: 'Committed processes for all time',
      committedWorkflows: 'Committed processes for a period',
      fopNoStatus: 'Sole proprietor processes without a status',
      processDynamic: 'Process dynamics',
    });
  });

  it('describes every template ID parameter as a template ID', () => {
    const descriptions = reports.flatMap(({ params = {} }) =>
      Object.entries(params)
        .filter(([key]) => key.endsWith('_template_id'))
        .map(([key, { description }]) => [key, description]),
    );

    expect(descriptions).toHaveLength(5);
    for (const [key, description] of descriptions) {
      expect([key, description]).toEqual([
        key,
        { event_template_id: 'Event template ID', workflow_template_id: 'Process template ID', document_template_id: 'Document template ID' }[key],
      ]);
    }
  });

  it('describes the reports for a period as counting a period', () => {
    for (const id of ['committedWorkflows', 'processDynamic']) {
      const { description } = reports.find(({ reportId }) => reportId === id)!;

      expect(description).toContain('for a period');
      expect(description).not.toContain('all time');
    }
  });

  it('keeps the SQL of every report', () => {
    const hashes = Object.fromEntries(reports.map(({ reportId, sql }) => [reportId, createHash('sha256').update(sql).digest('hex')]));

    expect(hashes).toEqual(SQL_HASHES);
  });
});
