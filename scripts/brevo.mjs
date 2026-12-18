#!/usr/bin/env node
// Email campaigns through the Brevo API, from the templates in emails/.
//
//   npm run brevo                                     check the key; show senders, lists, campaigns
//   npm run brevo -- draft emails/x.html --list 3     create a draft (sends nothing)
//   npm run brevo -- test 12 --to you@example.com     send a test of campaign 12
//   npm run brevo -- send 12                          show what would go out (sends nothing)
//   npm run brevo -- send 12 --yes                    send it to the whole list
//
// draft options: --sender <id> (default: matt@mattsvolleyball.com), --subject "..." (default: the template's <title>), and --list can
// be repeated. Needs BREVO_API_KEY in .env.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.brevo.com/v3';
const DEFAULT_SENDER = 'matt@mattsvolleyball.com';

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  // No .env: the key can also come from the environment.
}
const key = (process.env.BREVO_API_KEY ?? '').trim();
if (!key) fail('BREVO_API_KEY is not set. Add it to .env (see README, Email campaigns).');
if (key.startsWith('xsmtpsib-')) fail('That is an SMTP key. Create an API key instead: it starts with "xkeysib-".');

async function api(method, route, body) {
  const res = await fetch(`${API}${route}`, {
    method,
    headers: { 'api-key': key, Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { message: text.slice(0, 200) };
  }
  if (!res.ok) fail(`Brevo said no (${res.status} on ${method} ${route}): ${json.message ?? 'no details'}`);
  return json;
}

const activeSenders = async () => ((await api('GET', '/senders')).senders ?? []).filter((s) => s.active);

async function allLists() {
  const lists = [];
  for (;;) {
    const page = await api('GET', `/contacts/lists?limit=50&offset=${lists.length}`);
    lists.push(...(page.lists ?? []));
    if (!page.lists?.length || lists.length >= page.count) return lists;
  }
}

/** Contacts on a list. The count on the list itself is being retired by Brevo. */
const listSize = async (id) => (await api('GET', `/contacts/lists/${id}/contacts?limit=1`)).count ?? 0;

async function check() {
  const account = await api('GET', '/account');
  console.log(`✓ Connected to Brevo: ${account.companyName || account.email}`);
  for (const plan of account.plan ?? []) console.log(`  Plan: ${plan.type}, ${plan.credits} ${plan.creditsType ?? 'credits'} left`);

  console.log('\nActive senders');
  for (const s of await activeSenders()) console.log(`  ${s.id}  ${s.name} <${s.email}>`);

  console.log('\nLists');
  for (const l of await allLists()) console.log(`  ${l.id}  ${l.name} (${await listSize(l.id)} contacts)`);

  console.log('\nRecent campaigns');
  const { campaigns = [] } = await api('GET', '/emailCampaigns?limit=5&excludeHtmlContent=true');
  for (const c of campaigns) console.log(`  ${c.id}  [${c.status}] ${c.name}`);
}

const ENTITIES = { '&amp;': '&', '&#39;': "'", '&quot;': '"' };

async function draft(file, opts) {
  if (!file) fail('Which template? e.g. draft emails/name-the-league.html --list 3');
  if (!opts.list?.length) fail('Pick who gets it with --list <id>. Run `npm run brevo` to see the lists.');
  const listIds = opts.list.map(Number);
  if (listIds.some((id) => !Number.isInteger(id) || id <= 0)) fail('--list takes a list number, e.g. --list 3');

  // The templates open with a comment of notes to ourselves. Start at the
  // doctype so those never reach a player's inbox.
  const source = readFileSync(path.resolve(file), 'utf-8');
  const htmlContent = source.slice(Math.max(0, source.search(/<!doctype/i)));
  if (!/\{\{\s*unsubscribe\s*\}\}/.test(htmlContent)) fail(`${file} has no {{ unsubscribe }} link. Add one to the footer first.`);
  const title = htmlContent.match(/<title>([^<]*)<\/title>/i)?.[1].trim() ?? '';
  const subject = opts.subject ?? title.replace(/&amp;|&#39;|&quot;/g, (e) => ENTITIES[e]);
  if (!subject) fail('No subject: add a <title> to the template or pass --subject.');

  const senders = await activeSenders();
  const sender = senders.find((s) => (opts.sender ? s.id === Number(opts.sender) : s.email === DEFAULT_SENDER));
  if (!sender) fail(`Choose an active sender with --sender <id>:\n${senders.map((s) => `  ${s.id}  ${s.name} <${s.email}>`).join('\n')}`);

  const name = `${path.basename(file, '.html')} ${new Date().toISOString().slice(0, 10)}`;
  const { id } = await api('POST', '/emailCampaigns', {
    name, subject, htmlContent, sender: { id: sender.id }, replyTo: sender.email, recipients: { listIds },
  });
  console.log(`✓ Draft ${id} created. Nothing has been sent.`);
  await summary(id);
  console.log(`\nNext: npm run brevo -- test ${id} --to <your email>`);
}

/** Print who and what a campaign is; returns the campaign. */
async function summary(id) {
  const c = await api('GET', `/emailCampaigns/${id}?excludeHtmlContent=true`);
  const lists = await allLists();
  console.log(`  Subject: ${c.subject}\n  From:    ${c.sender?.name} <${c.sender?.email}>\n  Status:  ${c.status}`);
  for (const listId of c.recipients?.lists ?? c.recipients?.listIds ?? []) {
    console.log(`  To:      ${lists.find((l) => l.id === listId)?.name ?? 'list'} (${await listSize(listId)} contacts)`);
  }
  return c;
}

const campaignId = (value) => {
  if (!/^\d+$/.test(value ?? '')) fail('Give the campaign number, e.g. test 12 --to you@example.com');
  return Number(value);
};

async function test(value, opts) {
  const id = campaignId(value);
  if (!opts.to?.length) fail('Who gets the test? Add --to you@example.com');
  await api('POST', `/emailCampaigns/${id}/sendTest`, { emailTo: opts.to });
  console.log(`✓ Test of campaign ${id} sent to ${opts.to.join(', ')}`);
}

async function send(value, opts) {
  const id = campaignId(value);
  const c = await summary(id);
  if (c.status !== 'draft') fail(`Campaign ${id} is "${c.status}", not a draft, so it was not sent.`);
  if (!opts.yes) {
    console.log(`\nNothing sent. To send it to everyone above: npm run brevo -- send ${id} --yes`);
    return;
  }
  await api('POST', `/emailCampaigns/${id}/sendNow`);
  console.log(`✓ Campaign ${id} is on its way.`);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    list: { type: 'string', multiple: true },
    to: { type: 'string', multiple: true },
    sender: { type: 'string' },
    subject: { type: 'string' },
    yes: { type: 'boolean' },
  },
});
const [command = 'check', target] = positionals;
const commands = { check, draft: () => draft(target, values), test: () => test(target, values), send: () => send(target, values) };
if (!Object.hasOwn(commands, command)) fail(`Unknown command "${command}". Use check, draft, test or send.`);
await commands[command]();
