import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import catalog from '../agents/ai-catalog.json' with { type: 'json' };
import { annotations, description, name, searchSite, title } from '../static/js/webmcp.mjs';

const homeLinks = [
  '</.well-known/api-catalog>; rel="api-catalog"',
  '</.well-known/ai-catalog.json>; rel="ai-catalog"',
  '</api/docs.md>; rel="service-doc"',
  '</index.md>; rel="alternate"; type="text/markdown"',
].join(', ');
const markdownType = 'text/markdown; charset=utf-8';
const serverInfo = { name: 'com.emilesilvis/site', version: '1.0.0' };
const endpoint = 'https://emilesilvis.com/mcp';
const card = {
  $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
  ...serverInfo,
  description: 'Search public posts, pages and interactive projects by Emile Silvis.',
  remotes: [{ type: 'streamable-http', url: endpoint }],
};
// Only advertise the server on the deployment that actually handles MCP.
const cardEntry = {
  identifier: 'urn:air:emilesilvis.com:site:mcp',
  displayName: title,
  type: 'application/mcp-server-card+json',
  url: endpoint + '/server-card',
  representativeQueries: ['Search for posts on computing.', 'Find the interactive unit circle.'],
};

function discoveryResponse(request, type, value) {
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(value), {
    headers: {
      'Content-Type': type,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}

function handleMcp(request, origin) {
  const url = new URL(request.url);
  const source = request.headers.get('Origin');
  if (source !== null && source !== url.origin) return new Response('Forbidden', { status: 403 });
  const handler = createMcpHandler(() => {
    const server = new McpServer(serverInfo);
    server.registerTool(name, {
      title, description, annotations,
      inputSchema: z.object({ query: z.string().trim().min(1).max(200) }),
    }, async ({ query }) => {
      const result = await searchSite(query, () => origin(new Request(new URL('/api/index.json', url))));
      return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
    });
    return server;
  }, { maxRequestBodySize: 16384 });
  return handler.fetch(request);
}

function wantsMarkdown(accept) {
  const weights = new Map();
  for (const range of accept.toLowerCase().split(',')) {
    const [type, ...params] = range.split(';').map(part => part.trim());
    const q = params.find(p => p.startsWith('q='));
    weights.set(type, q ? Number(q.slice(2)) : 1);
  }
  const markdown = weights.get('text/markdown');
  const html = weights.get('text/html') ?? weights.get('text/*') ?? weights.get('*/*') ?? 0;
  return markdown > 0 && markdown <= 1 && markdown >= html;
}

function markdownPath(path) {
  if (path === '/' || path === '/index.html') return '/index.md';
  return path.replace(/(\/index\.html|\.html|\/)$/, '') + '.md';
}

export async function serve(request, origin) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === '/mcp') return handleMcp(request, origin);
  if (!['GET', 'HEAD'].includes(request.method)) return origin(request);

  if (path === '/mcp/server-card') return discoveryResponse(request, cardEntry.type, card);
  if (path === '/.well-known/ai-catalog.json') {
    return discoveryResponse(request, 'application/ai-catalog+json', {
      ...catalog, entries: [...catalog.entries, cardEntry],
    });
  }

  // Let Pages resolve extensionless URLs, directory redirects and missing pages.
  let response = await origin(request);
  if (!response.ok && response.status !== 304) return response;
  const html = /^text\/html\b/i.test(response.headers.get('Content-Type')) ||
    (response.status === 304 && (!path.includes('.') || path.endsWith('.html')));
  let markdown = path.endsWith('.md');
  if (!html && !markdown && path !== '/.well-known/api-catalog') return response;

  // Different origin paths keep the upstream cache independent of Accept.
  if (html && wantsMarkdown(request.headers.get('Accept') || '')) {
    url.pathname = markdownPath(path);
    const variant = await origin(new Request(url, request));
    if (variant.ok || variant.status === 304) {
      response.body?.cancel();
      response = variant;
      markdown = true;
    } else {
      variant.body?.cancel();
    }
  }

  const headers = new Headers(response.headers);
  if (path === '/.well-known/api-catalog') headers.set('Content-Type', 'application/linkset+json');
  if (markdown) headers.set('Content-Type', markdownType);
  if (html && !/(^|,)\s*accept\s*(,|$)/i.test(headers.get('Vary') || '')) headers.append('Vary', 'Accept');
  if (path === '/' || path === '/index.html') headers.append('Link', homeLinks);
  return new Response(response.body, { status: response.status, headers });
}

export default { fetch: request => serve(request, fetch) };
