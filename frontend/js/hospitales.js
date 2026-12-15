(() => {
  const search = document.querySelector('#hospital-search');
  const province = document.querySelector('#hospital-province');
  const sector = document.querySelector('#hospital-sector');
  const groups = document.querySelector('#hospital-groups');
  const empty = document.querySelector('#hospital-empty');
  const error = document.querySelector('#hospital-error');
  const more = document.querySelector('#more-hospitals');
  const modal = document.querySelector('#hospital-modal');
  const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
  const escape = window.escapeHTML;
  const normalize = (value) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const acronyms = new Set(['MSP', 'IESS', 'ONG', 'SOLCA', 'IMEC', 'S.A.', 'S.A.S.', 'ECU 911']);
  const accentWords = { Dia: 'Día', Basico: 'Básico', Clinica: 'Clínica', Quirurgico: 'Quirúrgico', Medico: 'Médico', Medica: 'Médica', Medicos: 'Médicos', Medicas: 'Médicas', Pediatrico: 'Pediátrico', Pediatrica: 'Pediátrica', Obstetrico: 'Obstétrico', Oncologia: 'Oncología', Ginecologia: 'Ginecología', Pediatria: 'Pediatría', Geriatria: 'Geriatría', Cirugia: 'Cirugía', Psiquiatria: 'Psiquiatría', Infectologia: 'Infectología', Angiologia: 'Angiología', Cardiologia: 'Cardiología', Oftalmologia: 'Oftalmología', Odontologia: 'Odontología', Traumatologia: 'Traumatología', Neurologia: 'Neurología', Dermatologia: 'Dermatología', Urologia: 'Urología', Gastroenterologia: 'Gastroenterología', Otorrinolaringologia: 'Otorrinolaringología', Nefrologia: 'Nefrología', Ortopedia: 'Ortopedia', Juridico: 'Jurídico', Juridica: 'Jurídica' };
  const display = (value) => {
    const trimmed = value.trim();
    if (acronyms.has(trimmed)) return trimmed;
    return trimmed.toLocaleLowerCase('es')
      .replace(/(^|[\s(])\p{L}/gu, (match) => match.toLocaleUpperCase('es'))
      .replace(/(\s)(De|Del|La|Las|Los|Y|E|El|En|Para|Por|Con)\b/g, (_, space, word) => space + word.toLocaleLowerCase('es'))
      .replace(/\bS\.a\.s\.?/g, 'S.A.S.').replace(/\bS\.a\.?/g, 'S.A.')
      .replace(/\bCia\.\s?Ltda\.?/g, 'Cía. Ltda.')
      .replace(/\b(Dia|Basico|Clinica|Quirurgico|Medico|Medica|Medicos|Medicas|Pediatrico|Pediatrica|Obstetrico|Oncologia|Ginecologia|Pediatria|Geriatria|Cirugia|Psiquiatria|Infectologia|Angiologia|Cardiologia|Oftalmologia|Odontologia|Traumatologia|Neurologia|Dermatologia|Urologia|Gastroenterologia|Otorrinolaringologia|Nefrologia|Juridico|Juridica)\b/g, (word) => accentWords[word]);
  };
  const provinceNames = Object.fromEntries((window.ECUADOR_PROVINCES || []).map((name) => [normalize(name), name]));
  const cantonAliases = { duran: 'Durán', pinas: 'Piñas', quininde: 'Quinindé', tulcan: 'Tulcán', montufar: 'Montúfar', samborondon: 'Samborondón', 'san cristobal': 'San Cristóbal', macara: 'Macará' };
  const provinceDisplay = (value) => provinceNames[normalize(value)] || display(value);
  const cantonDisplay = (value) => value === 'DISTRITO METROPOLITANO DE QUITO' ? 'Quito' : cantonAliases[normalize(value)] || display(value);
  const locality = (hospital) => cantonDisplay(hospital.canton);
  const institution = (value, sector) => /^privad[oa]$/i.test(value || '') ? 'Titular privado' : value ? display(value) : sector === 'publico' ? 'Institución pública' : 'Titular privado';
  const badge = (hospital) => `<span class="hospital-badge${hospital.sector === 'privado' ? ' private' : ''}">${hospital.sector === 'privado' ? 'Privado' : 'Público'}</span>`;
  let data = null;
  let hospitals = [];
  let limit = 60;

  function render() {
    const terms = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
    const exactTown = normalize(search.value.trim());
    const matchesTown = exactTown && hospitals.some((hospital) => normalize(locality(hospital)) === exactTown || normalize(hospital.canton) === exactTown);
    const filtered = hospitals.filter((hospital) => (!province.value || hospital.provincia === province.value)
      && (!sector.value || hospital.sector === sector.value) && (matchesTown
        ? normalize(locality(hospital)) === exactTown || normalize(hospital.canton) === exactTown
        : terms.every((term) => hospital.searchText.includes(term))));
    const visible = filtered.slice(0, limit);
    const towns = new Map();
    for (const hospital of visible) {
      const key = `${hospital.canton}|${hospital.provincia}`;
      if (!towns.has(key)) towns.set(key, []);
      towns.get(key).push(hospital);
    }
    empty.hidden = filtered.length > 0;
    more.hidden = visible.length >= filtered.length;
    groups.innerHTML = [...towns.values()].map((items) => `<section class="hospital-town"><div class="hospital-town-heading"><h3>${escape(locality(items[0]))}</h3><p>${escape(provinceDisplay(items[0].provincia))}</p></div><div class="hospital-cards">${items.map((hospital) => `<article class="hospital-card"><div class="hospital-card-top"><i class="ph ph-hospital" aria-hidden="true"></i>${badge(hospital)}</div><h4>${escape(display(hospital.nombre))}</h4>${hospital.nombreFuente === 'razón social' ? '<p class="hospital-name-note">Nombre registrado en la razón social</p>' : ''}<p class="hospital-type">${escape(display(hospital.tipo))}</p><p>${escape(institution(hospital.institucion, hospital.sector))} · ${escape(locality(hospital))}</p><button class="card-link" type="button" data-hospital-id="${escape(hospital.id)}" aria-label="Ver información de ${escape(display(hospital.nombre))}">Ver información <i class="ph ph-arrow-up-right" aria-hidden="true"></i></button></article>`).join('')}</div></section>`).join('');
  }

  function openDetail(id) {
    const hospital = hospitals.find((item) => item.id === id);
    if (!hospital) return;
    const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${hospital.nombre}, ${hospital.canton}, ${hospital.provincia}, Ecuador`)}`;
    const fields = [['Tipo de establecimiento', display(hospital.tipo)], ['Institución', institution(hospital.institucion, hospital.sector)],
      ['Cantón', cantonDisplay(hospital.canton)], ['Provincia', provinceDisplay(hospital.provincia)]];
    document.querySelector('#hospital-modal-content').innerHTML = `${badge(hospital)}<h2 id="hospital-modal-title">${escape(display(hospital.nombre))}</h2>${hospital.nombreFuente === 'razón social' ? '<p class="hospital-name-note">Nombre registrado en la razón social</p>' : ''}<dl class="hospital-details">${fields.map(([label, value]) => `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl><div class="hospital-detail-actions"><a class="button button-primary" href="${escape(maps)}" target="_blank" rel="noopener noreferrer">Buscar en mapas <i class="ph ph-arrow-up-right" aria-hidden="true"></i></a></div>`;
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
    modal.querySelector('.modal-close').focus();
  }
  function closeDetail() { modal.classList.remove('open'); document.body.style.overflow = ''; }
  modal.querySelector('.modal-close').addEventListener('click', closeDetail);
  modal.addEventListener('click', (event) => { if (event.target === modal) closeDetail(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && modal.classList.contains('open')) closeDetail(); });
  groups.addEventListener('click', (event) => { const button = event.target.closest('[data-hospital-id]'); if (button) openDetail(button.dataset.hospitalId); });
  [search, province, sector].forEach((input) => input.addEventListener(input === search ? 'input' : 'change', () => { limit = 60; if (data) render(); }));
  more.addEventListener('click', () => {
    const previous = groups.querySelectorAll('[data-hospital-id]').length;
    limit += 60; render();
    groups.querySelectorAll('[data-hospital-id]')[previous]?.focus();
  });
  async function fetchDirectory(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('DIRECTORY_UNAVAILABLE');
    const snapshot = await response.json();
    if (!Array.isArray(snapshot.hospitales) || !snapshot.hospitales.length
      || !snapshot.hospitales.every((hospital) => ['id', 'nombre', 'nombreFuente', 'tipo', 'provincia', 'canton']
        .every((key) => typeof hospital[key] === 'string' && hospital[key].trim())
        && ['publico', 'privado'].includes(hospital.sector))) throw new Error('INVALID_DIRECTORY');
    return snapshot;
  }
  async function load() {
    error.hidden = true; empty.hidden = true; more.hidden = true;
    groups.setAttribute('aria-busy', 'true');
    try {
      let snapshot;
      try { snapshot = await fetchDirectory('/api/hospitals'); }
      catch { snapshot = await fetchDirectory('data/hospitales.json'); }
      data = snapshot;
      hospitals = data.hospitales.map((hospital) => ({ ...hospital, searchText: normalize([hospital.nombre, hospital.canton, hospital.provincia, hospital.institucion, hospital.tipo, locality(hospital)].join(' ')) }))
        .sort((a, b) => collator.compare(locality(a), locality(b)) || collator.compare(a.provincia, b.provincia) || collator.compare(a.nombre, b.nombre) || collator.compare(a.id, b.id));
      province.innerHTML = '<option value="">Todas las provincias</option>' + [...new Set(hospitals.map((hospital) => hospital.provincia))].sort(collator.compare).map((value) => `<option value="${escape(value)}">${escape(provinceDisplay(value))}</option>`).join('');
      render();
    } catch {
      data = null; groups.innerHTML = ''; error.hidden = false;
    } finally { groups.setAttribute('aria-busy', 'false'); }
  }
  document.querySelector('#retry-hospitals').addEventListener('click', load);
  load();
})();
