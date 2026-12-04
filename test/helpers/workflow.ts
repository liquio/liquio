import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { waitForAppSession } from './auth';
import { debug } from './debug';

async function importWorkflow(page: Page, filePath: string, isTest = false, isOverwrite = false): Promise<void> {
  const url = isTest ? 'http://localhost:8082/workflow' : 'http://localhost:8082/workflow_test';

  // Callers often get here right after login, while admin-front is still on its OAuth callback
  await waitForAppSession(page, 'http://localhost:8082');

  // The list page remounts its toolbar on every re-render, which drops an open import dialog,
  // so wait until the list has loaded and the page is quiet before clicking Import
  debug('importWorkflow: Navigating to workflows page');
  const listLoaded = page.waitForResponse((r) => r.request().method() === 'GET' && /\/workflows\?.*\bpage=\d+/.test(r.url()), {
    timeout: 30000,
  });
  await page.goto(url);
  await listLoaded;
  await page.waitForLoadState('networkidle');
  debug('importWorkflow: At workflows page');

  const importButton = page.locator('button:has(img[alt="import workflow icon"])');
  const dialog = page.getByRole('dialog');
  debug('importWorkflow: Opening the import dialog');
  await expect(async () => {
    if (!(await dialog.isVisible())) await importButton.click();
    await expect(dialog).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30000 });
  debug('importWorkflow: Import confirmation dialog appeared');

  const [fileChooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Yes' }).click()]);
  debug('importWorkflow: File chooser opened');

  // The import is only done once the server accepted it (the first request for an existing
  // workflow is rejected until the overwrite is confirmed). Without waiting for that, a caller
  // navigating away right after a new workflow's import aborts the upload.
  const importAccepted = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().includes('/bpmn-workflows/import') && response.status() < 300,
    { timeout: 60000 },
  );
  importAccepted.catch((): null => null);

  await fileChooser.setFiles(filePath);
  debug('importWorkflow: File selected');

  // Wait for the outcome: a success toast (new workflow) or the overwrite dialog (existing one).
  // `isVisible()` doesn't wait, so wait for either of them explicitly.
  const successToast = page.locator('text="Service import completed successfully"');
  const overwriteDialog = page.locator('div[role="dialog"]:has-text("already exists")');
  await successToast.or(overwriteDialog).first().waitFor({ timeout: 30000 });

  if (await successToast.isVisible()) {
    await importAccepted;
    debug('importWorkflow: Success toast appeared, import completed');
    return;
  }

  if (await overwriteDialog.isVisible()) {
    debug('importWorkflow: Overwrite confirmation dialog appeared');
    if (isOverwrite) {
      debug('importWorkflow: Clicking "Yes" to overwrite');
      await overwriteDialog.locator('button[aria-label="Yes"]').click();
      debug('importWorkflow: Clicked "Yes" to overwrite');
    } else {
      throw new Error('Workflow already exists but isOverwrite is false. Add isOverwrite=true to allow overwriting.');
    }
  }

  await importAccepted;
  debug('importWorkflow: Import accepted by the server');

  // Wait for network to be idle to ensure import/overwrite is complete
  await page.waitForLoadState('networkidle');
  debug('importWorkflow: Import complete');
}

export { importWorkflow };
