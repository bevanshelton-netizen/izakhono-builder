const year = globalThis.document?.querySelector('#year');
if (year) year.textContent = String(new Date().getFullYear());

const catalogueRoot = globalThis.document?.querySelector('#catalogue') ?? null;

function renderCatalogue(items, root = catalogueRoot) {
  if (!root) return;
  const verified = Array.isArray(items)
    ? items.filter((item) => item && item.public_status === 'published' && item.approval_state === 'verified_approved')
    : [];

  if (verified.length === 0) return;

  root.replaceChildren();
  const grid = globalThis.document.createElement('div');
  grid.className = 'catalogue-grid';

  for (const item of verified) {
    const card = globalThis.document.createElement('article');
    card.className = 'catalogue-card';
    const title = globalThis.document.createElement('h3');
    title.textContent = String(item.title ?? 'Programme');
    const description = globalThis.document.createElement('p');
    description.textContent = String(item.description ?? '');
    const meta = globalThis.document.createElement('small');
    meta.textContent = 'Publication evidence verified';
    card.append(title, description, meta);
    grid.append(card);
  }
  root.append(grid);
}

if (catalogueRoot) {
  fetch('./catalogue.json', { headers: { Accept: 'application/json' } })
    .then((response) => {
      if (!response.ok) throw new Error('Catalogue unavailable');
      return response.json();
    })
    .then((items) => renderCatalogue(items, catalogueRoot))
    .catch(() => {
      // Keep the honest, accessible empty-state already present in the HTML.
    });
}

export { renderCatalogue };