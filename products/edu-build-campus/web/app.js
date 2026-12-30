const year = document.querySelector('#year');
if (year) year.textContent = String(new Date().getFullYear());

const catalogueRoot = document.querySelector('#catalogue');

function renderCatalogue(items) {
  if (!catalogueRoot) return;
  const verified = Array.isArray(items)
    ? items.filter((item) => item && item.public_status === 'published' && item.approval_state === 'verified_approved')
    : [];

  if (verified.length === 0) return;

  catalogueRoot.replaceChildren();
  const grid = document.createElement('div');
  grid.className = 'catalogue-grid';

  for (const item of verified) {
    const card = document.createElement('article');
    card.className = 'catalogue-card';
    const title = document.createElement('h3');
    title.textContent = String(item.title ?? 'Programme');
    const description = document.createElement('p');
    description.textContent = String(item.description ?? '');
    const meta = document.createElement('small');
    meta.textContent = 'Publication evidence verified';
    card.append(title, description, meta);
    grid.append(card);
  }
  catalogueRoot.append(grid);
}

if (catalogueRoot) {
  fetch('./catalogue.json', { headers: { Accept: 'application/json' } })
    .then((response) => {
      if (!response.ok) throw new Error('Catalogue unavailable');
      return response.json();
    })
    .then(renderCatalogue)
    .catch(() => {
      // Keep the honest, accessible empty-state already present in the HTML.
    });
}

export { renderCatalogue };