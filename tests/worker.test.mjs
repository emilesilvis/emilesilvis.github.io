import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { serve } from '../worker/index.mjs';

const site = 'https://emilesilvis.com';

// Serve the actual generated Pages artifact. Never fall through to the network.
async function origin(request) {
  const url = new URL(request.url);
  assert.equal(url.origin, site);
  let file = 'out' + url.pathname;
  if (file.endsWith('/')) file += 'index.html';
  if (file === 'out/projects') file += '.html';
  try {
    const bytes = await readFile(file);
    const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.json') ? 'application/json' : 'text/plain';
    return new Response(request.method === 'HEAD' ? null : bytes, {
      headers: { 'Content-Type': type, Vary: 'Accept-Encoding' },
    });
  } catch (error) {
    if (error.code === 'ENOENT') return new Response('Missing', { status: 404 });
    throw error;
  }
}

function get(path, accept = '*/*', method = 'GET') {
  return serve(new Request(new URL(path, site), { method, headers: { Accept: accept } }), origin);
}

test('homepage advertises discovery and separates HTML from Markdown in caches', async () => {
  for (const [accept, markdown] of [
    ['*/*', false], ['text/markdown;q=0', false], ['text/html, text/markdown;q=0.1', false],
    ['text/markdown', true], ['Text/Markdown; charset=utf-8, text/html;q=0.5', true],
  ]) {
    const response = await get('/?test=1', accept);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Link'), /<\/.well-known\/api-catalog>; rel="api-catalog"/);
    assert.match(response.headers.get('Link'), /<\/.well-known\/ai-catalog.json>; rel="ai-catalog"/);
    assert.equal(response.headers.get('Vary'), 'Accept-Encoding, Accept');
    assert.equal(response.headers.get('Content-Type'), markdown ? 'text/markdown; charset=utf-8' : 'text/html');
    assert.match(await response.text(), markdown ? /^# Emile Silvis/ : /^<!doctype html>/);
  }
  const head = await get('/index.html', 'text/markdown', 'HEAD');
  assert.equal(head.headers.get('Content-Type'), 'text/markdown; charset=utf-8');
  assert.equal(head.body, null);
  assert.match(await (await get('/projects', 'text/markdown')).text(), /^# Projects/);
  assert.equal((await get('/unknown.html', 'text/markdown')).status, 404);
  assert.equal((await get('/api/index.json', 'text/markdown')).headers.get('Content-Type'), 'application/json');
});

test('API catalog links work and every published item has the advertised Markdown', async () => {
  const catalog = await get('/.well-known/api-catalog');
  assert.equal(catalog.headers.get('Content-Type'), 'application/linkset+json');
  const [api] = (await catalog.json()).linkset;
  const items = await (await get(api.anchor)).json();
  const status = await (await get(api.status[0].href)).json();
  assert.equal(status.items, items.length);
  assert.match(await (await get(api['service-doc'][0].href)).text(), /GET \/api\/index.json/);
  const schema = await (await get(api['service-desc'][0].href)).json();
  assert.ok(schema.paths['/index.json'].get);
  const sitemap = await readFile('out/sitemap.xml', 'utf8');
  const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual([site + '/', ...items.map(item => item.url)].sort(), urls.sort());
  for (const item of items) {
    const variant = await get(item.url, 'text/markdown');
    assert.equal(variant.headers.get('Content-Type'), 'text/markdown; charset=utf-8', item.url);
    const text = await variant.text();
    assert.match(text, /^# .+/m);
    assert.equal(text, await (await get(item.markdown)).text());
    assert.doesNotMatch(text, /seo_description:|{{eu_average_exposure}}/);
  }
});

test('crawler directives, skill digest and catalog entries match deployed files', async () => {
  assert.match(await readFile('out/robots.txt', 'utf8'), /Content-Signal: ai-train=no, search=yes, ai-input=no/);
  const index = await (await get('/.well-known/agent-skills/index.json')).json();
  assert.equal(index.$schema, 'https://schemas.agentskills.io/discovery/0.2.0/schema.json');
  const [skill] = index.skills;
  assert.equal(skill.type, 'skill-md');
  const bytes = await (await get(skill.url)).arrayBuffer();
  assert.equal(skill.digest, 'sha256:' + createHash('sha256').update(new Uint8Array(bytes)).digest('hex'));
  const catalog = await get('/.well-known/ai-catalog.json');
  assert.equal(catalog.headers.get('Content-Type'), 'application/ai-catalog+json');
  assert.equal(catalog.headers.get('Access-Control-Allow-Origin'), '*');
  const { entries } = await catalog.json();
  assert.ok(entries.some(entry => entry.url === skill.url));
  for (const entry of entries) {
    assert.match(entry.identifier, /^urn:air:emilesilvis\.com:[a-z-]+:[a-z-]+$/);
    assert.ok(entry.displayName && entry.representativeQueries.length >= 2 && entry.representativeQueries.length <= 5);
    assert.ok(entry.url && !('data' in entry));
    const response = await get(entry.url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type').split(';')[0], entry.type);
  }
});

test('the advertised MCP server initializes, lists and executes public search', async () => {
  const { entries } = await (await get('/.well-known/ai-catalog.json')).json();
  const card = await get(entries.find(entry => entry.type === 'application/mcp-server-card+json').url);
  assert.equal(card.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(card.headers.get('Cache-Control'), 'public, max-age=3600');
  const { name, version, remotes } = await card.json();
  assert.deepEqual(remotes, [{ type: 'streamable-http', url: site + '/mcp' }]);
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  async function rpc(method, params) {
    const response = await serve(new Request(remotes[0].url, {
      method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }), origin);
    assert.equal(response.status, 200);
    const text = await response.text();
    const message = JSON.parse(text.match(/^data: (.*)$/m)?.[1] ?? text);
    assert.equal(message.error, undefined);
    return message.result;
  }
  const info = await rpc('initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' },
  });
  assert.deepEqual(info.serverInfo, { name, version });
  const [tool] = (await rpc('tools/list', {})).tools;
  assert.equal(tool.annotations.readOnlyHint, true);
  const result = await rpc('tools/call', { name: tool.name, arguments: { query: 'unit circle' } });
  assert.ok(result.structuredContent.results.some(item => item.url === site + '/unit-circle.html'));
  const foreign = new Request(remotes[0].url, { method: 'POST', headers: { Origin: 'https://example.org' } });
  assert.equal((await serve(foreign, origin)).status, 403);
});
