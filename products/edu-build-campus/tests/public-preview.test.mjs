import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderCatalogue } from '../web/app.js';

const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
const privacy = await readFile(new URL('../web/privacy.html', import.meta.url), 'utf8');
const catalogue = JSON.parse(await readFile(new URL('../web/catalogue.json', import.meta.url), 'utf8'));

test('public preview identifies EDU-BUILD as an online-first institution', () => {
  assert.match(html, /EDU-BUILD Institute Shelton Campuses/);
  assert.match(html, /online-first learning/i);
  assert.match(html, /info@edubuildshelton\.org\.za/);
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

test('catalogue renderer filters out unpublished or unverified records', () => {
  const root = { children: [], replaceChildren() { this.children = []; }, append(node) { this.children.push(node); } };
  const originalDocument = globalThis.document;
  const elements = [];
  globalThis.document = {
    querySelector() { return root; },
    createElement(tag) {
      const element = { tag, children: [], className: '', textContent: '', append(...nodes) { this.children.push(...nodes); } };
      elements.push(element);
      return element;
    }
  };
  try {
    renderCatalogue([
      { title: 'Unapproved qualification', public_status: 'published', approval_state: 'pending' },
      { title: 'Draft course', public_status: 'draft', approval_state: 'not_applicable' },
      { title: 'Verified short course', public_status: 'published', approval_state: 'verified_approved', description: 'Public information' }
    ]);
    assert.equal(root.children.length, 1);
    assert.equal(root.children[0].children[0].textContent, 'Verified short course');
  } finally {
    globalThis.document = originalDocument;
  }
});

test('catalogue renderer keeps the empty-state when no verified offerings exist', () => {
  const originalDocument = globalThis.document;
  const root = { children: [], replaceChildren() { this.children = []; }, append(node) { this.children.push(node); } };
  globalThis.document = { querySelector() { return root; }, createElement() { throw new Error('No card should be created'); } };
  try {
    renderCatalogue([{ title: 'Pending', public_status: 'published', approval_state: 'pending' }]);
    assert.equal(root.children.length, 0);
  } finally {
    globalThis.document = originalDocument;
  }
});