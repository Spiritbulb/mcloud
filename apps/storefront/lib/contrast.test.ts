import assert from 'node:assert/strict'
import { contrastRatio, parseTokens } from './contrast'

assert.equal(contrastRatio([0, 0, 0], [255, 255, 255]).toFixed(2), '21.00')
assert.equal(contrastRatio([255, 255, 255], [255, 255, 255]), 1)
assert.equal(contrastRatio([31, 90, 58], [251, 246, 236]), contrastRatio([251, 246, 236], [31, 90, 58]), 'symmetric')

const css = ':root{--a: 1 2 3;} .dark{--a: 4 5 6; --b: 7 8 9;}'
assert.deepEqual(parseTokens(css, '.dark'), { a: [4, 5, 6], b: [7, 8, 9] })
assert.deepEqual(parseTokens(css, ':root'), { a: [1, 2, 3] })
assert.deepEqual(parseTokens(':root { --x: #fff; --y: 0.5rem; --z: 1 2 3; }', ':root'), { z: [1, 2, 3] }, 'only rgb triplets')

console.log('contrast.test.ts OK')
