const API_ROOT = '/api/edu-build/v1';

export function courseCompletion(course) {
  const total = Number(course?.total_lessons ?? 0);
  const completed = Number(course?.completed_lessons ?? 0);
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((completed / total) * 100)));
}

export function formatCampusDate(value) {
  if (!value) return 'To be confirmed';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'To be confirmed';
  return new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium' }).format(date);
}

async function getJson(path) {
  const response = await fetch(API_ROOT + path, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || 'The student service is unavailable.');
    error.status = response.status;
    throw error;
  }
  return body;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function showEmpty(root, message) {
  root.replaceChildren(element('p', 'student-empty', message));
}

function renderCourses(courses) {
  const root = document.querySelector('#course-list');
  if (!root) return;
  root.replaceChildren();
  if (!courses.length) {
    showEmpty(root, 'No published courses are assigned to your student account yet.');
    return;
  }
  for (const course of courses) {
    const card = element('article', 'student-course-card');
    const code = element('span', 'student-course-code', course.course_code);
    const title = element('h3', '', course.title);
    const description = element('p', '', course.description || 'Open your course to view its learning modules.');
    const cohort = element('small', 'student-cohort', 'Cohort: ' + (course.group_code || 'Assigned'));
    const percent = courseCompletion(course);
    const progress = element('progress', 'student-course-progress');
    progress.max = 100;
    progress.value = percent;
    progress.setAttribute('aria-label', 'Course completion ' + percent + ' percent');
    const progressLabel = element('small', 'student-progress-label', percent + '% lesson completion');
    const link = element('a', 'student-course-link', 'Open course');
    link.href = './student-course.html?course=' + encodeURIComponent(course.course_code);
    card.append(code, title, description, cohort, progress, progressLabel, link);
    root.append(card);
  }
  const status = document.querySelector('#course-section-status');
  if (status) status.textContent = courses.length + ' course' + (courses.length === 1 ? '' : 's') + ' available';
}

function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function renderAssignments(assignments) {
  const root = document.querySelector('#assignment-list');
  if (!root) return;
  root.replaceChildren();
  if (!assignments.length) return showEmpty(root, 'No outstanding assignments are listed.');
  for (const assignment of assignments) {
    const item = element('article', 'student-list-item');
    const title = element('h3', '', assignment.title);
    const meta = element('p', '', (assignment.course_title || assignment.course_code || 'Course')
      + ' · Due ' + formatCampusDate(assignment.due_at));
    const status = element('span', 'student-status-pill', String(assignment.submission_status || 'not_submitted').replaceAll('_', ' '));
    item.append(title, meta, status);

    const maxAttempts = Math.max(1, Number(assignment.max_attempts || 1));
    let attemptsUsed = Math.max(0, Number(assignment.attempts_used || 0));
    if (attemptsUsed < maxAttempts && assignment.submission_status !== 'released') {
      const form = element('form', 'student-submission-form');
      const textarea = element('textarea', 'student-submission-input');
      textarea.rows = 4;
      textarea.maxLength = 50000;
      textarea.required = true;
      textarea.setAttribute('aria-label', 'Your response for ' + assignment.title);
      textarea.placeholder = 'Write your assessment response here…';
      const button = element('button', 'student-submit-button', attemptsUsed ? 'Submit another attempt' : 'Submit assignment');
      button.type = 'submit';
      const feedback = element('p', 'student-submission-feedback', '');
      feedback.setAttribute('role', 'status');
      form.append(textarea, button, feedback);

      let pendingKey = null;
      let pendingHash = null;
      const storageKey = 'edu-build-assessment-key:' + assignment.id;
      async function keyForSubmission(text) {
        const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(assignment.id + '\n' + text));
        const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
        if (pendingKey && pendingHash === fingerprint) return pendingKey;
        try {
          const storedKey = sessionStorage.getItem(storageKey);
          const storedHash = sessionStorage.getItem(storageKey + ':hash');
          if (storedKey && storedHash === fingerprint) {
            pendingKey = storedKey;
            pendingHash = fingerprint;
            return pendingKey;
          }
        } catch { /* session storage may be unavailable */ }
        pendingKey = newIdempotencyKey();
        pendingHash = fingerprint;
        try {
          sessionStorage.setItem(storageKey, pendingKey);
          sessionStorage.setItem(storageKey + ':hash', fingerprint);
        } catch { /* keep the key in this page session */ }
        return pendingKey;
      }
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const submissionText = textarea.value.trim();
        if (!submissionText) {
          feedback.textContent = 'Enter your response before submitting.';
          return;
        }
        textarea.disabled = true;
        button.disabled = true;
        feedback.textContent = 'Submitting your work…';
        try {
          const requestKey = await keyForSubmission(submissionText);
          const response = await fetch(API_ROOT + '/me/assignments/' + encodeURIComponent(assignment.id) + '/submissions', {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              'Idempotency-Key': requestKey,
            },
            body: JSON.stringify({ submission_text: submissionText }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || 'Your submission could not be saved.');
          attemptsUsed += 1;
          status.textContent = 'submitted';
          textarea.value = '';
          pendingKey = null;
          pendingHash = null;
          try {
            sessionStorage.removeItem(storageKey);
            sessionStorage.removeItem(storageKey + ':hash');
          } catch { /* nothing to clear */ }
          if (attemptsUsed >= maxAttempts) {
            textarea.disabled = true;
            button.disabled = true;
            button.textContent = 'Attempts used';
            feedback.textContent = 'Submission received. You have used all permitted attempts.';
          } else {
            textarea.disabled = false;
            button.disabled = false;
            button.textContent = 'Submit next attempt';
            feedback.textContent = 'Submission received. You have ' + (maxAttempts - attemptsUsed) + ' attempt(s) remaining.';
          }
        } catch (error) {
          textarea.disabled = false;
          button.disabled = false;
          feedback.textContent = error.message || 'Submission failed. Your response is still here; retry when ready.';
        }
      });
      item.append(form);
    } else {
      item.append(element('p', 'student-submission-feedback', 'No further attempts are available.'));
    }
    root.append(item);
  }
}

function renderResults(results) {
  const root = document.querySelector('#result-list');
  if (!root) return;
  root.replaceChildren();
  if (!results.length) return showEmpty(root, 'No results have been released yet.');
  for (const result of results) {
    const item = element('article', 'student-list-item');
    const title = element('h3', '', result.assignment_title);
    const meta = element('p', '', result.course_title + ' · Released ' + formatCampusDate(result.released_at));
    const score = element('strong', 'student-result-score', result.score + ' / ' + result.max_score);
    item.append(title, meta, score);
    root.append(item);
  }
}

function renderNotices(notices) {
  const root = document.querySelector('#notice-list');
  if (!root) return;
  root.replaceChildren();
  if (!notices.length) return showEmpty(root, 'There are no new institutional notices.');
  for (const notice of notices) {
    const item = element('article', 'student-notice');
    item.append(
      element('h3', '', notice.title),
      element('p', '', notice.body),
      element('small', '', formatCampusDate(notice.published_at)),
    );
    root.append(item);
  }
}

function setCount(id, value) {
  const node = document.getElementById(id);
  if (node) node.textContent = String(value);
}

export async function loadStudentCampus() {
  const message = document.querySelector('#student-message');
  try {
    const [dashboardData, courseData, assignmentData, resultData, enrolmentData] = await Promise.all([
      getJson('/me/dashboard'),
      getJson('/me/courses'),
      getJson('/me/assignments'),
      getJson('/me/results'),
      getJson('/me/enrolments'),
    ]);
    const dashboard = dashboardData.dashboard;
    if (!dashboard) throw new Error('Your student record is not available.');
    const courses = courseData.courses ?? [];
    const assignments = assignmentData.assignments ?? [];
    const results = resultData.results ?? [];
    const enrolments = enrolmentData.enrolments ?? [];
    const number = document.querySelector('#student-number');
    if (number) number.textContent = dashboard.student?.studentNumber || 'Not assigned';
    const status = document.querySelector('#student-status');
    if (status) status.textContent = dashboard.student?.status || 'Active student';
    setCount('enrolment-count', enrolments.length);
    setCount('course-count', courses.length);
    setCount('assignment-count', assignments.length);
    setCount('result-count', results.length);
    renderCourses(courses);
    renderAssignments(assignments);
    renderResults(results);
    renderNotices(dashboard.announcements ?? []);
    if (message) message.textContent = '';
  } catch (error) {
    if (message) {
      message.textContent = error.status === 401 || error.status === 403
        ? 'Institutional sign-in is required to access this private student area.'
        : 'Your student campus could not load. Please try again later or contact institutional support.';
    }
    const status = document.querySelector('#student-status');
    if (status) status.textContent = 'Access not verified';
  }
}

if (typeof document !== 'undefined') {
  loadStudentCampus();
}
