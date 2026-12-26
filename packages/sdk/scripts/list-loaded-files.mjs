// Imports the given modules in order, in this process, and prints the files Node loaded for them as JSON.
// Usage: node list-loaded-files.mjs <module file>...
import { once } from 'node:events';
import { register } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MessageChannel } from 'node:worker_threads';

const RECORD_LOADS = `
  const urls = [];
  export function initialize({ port }) {
    port.on('message', () => port.postMessage(urls));
    port.unref();
  }
  export function load(url, context, nextLoad) {
    urls.push(url);
    return nextLoad(url, context);
  }
`;

const { port1, port2 } = new MessageChannel();
register(`data:text/javascript,${encodeURIComponent(RECORD_LOADS)}`, { data: { port: port2 }, transferList: [port2] });
for (const file of process.argv.slice(2)) await import(pathToFileURL(resolve(file)).href);
port1.postMessage('list');
const [urls] = await once(port1, 'message');
port1.close();
console.log(JSON.stringify(urls.filter(url => url.startsWith('file:'))));
