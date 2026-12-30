import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isPubliclyPublishable, renderCatalogue } from '../web/app.js';

const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
const privacy = await readFile(new URL('../web/privacy.html', import.meta.url), 'utf8');
const catalogue = JSON.parse(await readFile(new URL('../web/catalogue.json', import.meta.url), 'utf8'));

test('public preview identifies EDU-BUILD as an online-first institution', () => {
  assert.match(html, /EDU-BUILD Institute Shelton Campuses/);
  assert.match(html, /online-first learning/i);
  assert.ok(html.includes('info@edubuildshelton.org.za'));
});

test('preview does not invent or publish unverified programme offerings', () => {
  assert.deepEqual(catalogue, []);
  assert.match(html, /There are no programmes currently published in this preview/);
  assert.match(html, /programme-specific evidence has been checked/);
});

test('application and student account capture are not falsely presented as live', () => {
  assert.match(html, /Admissions and student account services will open when the secure institutional systems are ready/);
  assert.match(privacy, /does not provide application forms, student accounts, document uploads or payment collection/);
  assert.match(privacy, /not represented as the institution's final legal privacy notice/);
});

test('publication rule separates general publication verification from qualification approval', () => {
  assert.equal(isPubliclyPublishable({ public_status: 'published', publication_verified: true, offering_type: 'short_course', approval_state: 'not_applicable' }), true);
  assert.equal(isPubliclyPublishable({ public_status: 'published', publication_verified: false, offering_type: 'short_course', approval_state: 'not_applicable' }), false);
  assert.equal(isPubliclyPublishable({ public_status: 'published', publication_verified: true, offering_type: 'formal_qualification', approval_state: 'pending' }), false);
  assert.equal(isPubliclyPublishable({ public_status: 'published', publication_verified: true, offering_type: 'formal_qualification', approval_state: 'verified_approved' }), true);
});

test('catalogue renderer filters out unpublished or unverified records', () => {
  const root = { children: [], replaceChildren() { this.children = []; }, append(node) { this.children.push(node); } };
  const originalDocument = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      return { tag, children: [], className: '', textContent: '', append(...nodes) { this.children.push(...nodes); } };
    }
  };
  try {
    renderCatalogue([
      { title: 'Unapproved qualification', public_status: 'published', publication_verified: true, offering_type: 'formal_qualification', approval_state: 'pending' },
      { title: 'Draft course', public_status: 'draft', publication_verified: true, offering_type: 'short_course', approval_state: 'not_applicable' },
      { title: 'Verified short course', public_status: 'published', publication_verified: true, offering_type: 'short_course', approval_state: 'not_applicable', description: 'Public information' }
    ], root);
    assert.equal(root.children.length, 1);
    assert.equal(root.children[0].children[0].children[0].textContent, 'Verified short course');
  } finally {
    globalThis.document = originalDocument;
  }
});

test('catalogue renderer keeps the empty-state when no verified offerings exist', () => {
  const root = { children: [], replaceChildren() { this.children = []; }, append() { throw new Error('No card should be appended'); } };
  renderCatalogue([{ title: 'Pending', public_status: 'published', publication_verified: false, offering_type: 'short_course' }], root);
  assert.equal(root.children.length, 0);
});
