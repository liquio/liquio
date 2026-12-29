import { test, expect } from '@playwright/test';
import type { Locator, Page, Response } from '@playwright/test';

import { ensureAtLoginPage, loginWithPersonalKey, setupLogging, waitForAppSession } from './helpers';

const ADMIN_URL = 'http://localhost:8082';
const CATEGORIES_URL = `${ADMIN_URL}/workflow/categories`;

const NOISE = /fonts\.googleapis|Failed to load resource/;

const isCreate = (r: Response) => r.request().method() === 'POST' && /\/workflows\/categories$/.test(r.url());
const isUpdate = (r: Response) => r.request().method() === 'PUT' && /\/workflows\/categories\/\d+$/.test(r.url());
const isList = (r: Response) => r.request().method() === 'GET' && /\/workflows\/categories\?/.test(r.url());

// Collects console and page errors
function watch(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  return { relevant: () => errors.filter((e) => !NOISE.test(e)) };
}

const item = (page: Page, name: string) => page.getByRole('treeitem', { name }).first();
// A parent item's subtree contains its children, so the first drop target inside is its own row
const row = (page: Page, name: string) => item(page, name).locator('[data-testid^="category-drop-"]').first();
const handle = (page: Page, name: string) => row(page, name).getByRole('button', { name: 'Drag to move' });
const menuButton = (page: Page, name: string) => row(page, name).getByRole('button', { name: 'Edit', exact: true });

// dnd-kit PointerSensor needs real pointer events and a 5 px activation distance
async function dragTo(page: Page, from: Locator, target: Locator) {
  await from.scrollIntoViewIfNeeded();
  const start = await from.boundingBox();
  const x = start!.x + start!.width / 2;
  const y = start!.y + start!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(50);
  await page.mouse.move(x + 10, y + 10, { steps: 5 });
  const to = await target.boundingBox();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 15 });
  await page.mouse.up();
}

async function dragAndWaitForUpdate(page: Page, from: Locator, target: Locator) {
  const [response] = await Promise.all([page.waitForResponse(isUpdate), dragTo(page, from, target)]);
  expect(response.status()).toBe(200);
  return response.request().postDataJSON();
}

async function openMenuItem(page: Page, name: string, menuItem: string) {
  await menuButton(page, name).click();
  await page.getByRole('menuitem', { name: menuItem, exact: true }).click();
}

async function deleteCategory(page: Page, name: string) {
  await openMenuItem(page, name, 'Delete');
  await expect(page.getByRole('treeitem', { name })).toHaveCount(0);
}

test.describe.serial('Workflow categories page', () => {
  test.setTimeout(5 * 60 * 1000);

  test('create, drag-and-drop reparenting, move dialog, rename and delete', async ({ page }) => {
    await setupLogging(page);
    const watcher = watch(page);

    await page.goto('http://localhost:8082/');
    await ensureAtLoginPage(page);
    await loginWithPersonalKey(page, '../config/admin.p12', 'admin');
    await waitForAppSession(page, ADMIN_URL);

    const reload = async () => {
      const [list] = await Promise.all([page.waitForResponse(isList, { timeout: 30_000 }), page.goto(CATEGORIES_URL)]);
      expect(list.ok()).toBeTruthy();
      await expect(page.getByRole('button', { name: 'Create', exact: true })).toBeVisible();
      // Without categories the tree has no height, so only require it in the DOM
      await expect(page.getByRole('tree')).toBeAttached();
    };

    const suffix = Date.now();
    const parent = `E2E parent ${suffix}`;
    const child = `E2E child ${suffix}`;
    const renamed = `E2E renamed ${suffix}`;
    let childName = child;

    await reload();
    await expect(page.getByRole('button', { name: 'Create', exact: true })).toBeVisible();
    const topLevel = page.getByTestId('category-drop-top-level');
    await expect(topLevel).toBeVisible();

    const create = async (name: string) => {
      const [response] = await Promise.all([
        page.waitForResponse(isCreate),
        (async () => {
          await page.getByPlaceholder('Name', { exact: true }).fill(name);
          await page.getByRole('button', { name: 'Create', exact: true }).click();
        })(),
      ]);
      expect(response.ok()).toBeTruthy();
      return (await response.json()).data.id as number;
    };

    try {
      const parentId = await create(parent);
      await create(child);
      await expect(page.getByRole('treeitem', { name: parent })).toHaveCount(1);
      await expect(page.getByRole('treeitem', { name: child })).toHaveCount(1);

      // Drag under another category
      const nested = page.getByRole('treeitem', { name: parent }).first().getByRole('treeitem', { name: child });
      let body = await dragAndWaitForUpdate(page, handle(page, child), row(page, parent));
      expect(body.parentId).toBe(parentId);
      expect(body.name).toBe(child);
      await expect(nested).toBeVisible();

      await reload();
      await expect(nested).toBeVisible();

      // Invalid target: a category cannot be dropped onto its own descendant
      const updates: string[] = [];
      const onRequest = (r: { method(): string; url(): string }) => {
        if (r.method() === 'PUT' && /\/workflows\/categories\/\d+$/.test(r.url())) updates.push(r.url());
      };
      page.on('request', onRequest);
      await dragTo(page, handle(page, parent), row(page, child));
      await page.waitForTimeout(1000);
      page.off('request', onRequest);
      expect(updates).toEqual([]);
      await expect(nested).toBeVisible();

      // Drag to the top level
      body = await dragAndWaitForUpdate(page, handle(page, child), topLevel);
      expect(body.parentId).toBe(0);
      await expect(nested).toHaveCount(0);
      await expect(page.getByRole('treeitem', { name: child })).toHaveCount(1);

      await reload();
      await expect(nested).toHaveCount(0);
      await expect(page.getByRole('treeitem', { name: child })).toHaveCount(1);

      // Move dialog
      await openMenuItem(page, child, 'Move');
      await page.getByRole('combobox', { name: 'Parent category' }).click();
      await page.getByRole('option', { name: parent, exact: true }).click();
      const [moved] = await Promise.all([page.waitForResponse(isUpdate), page.getByRole('button', { name: 'Save', exact: true }).click()]);
      expect(moved.status()).toBe(200);
      await expect(nested).toBeVisible();

      await reload();
      await expect(nested).toBeVisible();

      // Rename keeps the parent
      await openMenuItem(page, child, 'Edit');
      await page.getByRole('dialog').getByRole('textbox').fill(renamed);
      const [saved] = await Promise.all([page.waitForResponse(isUpdate), page.getByRole('button', { name: 'Save', exact: true }).click()]);
      expect(saved.status()).toBe(200);
      childName = renamed;

      await reload();
      await expect(page.getByRole('treeitem', { name: parent }).first().getByRole('treeitem', { name: renamed })).toBeVisible();
    } finally {
      // Remove whatever this run created, children first
      await reload().catch((): void => undefined);
      for (const name of [childName, child, parent]) {
        if ((await page.getByRole('treeitem', { name }).count()) > 0) {
          await deleteCategory(page, name).catch((): void => undefined);
        }
      }
    }

    await expect(page.getByRole('treeitem', { name: renamed })).toHaveCount(0);
    await expect(page.getByRole('treeitem', { name: parent })).toHaveCount(0);
    expect(watcher.relevant()).toEqual([]);
  });
});
