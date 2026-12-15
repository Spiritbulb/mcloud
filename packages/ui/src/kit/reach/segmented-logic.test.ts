import assert from 'node:assert/strict'
import { nextSegment } from './segmented-logic'

assert.equal(nextSegment(3, 0, 'ArrowRight'), 1)
assert.equal(nextSegment(3, 2, 'ArrowRight'), 0, 'wraps forward')
assert.equal(nextSegment(3, 0, 'ArrowLeft'), 2, 'wraps back')
assert.equal(nextSegment(3, 1, 'ArrowDown'), 2)
assert.equal(nextSegment(3, 1, 'ArrowUp'), 0)
assert.equal(nextSegment(3, 1, 'Home'), 0)
assert.equal(nextSegment(3, 1, 'End'), 2)
assert.equal(nextSegment(3, 1, 'a'), null)
assert.equal(nextSegment(3, -1, 'ArrowRight'), 0, 'no current value starts at the first')
assert.equal(nextSegment(0, 0, 'ArrowRight'), null, 'nothing to move to')
console.log('segmented-logic.test.ts OK')
