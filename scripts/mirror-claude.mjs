// Run with Node 22+. Preview by default. Only pass trusted repository paths.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const roots = args.filter(arg => arg !== '--apply');
const plugins = path.join(os.homedir(), '.claude/plugins');
const glob = (cwd, pattern) => fs.existsSync(cwd)
  ? fs.globSync(pattern, {cwd}).map(file => path.join(cwd, file)) : [];
const exists = file => !!fs.lstatSync(file, {throwIfNoEntry:false});

function mirror(root) {
  const settings = path.join(root, '.claude/settings.json');
  if (!exists(settings)) return;
  const enabled = JSON.parse(fs.readFileSync(settings, 'utf8')).enabledPlugins ?? {};
  const links = new Map();
  const report = [];
  function addSkills(base, pattern) {
    const files = glob(base, pattern);
    for (const file of files) {
      const name = path.basename(path.dirname(file));
      if (links.has(name)) throw Error('Duplicate skill ' + name);
      links.set(name, path.dirname(file));
    }
    return files.length;
  }
  addSkills(root, '.claude/skills/*/SKILL.md');
  for (const [id, active] of Object.entries(enabled)) {
    if (!active || id === 'context7@claude-plugins-official') continue;
    if (!/^[\w-]+@[\w-]+$/.test(id)) throw Error('Unexpected plugin ID ' + id);
    const [name, market] = id.split('@');
    if (name.endsWith('-lsp')) {
      report.push(name + ' requires separate language tooling');
      continue;
    }
    const cache = path.join(plugins, 'cache', market, name);
    const versions = glob(cache, '*').sort((a,b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    const marketplace = path.join(plugins, 'marketplaces', market);
    const sources = [...versions, path.join(marketplace, 'plugins', name)];
    if (name === market || id === 'marketing-skills@marketingskills') sources.push(marketplace);
    if (!sources.some(dir => addSkills(dir, 'skills/*/SKILL.md'))) report.push('missing ' + id);
  }
  let count = 0;
  for (const [name, source] of links) {
    const dest = path.join(root, '.agents/skills', name);
    if (exists(dest)) {
      if (!fs.existsSync(dest) || fs.realpathSync(dest) !== fs.realpathSync(source))
        report.push('preserved existing ' + name);
      continue;
    }
    if (apply) {
      fs.mkdirSync(path.dirname(dest), {recursive:true});
      fs.symlinkSync(source, dest, 'dir');
    }
    count++;
  }
  if (enabled['context7@claude-plugins-official']) {
    const config = path.join(root, '.codex/config.toml');
    const current = exists(config) ? fs.readFileSync(config, 'utf8') : '';
    if (!current.includes('context7')) {
      report.push('add Context7');
      if (apply) {
        fs.mkdirSync(path.dirname(config), {recursive:true});
        fs.appendFileSync(config, '\n[mcp_servers.context7]\nurl = "https://mcp.context7.com/mcp"\n');
      }
    } else report.push('preserved existing Context7 config');
  }
  console.log(root, apply ? 'linked' : 'would link', count, ...report);
}
for (const root of roots.length ? roots : ['.']) {
  try { mirror(path.resolve(root)); }
  catch (error) { console.error(root, error.message); process.exitCode = 1; }
}
