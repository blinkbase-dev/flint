import bcrypt from 'bcrypt-5';
import assert from 'node:assert/strict';

const hash = await bcrypt.hash('password', 4);

assert.equal(await bcrypt.compare('password', hash), true);
assert.equal(await bcrypt.compare('wrong', hash), false);
