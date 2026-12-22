// Builds src/ into public/, or with --serve serves it on http://localhost:8080,
// built afresh for each request.
//
// <sergey-import src="x"> inserts src/imports/x.html, or src/content/x.md with
// as="markdown". Each <sergey-template name="y"> inside it fills the
// <sergey-slot name="y" /> of what it inserts, and the rest fills <sergey-slot />.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Marked } from 'marked';

const SRC = 'src';
const OUT = 'public';
const PORT = 8080;

const SLOT = /<sergey-slot(?: name="([^"]*)")?\s*\/>/g;
const TEMPLATE = /<sergey-template name="([^"]*)">(.*?)<\/sergey-template>/gs;
const EMPTY_IMPORT = /<sergey-import src="([^"]*)"(?: as="([^"]*)")?\s*\/>/g;
const FILLED_IMPORT = /<sergey-import src="([^"]*)"(?: as="([^"]*)")?>(.*?)<\/sergey-import>/gs;

const markdown = new Marked({
  renderer: {
    heading({ tokens, depth, text }) {
      const id = text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
      return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
    },
  },
});

function readImport(src, as) {
  const file = as === 'markdown' ? `${SRC}/content/${src}.md` : `${SRC}/imports/${src}.html`;
  if (!fs.existsSync(file)) {
    console.warn(`WARNING: ${file} does not exist, so what imports it is left out`);
    return '';
  }
  const text = fs.readFileSync(file, 'utf8');
  return as === 'markdown' ? markdown.parse(text).trim() : text;
}

function readSlots(content) {
  const slots = {};
  const rest = content.replace(TEMPLATE, (_, name, value) => {
    slots[name] = value.trim();
    return '';
  });
  return { default: rest.trim(), ...slots };
}

function render(text, slots) {
  const expand = (_, src, as, content = '') => render(readImport(src, as), readSlots(content));
  return text
    .replace(SLOT, (_, name = 'default') => slots[name] ?? '')
    .replace(EMPTY_IMPORT, (match, src, as) => expand(match, src, as))
    .replace(FILLED_IMPORT, expand);
}

function renderPage(file) {
  const html = render(fs.readFileSync(file, 'utf8'), {});
  const leftover = html.match(/<\/?sergey-[^>]*>/);
  if (leftover !== null) throw new Error(`${file}: could not expand ${leftover[0]}`);
  return Buffer.from(html);
}

// The whole site, from path to contents.
function buildSite() {
  const site = new Map();
  for (const entry of fs.readdirSync(SRC, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(SRC, file);
    if (!entry.isFile() || /^(imports|content)\//.test(name)) continue;
    site.set(name, name.endsWith('.html') ? renderPage(file) : fs.readFileSync(file));
  }
  return site;
}

function write(site) {
  fs.rmSync(OUT, { recursive: true, force: true });
  for (const [name, contents] of site) {
    fs.mkdirSync(path.dirname(`${OUT}/${name}`), { recursive: true });
    fs.writeFileSync(`${OUT}/${name}`, contents);
  }
  console.log(`Built ${site.size} files into ${OUT}/`);
}

function serve() {
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.pdf': 'application/pdf' };
  http
    .createServer((request, response) => {
      try {
        const name = decodeURIComponent(request.url.split('?')[0].slice(1)).replace(/(^|\/)$/, '$1index.html');
        const contents = buildSite().get(name);
        response.writeHead(contents === undefined ? 404 : 200, { 'Content-Type': types[path.extname(name)] ?? 'application/octet-stream' });
        response.end(contents);
      } catch (error) {
        console.error(error);
        response.writeHead(500, { 'Content-Type': 'text/plain' }).end(String(error));
      }
    })
    .listen(PORT, () => console.log(`Serving ${SRC}/ on http://localhost:${PORT}`));
}

if (process.argv.includes('--serve')) serve();
else write(buildSite());
