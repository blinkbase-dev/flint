import { open } from 'lmdb';
import assert from 'node:assert/strict';

const database = open({ path: 'database' });
await database.put('key', { value: 1 });

assert.deepEqual(database.get('key'), { value: 1 });
await database.close();
