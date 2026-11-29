import { test } from 'node:test'
import assert from 'node:assert/strict'
import { challengeFromVerifier, isValidChallenge, verifierMatches } from './pkce-logic.ts'

const V = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
const C = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'

test('challengeFromVerifier matches the RFC 7636 appendix B vector', () => {
  assert.equal(challengeFromVerifier(V), C)
})

test('isValidChallenge accepts only 43-char base64url', () => {
  assert.equal(isValidChallenge(C), true)
  assert.equal(isValidChallenge('short'), false)
  assert.equal(isValidChallenge('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw+cM'), false) // '+' not base64url
  assert.equal(isValidChallenge(null), false)
})

test('verifierMatches compares a verifier against a challenge', () => {
  assert.equal(verifierMatches(V, C), true)
  assert.equal(verifierMatches('wrong-verifier-wrong-verifier-wrong-verifie', C), false)
  assert.equal(verifierMatches(undefined, C), false)
})
