// Run after npm run build with Node 24 and Chrome. No existing browser profile or sync config.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

async function scenario() {
  const frame = document.querySelector('iframe');
  const doc = () => frame.contentDocument;
  const body = () => doc().body?.innerText ?? '';
  const find = (selector, label) => [...doc().querySelectorAll(selector)].find(el => el.innerText.trim() === label);
  const wait = async (fn, message) => {
    for (let i = 0; i < 150; i++) {
      const result = fn();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    throw Error(message + ' / ' + body().slice(-380));
  };
  const has = text => wait(() => body().includes(text), text);
  const click = async label => (await wait(() => find('button', label), label)).click();
  const fill = (input, value) => {
    const win = frame.contentWindow;
    const proto = input.tagName === 'SELECT' ? win.HTMLSelectElement : win.HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new win.Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  };
  const field = (label, value) => {
    const el = [...doc().querySelectorAll('form label')].find(l => l.innerText.startsWith(label));
    fill(el.querySelector('input,select'), value);
  };
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const fit = () => {
    const overflow = [...doc().querySelectorAll('main,main *')].filter(el =>
      el.clientWidth && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX === 'visible');
    check(!overflow.length, 'overflow ' + overflow[0]?.outerHTML.slice(0, 160));
  };
  const result = [];
  await has('还没有项目');
  await wait(asyncReady, 'service worker');
  function asyncReady() { return frame.contentWindow.navigator.serviceWorker.controller; }
  result.push('empty + service worker');
  await click('新建项目');
  field('项目名称', 'Atlas');
  field('项目状态', 'blocked');
  field('当前目标', '交付样机');
  field('负责人', 'Demo');
  field('下一步', '测试外壳');
  field('阻塞原因', '等零件');
  await click('创建项目');
  await has('推进概况');
  for (const text of ['受阻', '交付样机', 'Demo', '测试外壳', '等零件']) await has(text);
  check(!body().includes('%'), 'invented progress');
  for (const title of ['样机 A', '样机 B']) {
    fill(doc().querySelector('#milestone-title'), title);
    await click('添加');
    await has(title);
    await wait(() => !doc().querySelector('#milestone-title').disabled, 'saved');
  }
  await has('0%');
  doc().querySelector('li input[type=checkbox]').click();
  await has('50%');
  await click('编辑推进信息');
  field('项目状态', 'active');
  field('阻塞原因', '');
  field('下一步', '验证接口');
  await click('保存修改');
  await has('验证接口');
  const url = frame.contentWindow.location.href;
  const reload = async () => {
    await new Promise(resolve => { frame.onload = resolve; frame.contentWindow.location.reload(); });
  };
  await reload();
  for (const text of ['50%', '进行中', '交付样机', 'Demo', '验证接口']) await has(text);
  check(!body().includes('等零件'), 'blocker not cleared');
  fit();
  result.push('create/edit/reload 0→50%');
  await click('编辑');
  fill(doc().querySelector('#milestone-title'), '修订 A');
  await click('保存');
  await has('0%');
  await has('修订 A');
  const db = await new Promise(resolve => {
    const req = indexedDB.open('workdesk');
    req.onsuccess = () => resolve(req.result);
  });
  const tx = db.transaction(['projects', 'projectDocs', 'todos'], 'readwrite');
  const base = { createdAt: 1, updatedAt: 1, tags: [], repoUrl: '', description: '' };
  for (const slug of ['ll-memory', 'fm-memory', 'public-memory', 'muse-shared-memory', 'extra-memory']) {
    const id = 'legacy-' + slug;
    tx.objectStore('projects').add({ ...base, id, slug, name: slug === 'extra-memory' ? 'x'.repeat(200) : 'SyntheticVault' });
    tx.objectStore('projectDocs').add({ ...base, id: id + ':readme', projectId: id, title: '概览',
      kind: 'readme', source: '', content: slug === 'extra-memory' ? 'OldOverview' : 'MemoryNeedle' });
  }
  tx.objectStore('todos').add({ id: 'todo', title: '普通待办', project: 'atlas', priority: 'none', done: true, createdAt: 1, updatedAt: 1 });
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = reject; });
  await reload();
  await has('普通待办');
  await has('0%');
  const todo = find('label', '普通待办').querySelector('input');
  check(todo.checked, 'todo missing completion');
  todo.click();
  await wait(() => !todo.checked, 'reopen todo');
  todo.click();
  await wait(() => todo.checked, 'complete todo');
  await has('0%');
  result.push('rename resets acceptance + toggle todo independent');
  const go = path => { frame.contentWindow.location.hash = path; };
  go('/projects');
  await has('extra-memory');
  check(!body().includes('SyntheticVault') && body().includes('全部 2'), 'memory leak');
  fit();
  const shortcut = key => frame.contentWindow.dispatchEvent(
    new frame.contentWindow.KeyboardEvent('keydown', { key, ctrlKey: key === 'k' }));
  shortcut('k');
  const palette = await wait(() => doc().querySelector('[cmdk-input]'), 'open palette');
  fill(palette, 'OldOverview');
  await wait(() => doc().querySelector('[cmdk-list]').innerText.includes('extra-memory') ||
    doc().querySelector('[cmdk-list]').innerText.includes('概览'), 'normal doc');
  fill(palette, 'MemoryNeedle');
  await wait(() => doc().querySelector('[cmdk-empty]'), 'palette memory excluded');
  shortcut('Escape');
  await wait(() => !doc().querySelector('[cmdk-input]'), 'dismiss palette');
  const search = () => doc().querySelector('input[type=search]');
  fill(search(), 'MemoryNeedle');
  await has('没有匹配结果');
  fill(search(), 'OldOverview');
  await has('extra-memory');
  fill(search(), '');
  await has('全部 2');
  await click('进行中 1');
  await wait(() => !body().includes('extra-memory'), 'filter');
  result.push('ordinary list 2 + status filter + scoped document search');
  frame.width = '360';
  await wait(() => frame.contentWindow.innerWidth === 360, 'mobile');
  if (!doc().documentElement.classList.contains('dark')) doc().querySelector('[title="切换到深色模式"]').click();
  await wait(() => doc().documentElement.classList.contains('dark'), 'dark');
  await click('全部 2');
  await has('extra-memory');
  fit();
  go('/projects/legacy-extra-memory');
  await has('OldOverview');
  fit();
  await click('推进面板');
  await has('推进概况');
  fit();
  result.push('360px dark + long legacy title + default overview');
  await click('编辑推进信息');
  field('当前目标', '旧项目补录');
  field('负责人', 'LongOwner'.repeat(50));
  field('下一步', 'A'.repeat(500));
  await click('保存修改');
  await has('旧项目补录');
  fit();
  await reload();
  await has('旧项目补录');
  await click('概览');
  await has('OldOverview');
  result.push('legacy project update + reload preserves singleton');
  go('/memories');
  await has('ll-memory');
  check(doc().querySelectorAll('a[href*="legacy-"]').length === 4, 'memory count');
  doc().querySelector('a[href*="legacy-ll-memory"]').click();
  await has('MemoryNeedle');
  check(!body().includes('推进面板'), 'memory board');
  doc().querySelector('[aria-label="返回记忆中心"]').click();
  await has('fm-memory');
  go('/projects/legacy-ll-memory?tab=readme');
  await has('MemoryNeedle');
  check(!body().includes('推进面板'), 'legacy memory link');
  frame.contentWindow.location.href = url;
  await has('修订 A');
  fit();
  const atlas = () => new Promise(resolve => {
    const read = db.transaction('projects').objectStore('projects').get('project:atlas');
    read.onsuccess = () => resolve(read.result);
  });
  const saved = await atlas();
  check(saved.tracking.blocker === '' && saved.trackingUpdatedAt.blocker > saved.trackingUpdatedAt.owner,
    'clear must advance only the edited field');
  check(saved.milestones.every(item => item.updatedAt > 0), 'milestone edit times');
  frame.contentWindow.confirm = () => true;
  doc().querySelector('[aria-label="删除里程碑 样机 B"]').click();
  await wait(() => !body().includes('样机 B'), 'delete milestone');
  await reload();
  await has('修订 A');
  const afterDelete = await atlas();
  check(afterDelete.deletedMilestoneIds.length === 1 && afterDelete.deletedMilestoneIds[0] === saved.milestones[1].id,
    'missing persisted deletion');
  check(afterDelete.milestones.length === 1 && afterDelete.milestones[0].updatedAt === saved.milestones[0].updatedAt,
    'unrelated item changed on delete');
  result.push('field clocks + persisted deletion');
  const allDocs = await new Promise(resolve => {
    const read = db.transaction('projectDocs').objectStore('projectDocs').getAll();
    read.onsuccess = () => resolve(read.result);
  });
  check(allDocs.length === 8, 'unexpected singleton count');
  for (const slug of ['ll-memory', 'fm-memory', 'public-memory', 'muse-shared-memory', 'extra-memory']) {
    const item = allDocs.find(d => d.id === 'legacy-' + slug + ':readme');
    check(item?.updatedAt === 1 && item.content === (slug === 'extra-memory' ? 'OldOverview' : 'MemoryNeedle'),
      'changed original doc ' + slug);
  }
  db.close();
  result.push('4 memories + original doc + back + mobile board + 5 untouched originals');
  return result;
}

const browser = process.argv[2] || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
if (!existsSync(browser)) throw Error('Pass the Chrome executable path');
const profile = mkdtempSync(join(tmpdir(), 'hubdesk-test-'));
const server = createServer((req, res) => {
  res.setHeader('Content-Security-Policy', "connect-src 'self'; img-src 'self' data: blob:");
  if (req.url === '/result' && req.method === 'POST') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      res.end();
      console.log(body);
      finish(body.startsWith('PASS') ? 0 : 1);
    });
    return;
  }
  if (req.url === '/test') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(`<iframe width="1280" height="820" src="/#/projects"></iframe><script>
      (${scenario})().then(r => 'PASS ' + r.join(' | '), e => 'FAIL ' + e.stack)
        .then(body => fetch('/result', { method:'POST', body }));
    </script>`);
    return;
  }
  const path = req.url === '/' ? '/index.html' : req.url;
  if (!/^\/(index\.html|manifest\.webmanifest|sw\.js|icons\/[\w-]+\.(png|svg))$/.test(path) || !existsSync('dist' + path)) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.html') ? 'text/html; charset=utf-8' :
    path.endsWith('.svg') ? 'image/svg+xml' : path.endsWith('.png') ? 'image/png' : 'application/manifest+json');
  res.end(readFileSync('dist' + path));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const child = spawn(browser, [
  '--headless=new', '--disable-background-networking', '--disable-sync', '--disable-component-update',
  '--disable-extensions', '--no-first-run', '--no-default-browser-check', '--disable-default-apps',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--proxy-server=127.0.0.1:1',
  '--user-data-dir=' + profile, 'http://127.0.0.1:' + server.address().port + '/test',
], { stdio: 'ignore', windowsHide: true, env: {
  SystemRoot: process.env.SystemRoot, TEMP: profile, TMP: profile, USERPROFILE: profile, HOME: profile,
} });
const timer = setTimeout(() => { console.error('timeout'); finish(1); }, 45000);
function finish(code) {
  process.exitCode = code;
  clearTimeout(timer);
  server.close();
  server.closeAllConnections();
  child.kill();
}
child.on('exit', async () => {
  if (process.exitCode === undefined) finish(1);
  // On Windows Chrome's subprocesses can still have the fresh test profile open.
  await new Promise(resolve => setTimeout(resolve, 750));
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
});
