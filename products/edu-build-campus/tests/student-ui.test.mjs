import test from 'node:test';
import assert from 'node:assert/strict';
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
