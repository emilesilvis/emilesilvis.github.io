"""Produce offline, read-only representations of the site's public content."""

from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup
from markdownify import MarkdownConverter
import yaml

from config import HOSTNAME, SITE_NAME

ROOT = Path(__file__).parent
AGENTS = ROOT / 'agents'


def json_text(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + '\n'


def markdown_url(url):
    return (url.rstrip('/').removesuffix('.html') or '/index') + '.md'


def project_markdown(project):
    """Keep long-form HTML guides readable and link back to interactive apps."""
    url = HOSTNAME + project['url']
    page = BeautifulSoup((ROOT / project['source']).read_text(encoding='utf-8'), 'html.parser')
    main = page.main
    if main and main.find('h1', recursive=False):
        for tag in main.select('script, style, form, button, nav, [hidden]'):
            tag.decompose()
        for tag in main.select('[href], [src]'):
            for attr in ('href', 'src'):
                if tag.has_attr(attr):
                    tag[attr] = urljoin(url, tag[attr])
        body = MarkdownConverter(heading_style='ATX').convert_soup(main).strip()
    else:
        body = ''
    if not body:
        body = f"# {project['title']}\n\n{project['description']}"
    return f'{body}\n\n[Open the project]({url})\n'


def agent_files(posts, pages, extras):
    """Return UTF-8 files so the generator can reserve paths before replacing out/."""
    skill = (AGENTS / 'SKILL.md').read_text(encoding='utf-8')
    frontmatter = re.match(r'\A---\n(.*?)\n---\n', skill, re.S)
    if not frontmatter:
        raise ValueError('agents/SKILL.md needs YAML frontmatter')
    metadata = yaml.safe_load(frontmatter[1])
    name = metadata['name']
    if len(name) > 64 or not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', name):
        raise ValueError('Invalid skill name in agents/SKILL.md')
    skill_path = f".well-known/agent-skills/{metadata['name']}/SKILL.md"
    files = {
        skill_path: skill,
        '.well-known/agent-skills/index.json': json_text({
            '$schema': 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
            'skills': [{
                'name': metadata['name'], 'description': metadata['description'],
                'type': 'skill-md', 'url': f'{HOSTNAME}/{skill_path}',
                'digest': 'sha256:' + sha256(skill.encode('utf-8')).hexdigest(),
            }],
        }),
        '.well-known/api-catalog': json_text({'linkset': [{
            'anchor': HOSTNAME + '/api/index.json',
            'service-desc': [{'href': HOSTNAME + '/api/openapi.json', 'type': 'application/json'}],
            'service-doc': [{'href': HOSTNAME + '/api/docs.md', 'type': 'text/markdown'}],
            'status': [{'href': HOSTNAME + '/api/status.json', 'type': 'application/json'}],
        }]}),
        '.well-known/ai-catalog.json': (AGENTS / 'ai-catalog.json').read_text(encoding='utf-8'),
        'api/docs.md': (AGENTS / 'api.md').read_text(encoding='utf-8'),
        'api/openapi.json': (AGENTS / 'openapi.json').read_text(encoding='utf-8'),
    }
    items = []

    def add(url, title, description, kind, markdown, published=None):
        path = markdown_url(url).lstrip('/')
        if path in files or path == 'index.md':
            raise ValueError(f'Output collision at {path}')
        files[path] = markdown
        item = dict(url=HOSTNAME + url, markdown=f'{HOSTNAME}/{path}', kind=kind,
                    title=title, description=description)
        if published:
            item['published'] = published.isoformat()
        items.append(item)

    for document in [*posts, *pages]:
        date = f'{document.published.isoformat()}\n\n' if document.published else ''
        add(document.url, document.title, document.description, 'post' if date else 'page',
            f'# {document.heading}\n\n{date}{document.body.strip()}\n', document.published)
    for project in extras.values():
        if not project.get('alias'):
            add(project['url'], project['title'], project['description'], 'project', project_markdown(project))

    files['api/index.json'] = json_text(items)
    files['api/status.json'] = json_text({'items': len(items)})
    archive = [f'# {SITE_NAME}', '', '[Projects](/projects.html) · [Books read](/books-read.html)', '', '## Posts', '']
    archive.extend(f'- {post.published.isoformat()} [{post.title}]({post.url})' for post in posts)
    files['index.md'] = '\n'.join(archive) + '\n'
    return files
