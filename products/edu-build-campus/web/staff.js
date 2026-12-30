const API_ROOT = '/api/edu-build/v1';
let principal = null;
let selectedCourseId = null;

async function requestJson(path, options = {}) {
  const response = await fetch(API_ROOT + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || 'The institutional service is unavailable.');
    error.status = response.status;
    throw error;
  }
  return body;
}

function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined && text !== null) item.textContent = String(text);
  return item;
}

function button(text, action, className = 'course-complete-button') {
  const item = node('button', className, text);
  item.type = 'button';
  item.addEventListener('click', async () => {
    if (item.disabled) return;
    item.disabled = true;
    try {
      await action();
    } catch (error) {
      showMessage(error.message || 'The action could not be completed.');
    } finally {
      item.disabled = false;
    }
  });
  return item;
}

function field(labelText, name, value = '', type = 'text', required = false) {
  const label = node('label', '', labelText);
  const input = node(type === 'textarea' ? 'textarea' : 'input', 'staff-input');
  input.name = name;
  if (type === 'textarea') input.rows = 3;
  else input.type = type;
  if (value !== undefined && value !== null) input.value = value;
  input.required = required;
  label.append(input);
  return label;
}

function formWithFields(className, fields, submitText, onSubmit) {
  const form = node('form', className);
  for (const item of fields) form.append(item);
  const submit = node('button', 'course-complete-button', submitText);
  submit.type = 'submit';
  form.append(submit);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await onSubmit(new FormData(form));
    } catch (error) {
      showMessage(error.message || 'The action could not be completed.');
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}

function value(data, key) {
  const item = data.get(key);
  return typeof item === 'string' ? item.trim() : '';
}

function showMessage(message) {
  const target = document.querySelector('#staff-message');
  if (target) target.textContent = message || '';
}

function can(role) {
  return principal?.role === role || principal?.role === 'administrator';
}

function canAuthor() {
  return ['lecturer','programme_manager','administrator'].includes(principal?.role);
}

function canPublish() {
  return ['quality_assurance','administrator'].includes(principal?.role);
}

function canMark() {
  return ['lecturer','assessor','administrator'].includes(principal?.role);
}

function canModerate() {
  return ['assessor','quality_assurance','administrator'].includes(principal?.role);
}

function canRelease() {
  return ['registrar','quality_assurance','administrator'].includes(principal?.role);
}

async function post(path, payload) {
  return requestJson(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

function renderCourseList(courses) {
  const root = document.querySelector('#staff-course-list');
  root.replaceChildren();
  if (!courses.length) {
    root.append(node('p', 'student-empty', 'No courses are assigned to this staff account.'));
    return;
  }
  for (const course of courses) {
    const card = node('article', 'staff-course-row');
    card.append(node('small', 'student-course-code', course.course_code));
    card.append(node('h3', '', course.title));
    card.append(node('span', 'student-status-pill', course.course_status));
    const roles = (course.assigned_roles ?? []).join(', ');
    if (roles) card.append(node('small', 'staff-role-note', roles));
    card.append(button('Open workspace', () => loadCourse(course.id), 'student-course-link staff-open-link'));
    root.append(card);
  }
}

async function loadCourse(courseId) {
  selectedCourseId = courseId;
  const target = document.querySelector('#course-workspace-content');
  const heading = document.querySelector('#selected-course-title');
  const message = document.querySelector('#course-workspace-message');
  target.replaceChildren();
  message.textContent = 'Loading assigned course information…';
  try {
    const data = await requestJson('/staff/courses/' + encodeURIComponent(courseId) + '/structure');
    const { course, modules, assignments, cohorts } = data;
    heading.textContent = course.title;
    message.textContent = course.programme_title + ' · ' + course.course_code + ' · ' + course.course_status;
    renderCourseActions(target, course, modules, assignments, cohorts);
  } catch (error) {
    message.textContent = error.message || 'Course details could not be loaded.';
  }
}

function renderCourseActions(root, course, modules, assignments, cohorts) {
  if (canPublish() && course.course_status !== 'published') {
    root.append(button('Publish course after QA verification', async () => {
      await post('/staff/courses/' + encodeURIComponent(course.id) + '/publish', {});
      showMessage('Course publication recorded.');
      await loadCourse(course.id);
    }));
  }

  if (canAuthor()) {
    const moduleForm = formWithFields('staff-form', [
      field('Module code', 'module_code', '', 'text', true),
      field('Module title', 'title', '', 'text', true),
      field('Module summary', 'summary', '', 'textarea'),
    ], 'Create module', async (data) => {
      await post('/staff/courses/' + encodeURIComponent(course.id) + '/modules', {
        module_code: value(data, 'module_code'),
        title: value(data, 'title'),
        summary: value(data, 'summary'),
      });
      showMessage('Draft module created.');
      await loadCourse(course.id);
    });
    root.append(node('h3', 'staff-subheading', 'Create a module'), moduleForm);
  }

  root.append(node('h3', 'staff-subheading', 'Course modules'));
  if (!modules.length) root.append(node('p', 'student-empty', 'No modules have been created.'));
  for (const module of modules) {
    const card = node('article', 'staff-module-card');
    card.append(node('h4', '', module.title + ' · ' + module.module_code));
    for (const lesson of module.lessons ?? []) {
      const lessonRow = node('div', 'staff-lesson-row');
      lessonRow.append(node('span', '', lesson.title + ' · ' + lesson.lesson_type));
      lessonRow.append(node('small', 'student-status-pill', lesson.lesson_status));
      if (canPublish() && lesson.lesson_status !== 'published') {
        lessonRow.append(button('Publish lesson', async () => {
          await post('/staff/lessons/' + encodeURIComponent(lesson.id) + '/publish', {});
          showMessage('Lesson publication recorded.');
          await loadCourse(course.id);
        }));
      }
      card.append(lessonRow);
    }
    if (canAuthor()) {
      const lessonForm = formWithFields('staff-form staff-nested-form', [
        field('Lesson code', 'lesson_code', '', 'text', true),
        field('Lesson title', 'title', '', 'text', true),
        field('Lesson text', 'body', '', 'textarea', true),
      ], 'Create draft lesson', async (data) => {
        await post('/staff/modules/' + encodeURIComponent(module.id) + '/lessons', {
          lesson_code: value(data, 'lesson_code'),
          title: value(data, 'title'),
          lesson_type: 'article',
          content_json: { body: value(data, 'body') },
        });
        showMessage('Draft lesson created.');
        await loadCourse(course.id);
      });
      card.append(lessonForm);
    }
    root.append(card);
  }

  if (canAuthor()) {
    const assignmentForm = formWithFields('staff-form', [
      field('Assignment code', 'assignment_code', '', 'text', true),
      field('Assignment title', 'title', '', 'text', true),
      field('Maximum score', 'max_score', '100', 'number', true),
      field('Maximum attempts', 'max_attempts', '1', 'number', true),
      field('Due date and time (ISO 8601)', 'due_at', '', 'text'),
    ], 'Create draft assignment', async (data) => {
      const due = value(data, 'due_at');
      await post('/staff/courses/' + encodeURIComponent(course.id) + '/assignments', {
        assignment_code: value(data, 'assignment_code'),
        title: value(data, 'title'),
        max_score: Number(value(data, 'max_score')),
        max_attempts: Number(value(data, 'max_attempts')),
        due_at: due || null,
        moderation_required: true,
      });
      showMessage('Draft assignment created.');
      await loadCourse(course.id);
    });
    root.append(node('h3', 'staff-subheading', 'Create an assignment'), assignmentForm);
  }

  root.append(node('h3', 'staff-subheading', 'Assignments'));
  if (!assignments.length) root.append(node('p', 'student-empty', 'No assignments have been created.'));
  for (const assignment of assignments) {
    const row = node('div', 'staff-lesson-row');
    row.append(node('span', '', assignment.title + ' · ' + assignment.assignment_code));
    row.append(node('small', 'student-status-pill', assignment.assignment_status));
    if (canPublish() && assignment.assignment_status !== 'published') {
      row.append(button('Publish assignment', async () => {
        await post('/staff/assignments/' + encodeURIComponent(assignment.id) + '/publish', {});
        showMessage('Assignment publication recorded.');
        await loadCourse(course.id);
      }));
    }
    root.append(row);
  }

  root.append(node('h3', 'staff-subheading', 'Cohorts'));
  if (!cohorts.length) root.append(node('p', 'student-empty', 'No cohorts have been created.'));
  for (const cohort of cohorts) {
    const row = node('div', 'staff-lesson-row');
    row.append(node('span', '', cohort.group_code));
    row.append(node('small', 'student-status-pill', cohort.group_status));
    if (cohort.group_status === 'planned' && canAuthor()) {
      row.append(button('Open cohort', async () => {
        await post('/staff/cohorts/' + encodeURIComponent(cohort.id) + '/open', {});
        showMessage('Cohort opened.');
        await loadCourse(course.id);
      }));
    }
    root.append(row);
    for (const membership of cohort.memberships ?? []) {
      const memberRow = node('div', 'staff-lesson-row staff-member-row');
      memberRow.append(node('span', '', membership.student_name + ' · ' + membership.student_number));
      memberRow.append(node('small', 'student-status-pill', membership.membership_status));
      if (membership.membership_status === 'invited'
        && ['programme_manager','registrar','administrator'].includes(principal?.role)) {
        memberRow.append(button('Activate membership', async () => {
          await post('/staff/cohorts/' + encodeURIComponent(cohort.id) + '/memberships/'
            + encodeURIComponent(membership.id) + '/activate', {});
          showMessage('Student membership activated.');
          await loadCourse(course.id);
        }));
      }
      root.append(memberRow);
    }
    if (['programme_manager','registrar','administrator'].includes(principal?.role)) {
      const membershipForm = formWithFields('staff-form staff-nested-form', [
        field('Student record ID', 'student_id', '', 'text', true),
        field('Enrolment record ID', 'enrolment_id', '', 'text', true),
      ], 'Invite student to cohort', async (data) => {
        await post('/staff/cohorts/' + encodeURIComponent(cohort.id) + '/memberships', {
          student_id: value(data, 'student_id'),
          enrolment_id: value(data, 'enrolment_id'),
        });
        showMessage('Student cohort invitation recorded.');
        await loadCourse(course.id);
      });
      root.append(membershipForm);
    }
  }

  if (['programme_manager','lecturer','administrator'].includes(principal?.role)) {
    const cohortForm = formWithFields('staff-form', [
      field('Cohort code', 'group_code', '', 'text', true),
      field('Lead lecturer user ID', 'lead_lecturer_user_id', '', 'text', true),
    ], 'Create cohort', async (data) => {
      await post('/staff/courses/' + encodeURIComponent(course.id) + '/cohorts', {
        group_code: value(data, 'group_code'),
        lead_lecturer_user_id: value(data, 'lead_lecturer_user_id'),
      });
      showMessage('Planned cohort created.');
      await loadCourse(course.id);
    });
    root.append(node('h3', 'staff-subheading', 'Create a cohort'), cohortForm);
  }

  if (can('programme_manager')) {
    const staffForm = formWithFields('staff-form', [
      field('Institutional staff user ID', 'staff_user_id', '', 'text', true),
      (() => {
        const label = node('label', '', 'Course role');
        const select = node('select', 'staff-input');
        select.name = 'assignment_role';
        for (const role of ['lecturer','assessor','moderator']) {
          const option = node('option', '', role);
          option.value = role;
          select.append(option);
        }
        label.append(select);
        return label;
      })(),
    ], 'Assign staff member', async (data) => {
      await post('/staff/courses/' + encodeURIComponent(course.id) + '/staff', {
        staff_user_id: value(data, 'staff_user_id'),
        assignment_role: value(data, 'assignment_role'),
      });
      showMessage('Course staff assignment recorded.');
      await loadCourse(course.id);
    });
    root.append(node('h3', 'staff-subheading', 'Assign course staff'), staffForm);
  }
}

function renderSubmissions(submissions) {
  const root = document.querySelector('#staff-submission-list');
  root.replaceChildren();
  if (!submissions.length) {
    root.append(node('p', 'student-empty', 'No assessment submissions are waiting in your authorised queue.'));
    return;
  }
  for (const submission of submissions) {
    const card = node('article', 'staff-submission-card');
    card.append(node('small', 'student-course-code', submission.course_code + ' · ' + submission.assignment_code));
    card.append(node('h3', '', submission.assignment_title));
    card.append(node('p', '', submission.student_name + ' · ' + submission.student_number));
    card.append(node('small', 'student-status-pill', submission.submission_status));
    card.append(node('p', 'staff-submission-text', submission.submission_text || 'No text body; this submission may require a private attachment viewer.'));
    if (submission.score !== null && submission.score !== undefined) {
      card.append(node('strong', 'student-result-score', submission.score + ' / ' + submission.max_score));
    }
    if (canMark() && ['submitted','under_review','returned'].includes(submission.submission_status)) {
      const markForm = formWithFields('staff-form', [
        field('Score (maximum ' + submission.max_score + ')', 'score', '', 'number', true),
        field('Feedback', 'feedback', '', 'textarea'),
      ], 'Save mark', async (data) => {
        await post('/staff/assessments/' + encodeURIComponent(submission.id) + '/mark', {
          score: Number(value(data, 'score')),
          feedback: value(data, 'feedback'),
        });
        showMessage('Assessment mark saved.');
        await loadSubmissions();
      });
      card.append(markForm);
    }
    if (canModerate() && submission.submission_status === 'marked') {
      card.append(button('Approve moderation', async () => {
        await post('/staff/assessments/' + encodeURIComponent(submission.id) + '/moderate', { decision: 'approved', comments: 'Moderation approved.' });
        showMessage('Moderation approval recorded.');
        await loadSubmissions();
      }));
      card.append(button('Return for review', async () => {
        await post('/staff/assessments/' + encodeURIComponent(submission.id) + '/moderate', { decision: 'returned', comments: 'Please review and resubmit for marking.' });
        showMessage('Submission returned for review.');
        await loadSubmissions();
      }));
    }
    if (canRelease() && ['marked','moderated'].includes(submission.submission_status)
      && (submission.moderation_required === false || submission.submission_status === 'moderated')) {
      card.append(button('Release official result', async () => {
        await post('/staff/assessments/' + encodeURIComponent(submission.id) + '/release', {});
        showMessage('Official result released.');
        await loadSubmissions();
      }));
    }
    root.append(card);
  }
}

async function loadSubmissions() {
  const data = await requestJson('/staff/assessments/submissions');
  renderSubmissions(data.submissions ?? []);
}

async function loadStaffWorkspace() {
  try {
    const me = await requestJson('/me');
    principal = me.user;
    document.querySelector('#staff-role').textContent = principal.role.replaceAll('_', ' ').toUpperCase();
    document.querySelector('#staff-user').textContent = principal.id;
    document.querySelector('#staff-access-status').textContent = 'Institutional session verified';
    if (['programme_manager','administrator'].includes(principal.role)) {
      document.querySelector('#course-creation').hidden = false;
      const form = document.querySelector('#create-course-form');
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const data = new FormData(form);
        try {
          await post('/staff/courses', {
            programme_code: value(data, 'programme_code'),
            course_code: value(data, 'course_code'),
            title: value(data, 'title'),
            description: value(data, 'description'),
            delivery_mode: value(data, 'delivery_mode'),
          });
          form.reset();
          showMessage('Draft course created.');
          await loadCourses();
        } catch (error) { showMessage(error.message); }
      });
    }
    const tasks = [];
    if (['programme_manager','lecturer','assessor','quality_assurance','administrator'].includes(principal.role)) {
      tasks.push(loadCourses());
    }
    if (['lecturer','assessor','quality_assurance','registrar','administrator'].includes(principal.role)) {
      tasks.push(loadSubmissions());
    }
    if (!tasks.length) {
      showMessage('This staff role does not have access to the academic workspace.');
      return;
    }
    const results = await Promise.allSettled(tasks);
    if (results.some((result) => result.status === 'rejected')) {
      showMessage('Some workspace panels are unavailable for your current role.');
    }
  } catch (error) {
    document.querySelector('#staff-access-status').textContent = 'Access not verified';
    showMessage(error.status === 401 || error.status === 403
      ? 'A valid institutional staff session is required for this private workspace.'
      : 'The academic workspace is not connected. Contact institutional support.');
  }
}

async function loadCourses() {
  const data = await requestJson('/staff/courses');
  const courses = data.courses ?? [];
  renderCourseList(courses);
  if (courses.length && !selectedCourseId) await loadCourse(courses[0].id);
}

if (typeof document !== 'undefined') {
  loadStaffWorkspace();
}
