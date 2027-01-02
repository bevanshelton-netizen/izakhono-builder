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
      if (canAuthor() && lesson.lesson_status !== 'published') {
        const uploadForm = node('form', 'staff-form staff-nested-form');
        const uploadLabel = node('label', '', 'Add private learning media');
        const uploadInput = node('input');
        uploadInput.type = 'file';
        uploadInput.accept = '.pdf,.jpg,.jpeg,.png,.mp4,.mp3,.wav,application/pdf,image/jpeg,image/png,video/mp4,audio/mpeg,audio/wav';
        uploadInput.required = true;
        const uploadButton = node('button', 'course-complete-button', 'Upload scanned media');
        uploadButton.type = 'submit';
        uploadLabel.append(uploadInput);
        uploadForm.append(uploadLabel, uploadButton);
        uploadForm.addEventListener('submit', async (event) => {
          event.preventDefault();
          const file = uploadInput.files?.[0];
          if (!file) return;
          uploadButton.disabled = true;
          try {
            const response = await fetch(API_ROOT + '/staff/lessons/' + encodeURIComponent(lesson.id) + '/media', {
              method: 'POST',
              credentials: 'same-origin',
              cache: 'no-store',
              headers: { 'Content-Type': file.type },
              body: file,
            });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body.error || 'Learning media upload failed.');
            showMessage('Media uploaded and scanned. Publish the lesson only after its content review.');
            uploadForm.reset();
            await loadCourse(course.id);
          } catch (error) {
            showMessage(error.message || 'Learning media upload failed.');
          } finally {
            uploadButton.disabled = false;
          }
        });
        lessonRow.append(uploadForm);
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
    const rubricCriteria = Array.isArray(assignment.rubric_criteria) ? assignment.rubric_criteria : [];
    if (rubricCriteria.length) {
      const rubricList = node('div', 'staff-rubric-summary');
      rubricList.append(node('strong', '', 'Rubric criteria'));
      for (const criterion of rubricCriteria) {
        rubricList.append(node('p', '', criterion.criterion_code + ' · ' + criterion.title + ' — ' + criterion.max_points + ' points'));
      }
      const rubricTotal = rubricCriteria.reduce((sum, criterion) => sum + Number(criterion.max_points), 0);
      rubricList.append(node('small', 'staff-role-note', 'Rubric maximum: ' + rubricTotal + ' / ' + assignment.max_score));
      row.append(rubricList);
    } else {
      row.append(node('small', 'staff-role-note', 'No rubric configured; total-score marking will be used.'));
    }
    if (canAuthor() && ['draft','review'].includes(assignment.assignment_status)) {
      const rubricForm = formWithFields('staff-form staff-nested-form', [
        field('Criterion code', 'criterion_code', '', 'text', true),
        field('Criterion title', 'title', '', 'text', true),
        field('Description', 'description', '', 'textarea'),
        field('Maximum points', 'max_points', '', 'number', true),
      ], 'Add rubric criterion', async (data) => {
        await post('/staff/assignments/' + encodeURIComponent(assignment.id) + '/rubric', {
          criterion_code: value(data, 'criterion_code'),
          title: value(data, 'title'),
          description: value(data, 'description'),
          max_points: Number(value(data, 'max_points')),
        });
        showMessage('Rubric criterion added. Its maximum is included in the assignment total.');
        await loadCourse(course.id);
      });
      row.append(rubricForm);
    }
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
    const rubric = Array.isArray(submission.rubric) ? submission.rubric : [];
    card.append(node('small', 'student-course-code', submission.course_code + ' · ' + submission.assignment_code));
    card.append(node('h3', '', submission.assignment_title));
    card.append(node('p', '', submission.student_name + ' · ' + submission.student_number));
    card.append(node('small', 'student-status-pill', submission.submission_status));
    card.append(node('p', 'staff-submission-text', submission.submission_text || 'No text body; this submission may require a private attachment viewer.'));
    if (rubric.length) {
      const rubricSummary = node('section', 'staff-rubric-summary');
      rubricSummary.append(node('h4', '', 'Assessment rubric'));
      for (const criterion of rubric) {
        const awarded = criterion.points_awarded === null || criterion.points_awarded === undefined
          ? 'Not marked' : criterion.points_awarded + ' / ' + criterion.max_points;
        rubricSummary.append(node('p', '', criterion.title + ': ' + awarded
          + (criterion.criterion_feedback ? ' — ' + criterion.criterion_feedback : '')));
      }
      card.append(rubricSummary);
    }
    if (submission.score !== null && submission.score !== undefined) {
      card.append(node('strong', 'student-result-score', submission.score + ' / ' + submission.max_score));
    }
    if (canMark() && ['submitted','under_review','returned'].includes(submission.submission_status)) {
      const markFields = [];
      if (rubric.length) {
        for (const criterion of rubric) {
          const points = field(criterion.title + ' (maximum ' + criterion.max_points + ')', 'rubric_' + criterion.id,
            criterion.points_awarded ?? '0', 'number', true);
          const input = points.querySelector('input');
          input.min = '0';
          input.max = String(criterion.max_points);
          input.step = '0.01';
          markFields.push(points);
          markFields.push(field('Feedback — ' + criterion.title, 'rubric_feedback_' + criterion.id,
            criterion.criterion_feedback ?? '', 'textarea'));
        }
      } else {
        const scoreField = field('Score (maximum ' + submission.max_score + ')', 'score', '', 'number', true);
        const input = scoreField.querySelector('input');
        input.min = '0';
        input.max = String(submission.max_score);
        input.step = '0.01';
        markFields.push(scoreField);
      }
      markFields.push(field('Overall feedback', 'feedback', '', 'textarea'));
      const markForm = formWithFields('staff-form', markFields, 'Save assessment mark', async (data) => {
        const payload = { feedback: value(data, 'feedback') };
        if (rubric.length) {
          payload.rubric_marks = rubric.map((criterion) => ({
            criterion_id: criterion.id,
            points_awarded: Number(value(data, 'rubric_' + criterion.id)),
            feedback: value(data, 'rubric_feedback_' + criterion.id),
          }));
          payload.score = payload.rubric_marks.reduce((sum, mark) => sum + mark.points_awarded, 0);
        } else {
          payload.score = Number(value(data, 'score'));
        }
        await post('/staff/assessments/' + encodeURIComponent(submission.id) + '/mark', payload);
        showMessage('Assessment mark saved' + (rubric.length ? ' with criterion-level evidence.' : '.'));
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


function renderSupportQueue(rootId, cases, allowAssign) {
  const root = document.querySelector('#' + rootId);
  if (!root) return;
  root.replaceChildren();
  if (!cases.length) {
    root.append(node('p', 'student-empty', 'No support cases are listed here.'));
    return;
  }
  for (const supportCase of cases) {
    const card = node('article', 'staff-service-card');
    card.append(
      node('h3', '', supportCase.subject),
      node('p', '', (supportCase.case_number || supportCase.id) + ' · ' + (supportCase.category || 'general')),
      node('span', 'student-status-pill', String(supportCase.case_status || 'open').replaceAll('_', ' ')),
    );
    const actions = node('div', 'staff-service-actions');
    actions.append(button('Open case', () => openStaffSupportCase(supportCase)));
    if (allowAssign && !supportCase.assigned_to && !supportCase.has_assigned_advisor) {
      actions.append(button('Assign to me', async () => {
        await post('/staff/support-cases/' + encodeURIComponent(supportCase.id) + '/assign', {
          assignee_user_id: principal.id,
        });
        showMessage('Support case assigned to your account.');
        await loadSupportOperations();
      }));
    }
    card.append(actions);
    root.append(card);
  }
}

async function openStaffSupportCase(supportCase) {
  const root = document.querySelector('#staff-support-conversation');
  root.replaceChildren(node('p', 'student-empty', 'Loading assigned case…'));
  try {
    const data = await requestJson('/staff/support-cases/' + encodeURIComponent(supportCase.id) + '/messages');
    root.replaceChildren(node('h3', 'staff-subheading', supportCase.subject));
    for (const message of data.messages ?? []) {
      const bubble = node('article', 'staff-service-card');
      bubble.append(
        node('small', 'staff-role-note', (message.visibility === 'staff_only' ? 'STAFF ONLY' : 'VISIBLE TO STUDENT') + ' · ' + (message.author_type || 'staff')),
        node('p', 'staff-support-message', message.message_body),
      );
      root.append(bubble);
    }
    const form = node('form', 'staff-form');
    form.append(field('Reply or internal note', 'message_body', '', 'textarea', true));
    const visibility = node('select', 'staff-input');
    visibility.name = 'visibility';
    for (const [valueText,labelText] of [['student_and_staff','Visible to student'],['staff_only','Staff only']]) {
      const option = node('option', '', labelText);
      option.value = valueText;
      visibility.append(option);
    }
    const visibilityLabel = node('label', '', 'Visibility');
    visibilityLabel.append(visibility);
    form.append(visibilityLabel);
    const submit = node('button', 'course-complete-button', 'Send response');
    submit.type = 'submit';
    form.append(submit);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = new FormData(form);
      submit.disabled = true;
      try {
        await post('/staff/support-cases/' + encodeURIComponent(supportCase.id) + '/messages', {
          message_body: value(data, 'message_body'),
          visibility: value(data, 'visibility'),
        });
        await openStaffSupportCase(supportCase);
      } catch (error) {
        showMessage(error.message || 'The support response could not be saved.');
        submit.disabled = false;
      }
    });
    root.append(form);
    if (!['resolved','closed'].includes(supportCase.case_status)) {
      root.append(button('Resolve case', async () => {
        await post('/staff/support-cases/' + encodeURIComponent(supportCase.id) + '/resolve', {});
        showMessage('Support case resolved.');
        await loadSupportOperations();
        root.replaceChildren(node('p', 'student-empty', 'This case has been resolved.'));
      }));
    }
  } catch (error) {
    root.replaceChildren(node('p', 'student-empty', error.message || 'The assigned case could not be opened.'));
  }
}

async function loadSupportOperations() {
  const section = document.querySelector('#support-operations');
  if (!section || !['academic_advisor','administrator'].includes(principal?.role)) return;
  section.hidden = false;
  const assignedRoot = document.querySelector('#staff-support-assigned');
  const unassignedRoot = document.querySelector('#staff-support-unassigned');
  try {
    const data = await requestJson('/staff/support-cases');
    renderSupportQueue('staff-support-assigned', data.cases ?? [], false);
  } catch (error) {
    assignedRoot.replaceChildren(node('p', 'student-empty', error.message || 'Assigned support cases are unavailable.'));
  }
  if (principal.role === 'academic_advisor' || principal.role === 'administrator') {
    try {
      const data = await requestJson('/staff/support-cases/unassigned');
      renderSupportQueue('staff-support-unassigned', data.cases ?? [], true);
    } catch (error) {
      unassignedRoot.replaceChildren(node('p', 'student-empty', error.message || 'The unassigned queue is unavailable.'));
    }
  }
}

async function openMentorPlacement(placement) {
  const root = document.querySelector('#mentor-logbook');
  root.replaceChildren(node('p', 'student-empty', 'Loading placement logbook…'));
  try {
    const data = await requestJson('/mentor/placements/' + encodeURIComponent(placement.id) + '/logbook');
    root.replaceChildren(node('h3', 'staff-subheading', 'Logbook · ' + (placement.placement_code || 'Placement')));
    const entries = data.entries ?? [];
    if (!entries.length) root.append(node('p', 'student-empty', 'No submitted logbook entries are waiting for review.'));
    for (const entry of entries) {
      const card = node('article', 'staff-service-card');
      card.append(
        node('h3', '', (entry.student_number || 'Student') + ' · ' + entry.entry_date),
        node('p', '', entry.activity_summary),
        node('small', 'staff-role-note', entry.hours_claimed + ' hours · ' + entry.entry_status),
      );
      if (entry.has_evidence) {
        card.append(button('View private evidence', async () => {
          const access = await requestJson('/mentor/logbook/' + encodeURIComponent(entry.id) + '/evidence');
          globalThis.location.assign(access.document.url);
        }));
      }
      if (entry.entry_status === 'submitted') {
        const form = node('form', 'staff-form');
        form.append(field('Mentor comment', 'mentor_comment', '', 'textarea'));
        const verify = node('button', 'course-complete-button', 'Verify logbook entry');
        verify.type = 'submit';
        form.append(verify);
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const values = new FormData(form);
          verify.disabled = true;
          try {
            await post('/mentor/logbook/' + encodeURIComponent(entry.id) + '/verify', {
              mentor_comment: value(values, 'mentor_comment'),
            });
            showMessage('Workplace logbook entry verified.');
            await openMentorPlacement(placement);
          } catch (error) {
            showMessage(error.message || 'The logbook entry could not be verified.');
            verify.disabled = false;
          }
        });
        card.append(form);
      }
      card.append(buildPartnerLifecycleControls(partner));
      root.append(card);
    }
  } catch (error) {
    root.replaceChildren(node('p', 'student-empty', error.message || 'This mentor logbook is unavailable.'));
  }
}

async function loadMentorOperations() {
  const section = document.querySelector('#mentor-operations');
  if (!section || !['workplace_mentor','administrator'].includes(principal?.role)) return;
  section.hidden = false;
  const root = document.querySelector('#mentor-placement-list');
  try {
    const data = await requestJson('/mentor/placements');
    root.replaceChildren();
    const placements = data.placements ?? [];
    if (!placements.length) root.append(node('p', 'student-empty', 'No workplace placements are assigned to this mentor account.'));
    for (const placement of placements) {
      const card = node('article', 'staff-service-card');
      card.append(
        node('h3', '', placement.placement_code || 'Workplace placement'),
        node('p', '', placement.partner_name || 'Approved workplace partner'),
        node('span', 'student-status-pill', String(placement.placement_status || '').replaceAll('_', ' ')),
        button('Review logbook', () => openMentorPlacement(placement)),
      );
      root.append(card);
    }
  } catch (error) {
    root.replaceChildren(node('p', 'student-empty', error.message || 'Mentor placements are unavailable.'));
  }
}

function buildPartnerLifecycleControls(partner) {
  const controls = node('div', 'staff-partner-lifecycle');
  const status = partner.partner_status;
  if (status === 'prospective') {
    controls.append(button('Start due diligence', async () => {
      const reason = window.prompt('Record the due-diligence review reason:');
      if (!reason?.trim()) return;
      await requestJson('/staff/partners/' + encodeURIComponent(partner.id) + '/status', {
        method: 'POST', body: JSON.stringify({ status: 'due_diligence', reason }),
      });
      showMessage('Partner moved into due diligence.');
      await loadPartnerOrganisationOperations();
    }));
  } else if (status === 'due_diligence') {
    controls.append(formWithFields('staff-form staff-partner-approval-form', [
      field('Signed agreement reference', 'agreement_reference', '', 'text', true),
      field('Private evidence object key', 'agreement_evidence_key', '', 'text', true),
      field('Approval review reason', 'reason', '', 'textarea', true),
    ], 'Approve after evidence verification', async (data) => {
      await requestJson('/staff/partners/' + encodeURIComponent(partner.id) + '/status', {
        method: 'POST', body: JSON.stringify({
          status: 'approved', agreement_reference: value(data, 'agreement_reference'),
          agreement_evidence_key: value(data, 'agreement_evidence_key'), reason: value(data, 'reason'),
        }),
      });
      showMessage('Partner approved. Approved status is recorded only after private evidence and malware checks pass.');
      await loadPartnerOrganisationOperations();
    }));
  } else if (status === 'approved') {
    controls.append(button('Suspend partner', async () => {
      const reason = window.prompt('Record the reason for suspending this workplace partner:');
      if (!reason?.trim()) return;
      await requestJson('/staff/partners/' + encodeURIComponent(partner.id) + '/status', {
        method: 'POST', body: JSON.stringify({ status: 'suspended', reason }),
      });
      showMessage('Workplace partner suspended.');
      await loadPartnerOrganisationOperations();
    }));
  } else if (status === 'suspended') {
    controls.append(button('Mark inactive', async () => {
      const reason = window.prompt('Record the reason for closing this workplace partner record:');
      if (!reason?.trim()) return;
      await requestJson('/staff/partners/' + encodeURIComponent(partner.id) + '/status', {
        method: 'POST', body: JSON.stringify({ status: 'inactive', reason }),
      });
      showMessage('Workplace partner marked inactive.');
      await loadPartnerOrganisationOperations();
    }));
  }
  return controls;
}

async function loadPartnerOrganisationOperations() {
  const section = document.querySelector('#partner-organisation-operations');
  if (!section) return;
  section.hidden = false;
  const root = document.querySelector('#staff-partner-organisations');
  const form = document.querySelector('#staff-partner-register-form');
  if (['administrator','programme_manager'].includes(principal?.role)) {
    form.hidden = false;
    if (!form.dataset.bound) {
      form.dataset.bound = 'true';
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const data = new FormData(form);
        const submit = form.querySelector('button[type="submit"]');
        submit.disabled = true;
        try {
          await requestJson('/staff/partners', {
            method: 'POST',
            body: JSON.stringify({
              partner_code: value(data, 'partner_code'),
              legal_name: value(data, 'legal_name'),
              industry: value(data, 'industry'),
            }),
          });
          form.reset();
          showMessage('Prospective workplace partner registered. Due diligence and formal approval remain outstanding.');
          await loadPartnerOrganisationOperations();
        } catch (error) {
          showMessage(error.message || 'The prospective partner could not be registered.');
        } finally {
          submit.disabled = false;
        }
      });
    }
  }
  root.replaceChildren();
  try {
    const data = await requestJson('/staff/partners');
    const partners = data.partners ?? [];
    if (!partners.length) {
      root.append(node('p', 'student-empty', 'No workplace partner organisations have been registered.'));
      return;
    }
    for (const partner of partners) {
      const card = node('article', 'staff-service-card');
      card.append(
        node('h3', '', partner.legal_name),
        node('p', '', [partner.partner_code, partner.industry].filter(Boolean).join(' · ')),
        node('span', 'student-status-pill', String(partner.partner_status || 'prospective').replaceAll('_', ' ')),
        node('p', '', 'Active members: ' + (partner.member_count ?? 0) + ' · Sites: ' + (partner.site_count ?? 0) + ' · Placements: ' + (partner.placement_count ?? 0)),
      );
      root.append(card);
    }
  } catch (error) {
    root.replaceChildren(node('p', 'student-empty', error.message || 'The institutional partner register is unavailable.'));
  }
}

async function loadInstitutionalPartnerSites() {
  const section = document.querySelector('#partner-site-review-operations');
  if (!section) return;
  section.hidden = false;
  const root = document.querySelector('#staff-partner-site-register');
  root.replaceChildren();
  try {
    const data = await requestJson('/staff/partner-sites');
    const sites = data.sites ?? [];
    if (!sites.length) {
      root.append(node('p', 'student-empty', 'No workplace sites are awaiting or recorded for review.'));
      return;
    }
    for (const site of sites) {
      const card = node('article', 'staff-service-card');
      card.append(
        node('h3', '', site.site_name),
        node('p', '', [site.partner_name, site.partner_code].filter(Boolean).join(' · ')),
        node('p', '', [site.address_line, site.locality, site.province, site.postal_code].filter(Boolean).join(', ')),
        node('span', 'student-status-pill', String(site.site_status || 'proposed').replaceAll('_', ' ')),
      );
      const transition = (status, label) => button(label, async () => {
        const reason = window.prompt('Record the institutional review reason for this site:');
        if (!reason?.trim()) return;
        await requestJson('/staff/partner-sites/' + encodeURIComponent(site.id) + '/status', {
          method: 'POST', body: JSON.stringify({ status, reason }),
        });
        showMessage('Workplace site status updated.');
        await loadInstitutionalPartnerSites();
      });
      if (site.site_status === 'proposed') card.append(transition('under_review', 'Begin site review'));
      if (site.site_status === 'under_review') card.append(transition('approved', 'Approve site'));
      if (site.site_status === 'approved') card.append(transition('suspended', 'Suspend site'));
      if (site.site_status === 'suspended') card.append(transition('closed', 'Close site'));
      root.append(card);
    }
  } catch (error) {
    root.replaceChildren(node('p', 'student-empty', error.message || 'The workplace site register is unavailable.'));
  }
}

async function loadPartnerMembershipOperations() {
  const section = document.querySelector('#partner-membership-operations');
  if (!section) return;
  section.hidden = false;
  const root = document.querySelector('#staff-partner-memberships');
  root.replaceChildren();
  try {
    const data = await requestJson('/staff/partner-memberships/pending');
    const memberships = data.memberships ?? [];
    if (!memberships.length) {
      root.append(node('p', 'student-empty', 'No partner memberships are awaiting activation.'));
      return;
    }
    for (const membership of memberships) {
      const card = node('article', 'staff-service-card');
      card.append(
        node('h3', '', membership.display_name || membership.email),
        node('p', '', [membership.partner_name, membership.email, String(membership.partner_role || '').replaceAll('_',' ')].filter(Boolean).join(' · ')),
        node('span', 'student-status-pill', 'Awaiting institutional activation'),
        button('Activate partner membership', async () => {
          await requestJson('/staff/partner-memberships/' + encodeURIComponent(membership.membership_id) + '/activate', {
            method: 'POST',
          });
          showMessage('Partner membership activated for ' + (membership.display_name || membership.email) + '.');
          await loadPartnerMembershipOperations();
        }),
        button('Reject invitation', async () => {
          await requestJson('/staff/partner-memberships/' + encodeURIComponent(membership.membership_id) + '/revoke', {
            method: 'POST',
          });
          showMessage('Partner invitation revoked for ' + (membership.display_name || membership.email) + '.');
          await loadPartnerMembershipOperations();
        }),
      );
      root.append(card);
    }
  } catch (error) {
    root.replaceChildren(node('p', 'student-empty', error.message || 'Partner membership review is unavailable.'));
  }
}

async function loadAdmissionsOperations() {
  const section = document.querySelector('#admissions-operations');
  if (!section) return;
  section.hidden = false;
  const root = document.querySelector('#staff-admissions-list');
  root.replaceChildren();
  try {
    const data = await requestJson('/staff/admissions');
    const applications = data.applications ?? [];
    if (!applications.length) {
      root.append(node('p', 'student-empty', 'No admissions applications are available in your authorised queue.'));
      return;
    }
    for (const application of applications) {
      const card = node('article', 'staff-service-card');
      card.append(
        node('h3', '', application.applicant_name || application.application_number || 'Applicant'),
        node('p', '', [application.application_number, application.programme_title || application.programme_code, application.intake_code].filter(Boolean).join(' · ')),
        node('span', 'student-status-pill', String(application.application_status || '').replaceAll('_', ' ')),
      );
      if (['accepted','conditionally_accepted'].includes(application.application_status)) {
        card.append(button('Convert to student', async () => {
          const idempotencyKey = crypto.randomUUID();
          const result = await requestJson('/staff/applications/' + encodeURIComponent(application.id) + '/convert', {
            method: 'POST',
            headers: { 'Idempotency-Key': idempotencyKey },
          });
          const conversion = result.conversion || {};
          showMessage('Student record issued: ' + (conversion.studentNumber || conversion.student_number || 'number pending') + '. Enrolment status: ' + (conversion.enrolmentStatus || conversion.enrolment_status || 'pending') + '.');
          await loadAdmissionsOperations();
        }));
      }
      root.append(card);
    }
  } catch (error) {
    root.replaceChildren(node('p', 'student-empty', error.message || 'Admissions applications are unavailable.'));
  }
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
    if (['admissions_officer','registrar','administrator'].includes(principal.role)) tasks.push(loadAdmissionsOperations());
    if (['administrator','programme_manager','quality_assurance'].includes(principal.role)) tasks.push(loadPartnerOrganisationOperations());
    if (['administrator','programme_manager','quality_assurance'].includes(principal.role)) tasks.push(loadInstitutionalPartnerSites());
    if (['administrator','programme_manager','quality_assurance'].includes(principal.role)) tasks.push(loadPartnerMembershipOperations());
    if (['academic_advisor','administrator'].includes(principal.role)) tasks.push(loadSupportOperations());
    if (['workplace_mentor','administrator'].includes(principal.role)) tasks.push(loadMentorOperations());
    if (['programme_manager','lecturer','assessor','quality_assurance','administrator'].includes(principal.role)) {
      tasks.push(loadCourses());
    }
    if (['lecturer','assessor','quality_assurance','registrar','administrator'].includes(principal.role)) {
      tasks.push(loadSubmissions());
    }
    if (!tasks.length) {
      showMessage('This institutional role does not have access to the academic, support or mentor workspaces.');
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
