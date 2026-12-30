import assert from 'node:assert/strict';
import sharp from 'sharp';

const image = sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } });
const { data, info } = await image.resize(2, 2).raw().toBuffer({ resolveWithObject: true });

assert.equal(info.width, 2);
assert.deepEqual([...data.subarray(0, 3)], [255, 0, 0]);
