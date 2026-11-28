import { test } from 'node:test'
import assert from 'node:assert/strict'
import { autoHostname, defaultZone, formatMemory, isValidHostname, osFamilyOf, plansInTier, planTier, publicIpv4, sshCommand, sortZones, templatesByFamily, withoutUserData } from './new-server-logic.ts'

const z = (id: string) => ({ id, description: id })

test('recommended zones come first in their order, then green ones, then the rest', () => {
    const sorted = sortZones([z('us-nyc1'), z('uk-lon1'), z('se-sto1'), z('nl-ams1'), z('au-syd1'), z('de-fra1')]).map((x) => x.id)
    assert.deepEqual(sorted, ['nl-ams1', 'de-fra1', 'uk-lon1', 'se-sto1', 'au-syd1', 'us-nyc1'])
})

test('Amsterdam is the default zone when offered', () => {
    assert.equal(defaultZone([z('de-fra1'), z('nl-ams1')]), 'nl-ams1')
    assert.equal(defaultZone([z('de-fra1')]), 'de-fra1')
    assert.equal(defaultZone([]), '')
})

test('plans are grouped by tier, priced only, smallest first', () => {
    const p = (name: string, core_number: number, memory_amount: number) => ({ name, core_number, memory_amount, storage_size: 25 })
    const plans = [p('STARTER-2xCPU-4GB', 2, 4096), p('STARTER-1xCPU-1GB', 1, 1024), p('PREMIUM-1xCPU-2GB', 1, 2048), p('STARTER-9xCPU-9GB', 9, 9216)]
    assert.equal(planTier('PREMIUM-1xCPU-2GB'), 'Premium')
    const names = plansInTier(plans, 'Starter', (n) => n !== 'STARTER-9xCPU-9GB').map((x) => x.name)
    assert.deepEqual(names, ['STARTER-1xCPU-1GB', 'STARTER-2xCPU-4GB'])
})

test('templates group by Linux family; others are dropped', () => {
    const t = (title: string) => ({ uuid: title, title, os: 'linux' })
    const groups = templatesByFamily([t('Ubuntu Server 24.04 LTS'), t('Windows Server 2022'), t('Debian GNU/Linux 12'), t('Ubuntu Server 22.04 LTS')])
    assert.deepEqual(groups.ubuntu?.map((x) => x.title), ['Ubuntu Server 24.04 LTS', 'Ubuntu Server 22.04 LTS'])
    assert.equal(groups.debian?.length, 1)
    assert.equal(osFamilyOf('Windows Server 2022'), null)
})

test('memory reads in GB', () => {
    assert.equal(formatMemory(1024), '1 GB')
    assert.equal(formatMemory(1536), '1.5 GB')
})

test('hostnames are validated like UpCloud does', () => {
    assert.ok(isValidHostname('api.example.com'))
    assert.ok(isValidHostname('web-1'))
    assert.ok(!isValidHostname('-web'))
    assert.ok(!isValidHostname('my server'))
    assert.ok(!isValidHostname('api..example.com'))
    assert.ok(!isValidHostname(''))
})

test('the public IPv4 is found, and absent until assigned', () => {
    const ip = (address: string, family: string, access: string) => ({ address, family, access })
    assert.equal(publicIpv4({ ip_addresses: { ip_address: [ip('10.0.0.5', 'IPv4', 'utility'), ip('2001:db8::1', 'IPv6', 'public'), ip('203.0.113.7', 'IPv4', 'public')] } }), '203.0.113.7')
    assert.equal(publicIpv4({ ip_addresses: { ip_address: [ip('10.0.0.5', 'IPv4', 'utility')] } }), undefined)
    assert.equal(publicIpv4({}), undefined)
    assert.equal(publicIpv4(null), undefined)
})

test('the ssh command uses the given host and the hostname for the key file', () => {
    assert.equal(sshCommand('api.example.com', '203.0.113.7'), 'ssh -i api.example.com.pem root@203.0.113.7')
    assert.equal(sshCommand('web', '10.77.0.9', 'bentley@reverb'), 'ssh -J bentley@reverb -i web.pem root@10.77.0.9')
})

test('auto hostname follows the OS, plan and zone, like UpCloud', () => {
    assert.equal(autoHostname('ubuntu', { core_number: 1, memory_amount: 1024 }, 'nl-ams1'), 'ubuntu-1cpu-1gb-nl-ams1')
    assert.equal(autoHostname('debian', { core_number: 2, memory_amount: 4096 }, 'de-fra1'), 'debian-2cpu-4gb-de-fra1')
    assert.equal(autoHostname('ubuntu', { core_number: 1, memory_amount: 512 }, 'nl-ams1'), 'ubuntu-1cpu-512mb-nl-ams1')
    assert.equal(autoHostname(null, undefined, ''), 'server')
    assert.equal(autoHostname('ubuntu', undefined, 'nl-ams1'), 'ubuntu-nl-ams1')
    for (const h of ['ubuntu-1cpu-1gb-nl-ams1', 'server', 'ubuntu-1cpu-512mb-nl-ams1']) assert.ok(isValidHostname(h), h)
})

test('withoutUserData drops the cloud-init (it can carry the enrolment token) and keeps the rest', () => {
    const server = { uuid: 'u1', title: 't', user_data: '#cloud-config\nenrolToken: secret' }
    const clean = withoutUserData(server)
    assert.deepEqual(clean, { uuid: 'u1', title: 't' })
    assert.ok(!JSON.stringify(clean).includes('secret'))
    assert.deepEqual(withoutUserData({ uuid: 'u2' }), { uuid: 'u2' })
})
