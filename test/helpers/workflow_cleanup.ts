import { execFileSync } from 'child_process';
import { request } from '@playwright/test';
import { debug } from './debug';

const ADMIN_API_URL = 'http://localhost:8102';

// The cleanup needs the local compose stack (`docker compose exec postgres`), as the cabinet specs do.
// The `bpmn` database has no foreign keys to `workflows`, so the delete order below was taken from the
// tables with `workflow_id` / `document_id` columns (information_schema), children first.
const DELETE_PROCESSES_SQL = `
BEGIN;
CREATE TEMP TABLE wf_ids ON COMMIT DROP AS SELECT id::text AS id FROM workflows WHERE workflow_template_id = :'tid';
CREATE TEMP TABLE doc_ids ON COMMIT DROP AS SELECT document_id::text AS id FROM tasks WHERE workflow_id::text IN (SELECT id FROM wf_ids) AND document_id IS NOT NULL
  UNION SELECT document_id::text FROM events WHERE workflow_id::text IN (SELECT id FROM wf_ids) AND document_id IS NOT NULL;
DELETE FROM additional_data_signatures WHERE document_id::text IN (SELECT id FROM doc_ids);
DELETE FROM custom_logs WHERE document_id::text IN (SELECT id FROM doc_ids);
DELETE FROM document_attachments WHERE document_id::text IN (SELECT id FROM doc_ids);
DELETE FROM document_signature_rejections WHERE document_id::text IN (SELECT id FROM doc_ids);
DELETE FROM document_signatures WHERE document_id::text IN (SELECT id FROM doc_ids);
DELETE FROM payment_checkouts WHERE document_id::text IN (SELECT id FROM doc_ids);
DELETE FROM payment_transactions WHERE document_id::text IN (SELECT id FROM doc_ids) OR workflow_id::text IN (SELECT id FROM wf_ids);
DELETE FROM user_inboxes WHERE document_id::text IN (SELECT id FROM doc_ids);
DELETE FROM document_signature_removal_history WHERE document_id::text IN (SELECT id FROM doc_ids) OR workflow_id::text IN (SELECT id FROM wf_ids);
DELETE FROM signature_removal_history WHERE document_id::text IN (SELECT id FROM doc_ids) OR workflow_id::text IN (SELECT id FROM wf_ids);
DELETE FROM tasks WHERE workflow_id::text IN (SELECT id FROM wf_ids);
DELETE FROM events WHERE workflow_id::text IN (SELECT id FROM wf_ids);
DELETE FROM gateways WHERE workflow_id::text IN (SELECT id FROM wf_ids);
DELETE FROM documents WHERE id::text IN (SELECT id FROM doc_ids);
DELETE FROM workflow_debug WHERE workflow_id::text IN (SELECT id FROM wf_ids);
DELETE FROM workflow_errors WHERE workflow_id::text IN (SELECT id FROM wf_ids);
DELETE FROM workflow_restarts WHERE workflow_id::text IN (SELECT id FROM wf_ids);
WITH d AS (DELETE FROM workflows WHERE id::text IN (SELECT id FROM wf_ids) RETURNING 1) SELECT 'deleted=' || count(*) FROM d;
COMMIT;
`;

const COUNT_LEFTOVERS_SQL = `
SELECT (SELECT count(*) FROM workflow_templates WHERE id = :'tid') || ',' ||
       (SELECT count(*) FROM workflows WHERE workflow_template_id = :'tid');
`;

// The template id goes in as a psql variable through stdin, never spliced into the SQL.
function runPsql(sql: string, templateId: string): string {
  return execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', 'sh', '-c', 'psql -U "$POSTGRES_USER" -d bpmn -At -q -v ON_ERROR_STOP=1 -v tid="$1"', 'sh', templateId],
    { input: sql, stdio: 'pipe', encoding: 'utf8' },
  );
}

/**
 * Deletes the process instances (and their tasks, documents, events, ...) of a workflow template directly in the database.
 * admin-api has no API for it, and it refuses to delete a template while an instance exists.
 *
 * @param templateId - Workflow template id
 * @returns Number of deleted `workflows` rows
 */
export function deleteWorkflowProcesses(templateId: string): number {
  const out = runPsql(DELETE_PROCESSES_SQL, templateId);
  const match = /deleted=(\d+)/.exec(out);
  const count = match ? Number(match[1]) : 0;
  debug(`deleteWorkflowProcesses: Deleted ${count} process(es) of template ${templateId}`);
  return count;
}

/**
 * Deletes a workflow template (with its task, document, event and gateway templates) through admin-api.
 *
 * @param id - Workflow template id
 * @param token - Admin token
 * @throws If admin-api answers with anything but 2xx or 404
 */
export async function deleteWorkflowTemplate(id: string, token: string): Promise<void> {
  const context = await request.newContext();
  try {
    const response = await context.delete(`${ADMIN_API_URL}/workflows/${id}`, { headers: { token } });
    if (!response.ok() && response.status() !== 404) {
      throw new Error(`Deleting workflow template ${id} failed with ${response.status()}: ${await response.text()}`);
    }
  } finally {
    await context.dispose();
  }
}

/**
 * Checks that neither the template nor its process instances are left in the database.
 *
 * @param templateId - Workflow template id
 * @throws If any row is left
 */
export function assertWorkflowRemoved(templateId: string): void {
  const [templates, processes] = runPsql(COUNT_LEFTOVERS_SQL, templateId).trim().split(',');
  if (templates !== '0' || processes !== '0') {
    throw new Error(`Workflow ${templateId} left data behind: ${templates} template(s), ${processes} process(es)`);
  }
}
