const API_ROOT = '/api/edu-build/v1';

export function lessonText(content) {
  if (typeof content === 'string') return content;
  if (!content || typeof content !== 'object') return '';
  if (typeof content.body === 'string') return content.body;
  if (typeof content.text === 'string') return content.text;
  if (typeof content.html === 'string') return content.html;
  return '';
}

async function requestJson(path, options = {}) {
  const response = await fetch(API_ROOT + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || 'The learning service is unavailable.');
    error.status = response.status;
    throw error;
  }
  return body;
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function renderLesson(lesson) {
  const article = make('article', 'course-lesson');
  const heading = make('h4', '', lesson.title);
  const meta = make('small', 'course-lesson-meta', lesson.lessonType.replaceAll('_', ' '));
  article.append(heading, meta);
  const text = lessonText(lesson.content);
  if (text) article.append(make('p', 'course-lesson-text', text));
  if (lesson.resource?.url) {
    const link = make('a', 'student-course-link', 'Open learning resource');
    link.href = lesson.resource.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.referrerPolicy = 'no-referrer';
    article.append(link);
  } else if (lesson.resourceStatus === 'not_connected') {
    article.append(make('p', 'course-resource-note', 'This private learning resource is not connected yet.'));
  }
  for (const asset of lesson.mediaAssets ?? []) {
    const source = API_ROOT + '/lesson-media/' + encodeURIComponent(asset.id);
    if (asset.mediaType === 'video/mp4') {
      const video = make('video', 'course-media');
      video.controls = true;
      video.preload = 'metadata';
      video.src = source;
      video.referrerPolicy = 'no-referrer';
      article.append(video);
    } else if (asset.mediaType === 'audio/mpeg' || asset.mediaType === 'audio/wav') {
      const audio = make('audio', 'course-media');
      audio.controls = true;
      audio.preload = 'metadata';
      audio.src = source;
      audio.referrerPolicy = 'no-referrer';
      article.append(audio);
    } else if (asset.mediaType === 'image/jpeg' || asset.mediaType === 'image/png') {
      const image = make('img', 'course-media-image');
      image.src = source;
      image.alt = lesson.title + ' learning material';
      image.referrerPolicy = 'no-referrer';
      article.append(image);
    } else {
      const link = make('a', 'student-course-link', 'Open private learning file');
      link.href = source;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.referrerPolicy = 'no-referrer';
      article.append(link);
    }
  }
  const progress = lesson.progress ?? { state: 'not_started', percent: 0 };
  const state = make('span', 'student-status-pill', progress.state.replaceAll('_', ' ') + ' · ' + progress.percent + '%');
  article.append(state);
  if (progress.state !== 'completed') {
    const button = make('button', 'course-complete-button', 'Mark lesson complete');
    button.type = 'button';
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        await requestJson('/me/lessons/' + encodeURIComponent(lesson.id) + '/progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            progress_percent: 100,
            last_position_seconds: Number(lesson.durationSeconds ?? 0),
          }),
        });
        state.textContent = 'completed · 100%';
        button.remove();
      } catch {
        button.disabled = false;
        const message = document.querySelector('#course-message');
        if (message) message.textContent = 'Progress could not be saved. Please try again.';
      }
    });
    article.append(button);
  }
  return article;
}

export async function loadStudentCourse() {
  const message = document.querySelector('#course-message');
  const params = new URLSearchParams(globalThis.location?.search ?? '');
  const courseCode = params.get('course');
  if (!courseCode) {
    if (message) message.textContent = 'Choose a course from your student campus.';
    return;
  }
  try {
    const data = await requestJson('/me/courses/' + encodeURIComponent(courseCode));
    const course = data.course;
    document.title = course.title + ' | EDU-BUILD';
    document.querySelector('#course-title').textContent = course.title;
    document.querySelector('#course-description').textContent = course.description || '';
    const groups = document.querySelector('#course-groups');
    if (groups) groups.textContent = 'Your cohort: ' + (course.groups ?? []).join(', ');
    const root = document.querySelector('#course-modules');
    if (!root) return;
    root.replaceChildren();
    if (!(course.modules ?? []).length) {
      root.append(make('p', 'student-empty', 'Course learning materials are being prepared.'));
      return;
    }
    for (const module of course.modules) {
      const section = make('section', 'course-module');
      section.append(make('h2', '', module.title));
      if (module.summary) section.append(make('p', 'course-module-summary', module.summary));
      for (const lesson of module.lessons ?? []) section.append(renderLesson(lesson));
      root.append(section);
    }
  } catch (error) {
    if (message) message.textContent = error.status === 401 || error.status === 403
      ? 'Institutional sign-in is required to access this course.'
      : 'This course is not available to your student account at this time.';
  }
}

if (typeof document !== 'undefined') {
  loadStudentCourse();
}
