#!/usr/bin/env node
// Build the folder-rooted Agent Skill archive used by release downloads.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const skillsDir = fileURLToPath(new URL('../skills/', import.meta.url));
const distDir = fileURLToPath(new URL('../dist/skill/', import.meta.url));
const skill = readFileSync(join(skillsDir, 'fsb', 'SKILL.md'), 'utf8');
const frontmatter = skill.match(/^---\n([\s\S]*?)\n---\n/u)?.[1];
const metadata = frontmatter?.match(/^metadata:\n((?:  [^\n]+(?:\n|$))+)/mu)?.[1];
const version = metadata?.match(/^  version: "(\d+\.\d+\.\d+)"$/mu)?.[1];
if (!version) throw new Error('Expected a quoted metadata.version in fsb/SKILL.md');

mkdirSync(distDir, { recursive: true });
const outZip = join(distDir, `FSB-Skill-${version}.zip`);
rmSync(outZip, { force: true });
execFileSync('zip', [
  '-Xrq', outZip, 'fsb/', '-x', '.*', '*/.*', '*/node_modules/', '*/node_modules/*',
], { cwd: skillsDir, stdio: 'inherit' });
console.log('Packaged', outZip);
