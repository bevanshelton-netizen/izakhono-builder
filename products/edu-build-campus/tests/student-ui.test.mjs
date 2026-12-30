import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { courseCompletion, formatCampusDate } from '../web/student.js';
import { lessonText } from '../web/student-course.js';

test('course completion is bounded and handles courses without published lessons', () => {
  assert.equal(courseCompletion({ total_lessons: 4, completed_lessons: 2 }), 50);
  assert.equal(courseCompletion({ total_lessons: 0, completed_lessons: 0 }), 0);
  assert.equal(courseCompletion({ total_lessons: 2, completed_lessons: 8 }), 100);
  assert.equal(courseCompletion({ total_lessons: -2, completed_lessons: 1 }), 0);
});

test('campus dates fail safely when absent or malformed', () => {
  assert.equal(formatCampusDate(null), 'To be confirmed');
  assert.equal(formatCampusDate('not-a-date'), 'To be confirmed');
  assert.notEqual(formatCampusDate('2027-01-15T00:00:00.000Z'), 'To be confirmed');
});

test('lesson content extracts plain text only and does not render HTML', () => {
  assert.equal(lessonText('Plain lesson text'), 'Plain lesson text');
  assert.equal(lessonText({ body: 'Lesson body' }), 'Lesson body');
  assert.equal(lessonText({ text: 'Lesson text' }), 'Lesson text');
  assert.equal(lessonText({ html: '<script>alert(1)</script>' }), '<script>alert(1)</script>');
  assert.equal(lessonText({ body: 123 }), '');
  assert.equal(lessonText(null), '');
});


test('staff workspace uses same-origin APIs and safe text rendering without token storage', async () => {
  const source = await readFile(new URL('../web/staff.js', import.meta.url), 'utf8');
  assert.match(source, /credentials: 'same-origin'/);
  assert.match(source, /textContent/);
  assert.doesNotMatch(source, /innerHTML/);
  assert.doesNotMatch(source, /localStorage/);
  assert.doesNotMatch(source, /Authorization:\\s*Bearer/);
});

test('student campus exposes support and workplace services without unsafe HTML rendering', async () => {
  const html = await readFile(new URL('../web/student.html', import.meta.url), 'utf8');
  const source = await readFile(new URL('../web/student.js', import.meta.url), 'utf8');
  assert.match(html, /id="support-case-form"/);
  assert.match(html, /id="support-case-list"/);
  assert.match(html, /id="workplace-placement-list"/);
  assert.match(html, /id="workplace-logbook"/);
  assert.match(source, /credentials: 'same-origin'/);
  assert.match(source, /\/me\/support-cases/);
  assert.match(source, /\/me\/workplace-placements/);
  assert.match(source, /message_body/);
  assert.match(source, /activity_summary/);
  assert.doesNotMatch(source, /innerHTML/);
  assert.doesNotMatch(source, /evidence_object_key/);
});

test('student service workspaces fail independently from the academic dashboard', async () => {
  const source = await readFile(new URL('../web/student.js', import.meta.url), 'utf8');
  assert.match(source, /Promise\.allSettled\(\[loadSupportWorkspace\(\), loadWorkplaceWorkspace\(\)\]\)/);
  assert.match(source, /Student support is not connected/);
  assert.match(source, /Workplace learning is not connected/);
});

test('staff workspace includes role-scoped student support and mentor review panels', async () => {
  const html = await readFile(new URL('../web/staff.html', import.meta.url), 'utf8');
  const source = await readFile(new URL('../web/staff.js', import.meta.url), 'utf8');
  assert.match(html, /id="support-operations"/);
  assert.match(html, /id="mentor-operations"/);
  assert.match(source, /\/staff\/support-cases/);
  assert.match(source, /\/mentor\/placements/);
  assert.match(source, /\/mentor\/logbook/);
  assert.match(source, /student_and_staff/);
  assert.match(source, /staff_only/);
  assert.doesNotMatch(source, /innerHTML/);
  assert.doesNotMatch(source, /localStorage/);
});

test('workplace evidence UI uses authenticated private endpoints and never accepts object keys', async () => {
  const student = await readFile(new URL('../web/student.js', import.meta.url), 'utf8');
  const staff = await readFile(new URL('../web/staff.js', import.meta.url), 'utf8');
  assert.match(student, /\/me\/workplace-logbook\//);
  assert.match(student, /Upload private evidence/);
  assert.match(student, /application\/pdf,image\/jpeg,image\/png/);
  assert.match(staff, /\/mentor\/logbook\//);
  assert.match(staff, /View private evidence/);
  assert.doesNotMatch(student, /evidence_object_key/);
  assert.doesNotMatch(staff, /evidence_object_key/);
});
