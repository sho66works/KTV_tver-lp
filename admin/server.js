// 管理画面のサーバー処理（npx gulp で立ち上げたときだけ動く）
// browser-sync のミドルウェアとして /admin/ 以下を受け持つ
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'src/data/items.json');
const IMAGE_DIR = path.join(ROOT, 'src/images/items');
const PUG_DIR = path.join(ROOT, 'src/pug');

const PAGES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/admin.css': ['admin.css', 'text/css; charset=utf-8'],
  '/admin.js': ['admin.js', 'text/javascript; charset=utf-8'],
};
const IMAGE_TYPES = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.avif': 'image/avif',
};
const IMAGE_NAME = /^[a-z0-9][a-z0-9_-]*\.(jpe?g|png|webp|avif)$/i;
const ITEM_ID = /^[a-z][a-z0-9_-]*$/;
const MAX_JSON = 2 * 1024 * 1024;
const MAX_IMAGE = 10 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ----- アクセス制限：このMacのブラウザで開いた管理画面からだけ受け付ける -----
function assertLocal(req) {
  const address = req.socket.remoteAddress || '';
  const isLoopback = address === '::1' || /^(::ffff:)?127\./.test(address);
  const host = req.headers.host || '';
  if (!isLoopback || !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
    throw new HttpError(403, '管理画面は、このMacの http://localhost からだけ開けます');
  }
  // ほかのサイトから勝手に保存されるのを防ぐ
  if (req.method !== 'GET' && req.headers.origin !== `http://${host}`) {
    throw new HttpError(403, '管理画面以外からの保存は受け付けません');
  }
}

// ----- データ -----
const revisionOf = (text) => crypto.createHash('sha1').update(text).digest('hex');

const listImages = () =>
  fs.readdirSync(IMAGE_DIR).filter((name) => IMAGE_NAME.test(name)).sort();

// ヒーローとイチオシ枠で使っている作品（Pugに直接書いてあるので、削除するとビルドできなくなる）
function fixedIds(items, files = fs.readdirSync(PUG_DIR).filter((name) => name.endsWith('.pug'))) {
  const ids = new Set();
  files.forEach((name) => {
    const text = fs.readFileSync(path.join(PUG_DIR, name), 'utf8');
    for (const m of text.matchAll(/\bitems\.([\w-]+)/g)) ids.add(m[1]);
  });
  return [...ids].filter((id) => Object.hasOwn(items, id)); // 「items.json」など作品以外の一致を除く
}

// イチオシ枠で使っている作品だけ
const spotIds = (items) => fixedIds(items, ['_spot-area.pug']);

const isUrl = (value) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

// 入力内容を確認し、空欄の項目を取り除いたデータを返す。問題があればまとめて知らせる
function normalize(input) {
  const errors = [];
  const images = new Set(listImages());
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  const items = {};

  if (!input || typeof input.items !== 'object' || typeof input.sliders !== 'object' || !input.items || !input.sliders) {
    throw new HttpError(400, 'データの形が正しくありません');
  }

  Object.entries(input.items).forEach(([id, raw]) => {
    const name = `「${text(raw.title).replace(/\n/g, '') || id}」`;
    const item = { ...raw };
    ['title', 'image', 'url', 'description', 'period', 'badge', 'tag', 'spotNotice'].forEach((key) => {
      item[key] = text(raw[key]);
      if (!item[key]) delete item[key];
    });
    // 作品名は改行できる。空の行は取り除く
    if (item.title) item.title = item.title.split(/\r?\n/).filter((line) => line.trim()).join('\n');

    if (!ITEM_ID.test(id)) errors.push(`${name}：IDは半角の英小文字で始め、英小文字・数字・-・_ だけにしてください`);
    if (!item.title) errors.push(`${name}：タイトルを入力してください`);
    if (!item.image) errors.push(`${name}：画像を選んでください`);
    else if (!images.has(item.image)) errors.push(`${name}：画像「${item.image}」が見つかりません`);
    if (!item.url) errors.push(`${name}：リンクURLを入力してください`);
    else if (item.url !== '#' && !isUrl(item.url)) errors.push(`${name}：リンクURLは https:// から入力してください`);

    const notice = { label: text(raw.notice?.label), text: text(raw.notice?.text) };
    if (notice.label || notice.text) item.notice = notice;
    else delete item.notice;

    const award = { badge: text(raw.award?.badge), text: text(raw.award?.text) };
    if (award.badge || award.text) item.award = award;
    else delete item.award;

    // リンクの切り替え予定。空の行は捨て、日時順に並べる（URLが空欄の行は、通常のURLに戻す）
    const schedule = (Array.isArray(raw.schedule) ? raw.schedule : [])
      .map((row) => ({ from: text(row?.from), url: text(row?.url) }))
      .filter((row) => row.from || row.url)
      .sort((a, b) => a.from.localeCompare(b.from));
    if (schedule.length) item.schedule = schedule;
    else delete item.schedule;
    if (schedule.some(({ from }) => !from)) errors.push(`${name}：切り替え日時を入力してください`);
    else if (schedule[0] && !schedule[0].url) errors.push(`${name}：最初の切り替えには、切り替え後のURLを入力してください（不要な行は削除してください）`);
    schedule.forEach(({ from, url }, i) => {
      if (from && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+09:00$/.test(from) || Number.isNaN(Date.parse(from)))) errors.push(`${name}：切り替え日時が正しくありません`);
      if (from && from === schedule[i - 1]?.from) errors.push(`${name}：同じ切り替え日時の行が2つあります`);
      if (url && !isUrl(url)) errors.push(`${name}：切り替え後のURLは https:// から入力してください`);
    });

    items[id] = item;
  });

  const sliders = {};
  const current = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  Object.keys(current.sliders).forEach((key) => {
    const raw = input.sliders[key];
    if (!raw || !Array.isArray(raw.items)) {
      errors.push(`スライダー「${key}」のデータがありません`);
      return;
    }
    const seen = new Set();
    const list = raw.items.map(({ id, showBadge }) => {
      if (!Object.hasOwn(items, id)) errors.push(`スライダー「${key}」：作品「${id}」がありません`);
      if (seen.has(id)) errors.push(`スライダー「${key}」：作品「${id}」が2回入っています`);
      seen.add(id);
      return showBadge ? { id, showBadge: true } : { id };
    });
    const title = text(raw.title);
    if (!title) errors.push(`スライダー「${key}」：見出しを入力してください`);
    sliders[key] = { ...current.sliders[key], title, items: list };
  });

  fixedIds(current.items).forEach((id) => {
    if (!Object.hasOwn(items, id)) errors.push(`作品「${id}」はヒーローかイチオシ枠で使っているため、削除できません`);
  });

  if (errors.length) throw new HttpError(400, errors.join('\n'));
  return { items, sliders };
}

// 書き込み途中のファイルが読まれないように、別名で書いてから置き換える
function writeFile(file, content) {
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.tmp`);
  fs.writeFileSync(temp, content);
  fs.renameSync(temp, file);
}

// ----- 画像 -----
// 拡張子だけでなく、中身も画像かどうかを確認する
function isImage(buffer, ext) {
  const ascii = (start, end) => buffer.toString('latin1', start, end);
  if (ext === '.jpg' || ext === '.jpeg') return buffer.readUIntBE(0, 3) === 0xffd8ff;
  if (ext === '.png') return ascii(0, 8) === '\x89PNG\r\n\x1a\n';
  if (ext === '.webp') return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
  return ascii(4, 8) === 'ftyp' && ascii(8, 64).includes('avif');
}

// ----- リクエストの処理 -----
async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk); // 超えた分は読み捨てて、最後にエラーを返す
  }
  if (size > limit) throw new HttpError(413, `ファイルが大きすぎます（上限 ${limit / 1024 / 1024}MB）`);
  return Buffer.concat(chunks);
}

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}
const sendJson = (res, status, value) =>
  send(res, status, 'application/json; charset=utf-8', JSON.stringify(value));

async function route(req, res) {
  assertLocal(req);

  // /admin（末尾の / なし）だと画像などの相対パスがずれるので移動させる
  if (req.originalUrl.split('?')[0] === '/admin') {
    res.writeHead(302, { Location: '/admin/' });
    res.end();
    return;
  }

  const url = new URL(req.url, 'http://localhost');
  const action = `${req.method} ${url.pathname}`;

  if (req.method === 'GET' && Object.hasOwn(PAGES, url.pathname)) {
    const [file, type] = PAGES[url.pathname];
    return send(res, 200, type, fs.readFileSync(path.join(__dirname, file)));
  }

  if (req.method === 'GET' && url.pathname.startsWith('/images/')) {
    const name = url.pathname.slice('/images/'.length);
    const file = path.join(IMAGE_DIR, name);
    if (!IMAGE_NAME.test(name) || !fs.existsSync(file)) throw new HttpError(404, '画像がありません');
    return send(res, 200, IMAGE_TYPES[path.extname(name).toLowerCase()], fs.readFileSync(file));
  }

  if (action === 'GET /api/data') {
    const text = fs.readFileSync(DATA_FILE, 'utf8');
    const data = JSON.parse(text);
    return sendJson(res, 200, { ...data, revision: revisionOf(text), images: listImages(), fixed: fixedIds(data.items), spots: spotIds(data.items) });
  }

  if (action === 'PUT /api/data') {
    let input;
    try {
      input = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8'));
    } catch (error) {
      throw error instanceof HttpError ? error : new HttpError(400, 'データを読み取れませんでした');
    }
    if (input?.revision !== revisionOf(fs.readFileSync(DATA_FILE, 'utf8'))) {
      throw new HttpError(409, 'ほかの画面かエディタで items.json が変更されています。再読み込みしてから、もう一度編集してください');
    }
    const text = `${JSON.stringify(normalize(input), null, 2)}\n`;
    writeFile(DATA_FILE, text);
    return sendJson(res, 200, { ...JSON.parse(text), revision: revisionOf(text) });
  }

  if (action === 'PUT /api/image') {
    const name = url.searchParams.get('name') || '';
    const body = await readBody(req, MAX_IMAGE);
    if (!IMAGE_NAME.test(name)) throw new HttpError(400, 'ファイル名は半角英数字と -・_ だけにしてください（jpg・png・webp・avif）');
    if (body.length < 12 || !isImage(body, path.extname(name).toLowerCase())) throw new HttpError(400, '画像ファイルではないか、拡張子と中身が合っていません');
    const existing = listImages().find((file) => file.toLowerCase() === name.toLowerCase());
    if (existing && url.searchParams.get('overwrite') !== '1') throw new HttpError(409, `「${existing}」はすでにあります`);
    writeFile(path.join(IMAGE_DIR, existing || name), body);
    return sendJson(res, 200, { name: existing || name, images: listImages() });
  }

  throw new HttpError(404, 'ページがありません');
}

module.exports = (req, res) => {
  route(req, res).catch((error) => {
    if (!error.status) console.error(error);
    sendJson(res, error.status || 500, { error: error.status ? error.message : `エラーが発生しました：${error.message}` });
  });
};
