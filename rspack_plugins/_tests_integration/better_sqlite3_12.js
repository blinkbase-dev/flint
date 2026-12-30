import Database from 'better-sqlite3-12';
import assert from 'node:assert/strict';

const database = new Database(':memory:');
const row = database.prepare('select 1 + 1 as total').get();

assert.deepEqual(row, { total: 2 });
database.close();
