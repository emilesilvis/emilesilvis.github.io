# Agent discovery on emilesilvis.com

## GitHub Pages

The ordinary Pages build publishes a [read-only API](../agents/api.md), the
RFC 9727 catalog, the AI catalog and a [skill](../agents/SKILL.md) with its
SHA-256 digest. Keep `.well-known/` in the Pages artifact when updating the
upload action. The index includes each canonical post, page and project once.
The homepage has its own `/index.md`. Posts and pages use the authored Markdown
after template values are resolved. HTML guides are converted at build time.
Interactive apps get a description and a link back to the working app.

The shared template registers `search_site` in browsers with WebMCP. Search
runs locally on the public index. Geomake can prefill answers and public names
for manual submission. The private recovery form stays outside WebMCP.

The crawler policy in `build.py` allows search and declines AI training and
AI input, following the example in [issue #49](https://github.com/emilesilvis/emilesilvis.github.io/issues/49).
Review those preferences there before changing the published policy.

## Verify the Worker locally

After the [README checks](../README.md), serve the build in one terminal and
start the Worker in another. The local upstream keeps requests on your machine.

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory out
```

```sh
npx wrangler@4.176.2 dev --local --local-upstream 127.0.0.1:8000 --upstream-protocol http
```

Run these probes against the local Worker. After deployment repeat with
`base=https://emilesilvis.com`.

```sh
base=http://127.0.0.1:8787
curl -fsSI "$base/"
curl -fsSI -H 'Accept: text/markdown' "$base/"
curl -fsSi "$base/.well-known/api-catalog"
curl -fsSi "$base/.well-known/ai-catalog.json"
curl -fsSi "$base/mcp/server-card"
curl -fsS "$base/mcp" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_site","arguments":{"query":"unit circle"}}}'
```

Both homepage responses should include discovery links and `Vary: Accept`.
Expect HTML first and UTF-8 Markdown second. Check for `application/linkset+json`,
`application/ai-catalog+json` and `application/mcp-server-card+json` respectively.
The MCP result should include the interactive unit circle.

## Production rollout

1. Deploy Pages through the existing workflow. Check that `/api/index.json`,
   `/index.md` and `/.well-known/agent-skills/index.json` resolve on the public site.
2. The [Worker route](https://developers.cloudflare.com/workers/configuration/routing/routes/)
   in [wrangler.toml](../wrangler.toml) requires an active Cloudflare zone with
   the apex proxied to GitHub Pages. Confirm DNS and origin TLS before enabling
   it. Keep the existing Pages custom domain. The Pages workflow leaves DNS and
   the Worker untouched.
3. From an authenticated checkout with `npm ci --ignore-scripts` complete, run
   `npx wrangler@4.176.2 deploy --dry-run`, then `npx wrangler@4.176.2 deploy`.
   Repeat the probes above. Only the Worker adds the MCP card to the AI catalog
   and serves the stateless endpoint. Redeploy it after edits to the Worker,
   shared search module or AI catalog. Content updates need only a Pages build.
4. Add [the zone fragment](../worker/dns-aid.zone) to existing DNS once the
   endpoint works. Preserve existing DNS records. The service runs at the apex
   over HTTP/2. The MCP alias and catalog target both point there. Enable DNSSEC
   where supported.

[DNS-AID](https://datatracker.ietf.org/doc/draft-mozleywilliams-dawn-dnsaid/)
uses draft parameters. Where supported, use `proto=mcp path=/mcp` and
`well-known=ai-catalog.json` in place of the numeric keys. The fragment uses
[private key numbers](https://github.com/dns-aid/dns-aid-core/blob/main/src/dns_aid/core/models.py)
65402 for the protocol and 65409 for the catalog, plus a local private key
65410 for the path. Clients may use different numbers. Keep the TXT fallbacks
and omit these keys from `mandatory`.

```sh
dig +short emilesilvis.com SVCB
dig +short _mcp._agents.emilesilvis.com SVCB
dig +short _index._agents.emilesilvis.com SVCB
```

Check the published records against the fragment, then rerun the
[Cloudflare scan](https://isitagentready.com/). To roll back, remove the
added DNS-AID records and disable the Worker route. The static index,
Markdown links and browser tools still work directly from Pages.
