import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const componentRoot = path.join(__dirname, '..', '..');

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

describe('admin static assets', () => {
  const files = ['admin', 'src/admin'].flatMap((dir) => listFiles(path.join(componentRoot, dir))).filter((file) => /\.(js|html)$/.test(file));

  it('finds admin assets in both trees', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it.each(files.map((file) => [path.relative(componentRoot, file), file]))('%s contains no embedded credentials', (_name, file) => {
    const content = readFileSync(file, 'utf8');
    expect(content).not.toMatch(/Basic\s/);
    expect(content).not.toMatch(/basicAuth/i);
    expect(content).not.toContain('kyiv-notify');
  });
});

const trees = ['admin', 'src/admin'];
const textFiles = ['index.html', 'login.html', 'logs.html', 'navbar.html', 'queue.html', 'static/js/controllers/list.js'];
const readAsset = (tree: string, file: string) => readFileSync(path.join(componentRoot, tree, file), 'utf8');

// Bindings, identifiers, links and form wiring the page scripts and the server rely on; the same in both copies.
const expectedWiring: Record<string, string[]> = {
  'index.html': [
    'href=/static/css/main.css',
    'ng-app=admin',
    'ng-show=loading==true',
    'ng-controller=list',
    'ng-repeat=row in messages',
    'ng-submit=sendForm()',
    'ng-if=events',
    'name=event',
    'id=eventSelect',
    'ng-model=data.eventSelected',
    'ng-repeat=option in events',
    'id=smsLength',
    'id=smsMaxLen',
    'id=inputText',
    'ng-model=short_text',
    'ng-translit-target=short_text_translit',
    'id=translit',
    'name=',
    'ng-model=testMessage.code',
    'ng-model=testMessage.number',
    'ng-click=sendTest()',
  ],
  'login.html': ['method=post', 'id=login', 'name=login', 'name=pass', 'id=password'],
  'logs.html': [
    'ng-app=admin',
    'ng-controller=logs',
    'ng-click=showAll()',
    'ng-submit=sendForm()',
    'name=',
    'ng-model=logObject.code',
    'ng-model=logObject.number',
    'ng-repeat=message in items',
    'ng-if=pager.pages.length',
    'ng-class={disabled:pager.currentPage === 1}',
    'ng-click=setPage(1)',
    'ng-class={disabled:pager.currentPage === 1}',
    'ng-click=setPage(pager.currentPage - 1)',
    'ng-repeat=page in pager.pages',
    'ng-class={active:pager.currentPage === page}',
    'ng-click=setPage(page)',
    'ng-class={disabled:pager.currentPage === pager.totalPages}',
    'ng-click=setPage(pager.currentPage + 1)',
    'ng-class={disabled:pager.currentPage === pager.totalPages}',
    'ng-click=setPage(pager.totalPages)',
  ],
  'navbar.html': [
    'href=/admin',
    'id=bs-example-navbar-collapse-1',
    "ng-class={active:activePath=='/admin'}",
    'href=/admin',
    "ng-class={active:activePath=='/admin/queue'}",
    'href=/admin/queue',
    "ng-class={active:activePath=='/admin/logs'}",
    'href=/admin/logs',
    'ng-click=logout()',
    'href=#',
  ],
  'queue.html': [
    'ng-app=admin',
    'ng-controller=queue',
    'ng-repeat=message in items',
    'ng-click=clearQueue(message.id)',
    'ng-click=resendSMS(message.id)',
    'ng-if=pager.pages.length',
    'ng-class={disabled:pager.currentPage === 1}',
    'ng-click=setPage(1)',
    'ng-class={disabled:pager.currentPage === 1}',
    'ng-click=setPage(pager.currentPage - 1)',
    'ng-repeat=page in pager.pages',
    'ng-class={active:pager.currentPage === page}',
    'ng-click=setPage(page)',
    'ng-class={disabled:pager.currentPage === pager.totalPages}',
    'ng-click=setPage(pager.currentPage + 1)',
    'ng-class={disabled:pager.currentPage === pager.totalPages}',
    'ng-click=setPage(pager.totalPages)',
    'ng-disabled=queue.length == 0',
    'ng-click=clearQueue()',
    'ng-disabled=queue.length == 0',
    'ng-click=resendSMS()',
  ],
};

function visibleTexts(file: string, content: string): string[] {
  if (file.endsWith('.js')) {
    return [...content.matchAll(/alert\('([^']*)'\)/g)].map((match) => match[1]);
  }
  const markup = content.replace(/<!--[\s\S]*?-->/g, '');
  const attributes = [...markup.matchAll(/\s(?:placeholder|placeholer|title|alt)="([^"]+)"/g)].map((match) => match[1]);
  const texts = markup
    .split(/<[^<>]*(?:"[^"]*"[^<>]*)*>/)
    .map((text) => text.trim())
    .filter(Boolean);
  return [...texts, ...attributes];
}

function wiring(content: string): string[] {
  const markup = content.replace(/<!--[\s\S]*?-->/g, '');
  return [...markup.matchAll(/\s(ng-[\w-]+|id|name|href|action|method)=("[^"]*"|'[^']*')/g)]
    .map((match) => `${match[1]}=${match[2].slice(1, -1)}`)
    .filter((attribute) => !attribute.startsWith('href=https://'));
}

describe('admin page language', () => {
  const textual = trees.flatMap((tree) =>
    listFiles(path.join(componentRoot, tree))
      .map((file) => path.relative(componentRoot, file))
      .filter((file) => file.endsWith('.html') || file.includes(`static/js/controllers/`)),
  );

  it.each(textual)('%s has no Cyrillic', (file) => {
    expect(readFileSync(path.join(componentRoot, file), 'utf8')).not.toMatch(/\p{Script=Cyrillic}/u);
  });

  it.each(textFiles)('%s shows the same texts in both copies', (file) => {
    const [root, source] = trees.map((tree) => visibleTexts(file, readAsset(tree, file)));
    expect(root.length).toBeGreaterThan(0);
    expect(source).toEqual(root);
  });

  it.each(trees.flatMap((tree) => textFiles.filter((file) => file.endsWith('.html')).map((file) => [tree, file])))(
    '%s/%s declares English on its html tag',
    (tree, file) => {
      for (const [tag] of readAsset(tree, file).matchAll(/<html[^>]*>/g)) {
        expect(tag).toContain('lang="en"');
      }
    },
  );

  it.each(trees.flatMap((tree) => Object.keys(expectedWiring).map((file) => [tree, file])))('%s/%s keeps its bindings and links', (tree, file) => {
    expect(wiring(readAsset(tree, file))).toEqual(expectedWiring[file]);
  });
});
