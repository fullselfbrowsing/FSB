// Stage only the public plugin payload inside build/, which npm packs even with --ignore-scripts.
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const source = fileURLToPath(new URL('../skills/fsb/', import.meta.url));
const destination = fileURLToPath(new URL('../mcp/build/skills/fsb/', import.meta.url));
const references = readdirSync(join(source, 'references')).filter(name => name.endsWith('.md'));
for (const file of ['SKILL.md', 'USAGE.md', '.mcp.json', '.claude-plugin/plugin.json',
  ...references.map(name => 'references/' + name)]) {
  mkdirSync(dirname(join(destination, file)), { recursive: true });
  cpSync(join(source, file), join(destination, file));
}
