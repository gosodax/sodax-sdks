// Opens a built app in Chrome from a local server, to see what it loads and whether it works.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };

async function served(dir, use) {
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    const file = path.join(dir, pathname.endsWith('/') ? `${pathname}index.html` : pathname);
    try {
      const body = await readFile(file);
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    return await use(`http://127.0.0.1:${server.address().port}/`);
  } finally {
    server.close();
  }
}

/**
 * Loads the app built into `dir`. Returns whether it started, the scripts it loaded to start, whether its
 * `addLater` worked when it has one, and every error the page threw.
 */
export function start(browser, dir) {
  return served(dir, async url => {
    const page = await browser.newPage();
    const errors = [];
    const loaded = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      const { pathname } = new URL(response.url());
      if (response.ok() && /\.m?js$/.test(pathname)) loaded.push(path.join(dir, pathname));
    });
    try {
      await page.goto(url, { waitUntil: 'networkidle' });
      const started = await page.evaluate(() => globalThis.fixture?.started === true);
      const atStart = [...loaded];
      const addedLater = await page.evaluate(() => globalThis.fixture?.addLater?.());
      return { started, atStart, addedLater, errors };
    } catch (error) {
      return { started: false, atStart: loaded, addedLater: undefined, errors: [...errors, error.message] };
    } finally {
      await page.close();
    }
  });
}
