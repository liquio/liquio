import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { waitForAppSession } from './auth';
import { debug } from './debug';

async function importRegister(page: Page, filePath: string): Promise<void> {
  // Callers often get here right after login, while admin-front is still on its OAuth callback
  await waitForAppSession(page, 'http://localhost:8082');

  // The list page remounts its toolbar on every re-render, which drops an open import dialog,
  // so wait until the list has loaded and the page is quiet before clicking Import
  debug('importRegister: Navigating to registry page');
  const listLoaded = page.waitForResponse((r) => r.request().method() === 'GET' && /\/registers\?/.test(r.url()), { timeout: 30000 });
  listLoaded.catch((): null => null);
  await page.goto('http://localhost:8082/registry');
  await listLoaded;
  await page.waitForLoadState('networkidle', { timeout: 30000 });
  debug('importRegister: At registry page');

  const openButton = page.locator('button:has(img[alt="DownloadIcon"])');
  const dialog = page.getByRole('dialog');
  // Scoped to the dialog: the toolbar has its own "Import" buttons
  const confirmButton = dialog.getByRole('button', { name: 'Import', exact: true });

  const importStarted = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().includes('/register-proxy/admin/import/start'),
    { timeout: 60000 },
  );
  importStarted.catch((): null => null);
  // The page polls the status until the import ends, even after a re-render of the list has dropped the progress dialog
  const importFinished = page.waitForResponse(
    async (response) =>
      response.request().method() === 'GET' &&
      /\/register-proxy\/admin\/import\/[^/]+\/status/.test(response.url()) &&
      ['Imported', 'Failed'].includes((await response.json().catch((): null => null))?.data?.status),
    { timeout: 90000 },
  );
  importFinished.catch((): null => null);

  // Nothing is submitted until the confirmation click succeeds, so a lost dialog can be reopened
  debug('importRegister: Selecting the file and confirming the import');
  await expect(async () => {
    if (!(await confirmButton.isVisible())) {
      const [fileChooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), openButton.click({ timeout: 5000 })]);
      await fileChooser.setFiles(filePath, { timeout: 5000 });
    }
    // "Import" is enabled before the file has been read, and clicking it then imports nothing
    await dialog.getByRole('listitem').first().waitFor({ timeout: 2000 });
    await confirmButton.click({ timeout: 2000 });
  }).toPass({ timeout: 30000 });
  debug('importRegister: Import confirmed');

  const response = await importStarted;
  if (response.status() !== 200) {
    throw new Error(`Register import was refused with status ${response.status()}.`);
  }

  await importFinished;
  debug('importRegister: Import finished, closing the progress dialog');

  // The confirmation dialog has its own "Close" button, so wait until it is gone
  await expect(confirmButton).toBeHidden({ timeout: 10000 });
  // The progress dialog may already be gone; if it is still open, "Close" gets enabled once the page has the result
  const closeButton = dialog.getByRole('button', { name: 'Close', exact: true });
  await expect(async () => {
    if (await dialog.isVisible()) {
      await closeButton.click({ timeout: 2000 });
    }
    await expect(dialog).toBeHidden({ timeout: 2000 });
  }).toPass({ timeout: 10000 });
  debug('importRegister: Modal closed');
}

export { importRegister };
