import assert from 'node:assert/strict'
import { joinParts } from './sentence-logic'

assert.equal(joinParts(['You sold ', { text: 'KES 1,450', href: '/o' }, '.']), 'You sold KES 1,450.')
assert.equal(joinParts([]), '')
assert.equal(joinParts([{ text: '38 people', href: '/a' }]), '38 people')
console.log('sentence-logic.test.ts OK')
