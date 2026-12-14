# Matt's Volleyball

For frontend work, use the locally installed skills enabled in this project's
`.claude/settings.json`. Read the relevant SKILL.md before editing. Resolve
`<version>` to the installed version under the current user's home directory.

- For UI audits, accessibility, layout, and polish, use
  `~/.claude/plugins/cache/impeccable/impeccable/<version>/skills/impeccable/SKILL.md`.
- For new page designs and visual direction, use
  `~/.claude/plugins/cache/taste-skill/taste-skill/<version>/skills/taste-skill/SKILL.md`.

If these files are unavailable, use the project's existing Astro components,
Tailwind styles and typography. Keep schedules, scores and registration easy
to scan on phones. Use Context7 for dependency documentation when connected.
For video compositions, use Hyperframes if installed.

Check UI changes with `npm run build` and `npm run test:visual`. Inspect
visual differences before updating any baselines.
