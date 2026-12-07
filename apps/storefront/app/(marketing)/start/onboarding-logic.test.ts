import test from 'node:test'
import assert from 'node:assert/strict'
import { launchProblem, nextSlug } from './onboarding-logic'

test('launchProblem accepts a name and an address', () => {
    assert.equal(launchProblem({ name: 'Wanjiru Crafts', slug: 'wanjiru-crafts' }), null)
})

test('launchProblem reports the first problem', () => {
    assert.ok(launchProblem({ name: ' a ', slug: 'abc' }))
    assert.ok(launchProblem({ name: 'x'.repeat(61), slug: 'abc' }))
    assert.ok(launchProblem({ name: 'Fine', slug: '' }))
    assert.ok(launchProblem({ name: 'Fine', slug: 'login' }))
})

test('launchProblem never asks what kind of site it is', () => {
    for (const input of [{ name: '', slug: '' }, { name: 'Fine', slug: 'fine-shop' }, { name: 'x', slug: 'login' }]) {
        assert.notEqual(launchProblem(input), 'Choose what you are building')
    }
})

test('nextSlug follows the name until the address is edited', () => {
    assert.equal(nextSlug('Wanjiru Crafts', '', false), 'wanjiru-crafts')
    assert.equal(nextSlug('Wanjiru Crafts Ltd', 'my-own', true), 'my-own')
})
