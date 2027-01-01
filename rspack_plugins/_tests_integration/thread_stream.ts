import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import ThreadStream from 'thread-stream';

// the worker loads this file at runtime, so it is not in the bundle
fs.writeFileSync('target.mjs', `
	import fs from 'node:fs';
	export default () => fs.createWriteStream('result.txt');
`);

const stream = new ThreadStream({ filename: path.resolve('target.mjs') });
stream.write('hello');
stream.end();
await once(stream, 'close');

assert.equal(fs.readFileSync('result.txt', 'utf8'), 'hello');
