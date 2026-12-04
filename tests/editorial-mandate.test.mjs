import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {prepare, submit, retract, digest} from '../scripts/editorial/publish.mjs';
import {contentDigest} from '../src/lib/blog.ts';

const example = JSON.parse(await readFile(new URL('../company/blog/computer-use-pilot.json', import.meta.url)));
const SHA = 'a'.repeat(40);
const MANDATE_ID = 'c'.repeat(64);
const MANDATE_BY = 'Mario Leone — delega automatica';
const withRules = handler => async (path, options) => {
  if (path.endsWith('/commits/main/status')) return {statuses: [{context: 'Vercel', state: 'success', target_url: 'https://vercel.com/marios-projects-b9ce4d5f/leoneconsulting-dev/deployment'}]};
  if (path.endsWith('/rules/branches/main')) return [];
  if (path.endsWith('/branches/main')) return {protected: false};
  return handler(path, options);
};
const remote = post => ({type: 'file', encoding: 'base64', sha: 'b'.repeat(40), size: 1000,
  content: Buffer.from(JSON.stringify(post)).toString('base64')});

function mandateJob() {
  const post = {...structuredClone(example), published: false, publishedAt: null, approval: null};
  const item_id = '22222222-2222-2222-2222-222222222222';
  const content_digest = digest(post); const version = 2;
  return {post, item_id, content_digest, version, authorization: 'mandate-publish', mandate: {id: MANDATE_ID},
    approval: {by: MANDATE_BY, version, digest: content_digest, at: '2026-11-01T12:00:00+00:00'},
    id: createHash('sha256').update(`${item_id}:${version}:${content_digest}`).digest('hex')};
}

function humanJob() {
  const post = {...structuredClone(example), published: false, publishedAt: null, approval: null};
  const item_id = '11111111-1111-1111-1111-111111111111';
  const content_digest = digest(post); const version = 2;
  return {post, item_id, content_digest, version, authorization: 'approve-publish',
    approval: {by: 'Mario Leone', version, digest: content_digest, at: '2026-11-01T12:00:00+00:00'},
    id: createHash('sha256').update(`${item_id}:${version}:${content_digest}`).digest('hex')};
}

function retractJob(published, item_id = '22222222-2222-2222-2222-222222222222') {
  const document_digest = digest(published);
  return {authorization: 'retract', item_id, slug: published.slug, document_digest,
    version: 2, title: published.title,
    id: createHash('sha256').update(`${item_id}:retract:${document_digest}`).digest('hex')};
}

test('mandate authority publishes with the delegated by-line in the public article JSON', () => {
  const value = mandateJob(); const result = prepare(value);
  assert.equal(result.post.published, true);
  assert.equal(result.post.publishedAt, '2026-11-01');
  assert.equal(result.post.approval.by, MANDATE_BY);
  assert.equal(result.post.approval.digest, contentDigest(result.post));
  assert.equal(result.path, `company/blog/${value.post.slug}.json`);
  assert.deepEqual(result.post.sections, value.post.sections);
});

test('tampered mandate identity or mismatched by-lines cannot reach publication', () => {
  for (const mutate of [j => {j.mandate.id = 'not-hex';}, j => {delete j.mandate;},
    j => {j.mandate = {id: 'g'.repeat(64)};}, j => {j.approval.by = 'Mario Leone';},
    j => {j.id = 'f'.repeat(64);}, j => {j.version++;}, j => {j.post.title.en += 'tampered';}]) {
    const value = mandateJob(); mutate(value); assert.throws(() => prepare(value));
  }
  // The delegated by-line never authorizes the human path and vice versa.
  const human = humanJob(); human.approval.by = MANDATE_BY;
  assert.throws(() => prepare(human));
  assert.doesNotThrow(() => prepare(humanJob()));
});

test('mandate submission commits with the mandate trailer and the exact approved content', async () => {
  const value = mandateJob(); const writes = [];
  const api = async (_path, options) => {
    if (!options) throw Object.assign(new Error('404'), {notFound: true});
    writes.push({path: _path, ...options}); return {commit: {sha: SHA}};
  };
  const result = await submit(value, withRules(api));
  assert.equal(result.commit_sha, SHA); assert.equal(writes.length, 1);
  const message = writes[0].body.message;
  assert.ok(message.startsWith(`publish(blog): ${value.post.slug}`));
  assert.ok(message.includes(`Editorial-Publication: ${value.id}`));
  assert.ok(message.includes(`Editorial-Mandate: ${MANDATE_ID}`));
  assert.ok(message.includes(`Approved-Version: ${value.version}`));
  assert.ok(message.includes(`Agent-Session: editorial-publisher-${value.id}`));
  assert.deepEqual(JSON.parse(Buffer.from(writes[0].body.content, 'base64')), prepare(value).post);
});

test('human submission keeps its message without any mandate trailer', async () => {
  const value = humanJob(); const writes = [];
  const result = await submit(value, withRules(async (_path, options) => {
    if (!options) throw Object.assign(new Error('404'), {notFound: true});
    writes.push(options); return {commit: {sha: SHA}};
  }));
  assert.equal(result.status, 'submitted');
  assert.ok(!writes[0].body.message.includes('Editorial-Mandate'));
  assert.ok(writes[0].body.message.includes(`Editorial-Publication: ${value.id}`));
});

test('retraction restores exactly one article to a draft state with remote SHA compare-and-swap', async () => {
  const published = prepare(mandateJob()).post;
  const value = retractJob(published); const writes = [];
  const api = withRules(async (path, options) => {
    if (!options) return remote(published);
    writes.push({path, ...options}); return {commit: {sha: SHA}};
  });
  const result = await retract(value, api);
  assert.equal(result.status, 'submitted'); assert.equal(result.commit_sha, SHA);
  assert.equal(result.reused, false); assert.equal(result.document_digest, digest(
    {...structuredClone(published), published: false, publishedAt: null, approval: null}));
  assert.equal(writes.length, 1);
  assert.equal(writes[0].method, 'PUT');
  assert.equal(writes[0].body.sha, 'b'.repeat(40));
  assert.ok(writes[0].path.endsWith(`company/blog/${published.slug}.json`));
  assert.ok(writes[0].body.message.startsWith(`retract(blog): ${published.slug}`));
  assert.ok(writes[0].body.message.includes(`Editorial-Publication: ${value.id}`));
  assert.ok(writes[0].body.message.includes(`Agent-Session: editorial-publisher-${value.id}`));
  const written = JSON.parse(Buffer.from(writes[0].body.content, 'base64'));
  assert.equal(written.published, false); assert.equal(written.publishedAt, null);
  assert.equal(written.approval, null); assert.equal(written.slug, published.slug);
});

test('retraction replays idempotently on an already drafted article without writing', async () => {
  const published = prepare(mandateJob()).post;
  const draft = {...structuredClone(published), published: false, publishedAt: null, approval: null};
  const value = retractJob(published); let writes = 0;
  const result = await retract(value, async (path, options) => {
    if (options) {writes++; throw new Error('must not write');}
    return path.includes('/commits?') ? [{sha: SHA}] : remote(draft);
  });
  assert.equal(result.reused, true); assert.equal(result.commit_sha, SHA);
  assert.equal(result.document_digest, digest(draft)); assert.equal(writes, 0);
});

test('retraction never overwrites an article whose remote content diverges from the registry', async () => {
  const published = prepare(mandateJob()).post;
  const value = retractJob(published); let writes = 0;
  const diverged = {...structuredClone(published), title: {it: 'Altro', en: 'Different'}};
  const result = await retract(value, withRules(async (_path, options) => {
    if (options) {writes++; throw new Error('must not write');}
    return remote(diverged);
  }));
  assert.equal(result.status, 'conflict'); assert.equal(writes, 0);
});

test('reconciliation of an uncertain retraction stays read-only and reports the draft state', async () => {
  const published = prepare(mandateJob()).post;
  const value = retractJob(published); let writes = 0;
  const api = async (_path, options) => {
    if (!options) return remote(published);
    writes++; return {commit: {sha: SHA}};
  };
  assert.equal((await retract(value, withRules(api), true)).status, 'unknown');
  assert.equal((await retract(value, withRules(api))).status, 'submitted');
  assert.equal(writes, 1);
});

test('a forged retraction identity is refused before any remote read', async () => {
  const published = prepare(mandateJob()).post;
  for (const mutate of [j => {j.id = 'f'.repeat(64);}, j => {j.document_digest = '0'.repeat(64);},
    j => {j.slug = '../outside';}, j => {delete j.item_id;}, j => {j.mandate = {id: 'zzz'};}]) {
    const value = retractJob(published); mutate(value);
    await assert.rejects(retract(value, withRules(async () => remote(published))));
  }
});
