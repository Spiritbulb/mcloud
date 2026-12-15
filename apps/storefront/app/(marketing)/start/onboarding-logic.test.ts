import test from 'node:test'
import assert from 'node:assert/strict'
import { launchProblem } from './onboarding-logic'

test('launchProblem accepts a name on its own', () => {
    assert.equal(launchProblem({ name: 'Wanjiru Crafts' }), null)
})

test('launchProblem reports a name that is too short or too long', () => {
    assert.ok(launchProblem({ name: ' a ' }))
    assert.ok(launchProblem({ name: 'x'.repeat(61) }))
})

test('launchProblem does not ask for an address: it comes from the name', () => {
    // A name whose address would be reserved is still fine; the server adds "-store".
    assert.equal(launchProblem({ name: 'Login' }), null)
})

test('launchProblem never asks what kind of site it is', () => {
    for (const name of ['', 'Fine', 'x']) assert.notEqual(launchProblem({ name }), 'Choose what you are building')
})
