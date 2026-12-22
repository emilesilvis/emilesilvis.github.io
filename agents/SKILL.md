---
name: find-emile-silvis-writing
description: Find posts, reading lists and interactive projects on emilesilvis.com and cite their canonical URLs.
---

# Find writing by Emile Silvis

1. Fetch [the public index](https://emilesilvis.com/api/index.json). Match the
   topic against each item's title and description. For recent writing, filter
   by `kind` equal to `post` and use the publication dates.
2. Follow the selected item's `markdown` link for the text. An interactive
   project's summary links back to the browser experience. For the five-part
   computing series, start with [the reading order](https://emilesilvis.com/how-1-plus-1-becomes-2.html).
3. Return titles, dates where available and the canonical `url` of each match.
   Distinguish the author's writing from linked third-party sources. If no
   entry matches, say so.
