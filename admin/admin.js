const $ = (selector) => document.querySelector(selector);
const DEFAULT_BADGE = 'イチオシ';

let data;        // { items, sliders }
let revision;    // 読み込んだ時点の items.json の版。ほかで変更されていないかの確認に使う
let images = [];
let fixed = [];  // ヒーロー・イチオシ枠で使っている作品（削除できない）
let spots = [];  // イチオシ枠で使っている作品
let selected = null;
let savedText = '';

// ===== 共通 =====
// 要素を作る。文字はすべて textContent で入れる
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([key, value]) => {
    if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  });
  node.append(...children);
  return node;
}

async function api(path, options) {
  let res;
  try {
    res = await fetch(`api/${path}`, options);
  } catch {
    throw new Error('サーバーにつながりません。npx gulp が動いているか確認してください');
  }
  const body = await res.json();
  if (!res.ok) throw Object.assign(new Error(body.error), { status: res.status });
  return body;
}

function showError(message) {
  $('#error').textContent = message || '';
  $('#error').hidden = !message;
  if (message) window.scrollTo({ top: 0 });
}

const imageUrl = (name) => (name ? `images/${encodeURIComponent(name)}` : '');
const thumb = (item) => el('img', { className: 'thumb', src: imageUrl(item.image), alt: '', loading: 'lazy', draggable: false });
const titleText = (item) => (item.title || '').replace(/\n/g, ''); // 一覧などでは改行をつなげて表示する
const isDirty = () => JSON.stringify(data) !== savedText;

function changed() {
  const dirty = isDirty();
  $('#save').disabled = !dirty;
  $('#status').textContent = dirty ? '未保存の変更があります' : '';
}

// ===== 作品の一覧 =====
function renderList() {
  const word = $('#search').value.trim().toLowerCase();
  const rows = Object.entries(data.items)
    .filter(([id, item]) => `${id} ${titleText(item)}`.toLowerCase().includes(word))
    .map(([id, item]) => {
      const used = Object.values(data.sliders)
        .filter((s) => s.items.some((ref) => ref.id === id))
        .map((s) => s.label);
      const button = el('button', { type: 'button' },
        thumb(item),
        el('span', {},
          el('span', { className: 'name', textContent: titleText(item) || '（タイトル未入力）' }),
          el('span', { className: 'sub', textContent: used.join('・') || 'スライダー未掲載' })));
      if (id === selected) button.setAttribute('aria-current', 'true');
      button.addEventListener('click', () => select(id));
      return el('li', {}, button);
    });
  $('#item-list').replaceChildren(...rows);
}

// 入力候補（これまでに使った文言）
function renderSuggestions() {
  const fill = (id, pick) => {
    const values = new Set(Object.values(data.items).map(pick).filter(Boolean));
    $(id).replaceChildren(...[...values].map((value) => el('option', { value })));
  };
  fill('#list-tag', (item) => item.tag);
  fill('#list-badge', (item) => item.badge);
  fill('#list-label', (item) => item.notice?.label);
}

// ===== 作品の編集 =====
function getField(item, field) {
  const [a, b] = field.split('.');
  return b ? item[a]?.[b] : item[a];
}

function setField(item, field, value) {
  const [a, b] = field.split('.');
  if (!b) {
    if (value) item[a] = value;
    else delete item[a];
    return;
  }
  const group = { ...item[a], [b]: value };
  if (Object.values(group).some(Boolean)) item[a] = group;
  else delete item[a];
}

function renderImageOptions() {
  const current = data.items[selected]?.image;
  const names = current && !images.includes(current) ? [current, ...images] : images;
  $('#image-select').replaceChildren(
    el('option', { value: '', textContent: '選んでください' }),
    ...names.map((name) => el('option', { value: name, textContent: name })));
}

function renderPreview() {
  const { image } = data.items[selected];
  if (image) $('#preview').src = imageUrl(image);
  else $('#preview').removeAttribute('src');
}

function select(id) {
  selected = id;
  renderList();
  renderSuggestions();
  $('#editor').hidden = !id;
  if (!id) return;

  const item = data.items[id];
  $('#item-id').textContent = id;
  $('#delete').hidden = fixed.includes(id);
  $('#fixed-note').hidden = !fixed.includes(id);
  $('#spot-notice').hidden = !spots.includes(id);
  renderImageOptions();
  renderPreview();
  document.querySelectorAll('[data-field]').forEach((input) => {
    input.value = getField(item, input.dataset.field) || '';
  });
  renderSchedule();
}

// リンクの切り替え予定（日時とURLの組）。日時は日本時間で保存する（入力欄の値に +09:00 を付ける）
function renderSchedule() {
  const item = data.items[selected];
  $('#schedule').replaceChildren(...(item.schedule || []).map((row, i) => {
    const from = el('input', { type: 'datetime-local', value: row.from.slice(0, 16) });
    from.setAttribute('aria-label', `${i + 1}行目の切り替え日時`);
    from.addEventListener('input', () => {
      row.from = from.value ? `${from.value.slice(0, 16)}:00+09:00` : '';
      changed();
    });
    const url = el('input', { type: 'url', value: row.url, placeholder: i ? '空欄：通常のURLに戻す' : 'https://tver.jp/series/…' });
    url.setAttribute('aria-label', `${i + 1}行目の切り替え後のURL`);
    url.addEventListener('input', () => { row.url = url.value; changed(); });
    const remove = el('button', { type: 'button', textContent: '×', title: 'この行を削除' });
    remove.setAttribute('aria-label', `${i + 1}行目を削除`);
    remove.addEventListener('click', () => {
      item.schedule.splice(i, 1);
      if (!item.schedule.length) delete item.schedule;
      renderSchedule();
      changed();
    });
    return el('li', { className: 'schedule__row' }, from, url, remove);
  }));
}

$('#schedule-add').addEventListener('click', () => {
  const item = data.items[selected];
  item.schedule = [...(item.schedule || []), { from: '', url: '' }];
  renderSchedule();
  $('#schedule').lastElementChild.querySelector('input').focus();
  changed();
});

// 保存の前に、空の行を捨てて日時順に並べる（保存される内容と画面を揃える）
function tidySchedules() {
  Object.values(data.items).forEach((item) => {
    if (!item.schedule) return;
    item.schedule = item.schedule
      .filter((row) => row.from || row.url)
      .sort((a, b) => a.from.localeCompare(b.from));
    if (!item.schedule.length) delete item.schedule;
  });
  if (selected) renderSchedule();
}

$('#editor').addEventListener('submit', (e) => e.preventDefault());
$('#editor').addEventListener('input', (e) => {
  const { field } = e.target.dataset;
  if (!field) return;
  setField(data.items[selected], field, e.target.value);
  if (field === 'image') renderPreview();
  if (field === 'image' || field === 'title') renderList();
  changed();
});
$('#search').addEventListener('input', renderList);

$('#upload').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  const target = selected;
  e.target.value = '';
  if (!file) return;
  const send = (overwrite) => api(`image?name=${encodeURIComponent(file.name)}${overwrite ? '&overwrite=1' : ''}`, { method: 'PUT', body: file });
  try {
    let result;
    try {
      result = await send(false);
    } catch (error) {
      if (error.status !== 409) throw error;
      if (!confirm(`${error.message}。\n新しい画像で上書きしますか？（元の画像には戻せません）`)) return;
      result = await send(true);
    }
    images = result.images;
    data.items[target].image = result.name;
    showError('');
    select(selected);
    if (selected === target) $('#preview').src = `${imageUrl(result.name)}?${Date.now()}`; // 上書き後の画像を出す
    changed();
  } catch (error) {
    showError(error.message);
  }
});

$('#delete').addEventListener('click', () => {
  if (!confirm(`「${titleText(data.items[selected]) || selected}」を削除しますか？\nスライダーからも外れます。保存するまでは確定しません。`)) return;
  delete data.items[selected];
  Object.values(data.sliders).forEach((s) => {
    s.items = s.items.filter((ref) => ref.id !== selected);
  });
  select(null);
  changed();
});

// ===== 作品の追加 =====
$('#add').addEventListener('click', () => {
  $('#add-form').reset();
  $('#new-id').setCustomValidity('');
  $('#add-dialog').showModal();
});
$('#add-cancel').addEventListener('click', () => $('#add-dialog').close());
$('#new-id').addEventListener('input', (e) => {
  e.target.setCustomValidity(Object.hasOwn(data.items, e.target.value) ? 'このIDはすでに使われています' : '');
});
$('#add-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = $('#new-id').value;
  data.items[id] = { title: $('#new-title').value.trim() };
  $('#add-dialog').close();
  $('#search').value = '';
  select(id);
  $('#item-list [aria-current]').scrollIntoView({ block: 'nearest' });
  changed();
});

// ===== スライダー =====
function renderSliders() {
  $('#view-sliders').replaceChildren(...Object.entries(data.sliders).map(([key, s]) => {
    const update = () => { renderSliders(); changed(); };
    const list = el('ol', { className: 'slider__list' });

    s.items.forEach((ref, i) => {
      const item = data.items[ref.id];
      const name = titleText(item) || ref.id;
      const move = (to) => {
        s.items.splice(to, 0, s.items.splice(i, 1)[0]);
        update();
      };
      const button = (text, label, disabled, onclick) => {
        const node = el('button', { type: 'button', textContent: text, title: label, disabled, onclick });
        node.setAttribute('aria-label', `${name}を${label}`);
        return node;
      };

      const main = el('div', { className: 'slider__main' }, el('span', { className: 'name', textContent: name }));
      // バッジの文言が未設定の作品は、チェックを入れると「イチオシ」になる
      const check = el('input', { type: 'checkbox', checked: Boolean(ref.showBadge && item.badge) });
      check.addEventListener('change', () => {
        if (check.checked) {
          ref.showBadge = true;
          item.badge = item.badge || DEFAULT_BADGE;
        } else delete ref.showBadge;
        changed();
      });
      main.append(el('label', { className: 'slider__badge' }, check, `「${item.badge || DEFAULT_BADGE}」を表示`));

      const row = el('li', { className: 'slider__row', draggable: true },
        el('span', { className: 'slider__num', textContent: i + 1 }),
        thumb(item),
        main,
        el('div', { className: 'slider__buttons' },
          button('↑', '上へ移動', i === 0, () => move(i - 1)),
          button('↓', '下へ移動', i === s.items.length - 1, () => move(i + 1)),
          button('×', 'このスライダーから外す', false, () => { s.items.splice(i, 1); update(); })));

      // ドラッグ中は行そのものを動かし、離したときの並びをデータに反映する
      row.ref = ref;
      row.addEventListener('dragstart', (e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', ref.id);
        row.classList.add('is-dragging');
      });
      row.addEventListener('dragend', () => {
        s.items = [...list.children].map((node) => node.ref);
        update();
      });
      list.append(row);
    });

    list.addEventListener('dragover', (e) => {
      const dragging = list.querySelector('.is-dragging'); // 別のスライダーからは受け付けない
      if (!dragging) return;
      e.preventDefault();
      const after = [...list.children].find((node) => {
        if (node === dragging) return false;
        const box = node.getBoundingClientRect();
        return e.clientY < box.top + box.height / 2;
      });
      if (dragging.nextElementSibling !== (after || null)) list.insertBefore(dragging, after || null);
    });
    list.addEventListener('drop', (e) => e.preventDefault());

    const title = el('input', { type: 'text', value: s.title });
    title.addEventListener('input', () => { s.title = title.value; changed(); });

    const rest = Object.entries(data.items).filter(([id]) => !s.items.some((ref) => ref.id === id));
    const add = el('select', { disabled: !rest.length },
      el('option', { value: '', textContent: '選ぶと一番下に追加されます' }),
      ...rest.map(([id, item]) => el('option', { value: id, textContent: titleText(item) || id })));
    add.addEventListener('change', () => { s.items.push({ id: add.value }); update(); });

    return el('section', { className: 'slider', id: `slider-${key}` },
      el('h2', { textContent: `${s.label}（${s.items.length}作品）` }),
      el('label', {}, '見出し', title),
      list,
      el('label', {}, '作品を追加', add));
  }));
}

// ===== 画面の切り替え =====
document.querySelectorAll('[data-view]').forEach((button, _, buttons) => {
  button.addEventListener('click', () => {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    $('#view-items').hidden = button.dataset.view !== 'items';
    $('#view-sliders').hidden = button.dataset.view !== 'sliders';
    if (button.dataset.view === 'items') select(selected); // スライダー側で付けたバッジも入力欄に出す
    else renderSliders();
  });
});

// ===== 保存 =====
let saving = false;
async function save() {
  if (saving || !isDirty()) return;
  saving = true;
  tidySchedules();
  const sent = JSON.stringify(data);
  $('#save').disabled = true;
  $('#status').textContent = '保存しています…';
  try {
    const result = await api('data', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, revision }),
    });
    revision = result.revision;
    savedText = sent;
    showError('');
    changed();
    if (!isDirty()) $('#status').textContent = '保存しました。LPに反映されます';
  } catch (error) {
    showError(error.message);
    changed();
  } finally {
    saving = false;
  }
}
$('#save').addEventListener('click', save);
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault();
    save();
  }
});
window.addEventListener('beforeunload', (e) => { if (data && isDirty()) e.preventDefault(); });

// ===== 最初の読み込み =====
api('data').then((result) => {
  data = { items: result.items, sliders: result.sliders };
  ({ revision, images, fixed, spots = [] } = result);
  savedText = JSON.stringify(data);
  select(Object.keys(data.items)[0] || null);
}).catch((error) => showError(error.message));
