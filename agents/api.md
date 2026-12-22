# Emile Silvis site index

[Download the index](/api/index.json) or [read its OpenAPI description](/api/openapi.json).
The API is public and read-only. Each site build replaces the complete snapshot.

`GET /api/index.json` returns an array of posts, pages and interactive projects.
Each item includes a title, description, kind, canonical HTML URL (`url`) and
direct Markdown URL (`markdown`). Posts appear first, newest first, with an
ISO publication date (`published`). Search titles and descriptions locally.

For example, list the five most recent posts with their canonical links.

```sh
curl -fsS https://emilesilvis.com/api/index.json |
  jq '[.[] | select(.kind == "post")][:5] | .[] | {title, url}'
```

`GET /api/status.json` is a static availability probe. Check for HTTP 200 and
compare its `items` count with the length of the index from the same build.
