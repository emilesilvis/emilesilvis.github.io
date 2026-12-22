// The browser and the remote MCP tool search the same public index.
export const name = 'search_site';
export const title = 'Search Emile Silvis’s site';
export const description = 'Find up to ten posts, pages or projects by words in their titles and descriptions.';
export const annotations = { readOnlyHint: true };

export async function searchSite(query, getIndex) {
  if (typeof query !== 'string' || !query.trim() || query.length > 200) {
    throw new TypeError('Enter a search term of up to 200 characters.');
  }
  const terms = query.toLowerCase().trim().split(/\s+/);
  const response = await getIndex();
  if (!response.ok) throw new Error('The site index is unavailable.');
  const items = await response.json();
  const results = items.filter(item => {
    const text = (item.title + ' ' + item.description).toLowerCase();
    return terms.every(term => text.includes(term));
  });
  return { results: results.slice(0, 10) };
}

async function register() {
  const modern = window.toolManager?.registerTool;
  const context = document.modelContext?.registerTool ? document.modelContext : navigator.modelContext;
  if (!modern && !context?.registerTool) return;

  const controller = new AbortController();
  const options = { signal: controller.signal };
  window.addEventListener('pagehide', event => {
    if (!event.persisted) controller.abort();
  });
  const inputSchema = {
    type: 'object', additionalProperties: false, required: ['query'],
    properties: { query: { type: 'string', minLength: 1, maxLength: 200 } },
  };
  const outputSchema = {
    type: 'object', required: ['results'],
    properties: { results: { type: 'array', items: { type: 'object' } } },
  };
  const execute = async ({ query }) => searchSite(query, () => fetch('/api/index.json', options));
  if (modern) {
    await window.toolManager.registerTool({
      name, naturalLanguageProperties: { title, description, inputSchema, outputSchema, annotations }, execute,
    }, options);
  } else {
    await context.registerTool({ name, title, description, inputSchema, annotations, execute }, options);
  }
}

if (typeof window !== 'undefined') {
  register().catch(error => console.warn('WebMCP registration failed', error));
}
