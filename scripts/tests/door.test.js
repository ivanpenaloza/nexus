// The program that CloudFront runs before each request, as Terraform sends it.
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const code = readFileSync(join(__dirname, '../../infra/terraform/stacks/server/door.js'), 'utf8');
const door = (allowed) =>
  new Function(`${code.replace('/*ALLOWED*/ []', JSON.stringify(allowed))}; return handler`)();
const ask = (handler, ip, uri = '/') => handler({ viewer: { ip }, request: { uri } });

test('only the addresses of the list come in', () => {
  const handler = door(['203.0.113.7/32', '198.51.100.0/22', '10.0.0.0/8']);
  for (const ip of ['203.0.113.7', '198.51.100.0', '198.51.103.255', '10.255.0.1'])
    assert.equal(ask(handler, ip).uri, '/index.html', ip);
  for (const ip of ['203.0.113.6', '203.0.113.8', '198.51.104.0', '198.51.99.255', '11.0.0.0', '2001:db8::1', '', '203.0.113.7.1', '999.0.0.1'])
    assert.equal(ask(handler, ip).statusCode, 403, ip);
});

test('an empty list lets in nobody', () => assert.equal(ask(door([]), '203.0.113.7').statusCode, 403));

test('every screen is the same page, and files and the API stay as they are', () => {
  const handler = door(['203.0.113.7/32']);
  const goes = (uri) => ask(handler, '203.0.113.7', uri).uri;
  assert.equal(goes('/projects/card-default/models/3'), '/index.html');
  for (const uri of ['/assets/index-a1.js', '/maps/streets.pmtiles', '/favicon.svg', '/api/projects', '/api/health'])
    assert.equal(goes(uri), uri);
});
