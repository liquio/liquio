import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

import {
  ensureAtLoginPage,
  loginWithPersonalKey,
  setupLogging,
  log,
  deleteWorkflowProcesses,
  deleteWorkflowTemplate,
  assertWorkflowRemoved,
} from './helpers';

const ADMIN_URL = 'http://localhost:8082';

// Workflows created by the tests, removed in afterEach whether the test passed or failed.
const createdWorkflows: { id: string; token: string }[] = [];
const CABINET_URL = 'http://localhost:8081';
const END_SELECTOR = '.djs-shape[data-element-id^="Event_"], .djs-shape[data-element-id^="EndEvent_"], .djs-shape[data-element-id^="event-"]';
const TASK_AFTER_SAVE = '.djs-shape[data-element-id^="task-"]';
const TASK_SELECTOR = '.djs-shape[data-element-id^="Activity_"], .djs-shape[data-element-id^="task-"]';

type FieldKind = 'text' | 'textarea' | 'number' | 'checkbox' | 'radio' | 'select' | 'integer' | 'toggle';

interface Field {
  kind: FieldKind;
  key: string;
  // Name of the library control the drag-and-drop test drags onto the page.
  control: string;
  // The form schema of the field; `description` is its label in the cabinet.
  schema: Record<string, unknown>;
  // What the end user enters in the cabinet (the option title for radio and select).
  value?: string;
}

interface Step {
  key: string;
  title: string;
  fields: Field[];
}

// Three steps, three fields of different types on each.
const STEPS: Step[] = [
  {
    key: 'personal',
    title: 'E2E Personal data',
    fields: [
      { kind: 'text', key: 'fullName', control: 'E2E Text Control', schema: { type: 'string', description: 'E2E Full name' }, value: 'Test Person' },
      { kind: 'number', key: 'weight', control: 'E2E Number Control', schema: { type: 'number', description: 'E2E Weight' }, value: '72' },
      { kind: 'checkbox', key: 'newsletter', control: 'E2E Checkbox Control', schema: { type: 'boolean', description: 'E2E Newsletter' } },
    ],
  },
  {
    key: 'preferences',
    title: 'E2E Preferences',
    fields: [
      {
        kind: 'textarea',
        key: 'remark',
        control: 'E2E Remark Control',
        schema: { type: 'string', control: 'textarea', description: 'E2E Remark' },
        value: 'Created from an end to end test',
      },
      {
        kind: 'radio',
        key: 'contact',
        control: 'E2E Radio Control',
        schema: {
          type: 'string',
          control: 'radio.group',
          description: 'E2E Contact method',
          items: [
            { id: 'email', title: 'E2E By email' },
            { id: 'phone', title: 'E2E By phone' },
          ],
        },
        value: 'E2E By phone',
      },
      {
        kind: 'select',
        key: 'country',
        control: 'E2E Select Control',
        schema: {
          type: 'string',
          control: 'select',
          description: 'E2E Country',
          options: [
            { id: 'ua', name: 'E2E Ukraine' },
            { id: 'pl', name: 'E2E Poland' },
          ],
        },
        value: 'E2E Poland',
      },
    ],
  },
  {
    key: 'confirmation',
    title: 'E2E Confirmation',
    fields: [
      { kind: 'integer', key: 'quantity', control: 'E2E Integer Control', schema: { type: 'integer', description: 'E2E Quantity' }, value: '3' },
      {
        kind: 'text',
        key: 'reference',
        control: 'E2E Reference Control',
        schema: { type: 'string', description: 'E2E Reference code' },
        value: 'REF-2024',
      },
      {
        kind: 'toggle',
        key: 'confirm',
        control: 'E2E Toggle Control',
        schema: { type: 'boolean', control: 'toggle', description: 'E2E Confirmed' },
      },
    ],
  },
];

// Document-level settings every startable form needs: no PDF, no signature, a final screen.
const FORM_SETTINGS = {
  title: 'E2E Created Workflow',
  type: 'object',
  pdfRequired: false,
  signRequired: false,
  forceRedirect: true,
  calcTriggers: [] as unknown[],
  finalScreen: { title: '() => `<p>Thank you, the application has been sent!</p>`', subtitle: '  ' },
};

function buildSchema(withFields: boolean): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const step of STEPS) {
    properties[step.key] = {
      type: 'object',
      description: step.title,
      properties: withFields ? Object.fromEntries(step.fields.map((field) => [field.key, field.schema])) : {},
    };
  }
  return { ...FORM_SETTINGS, properties };
}

// Control snippets served to the visual editor, so the drag sources exist even on a stack without snippets.
const SNIPPETS = STEPS.flatMap((step) => step.fields).map((field, index) => ({
  id: 999001 + index,
  name: field.control,
  type: 'control',
  snippetGroup: { name: 'E2E' },
  data: JSON.stringify({ code: JSON.stringify(field.schema) }),
}));

async function login(page: Page, baseUrl: string, p12: string, password: string): Promise<void> {
  log(`Going to ${baseUrl}`);
  await page.goto(`${baseUrl}/`);
  // The redirect to the login page can be slow, or get lost, while the stack is busy: retry the navigation once.
  try {
    await page.waitForURL('http://localhost:8080/', { timeout: 20000 });
  } catch {
    log('No redirect to the login page, retrying');
    await page.goto(`${baseUrl}/`);
    await page.waitForURL('http://localhost:8080/', { timeout: 30000 });
  }
  await ensureAtLoginPage(page);
  log(`Logging in with personal key (${p12})`);
  await loginWithPersonalKey(page, p12, password);
  await expect(page).toHaveURL(new RegExp(`^${baseUrl}/`), { timeout: 30000 });
}

async function createWorkflowFromScratch(page: Page, name: string): Promise<string> {
  log(`Creating workflow "${name}" through the workflow list`);
  await page.goto(`${ADMIN_URL}/workflow`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Create', exact: true }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: /Process Name/i }).fill(name);
  await dialog.getByRole('button', { name: 'Continue' }).click();

  await page.waitForURL(/\/workflow\/\d+$/, { timeout: 30000 });
  const workflowId = page.url().split('/').pop();
  await page.waitForFunction(() => !!localStorage.getItem('token'));
  const token = await page.evaluate(() => localStorage.getItem('token'));
  createdWorkflows.push({ id: workflowId, token });
  log(`Workflow created with id ${workflowId}`);

  await expect(page).toHaveTitle(new RegExp(`^${name}`), { timeout: 30000 });
  await expect(page.locator('.djs-container')).toBeVisible({ timeout: 30000 });
  return workflowId;
}

async function placeFromPalette(page: Page, entry: string, x: number, y: number): Promise<void> {
  await page.locator(`.djs-palette .entry.${entry}`).click();
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.click(x, y);
}

// Builds start -> task -> end. The process only counts a task as part of it once a sequence flow refers to it.
async function addTaskToDiagram(page: Page): Promise<void> {
  log('Adding a task and an end event to the diagram from the palette');
  const box = await page.locator('.djs-container svg').first().boundingBox();

  await placeFromPalette(page, 'bpmn-icon-task', box.x + 520, box.y + 120);
  await expect(page.locator(TASK_SELECTOR)).toHaveCount(1);
  // The task panel appears (and gives the task its final id) once the new task is selected.
  await expect(page.getByRole('button', { name: /Edit form/i })).toBeVisible({ timeout: 30000 });

  await placeFromPalette(page, 'bpmn-icon-end-event-none', box.x + 700, box.y + 120);
  await expect(page.locator(END_SELECTOR)).toHaveCount(1);

  log('Connecting the elements');
  const connect = async (source: string, target: string) => {
    await page.locator('.djs-palette .entry.bpmn-icon-connection-multi').click();
    await page.locator(source).click();
    await page.locator(target).click();
  };
  await connect('.djs-shape[data-element-id="StartEvent_1"]', TASK_SELECTOR);
  await connect(TASK_SELECTOR, END_SELECTOR);
  await expect(page.locator('.djs-connection[data-element-id^="Flow_"]')).toHaveCount(2);
}

async function saveWorkflow(page: Page, expectActive = false): Promise<void> {
  log('Saving the workflow');
  const saveButton = page.getByRole('button', { name: 'Save', exact: true });
  await expect(saveButton).toBeEnabled();
  const saved = page.waitForResponse((response) => response.request().method() === 'PUT' && /\/workflows\/\d+$/.test(response.url()), {
    timeout: 30000,
  });
  await saveButton.click();
  const response = await saved;
  expect(response.ok()).toBe(true);
  if (expectActive) {
    const body = JSON.parse(response.request().postData() ?? '{}');
    log(`PUT body keys: ${Object.keys(body).join(',')}`);
    expect(body.isActive).toBe(true);
  }
  await expect(saveButton).toBeDisabled({ timeout: 30000 });
}

async function openEditForm(page: Page) {
  await page.getByRole('button', { name: /Edit form/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.monaco-editor')).toBeVisible({ timeout: 30000 });
  return dialog;
}

type MonacoEditor = { getContainerDomNode(): HTMLElement; getModel(): { setValue(v: string): void; getValue(): string } | null };
type MonacoWindow = { monaco: { editor: { getEditors(): MonacoEditor[] } } };

// Typing into Monaco auto-closes brackets and quotes, so set the model value of the editor inside the open dialog directly.
async function setEditorValue(page: Page, value: string): Promise<void> {
  await page.evaluate((text) => {
    const editor = (window as unknown as MonacoWindow).monaco.editor.getEditors().find((e) => e.getContainerDomNode().closest('[role="dialog"]'));
    if (!editor) throw new Error('No Monaco editor in the open dialog');
    editor.getModel().setValue(text);
  }, value);
}

async function getEditorValue(page: Page): Promise<string> {
  return page.evaluate(() => {
    const editor = (window as unknown as MonacoWindow).monaco.editor.getEditors().find((e) => e.getContainerDomNode().closest('[role="dialog"]'));
    if (!editor) throw new Error('No Monaco editor in the open dialog');
    return editor.getModel().getValue();
  });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function reloadWorkflowAndOpenTask(page: Page, workflowId: string, name: string) {
  log('Reloading the workflow page');
  await page.goto(`${ADMIN_URL}/workflow/${workflowId}`);
  await expect(page).toHaveTitle(new RegExp(`^${name}`), { timeout: 30000 });
  await expect(page.locator(TASK_AFTER_SAVE)).toHaveCount(1, { timeout: 30000 });
  await page.locator(TASK_AFTER_SAVE).click();
  return openEditForm(page);
}

// The saved diagram shows the task under its final id `task-<workflow id>001`.
async function expectTaskIdPersisted(page: Page, workflowId: string): Promise<void> {
  await page.reload();
  await expect(page.locator(`.djs-shape[data-element-id="task-${workflowId}001"]`)).toHaveCount(1, { timeout: 30000 });
}

async function saveFormSchema(page: Page) {
  const saveSchemaButton = page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true });
  await expect(saveSchemaButton).toBeEnabled();
  await saveSchemaButton.click();
  await expect(saveSchemaButton).toBeDisabled({ timeout: 30000 });
}

async function expectSavedFormSchema(page: Page, workflowId: string, name: string): Promise<string> {
  log('Verifying the saved form schema after reload');
  await reloadWorkflowAndOpenTask(page, workflowId, name);
  await expect.poll(() => getEditorValue(page), { timeout: 30000 }).toContain('"properties"');
  const schema = JSON.parse(await getEditorValue(page));
  for (const step of STEPS) {
    expect(Object.keys(schema.properties[step.key].properties)).toHaveLength(step.fields.length);
    for (const field of step.fields) {
      expect(JSON.stringify(schema.properties[step.key].properties)).toContain(field.schema.description as string);
    }
  }
  // The first task of a process gets the id <workflow id>001.
  return `${workflowId}001`;
}

// Makes the process startable by an end user and saves it. Adding the first task already lists it as the entry
// task; the new process is stopped.
async function activateWorkflow(page: Page, workflowId: string, name: string): Promise<void> {
  log('Activating the process');
  await page.goto(`${ADMIN_URL}/workflow/${workflowId}`);
  await expect(page).toHaveTitle(new RegExp(`^${name}`), { timeout: 30000 });
  await expect(page.locator(TASK_AFTER_SAVE)).toHaveCount(1, { timeout: 30000 });
  await page.locator(TASK_AFTER_SAVE).click();
  await expect(page.getByRole('button', { name: /Edit form/i })).toBeVisible({ timeout: 30000 });

  // Clicking an empty spot of the canvas deselects the task and shows the process settings.
  const box = await page.locator('.djs-container svg').first().boundingBox();
  await page.mouse.click(box.x + 200, box.y + box.height - 100);
  // The switch is reversed: on means the process is stopped.
  await page.getByText('Stop Process', { exact: true }).click();
  // Reversed switch: an active (running) process has the input unchecked.
  await expect(page.locator('label', { hasText: 'Stop Process' }).getByRole('checkbox')).not.toBeChecked();
  await saveWorkflow(page, true);
  await page.goto(`${ADMIN_URL}/workflow/${workflowId}`);
  await expect(page.locator('.djs-shape[data-element-id^="task-"]')).toHaveCount(1, { timeout: 30000 });
}

async function fillField(page: Page, field: Field): Promise<void> {
  const label = field.schema.description as string;
  log(`Filling ${field.kind} field "${label}"`);
  switch (field.kind) {
    case 'text':
      await page.getByLabel(label).fill(field.value);
      break;
    case 'textarea':
      // The rich text editor is contenteditable, so click it and type.
      await page.locator('.ql-editor').first().click();
      await page.keyboard.type(field.value);
      break;
    case 'number':
      await page.getByRole('textbox', { name: label }).fill(field.value);
      break;
    case 'integer':
      await page.getByRole('spinbutton', { name: label }).fill(field.value);
      break;
    case 'checkbox':
      await page.getByRole('checkbox', { name: label }).check();
      break;
    case 'toggle':
      await page.getByRole('checkbox', { name: label }).check();
      break;
    case 'radio':
      await page.getByText(field.value, { exact: true }).click();
      break;
    case 'select':
      await page.getByRole('combobox', { name: label }).click();
      await page.getByRole('option', { name: field.value }).click();
      break;
  }
}

// Starts the created process as an end user, fills in every step and checks that the application is sent.
async function passWorkflowInCabinet(page: Page, workflowId: string, taskId: string): Promise<void> {
  await login(page, CABINET_URL, '../config/demo.p12', 'demo');

  log('Starting the created process in the cabinet');
  await page.goto(`${CABINET_URL}/tasks/create/${workflowId}/${taskId}`);

  for (const [index, step] of STEPS.entries()) {
    await expect(page).toHaveURL(new RegExp(`/tasks/[a-f0-9-]{36}/${step.key}$`), { timeout: 60000 });
    log(`Step ${index + 1}: ${step.title}`);
    for (const field of step.fields) {
      await fillField(page, field);
    }
    if (index < STEPS.length - 1) {
      await page.locator('#next-step-button').click();
    }
  }

  log('Finishing the application');
  await page.getByRole('button', { name: 'Finish' }).click();
  const completion = page.getByRole('dialog').filter({ hasText: /Thank you|application has been sent/ });
  await expect(completion).toBeVisible({ timeout: 60000 });
  log('✓ The workflow created in the admin panel was completed in the cabinet');
}

test.describe('Create workflow from scratch in the admin panel', () => {
  test.beforeEach(async ({ page }) => {
    await setupLogging(page);
    page.setDefaultTimeout(15000);
    // Leaving a page with unsaved changes triggers a beforeunload confirmation.
    page.on('dialog', (dialog) => dialog.accept().catch((): null => null));
  });

  // Needs the local compose stack (docker compose exec postgres), like the cabinet specs.
  test.afterEach(async ({ browserName }, testInfo) => {
    log(`Cleaning up after the test on ${browserName}`);
    const workflows = createdWorkflows.splice(0);
    for (const { id, token } of workflows) {
      try {
        const processes = deleteWorkflowProcesses(id);
        await deleteWorkflowTemplate(id, token);
        assertWorkflowRemoved(id);
        log(`Removed workflow ${id} and ${processes} process(es)`);
      } catch (error) {
        if (testInfo.status === 'passed') {
          throw error;
        }
        log(`Cleanup of workflow ${id} failed: ${error.message}`);
        testInfo.annotations.push({ type: 'cleanup-error', description: error.message });
      }
    }
  });

  test('create a workflow, write the form schema as JSON and pass it in the cabinet', async ({ page, browser }) => {
    test.setTimeout(300000);
    const name = `E2E UI JSON ${Date.now()}`;

    await login(page, ADMIN_URL, '../config/admin.p12', 'admin');
    const workflowId = await createWorkflowFromScratch(page, name);
    await addTaskToDiagram(page);
    await saveWorkflow(page);
    await expectTaskIdPersisted(page, workflowId);

    log('Writing the form schema in the JSON (code) mode');
    await reloadWorkflowAndOpenTask(page, workflowId, name);
    await setEditorValue(page, JSON.stringify(buildSchema(true)));
    await saveFormSchema(page);

    const taskId = await expectSavedFormSchema(page, workflowId, name);
    await activateWorkflow(page, workflowId, name);

    const cabinet = await (await browser.newContext()).newPage();
    await setupLogging(cabinet);
    cabinet.setDefaultTimeout(15000);
    await passWorkflowInCabinet(cabinet, workflowId, taskId);
  });

  test('create a workflow, build the form schema with drag and drop and pass it in the cabinet', async ({ page, browser }, testInfo) => {
    test.setTimeout(420000);
    const name = `E2E UI DnD ${Date.now()}`;

    await page.route(/\/snippets(\?.*)?$/, async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      // The real endpoint returns 200 [] on an empty library; the mock adds the E2E controls.
      const response = await route.fetch();
      const snippets = await response.json().catch((): unknown[] => []);
      await route.fulfill({
        response,
        status: 200,
        contentType: 'application/json',
        json: [...(Array.isArray(snippets) ? snippets : []), ...SNIPPETS],
      });
    });

    await login(page, ADMIN_URL, '../config/admin.p12', 'admin');
    const workflowId = await createWorkflowFromScratch(page, name);
    await addTaskToDiagram(page);
    await saveWorkflow(page);
    await expectTaskIdPersisted(page, workflowId);

    log('Starting the form with empty steps, then switching the editor to the visual mode');
    const dialog = await reloadWorkflowAndOpenTask(page, workflowId, name);
    await setEditorValue(page, JSON.stringify(buildSchema(false)));
    await dialog.getByTestId('FormatShapesIcon').click();

    log('Opening the library of controls');
    await dialog
      .getByRole('button')
      .filter({ has: page.getByAltText('chevron icon') })
      .click();
    await dialog.getByRole('textbox', { name: /Search Control/i }).fill('E2E');

    for (const step of STEPS) {
      log(`Selecting the step "${step.title}"`);
      await dialog.getByText(step.title, { exact: true }).first().click();
      const stepHeading = dialog.getByRole('heading', { name: step.title });
      await expect(stepHeading).toBeVisible();

      for (const [fieldIndex, field] of step.fields.entries()) {
        log(`Dragging "${field.control}" onto the page`);
        const zone = stepHeading.locator('xpath=..');
        try {
          const search = dialog.getByRole('textbox', { name: /Search Control/i });
          await search.clear();
          await search.fill(field.control);
          const source = dialog.getByRole('button', { name: new RegExp('^' + escapeRegExp(field.control) + '( edit icon)?$') }).first();
          await expect(source).toBeVisible();
          await source.scrollIntoViewIfNeeded();
          const sourceBox = await source.boundingBox();
          const zoneBox = await zone.boundingBox();
          const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
          const startX = sourceBox.x + sourceBox.width / 2;
          const startY = sourceBox.y + sourceBox.height / 2;
          const targetX = zoneBox.x + zoneBox.width / 2;
          const targetY = Math.min(zoneBox.y + zoneBox.height - 30, viewport.height - 30);
          await page.mouse.move(startX, startY);
          await page.mouse.down();
          // The drag starts only after the pointer travelled 5 px, so move in steps.
          await page.mouse.move(startX + 20, startY + 20, { steps: 5 });
          await page.mouse.move(targetX, targetY, { steps: 20 });
          await page.mouse.move(targetX, targetY + 2);
          // The drop zone is highlighted while the pointer is over it.
          await expect(zone).toHaveCSS('background-color', 'rgb(99, 204, 255)', { timeout: 10000 });
          await page.mouse.up();
          // Every dropped control shows up as one more field row on the step.
          await expect(dialog.getByRole('button', { name: /^new-property-/ })).toHaveCount(fieldIndex + 1, { timeout: 15000 });
          // The drop-zone highlight is still lost on the next drag when it starts right after a drop; wait for the drop animation to end.
          await page.waitForTimeout(1000);
        } catch (error) {
          await page.mouse.up().catch((): null => null);
          await testInfo.attach('dnd-failure', { body: await page.screenshot(), contentType: 'image/png' });
          const color = await zone.evaluate((el) => getComputedStyle(el).backgroundColor).catch((): string => 'n/a');
          await testInfo.attach('dnd-zone-background', { body: color, contentType: 'text/plain' });
          await dialog.getByTestId('DataObjectIcon').click();
          await testInfo.attach('dnd-editor-json', { body: await getEditorValue(page), contentType: 'application/json' });
          throw error;
        }
      }
    }

    log('Switching back to the JSON mode and saving');
    await dialog.getByTestId('DataObjectIcon').click();
    await expect.poll(() => getEditorValue(page), { timeout: 30000 }).toContain('E2E Confirmed');
    await saveFormSchema(page);

    const taskId = await expectSavedFormSchema(page, workflowId, name);
    await activateWorkflow(page, workflowId, name);

    const cabinet = await (await browser.newContext()).newPage();
    await setupLogging(cabinet);
    cabinet.setDefaultTimeout(15000);
    await passWorkflowInCabinet(cabinet, workflowId, taskId);
  });
});
