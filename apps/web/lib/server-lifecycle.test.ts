import { test } from 'node:test'
import assert from 'node:assert/strict'
import { provisionServer, ProvisionError, type ProvisionDeps, type ProvisionInput } from './server-lifecycle.ts'

const INPUT: ProvisionInput = {
  orgId: 'org-1',
  createdBy: 'user-1',
  backend: 'upcloud',
  server: { title: 'web', hostname: 'web', zone: 'de-fra1', plan: '1xCPU-1GB', templateUuid: 'tpl', storageSize: 25 },
  agentUserData: (token) => `#cloud-config token=${token}`,
  billing: { hourlyRateCents: 100 },
}

const VM = { uuid: '00aa11bb-2222-4333-8444-555566667777', state: 'maintenance', title: 'web' }

function fakes(over: Partial<ProvisionDeps> = {}) {
  const calls: string[] = []
  const deps: ProvisionDeps = {
    createIntentRow: async (i) => {
      calls.push(`intent ${i.backend} ${i.title}`)
      return { id: 'row-1' }
    },
    newToken: () => 'tok',
    hashToken: (t) => `hash(${t})`,
    createEnrolment: async (id, hash) => {
      calls.push(`enrolment ${id} ${hash}`)
    },
    createServer: async (i) => {
      calls.push(`upcloud ${i.labels['mcloud-server-id']} ${i.userData ?? 'none'}`)
      return { server: VM, privateKey: 'KEY' }
    },
    attachUpcloudUuid: async (id, uuid) => {
      calls.push(`attach ${id} ${uuid}`)
    },
    seedBilling: async (id, cents) => {
      calls.push(`bill ${id} ${cents}`)
    },
    removeRow: async (id) => {
      calls.push(`remove ${id}`)
    },
    log: () => {},
    ...over,
  }
  return { deps, calls }
}

test('records the row and the token before the VM exists, labels the VM, then attaches and bills', async () => {
  const { deps, calls } = fakes()
  const res = await provisionServer(deps, INPUT)
  assert.deepEqual(res, { server: VM, privateKey: 'KEY' })
  assert.deepEqual(calls, [
    'intent upcloud web',
    'enrolment row-1 hash(tok)',
    'upcloud row-1 #cloud-config token=tok',
    'attach row-1 00aa11bb-2222-4333-8444-555566667777',
    'bill row-1 100',
  ])
})

test('without an agent install there is no token and no user data; reverb is not billed', async () => {
  const { deps, calls } = fakes()
  await provisionServer(deps, { ...INPUT, backend: 'reverb', agentUserData: null, billing: null })
  assert.deepEqual(calls, ['intent reverb web', 'upcloud row-1 none', 'attach row-1 00aa11bb-2222-4333-8444-555566667777'])
})

test('UpCloud refusing removes the row and bills nothing', async () => {
  const { deps, calls } = fakes({
    createServer: async () => {
      throw new Error('SERVER_LIMIT: too many servers')
    },
  })
  await assert.rejects(provisionServer(deps, INPUT), (e: unknown) => {
    assert.ok(e instanceof ProvisionError)
    assert.equal(e.status, 502)
    assert.match(e.message, /too many servers/)
    return true
  })
  assert.deepEqual(calls.slice(-1), ['remove row-1'])
  assert.ok(!calls.some((c) => c.startsWith('bill')))
})

test('a failed enrolment insert stops before UpCloud is called', async () => {
  const { deps, calls } = fakes({
    createEnrolment: async () => {
      throw new Error('db down')
    },
  })
  await assert.rejects(provisionServer(deps, INPUT), (e: unknown) => e instanceof ProvisionError && e.status === 500)
  assert.ok(!calls.some((c) => c.startsWith('upcloud')))
  assert.deepEqual(calls.slice(-1), ['remove row-1'])
})

test('a failed intent row stops before anything else', async () => {
  const { deps, calls } = fakes({
    createIntentRow: async () => {
      throw new Error('db down')
    },
  })
  await assert.rejects(provisionServer(deps, INPUT), (e: unknown) => e instanceof ProvisionError && e.status === 500)
  assert.deepEqual(calls, [])
})

test('a failed attach still returns the server and its one-time key; the row stays for the reconciler', async () => {
  const logged: string[] = []
  const { deps, calls } = fakes({
    attachUpcloudUuid: async () => {
      throw new Error('db blip')
    },
    log: (m) => logged.push(m),
  })
  const res = await provisionServer(deps, INPUT)
  assert.equal(res.privateKey, 'KEY')
  assert.ok(!calls.some((c) => c.startsWith('remove')))
  assert.ok(logged.some((m) => m.includes('row-1')))
})

test('a failed billing seed still returns the server; the reconciler seeds it later', async () => {
  const { deps } = fakes({
    seedBilling: async () => {
      throw new Error('db blip')
    },
  })
  const res = await provisionServer(deps, INPUT)
  assert.equal(res.privateKey, 'KEY')
})

import { labelsOf, toUpcloudLabels } from './server-lifecycle.ts'

test('labels round-trip through UpCloud shape', () => {
  assert.deepEqual(toUpcloudLabels({ 'mcloud-server-id': 'row-1' }), { label: [{ key: 'mcloud-server-id', value: 'row-1' }] })
  assert.deepEqual(labelsOf({ labels: { label: [{ key: 'mcloud-server-id', value: 'row-1' }] } }), { 'mcloud-server-id': 'row-1' })
  assert.deepEqual(labelsOf({}), {})
  assert.deepEqual(labelsOf({ labels: { label: [{ key: 5, value: 'x' }] } as never }), {})
})

import { deleteServerFlow, nextDeleteStep, type DeleteDeps } from './server-lifecycle.ts'

test('nextDeleteStep', () => {
  assert.equal(nextDeleteStep('started'), 'stop')
  assert.equal(nextDeleteStep('error'), 'stop')
  assert.equal(nextDeleteStep('maintenance'), 'wait')
  assert.equal(nextDeleteStep('stopped'), 'delete')
  assert.equal(nextDeleteStep(null), 'done')
})

/** A fake UpCloud VM that moves started → maintenance → stopped → gone as it is told to. */
function deleteFakes(initial: string | null, over: Partial<DeleteDeps> = {}) {
  let vm: string | null = initial
  let clock = 0
  const calls: string[] = []
  let polls = 0
  const deps: DeleteDeps = {
    getVmState: async () => {
      polls++
      if (vm === 'maintenance' && polls > 2) vm = 'stopped'
      return vm
    },
    stopServer: async () => {
      calls.push('stop')
      vm = 'maintenance'
    },
    deleteServer: async () => {
      calls.push('delete')
      vm = null
    },
    markDeleting: async () => {
      calls.push('deleting')
    },
    removeRow: async () => {
      calls.push('remove')
    },
    sleep: async (ms) => {
      clock += ms
    },
    now: () => clock,
    ...over,
  }
  return { deps, calls }
}

const ROW = { id: 'row-1', upcloudUuid: '00aa11bb-2222-4333-8444-555566667777' }

test('a running server is marked deleting, stopped, waited for, deleted and its row removed', async () => {
  const { deps, calls } = deleteFakes('started')
  assert.equal(await deleteServerFlow(deps, ROW), 'deleted')
  assert.deepEqual(calls, ['deleting', 'stop', 'delete', 'remove'])
})

test('a VM that is already gone only removes the row', async () => {
  const { deps, calls } = deleteFakes(null)
  assert.equal(await deleteServerFlow(deps, ROW), 'deleted')
  assert.deepEqual(calls, ['deleting', 'remove'])
})

test('running the flow twice converges: the second run only removes the row again', async () => {
  const { deps, calls } = deleteFakes('stopped')
  await deleteServerFlow(deps, ROW)
  await deleteServerFlow(deps, ROW)
  assert.deepEqual(calls, ['deleting', 'delete', 'remove', 'deleting', 'remove'])
})

test('UpCloud answering 404 to stop or delete counts as gone', async () => {
  const notFound = Object.assign(new Error('NOT_FOUND'), { status: 404 })
  let vm: string | null = 'started'
  const { deps, calls } = deleteFakes('started', {
    getVmState: async () => vm,
    stopServer: async () => {
      vm = null
      throw notFound
    },
  })
  assert.equal(await deleteServerFlow(deps, ROW), 'deleted')
  assert.deepEqual(calls, ['deleting', 'remove'])
})

test('a stop that never finishes in time leaves the row deleting for the reconciler', async () => {
  const { deps, calls } = deleteFakes('started', { getVmState: async () => 'maintenance' })
  assert.equal(await deleteServerFlow(deps, ROW, { waitMs: 10_000, pollMs: 3_000 }), 'deleting')
  assert.ok(!calls.includes('remove'))
})

test('other UpCloud errors propagate and the row stays deleting', async () => {
  const { deps, calls } = deleteFakes('stopped', {
    deleteServer: async () => {
      throw Object.assign(new Error('SERVER_LOCKED'), { status: 409 })
    },
  })
  await assert.rejects(deleteServerFlow(deps, ROW), /SERVER_LOCKED/)
  assert.ok(!calls.includes('remove'))
})
