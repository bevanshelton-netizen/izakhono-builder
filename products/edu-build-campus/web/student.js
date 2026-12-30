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

function createAttachmentForm(assignment) {
  if (!assignment.latest_submission_id) return null;
  const form = element('form', 'student-submission-form');
  const label = element('label', '', 'Attach supporting assessment evidence (PDF, JPG or PNG; maximum 10 MB)');
  const input = element('input');
  input.type = 'file';
  input.accept = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
  input.required = true;
  const button = element('button', 'student-submit-button', 'Upload attachment');
  button.type = 'submit';
  const feedback = element('p', 'student-submission-feedback', '');
  feedback.setAttribute('role', 'status');
  const links = element('div', 'student-attachment-list');
  for (const attachment of assignment.attachments ?? []) {
    const link = element('a', 'student-course-link', 'Open uploaded ' + String(attachment.mediaType || 'attachment'));
    link.href = API_ROOT + '/me/assessment-attachments/' + encodeURIComponent(attachment.id);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.referrerPolicy = 'no-referrer';
    links.append(link);
  }
  label.append(input);
  form.append(label, button, feedback, links);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = input.files?.[0];
    if (!file) return;
    button.disabled = true;
    feedback.textContent = 'Scanning and uploading your attachment…';
    try {
      const response = await fetch(API_ROOT + '/me/assessment-submissions/' + encodeURIComponent(assignment.latest_submission_id) + '/attachments', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Your assessment attachment could not be uploaded.');
      const link = element('a', 'student-course-link', 'Open uploaded attachment');
      link.href = API_ROOT + '/me/assessment-attachments/' + encodeURIComponent(result.attachment.id);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.referrerPolicy = 'no-referrer';
      links.append(link);
      input.value = '';
      feedback.textContent = 'Attachment uploaded and passed the security scan.';
    } catch (error) {
      feedback.textContent = error.message || 'Attachment upload failed. Please try again.';
    } finally {
      button.disabled = false;
    }
  });
  return form;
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
    const existingAttachmentForm = createAttachmentForm(assignment);
    if (existingAttachmentForm && assignment.submission_status === 'submitted') item.append(existingAttachmentForm);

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
          assignment.latest_submission_id = result.submission?.id || assignment.latest_submission_id;
          assignment.submission_status = 'submitted';
          const attachmentForm = createAttachmentForm(assignment);
          if (attachmentForm) item.append(attachmentForm);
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


function formatHours(value) {
  const hours = Number(value);
  return Number.isFinite(hours) ? hours + ' hour' + (hours === 1 ? '' : 's') : '—';
}

async function postJson(path, payload) {
  const response = await fetch(API_ROOT + path, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || 'The institutional service is unavailable.');
    error.status = response.status;
    throw error;
  }
  return body;
}

function serviceCard(title, detail, status) {
  const card = element('article', 'student-service-card');
  card.append(element('h3', '', title), element('p', '', detail));
  if (status) card.append(element('span', 'student-status-pill', String(status).replaceAll('_', ' ')));
  return card;
}

async function openSupportCase(caseId, subject) {
  const root = document.querySelector('#support-conversation');
  root.replaceChildren(element('p', 'student-empty', 'Loading your conversation…'));
  try {
    const data = await getJson('/me/support-cases/' + encodeURIComponent(caseId) + '/messages');
    root.replaceChildren(element('h3', 'staff-subheading', subject || 'Support conversation'));
    for (const message of data.messages ?? []) {
      const bubble = element('article', 'student-message-bubble');
      bubble.append(
        element('small', '', (message.author_type === 'student' ? 'You' : 'EDU-BUILD support team') + ' · ' + formatCampusDate(message.created_at)),
        element('p', '', message.message_body),
      );
      root.append(bubble);
    }
    const form = element('form', 'student-logbook-form');
    const label = element('label', '', 'Your message');
    const textarea = element('textarea', '', '');
    textarea.name = 'message_body';
    textarea.rows = 3;
    textarea.maxLength = 20000;
    textarea.required = true;
    label.append(textarea);
    const send = element('button', 'student-submit-button', 'Send message');
    send.type = 'submit';
    const feedback = element('p', 'student-submission-feedback', '');
    form.append(label, send, feedback);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const messageBody = textarea.value.trim();
      if (!messageBody) return;
      send.disabled = true;
      try {
        await postJson('/me/support-cases/' + encodeURIComponent(caseId) + '/messages', { message_body: messageBody });
        await openSupportCase(caseId, subject);
      } catch (error) {
        feedback.textContent = error.message || 'Your message could not be sent.';
        send.disabled = false;
      }
    });
    root.append(form);
  } catch (error) {
    root.replaceChildren(element('p', 'student-empty', error.message || 'This support conversation is unavailable.'));
  }
}

function renderSupportCases(cases) {
  const root = document.querySelector('#support-case-list');
  if (!root) return;
  root.replaceChildren();
  if (!cases.length) {
    showEmpty(root, 'You have not opened a support request yet.');
    return;
  }
  for (const supportCase of cases) {
    const card = serviceCard(
      supportCase.subject,
      supportCase.case_number + ' · ' + supportCase.category + ' · Updated ' + formatCampusDate(supportCase.updated_at || supportCase.created_at),
      supportCase.case_status,
    );
    const actions = element('div', 'student-service-actions');
    const open = element('button', 'student-submit-button', 'Open conversation');
    open.type = 'button';
    open.addEventListener('click', () => openSupportCase(supportCase.id, supportCase.subject));
    actions.append(open);
    card.append(actions);
    root.append(card);
  }
}

async function loadSupportWorkspace() {
  const root = document.querySelector('#support-case-list');
  if (!root) return;
  try {
    const data = await getJson('/me/support-cases');
    renderSupportCases(data.cases ?? []);
  } catch (error) {
    showEmpty(root, error.status === 401 || error.status === 403
      ? 'Sign in to view your private support requests.'
      : 'Student support is not connected to this campus session yet.');
  }
  const form = document.querySelector('#support-case-form');
  if (form && !form.dataset.bound) {
    form.dataset.bound = 'true';
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const feedback = document.querySelector('#support-form-message');
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      if (feedback) feedback.textContent = 'Creating your request…';
      try {
        await postJson('/me/support-cases', {
          category: String(data.get('category') || ''),
          subject: String(data.get('subject') || '').trim(),
        });
        form.reset();
        if (feedback) feedback.textContent = 'Your support request has been recorded.';
        const result = await getJson('/me/support-cases');
        renderSupportCases(result.cases ?? []);
      } catch (error) {
        if (feedback) feedback.textContent = error.message || 'Your request could not be created.';
      } finally {
        submit.disabled = false;
      }
    });
  }
}

async function openWorkplacePlacement(placement) {
  const root = document.querySelector('#workplace-logbook');
  root.replaceChildren(element('p', 'student-empty', 'Loading your activity record…'));
  try {
    const data = await getJson('/me/workplace-placements/' + encodeURIComponent(placement.id) + '/logbook');
    root.replaceChildren(element('h3', 'staff-subheading', 'Activity record · ' + (placement.placement_code || 'Placement')));
    const entries = data.entries ?? [];
    if (!entries.length) root.append(element('p', 'student-empty', 'No workplace activity has been submitted for this placement.'));
    for (const entry of entries) {
      const card = serviceCard(
        formatCampusDate(entry.entry_date) + ' · ' + formatHours(entry.hours_claimed),
        entry.activity_summary + (entry.mentor_comment ? ' · Mentor: ' + entry.mentor_comment : ''),
        entry.entry_status,
      );
      if (entry.has_evidence) {
        const view = element('button', 'student-submit-button', 'View private evidence');
        view.type = 'button';
        view.addEventListener('click', async () => {
          view.disabled = true;
          try {
            const access = await getJson('/me/workplace-logbook/' + encodeURIComponent(entry.id) + '/evidence');
            globalThis.location.assign(access.document.url);
          } catch (error) {
            view.disabled = false;
            view.textContent = error.message || 'Evidence unavailable';
          }
        });
        card.append(view, element('small', 'student-service-note', 'The private evidence link is issued after your institutional access is checked.'));
      } else if (entry.entry_status === 'submitted') {
        const evidenceForm = element('form', 'student-logbook-form');
        const evidenceLabel = element('label', '', 'Attach supporting evidence (PDF, JPEG or PNG · maximum 10 MB)');
        const file = element('input', '', '');
        file.type = 'file';
        file.accept = 'application/pdf,image/jpeg,image/png';
        file.required = true;
        evidenceLabel.append(file);
        const upload = element('button', 'student-submit-button', 'Upload private evidence');
        upload.type = 'submit';
        const feedback = element('p', 'student-submission-feedback', '');
        evidenceForm.append(evidenceLabel, upload, feedback);
        evidenceForm.addEventListener('submit', async (event) => {
          event.preventDefault();
          const selected = file.files?.[0];
          if (!selected) return;
          upload.disabled = true;
          feedback.textContent = 'Scanning and securely storing your evidence…';
          try {
            const response = await fetch(API_ROOT + '/me/workplace-logbook/' + encodeURIComponent(entry.id) + '/evidence', {
              method: 'POST', credentials: 'same-origin', cache: 'no-store',
              headers: { 'Content-Type': selected.type },
              body: selected,
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.error || 'Evidence upload could not be completed.');
            await openWorkplacePlacement(placement);
          } catch (error) {
            feedback.textContent = error.message || 'Evidence upload failed.';
            upload.disabled = false;
          }
        });
        card.append(evidenceForm);
      }
      root.append(card);
    }
    if (['approved','active'].includes(placement.placement_status)) {
      const form = element('form', 'student-logbook-form');
      const dateLabel = element('label', '', 'Activity date');
      const date = element('input', '', '');
      date.type = 'date';
      date.name = 'entry_date';
      date.required = true;
      date.max = new Date().toISOString().slice(0, 10);
      dateLabel.append(date);
      const hoursLabel = element('label', '', 'Hours completed');
      const hours = element('input', '', '');
      hours.type = 'number';
      hours.name = 'hours_claimed';
      hours.min = '0.25';
      hours.max = '24';
      hours.step = '0.25';
      hours.required = true;
      hoursLabel.append(hours);
      const summaryLabel = element('label', '', 'Describe the supervised activity');
      const summary = element('textarea', '', '');
      summary.name = 'activity_summary';
      summary.rows = 4;
      summary.maxLength = 10000;
      summary.required = true;
      summaryLabel.append(summary);
      const submit = element('button', 'student-submit-button', 'Submit activity record');
      submit.type = 'submit';
      const feedback = element('p', 'student-submission-feedback', '');
      form.append(dateLabel, hoursLabel, summaryLabel, submit, feedback);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        submit.disabled = true;
        try {
          await postJson('/me/workplace-placements/' + encodeURIComponent(placement.id) + '/logbook', {
            entry_date: date.value,
            hours_claimed: Number(hours.value),
            activity_summary: summary.value.trim(),
          });
          await openWorkplacePlacement(placement);
        } catch (error) {
          feedback.textContent = error.message || 'Your activity could not be submitted.';
          submit.disabled = false;
        }
      });
      root.append(form);

    }
  } catch (error) {
    root.replaceChildren(element('p', 'student-empty', error.message || 'Your workplace activity record is unavailable.'));
  }
}

function renderWorkplacePlacements(placements) {
  const root = document.querySelector('#workplace-placement-list');
  if (!root) return;
  root.replaceChildren();
  if (!placements.length) {
    showEmpty(root, 'No approved workplace placement is assigned to your student record yet.');
    return;
  }
  for (const placement of placements) {
    const detail = [
      placement.partner_name || 'Approved workplace partner',
      placement.workplace_site_label || 'Workplace site to be confirmed',
      (placement.starts_on ? formatCampusDate(placement.starts_on) : 'Start to be confirmed')
        + ' – ' + (placement.ends_on ? formatCampusDate(placement.ends_on) : 'End to be confirmed'),
      placement.required_hours ? formatHours(placement.required_hours) + ' required' : 'Hours to be confirmed',
    ].join(' · ');
    const card = serviceCard(placement.placement_code || 'Workplace placement', detail, placement.placement_status);
    const open = element('button', 'student-submit-button', 'Open activity record');
    open.type = 'button';
    open.addEventListener('click', () => openWorkplacePlacement(placement));
    card.append(element('div', 'student-service-actions'));
    card.lastChild.append(open);
    root.append(card);
  }
}

async function loadWorkplaceWorkspace() {
  const root = document.querySelector('#workplace-placement-list');
  if (!root) return;
  try {
    const data = await getJson('/me/workplace-placements');
    renderWorkplacePlacements(data.placements ?? []);
  } catch (error) {
    showEmpty(root, error.status === 401 || error.status === 403
      ? 'Sign in to view your private workplace placement.'
      : 'Workplace learning is not connected to this campus session yet.');
  }
}

async function loadStudentServices() {
  await Promise.allSettled([loadSupportWorkspace(), loadWorkplaceWorkspace()]);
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
    await loadStudentServices();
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
