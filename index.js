const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const nodemailer = require('nodemailer');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: '60mb' }));
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-store') }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-store') }));


let mailTransport = null;
if (process.env.SMTP_HOST && process.env.SMTP_USER) {
  mailTransport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '465'),
    secure: (process.env.SMTP_PORT || '465') === '465',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}
async function sendEmail(to, subject, text) {
  if (!mailTransport) throw new Error('SMTP не настроен (SMTP_HOST/SMTP_USER/SMTP_PASS)');
  await mailTransport.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to, subject, text
  });
}

const USERS = path.join(__dirname, 'users.json');
const CHATS = path.join(__dirname, 'chats.json');
const THEME = path.join(__dirname, 'theme.json');
const GROUPS = path.join(__dirname, 'groups.json');
const PINS = path.join(__dirname, 'pins.json');
const UPLOADS = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS)) fs.mkdirSync(UPLOADS);

function load(file, def) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return def; }
}
function save(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

let users = load(USERS, {});

function ensureUser(key, def) {
  users[key] = Object.assign(def, users[key] || {});
  if (users[key].stars === undefined) users[key].stars = 100;
  if (!Array.isArray(users[key].gifts)) users[key].gifts = [];
  if (!Array.isArray(users[key].sessions)) users[key].sessions = [];
  if (!users[key].settings) users[key].settings = { private: false, notifications: true };
  if (!users[key].lastRead) users[key].lastRead = {};
  if (users[key].email === undefined) users[key].email = '';
  if (users[key].premium === undefined) users[key].premium = false;
  if (users[key].premiumUntil === undefined) users[key].premiumUntil = 0;
  if (users[key].lastSeen === undefined) users[key].lastSeen = 0;
  if (!Array.isArray(users[key].dmRecipients)) users[key].dmRecipients = [];
  if (users[key].spamFrozen === undefined) users[key].spamFrozen = false;
  if (users[key].appealPending === undefined) users[key].appealPending = false;
  if (!Array.isArray(users[key].dmRecipients)) users[key].dmRecipients = [];
  if (users[key].spamFrozen === undefined) users[key].spamFrozen = false;
  if (users[key].appealPending === undefined) users[key].appealPending = false;
}

ensureUser('support', { password: 'support123', name: 'Support', username: '@support', bio: 'Служба поддержки Ronigram', role: 'admin', verified: true });
ensureUser('ronigram', { password: '123456', name: 'Ronigram', username: '@ronigram', bio: 'Служебные уведомления', role: 'service', verified: true });
ensureUser('spamroni', { password: 'spam123', name: 'Spamroni', username: '@spamroni', bio: 'Анти-фрод бот Ronigram', role: 'bot', verified: true });
ensureUser('spamroni', { password: 'spam123', name: 'Spamroni', username: '@spamroni', bio: 'Анти-фрод бот Ronigram', role: 'bot', verified: true });
ensureUser('volunteer_anna', { password: 'vol123', name: 'Анна (Волонтёр)', username: '@volunteer_anna', bio: 'Помогаю пользователям', role: 'volunteer' });
ensureUser('volunteer_max', { password: 'vol123', name: 'Макс (Волонтёр)', username: '@volunteer_max', bio: 'Поддержка и модерация', role: 'volunteer' });
save(USERS, users);

let chats = load(CHATS, { saved: [], ronigram: [] });

function dmKey(a, b) {
  return [a, b].map(x => String(x).toLowerCase()).sort().join('|');
}

function publicUser(login, u) {
  if (u.deleted || u.frozen || String(login).startsWith('deleted_')) {
    return {
      login: u.originalLogin || String(login).replace(/^deleted_/, ''),
      name: 'Удалённый аккаунт',
      username: '@deleted',
      bio: '',
      avatar: '👻',
      role: 'deleted',
      deleted: true,
      verified: false,
      gifts: []
    };
  }
  return {
    login,
    name: u.name || login,
    username: u.username || ('@' + login),
    bio: u.bio || '',
    avatar: u.avatar || '',
    role: u.role || 'user',
    verified: !!u.verified || login === 'ronigram' || login === 'support',
    lastSeen: u.lastSeen || 0,
    deleted: false,
    gifts: Array.isArray(u.gifts) ? u.gifts : []
  };
}

function isAdmin(login) {
  const u = users[String(login || '').toLowerCase()];
  return !!(u && u.role === 'admin' && !u.deleted);
}

function saveAvatarData(login, dataUrl) {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/i.exec(String(dataUrl));
  if (!m) return null;
  let ext = m[1].toLowerCase();
  if (ext === 'jpeg') ext = 'jpg';
  const buf = Buffer.from(m[2], 'base64');
  const fn = 'avatar-' + String(login).toLowerCase() + '-' + Date.now() + '.' + ext;
  fs.writeFileSync(path.join(UPLOADS, fn), buf);
  return '/uploads/' + fn;
}

function pushServiceMessage(userLogin, text, extra = {}) {
  const key = dmKey(userLogin, 'ronigram');
  if (!chats[key]) chats[key] = [];
  const msg = Object.assign({ from: 'ronigram', service: true, time: Date.now(), text }, extra);
  chats[key].push(msg);
  save(CHATS, chats);
  io.emit('new-message', { id: 'ronigram', key, ...msg });
  return msg;
}

function sendLoginCode(userLogin, context = 'авторизации в Ronigram') {
  const keyUser = String(userLogin || '').toLowerCase();
  const u = users[keyUser];
  if (!u) return null;
  const code = String(Math.floor(100000 + Math.random() * 900000));
  u.loginCode = code;
  u.loginCodeTime = Date.now();
  save(USERS, users);
  const text =
    'Код подтверждения для ' + context + '.\n' +
    (u.name || keyUser) + ', для Вашего аккаунта запросили код, необходимый для авторизации.\n' +
    'Вот он:\n' + code + '\n\n' +
    'Не давайте этот код никому, даже если его требуют от имени команды Ronigram. ' +
    'Этот код можно использовать для входа в Ваш аккаунт.';
  pushServiceMessage(keyUser, text, { code, kind: 'login' });
  return code;
}

function sendResetCode(userLogin) {
  const keyUser = String(userLogin || '').toLowerCase();
  const u = users[keyUser];
  if (!u) return null;
  const code = Math.random().toString(36).slice(2, 8).toUpperCase();
  u.resetCode = code;
  u.resetTime = Date.now();
  save(USERS, users);
  const text =
    'Код для восстановления пароля Ronigram.\n' +
    (u.name || keyUser) + ', вы запросили сброс пароля.\n' +
    'Вот он:\n' + code + '\n\n' +
    'Если вы не запрашивали сброс — просто проигнорируйте это сообщение. Никому не сообщайте код.';
  pushServiceMessage(keyUser, text, { code, kind: 'reset' });
  return code;
}

function createSession(login, req) {
  const u = users[login];
  const sid = 's-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  const ua = String(req.headers['user-agent'] || 'Неизвестное устройство');
  const device = ua.includes('Android') ? 'Android устройство' : (ua.includes('iPhone') ? 'iPhone' : (ua.includes('Windows') ? 'Windows ПК' : (ua.includes('Mac') ? 'macOS' : 'Браузер')));
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim() || 'локально';
  const sess = { id: sid, device, ip, userAgent: ua, time: Date.now(), last: Date.now() };
  u.sessions = u.sessions || [];
  u.sessions.push(sess);
  if (u.sessions.length > 10) u.sessions = u.sessions.slice(-10);
  save(USERS, users);
  return sid;
}

const MARKET_ITEMS = [
  // Обычные
  { id: 'heart_pink', name: 'Розовое сердце', emoji: '💖', price: 15, collection: false },
  { id: 'gift_box', name: 'Подарок', emoji: '🎁', price: 25, collection: false },
  { id: 'rose', name: 'Роза', emoji: '🌹', price: 25, collection: false },
  { id: 'cake', name: 'Торт со свечами', emoji: '🎂', price: 50, collection: false },
  { id: 'bouquet', name: 'Букет тюльпанов', emoji: '💐', price: 50, collection: false },
  { id: 'rocket', name: 'Ракета', emoji: '🚀', price: 50, collection: false },
  { id: 'trophy', name: 'Кубок', emoji: '🏆', price: 100, collection: false },
  { id: 'ring', name: 'Кольцо с бриллиантом', emoji: '💍', price: 100, collection: false },
  { id: 'diamond', name: 'Бриллиант', emoji: '💎', price: 100, collection: false },
  { id: 'champagne', name: 'Шампанское', emoji: '🍾', price: 50, collection: false },

  // Коллекционные (Маркет)
  { id: 'santa_hat', name: 'Шапка Санты', emoji: '🎅', price: 483, collection: true },
  { id: 'hot_choc', name: 'Горячий шоколад', emoji: '☕', price: 339, collection: true },
  { id: 'stocking', name: 'Новогодний носок', emoji: '🧦', price: 339, collection: true },
  { id: 'gingerbread', name: 'Пряничный человечек', emoji: '🍪', price: 339, collection: true },
  { id: 'bells', name: 'Колокольчики', emoji: '🔔', price: 629, collection: true },
  { id: 'ginger_heart', name: 'Пряничное сердце', emoji: '💝', price: 339, collection: true },
  { id: 'wreath', name: 'Рождественский венок', emoji: '🎄', price: 339, collection: true },
  { id: 'snow_globe', name: 'Снежный шар', emoji: '🔮', price: 483, collection: true },
  { id: 'mittens', name: 'Варежки', emoji: '🧤', price: 721, collection: true },
  { id: 'bell_gold', name: 'Золотой колокольчик', emoji: '🔔', price: 725, collection: true },
  { id: 'star', name: 'Звезда', emoji: '⭐', price: 677, collection: true },
  { id: 'torch', name: 'Факел', emoji: '🗽', price: 339, collection: true },
  { id: 'ice_cream', name: 'Мороженое', emoji: '🧋', price: 339, collection: true },

  // Новые
  { id: 'newyear_bear', name: 'Новогодний мишка', emoji: '🧸', price: 777, collection: true },
  { id: 'ny_tree', name: 'Ёлка', emoji: '🎄', price: 550, collection: true },
  { id: 'snowman', name: 'Снеговик', emoji: '⛄', price: 450, collection: true },
  { id: 'sleigh', name: 'Сани', emoji: '🛷', price: 600, collection: true },
  { id: 'gift_red', name: 'Красный подарок', emoji: '🎁', price: 300, collection: true },
  { id: 'fireworks', name: 'Фейерверк', emoji: '🎆', price: 700, collection: true },
  { id: 'snowflake', name: 'Снежинка', emoji: '❄️', price: 200, collection: true },
  { id: 'candy_cane', name: 'Карамельная трость', emoji: '🍬', price: 250, collection: true },
  { id: 'champagne_new', name: 'Новогоднее шампанское', emoji: '🥂', price: 500, collection: true },
  { id: 'clock', name: 'Часы с боем', emoji: '🕰️', price: 800, collection: true },
  { id: 'star_tree', name: 'Звезда на ёлку', emoji: '🌟', price: 900, collection: true },
  { id: 'mittens_red', name: 'Красные варежки', emoji: '🧤', price: 400, collection: true },
  { id: 'scarf', name: 'Шарф', emoji: '🧣', price: 350, collection: true },
  { id: 'sled', name: 'Ледянка', emoji: '🛷', price: 420, collection: true },
  { id: 'bell_ny', name: 'Новогодний колокольчик', emoji: '🔔', price: 480, collection: true },
  { id: 'stars_sky', name: 'Звёздное небо', emoji: '🌌', price: 950, collection: true },
  { id: 'bear_santa', name: 'Мишка в шапке Санты', emoji: '🧸', price: 850, collection: true }
];

app.get('/api/market/items', (req, res) => res.json({ ok: true, items: MARKET_ITEMS }));

app.get('/api/market/me', (req, res) => {
  const key = String(req.query.login || '').toLowerCase();
  const u = users[key];
  if (!u) return res.status(404).json({ ok: false });
  res.json({ ok: true, stars: u.stars || 0, gifts: u.gifts || [] });
});

app.post('/api/market/add-stars', (req, res) => {
  res.status(403).json({ ok: false, error: 'Демо-начисление отключено. Используйте промокод или Premium.' });
});

app.post('/api/market/buy', (req, res) => {
  const { login, itemId, to } = req.body || {};
  const key = String(login || '').toLowerCase();
  const u = users[key];
  if (!u) return res.status(404).json({ ok: false, error: 'Пользователь не найден' });
  const item = MARKET_ITEMS.find(i => i.id === itemId);
  if (!item) return res.status(404).json({ ok: false, error: 'Подарок не найден' });
  if ((u.stars || 0) < item.price) return res.status(400).json({ ok: false, error: 'Недостаточно звёзд' });
  u.stars -= item.price;
  const gift = { id: item.id, name: item.name, emoji: item.emoji, price: item.price, collection: item.collection, from: key, time: Date.now() };
  if (to) {
    const targetKey = String(to).toLowerCase();
    const t = users[targetKey];
    if (!t || t.deleted) return res.status(404).json({ ok: false, error: 'Получатель не найден' });
    if (!Array.isArray(t.gifts)) t.gifts = [];
    t.gifts.push({ ...gift, from: key, gifted: true });
    save(USERS, users);

    const dmK = dmKey(key, targetKey);
    if (!chats[dmK]) chats[dmK] = [];
    const giftMsg = { from: key, type: 'gift', giftEmoji: item.emoji, giftName: item.name, text: '🎁 Подарок: ' + item.emoji + ' ' + item.name, time: Date.now() + 1, read: false };
    chats[dmK].push(giftMsg);
    save(CHATS, chats);
    io.emit('new-message', { id: 'dm:' + targetKey, key: dmK, ...giftMsg });

    const svcK = dmKey(targetKey, 'ronigram');
    if (!chats[svcK]) chats[svcK] = [];
    const svcMsg = { from: 'ronigram', service: true, text: '🎁 @' + key + ' подарил вам: ' + item.emoji + ' ' + item.name, time: Date.now() + 2 };
    chats[svcK].push(svcMsg);
    save(CHATS, chats);
    io.emit('new-message', { id: 'ronigram', key: svcK, ...svcMsg });

    return res.json({ ok: true, stars: u.stars, giftedTo: targetKey, gift });
  }
  if (!Array.isArray(u.gifts)) u.gifts = [];
  u.gifts.push(gift);
  save(USERS, users);
  res.json({ ok: true, stars: u.stars, gift });
});

app.get('/api/users', (req, res) => {
  const out = [];
  for (const [k, v] of Object.entries(users)) if (!v.deleted) out.push(publicUser(k, v));
  res.json({ ok: true, users: out });
});

app.get('/api/volunteers', (req, res) => {
  const out = [];
  for (const [k, v] of Object.entries(users)) if (!v.deleted && v.role === 'volunteer') out.push(publicUser(k, v));
  res.json({ ok: true, volunteers: out });
});

app.get('/api/search', (req, res) => {
  const q = String(req.query.q || '').toLowerCase().replace(/^@/, '').trim();
  const out = [];
  for (const [k, v] of Object.entries(users)) {
    if (v.deleted) continue;
    const hay = (k + ' ' + (v.name || '') + ' ' + (v.username || '')).toLowerCase();
    if (!q || hay.includes(q)) out.push(publicUser(k, v));
  }
  res.json({ ok: true, results: out });
});

app.get('/api/profile/:login', (req, res) => {
  const key = String(req.params.login || '').toLowerCase();
  const u = users[key];
  if (u && !u.deleted) {
    return res.json({ ok: true, ...publicUser(key, u), email: u.email || '', settings: u.settings || {}, stars: u.stars || 0 });
  }
  const tomb = users['deleted_' + key];
  if (tomb && tomb.deleted) {
    return res.json({ ok: true, login: key, name: 'Удалённый аккаунт', username: '@deleted', bio: '', avatar: '👻', role: 'deleted', deleted: true, verified: false, gifts: [] });
  }
  res.status(404).json({ ok: false, error: 'Не найден' });
});

app.post('/api/profile', (req, res) => {
  const { login, name, username, bio, email } = req.body || {};
  const key = String(login || '').toLowerCase();
  const u = users[key];
  if (!u || u.deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  if (name) u.name = name;
  if (username) {
    const newU = (username.startsWith('@') ? username : '@' + username).toLowerCase();
    let clash = false;
    for (const [k, v] of Object.entries(users)) {
      if (k === key || v.deleted) continue;
      if ((v.username || '').toLowerCase() === newU) { clash = true; break; }
    }
    if (clash) return res.status(409).json({ ok: false, error: 'Юзернейм уже занят' });
    u.username = username.startsWith('@') ? username : '@' + username;
  }
  if (bio !== undefined) u.bio = bio;
  if (email !== undefined) u.email = email;
  save(USERS, users);
  res.json({ ok: true, login: key, name: u.name, username: u.username, bio: u.bio || '', avatar: u.avatar || '' });
});

app.post('/api/profile/avatar', (req, res) => {
  const { login, avatar } = req.body || {};
  const key = String(login || '').toLowerCase();
  const u = users[key];
  if (!u || u.deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  const url = saveAvatarData(key, avatar);
  if (!url) return res.status(400).json({ ok: false, error: 'Неверный формат изображения' });
  u.avatar = url;
  save(USERS, users);
  res.json({ ok: true, avatar: url });
});

app.get('/api/settings/:login', (req, res) => {
  const key = String(req.params.login || '').toLowerCase();
  const u = users[key];
  if (!u || u.deleted) return res.status(403).json({ ok: false });
  u.settings = Object.assign({ private: false, notifications: true }, u.settings || {});
  res.json({ ok: true, settings: u.settings, role: u.role || 'user', verified: !!u.verified });
});

app.post('/api/settings', (req, res) => {
  const { login, settings } = req.body || {};
  const key = String(login || '').toLowerCase();
  const u = users[key];
  if (!u || u.deleted) return res.status(403).json({ ok: false });
  u.settings = Object.assign({ private: false, notifications: true }, u.settings || {}, settings || {});
  save(USERS, users);
  res.json({ ok: true, settings: u.settings });
});

app.get('/api/chats', (req, res) => {
  const me = String(req.query.login || '').toLowerCase();
  const u = users[me] || {};
  const lastRead = u.lastRead || {};
  const countUnread = (chatKey) => {
    const arr = chats[chatKey] || [];
    const lr = lastRead[chatKey] || 0;
    let n = 0;
    for (const m of arr) {
      if (m.from !== me && (m.time || 0) > lr) n++;
    }
    return n;
  };
  const svcKey = dmKey(me, 'ronigram');
  const svcMsgs = chats[svcKey] || [];
  const lastSvc = svcMsgs[svcMsgs.length - 1];
  const out = [
    { id: 'saved', name: 'Избранное', sub: 'Сохранённые сообщения', avatar: '💌', bg: '#2b5278', time: '', unread: 0 },
    {
      id: 'ronigram', name: 'Ronigram',
      sub: lastSvc ? lastSvc.text.split('\n')[0] : 'Служебные уведомления',
      avatar: 'R', bg: '#4ea4f6', verified: true,
      time: lastSvc ? new Date(lastSvc.time).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '',
      unread: countUnread(svcKey)
    }
  ];
  for (const [k, v] of Object.entries(users)) {
    if (k === me || v.deleted || k === 'ronigram') continue;
    const key = dmKey(me, k);
    if (chats[key] && chats[key].length) {
      const last = chats[key][chats[key].length - 1];
      out.push({
        id: 'dm:' + k,
        name: v.name || k,
        sub: last.type === 'voice' ? '🎤 Голосовое' : last.text,
        avatar: (v.name || k)[0].toUpperCase(),
        avatarImg: v.avatar || '',
        bg: v.role === 'volunteer' ? '#2ecc71' : '#4ea4f6',
        verified: !!v.verified,
        time: new Date(last.time).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
        unread: countUnread(key)
      });
    }
  }
  const pinnedList = u.pinnedChats || [];
  out.forEach(c => { c.pinned = pinnedList.includes(c.id); });
  for (const [gid, g] of Object.entries(groups.list)) {
    if ((g.members || []).includes(me)) {
      const gkey = 'group:' + gid;
      out.push({
        id: gkey,
        name: g.name,
        sub: g.type === 'channel' ? '📢 Канал' : '👥 Группа',
        avatar: g.type === 'channel' ? '📢' : '👥',
        bg: g.type === 'channel' ? '#b25cff' : '#4ea4f6',
        verified: false,
        pinned: pinnedList.includes(gkey),
        time: '',
        unread: countUnread(gkey)
      });
    }
  }
  out.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  res.json({ ok: true, chats: out });
});

app.get('/api/messages', (req, res) => {
  const id = req.query.id || 'saved';
  const me = String(req.query.login || '').toLowerCase();
  if (id === 'ronigram' || id === 'dm:ronigram') {
    return res.json({ ok: true, messages: chats[dmKey(me, 'ronigram')] || [] });
  }
  if (id.startsWith('dm:')) {
    const other = id.slice(3).toLowerCase();
    return res.json({ ok: true, messages: chats[dmKey(me, other)] || [] });
  }
  res.json({ ok: true, messages: chats[id] || [] });
});

app.post('/api/messages', (req, res) => {
  const { id, from, text, type } = req.body || {};
  if (!id || !text) return res.status(400).json({ ok: false });
  const f = String(from || '').toLowerCase();
  const fu = users[f];
  if (!fu || fu.deleted) return res.status(403).json({ ok: false, error: 'Аккаунт удалён или недоступен' });

  const isSpamroni = (id === 'dm:spamroni' || id === 'spamroni');

  if (isSpamroni) {
    const userKey = dmKey(f, 'spamroni');
    if (!chats[userKey]) chats[userKey] = [];
    chats[userKey].push({ from: f, text, time: Date.now(), type: type || 'text', read: true });
    save(CHATS, chats);
    io.emit('new-message', { id: 'dm:spamroni', key: userKey, from: f, text, time: Date.now(), type: type || 'text' });

    const supportKey = dmKey('support', 'spamroni');
    if (!chats[supportKey]) chats[supportKey] = [];
    const appeal = { from: 'spamroni', service: true, appealFrom: f, appealText: text, appealPending: true, text: '📩 Заявка на снятие ограничений от @' + f + ':\n' + text, time: Date.now() };
    chats[supportKey].push(appeal);
    save(CHATS, chats);
    io.emit('new-message', { id: 'dm:spamroni', key: supportKey, ...appeal });

    fu.appealPending = true;
    save(USERS, users);

    const reply = { from: 'spamroni', service: true, text: '✅ Заявка передана в поддержку. Ожидайте ответа.', time: Date.now() + 1 };
    chats[userKey].push(reply);
    save(CHATS, chats);
    io.emit('new-message', { id: 'dm:spamroni', key: userKey, ...reply });

    return res.json({ ok: true, message: { from: f, text, time: Date.now() } });
  }

  if (fu.frozen || fu.spamFrozen) {
    return res.status(403).json({ ok: false, frozen: true, error: 'Аккаунт заморожен. Только чтение. Напишите в Spamroni для разблокировки.' });
  }

  if (id.startsWith('dm:')) {
    const other = id.slice(3).toLowerCase();
    if (other !== f && other !== 'ronigram' && other !== 'spamroni') {
      if (!Array.isArray(fu.dmRecipients)) fu.dmRecipients = [];
      if (!fu.dmRecipients.includes(other)) {
        if (fu.dmRecipients.length >= 10) {
          fu.spamFrozen = true;
          fu.spamFrozenAt = Date.now();
          save(USERS, users);

          const userKey = dmKey(f, 'spamroni');
          if (!chats[userKey]) chats[userKey] = [];
          const notif = { from: 'spamroni', service: true, text: '🚫 Аккаунт заморожен за спам (более 10 адресатов). Только чтение. Для снятия ограничений напишите сюда.', time: Date.now() };
          chats[userKey].push(notif);
          save(CHATS, chats);
          io.emit('new-message', { id: 'dm:spamroni', key: userKey, ...notif });

          const supportKey = dmKey('support', 'spamroni');
          if (!chats[supportKey]) chats[supportKey] = [];
          const alertMsg = { from: 'spamroni', service: true, text: '⚠️ Анти-фрод: @' + f + ' заморожен за спам.', time: Date.now() };
          chats[supportKey].push(alertMsg);
          save(CHATS, chats);
          io.emit('new-message', { id: 'dm:spamroni', key: supportKey, ...alertMsg });

          return res.status(403).json({ ok: false, spamFrozen: true, error: 'Аккаунт заморожен за спам' });
        }
        fu.dmRecipients.push(other);
        save(USERS, users);
      }
    }
  }

  let key = id;
  if (id === 'ronigram' || id === 'dm:ronigram') key = dmKey(from, 'ronigram');
  else if (id.startsWith('dm:')) key = dmKey(from, id.slice(3));
  if (!chats[key]) chats[key] = [];
  const msg = { from: f, text, time: Date.now(), type: type || 'text', read: false };
  chats[key].push(msg);
  save(CHATS, chats);
  io.emit('new-message', { id, key, ...msg });
  res.json({ ok: true, message: msg });
});

app.post('/api/voice', (req, res) => {
  const { id, from, audio } = req.body || {};
  if (!id || !audio) return res.status(400).json({ ok: false });
  const f = String(from || '').toLowerCase();
  if (!users[f] || users[f].deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  if (users[f].frozen || users[f].spamFrozen) return res.status(403).json({ ok: false, frozen: true, error: 'Аккаунт заморожен' });
  if (users[f].frozen || users[f].spamFrozen) return res.status(403).json({ ok: false, frozen: true, error: 'Аккаунт заморожен' });
  const b64 = String(audio).split(',').pop();
  const fn = 'voice-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.webm';
  fs.writeFileSync(path.join(UPLOADS, fn), Buffer.from(b64, 'base64'));
  let key = id;
  if (id === 'ronigram' || id === 'dm:ronigram') key = dmKey(from, 'ronigram');
  else if (id.startsWith('dm:')) key = dmKey(from, id.slice(3));
  if (!chats[key]) chats[key] = [];
  const msg = { from: f, type: 'voice', url: '/uploads/' + fn, time: Date.now(), read: false };
  chats[key].push(msg);
  save(CHATS, chats);
  io.emit('new-message', { id, key, ...msg });
  res.json({ ok: true, message: msg });
});

app.get('/api/theme', (req, res) => {
  res.json({ ok: true, theme: load(THEME, { primary: '#4ea4f6', bg: '#000000', panel: '#17212b', text: '#ffffff', radius: 24 }) });
});
app.post('/api/theme', (req, res) => {
  save(THEME, req.body || {});
  res.json({ ok: true });
});

app.get('/api/admin/users', (req, res) => {
  if (!isAdmin(req.query.login)) return res.status(403).json({ ok: false, error: 'Нет доступа' });
  res.json({ ok: true, users: Object.entries(users).map(([login, u]) => ({ login, name: u.name, username: u.username, role: u.role || 'user', verified: !!u.verified, deleted: !!u.deleted, frozen: !!u.frozen, stars: u.stars || 0 })) });
});

function kickUser(login) {
  const key = String(login || '').toLowerCase();
  const set = online.get(key);
  if (set) {
    for (const sid of set) {
      const s = io.sockets.sockets.get(sid);
      if (s) {
        s.emit('account:deleted', { login: key });
        s.disconnect(true);
      }
    }
    online.delete(key);
    io.emit('online-list', [...online.keys()]);
  }
}


app.post('/api/admin/verify', (req, res) => {
  const { admin, target, verified } = req.body || {};
  if (!isAdmin(admin)) return res.status(403).json({ ok: false, error: 'Нет доступа' });
  const key = String(target || '').toLowerCase();
  const u = users[key];
  if (!u) return res.status(404).json({ ok: false, error: 'Пользователь не найден' });
  if (key === 'ronigram' || key === 'support') return res.status(400).json({ ok: false, error: 'Служебный аккаунт' });
  u.verified = !!verified;
  save(USERS, users);
  res.json({ ok: true, login: key, verified: u.verified });
});

app.post('/api/admin/action', (req, res) => {
  const { admin, target, action } = req.body || {};
  if (!isAdmin(admin)) return res.status(403).json({ ok: false, error: 'Нет доступа' });
  const key = String(target || '').toLowerCase();
  const u = users[key];
  if (!u) return res.status(404).json({ ok: false });
  if (u.role === 'admin' || key === 'ronigram') return res.status(400).json({ ok: false, error: 'Нельзя применить к служебному/админ аккаунту' });

  if (action === 'freeze') {
    u.frozen = true;
  } else if (action === 'unfreeze') {
    u.frozen = false;
  } else if (action === 'delete') {
    kickUser(key);
    users['deleted_' + key] = {
      login: 'deleted_' + key,
      originalLogin: key,
      name: 'Удалённый аккаунт',
      username: '@deleted',
      bio: '',
      role: 'deleted',
      deleted: true,
      frozen: true,
      deletedAt: Date.now()
    };
    delete users[key];
  }
  save(USERS, users);
  res.json({ ok: true, action, target: key });
});

const online = new Map();
function emitToUser(login, event, data) {
  const k = String(login || '').toLowerCase();
  const set = online.get(k);
  if (!set || !set.size) return false;
  for (const sid of set) {
    const s = io.sockets.sockets.get(sid);
    if (s) s.emit(event, data);
  }
  return true;
}

io.on('connection', (socket) => {
  socket.on('typing', ({ from, to, typing }) => {
    if (!to) return;
    emitToUser(to, 'typing', { from: String(from || '').toLowerCase(), typing: !!typing });
  });
  socket.on('online', (login) => {
    const k = String(login || '').toLowerCase();
    if (!k) return;
    socket.login = k;
    if (!online.has(k)) online.set(k, new Set());
    online.get(k).add(socket.id);
    if (users[k]) { users[k].lastSeen = Date.now(); save(USERS, users); }
    io.emit('online-list', [...online.keys()]);
    io.emit('presence', { login: k, online: true, lastSeen: users[k] ? users[k].lastSeen : Date.now() });
  });
  socket.on('call:start', ({ from, to, offer }) => {
    if (!emitToUser(to, 'call:incoming', { from, offer })) {
      socket.emit('call:error', { message: 'Пользователь не в сети (откройте /calls у обоих)' });
    }
  });
  socket.on('call:accept', ({ from, to, answer }) => emitToUser(to, 'call:accepted', { from, answer }));
  socket.on('call:reject', ({ from, to }) => emitToUser(to, 'call:rejected', { from }));
  socket.on('call:end', ({ from, to }) => emitToUser(to, 'call:ended', { from }));
  socket.on('call:ice', ({ from, to, candidate }) => emitToUser(to, 'call:ice', { from, candidate }));
  socket.on('disconnect', () => {
    if (socket.login && online.has(socket.login)) {
      online.get(socket.login).delete(socket.id);
      if (online.get(socket.login).size === 0) online.delete(socket.login);
      if (users[socket.login]) { users[socket.login].lastSeen = Date.now(); save(USERS, users); }
      io.emit('online-list', [...online.keys()]);
      io.emit('presence', { login: socket.login, online: false, lastSeen: Date.now() });
    }
  });
});


// Удалить чат (переписку)
app.post('/api/chats/delete', (req, res) => {
  const { login, id } = req.body || {};
  const me = String(login || '').toLowerCase();
  if (!me || !id) return res.status(400).json({ ok: false, error: 'Нет данных' });
  if (id === 'ronigram' || id === 'dm:ronigram') return res.status(400).json({ ok: false, error: 'Служебный чат удалить нельзя' });
  let key = id;
  if (id.startsWith('dm:')) key = dmKey(me, id.slice(3));
  if (chats[key]) {
    delete chats[key];
    save(CHATS, chats);
  }
  res.json({ ok: true });
});

// Переслать сообщение
app.post('/api/messages/forward', (req, res) => {
  const { from, to, text, type, url, originalFrom } = req.body || {};
  const f = String(from || '').toLowerCase();
  const u = users[f];
  if (!u || u.deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  if (u.frozen || u.spamFrozen) return res.status(403).json({ ok: false, frozen: true, error: 'Аккаунт заморожен' });
  if (u.frozen || u.spamFrozen) return res.status(403).json({ ok: false, frozen: true, error: 'Аккаунт заморожен' });
  if (!to) return res.status(400).json({ ok: false, error: 'Не выбран получатель' });
  if (!text && type !== 'voice') return res.status(400).json({ ok: false, error: 'Пустое сообщение' });

  let key = to;
  if (to === 'ronigram' || to === 'dm:ronigram') key = dmKey(f, 'ronigram');
  else if (to.startsWith('dm:')) key = dmKey(f, to.slice(3));
  if (!chats[key]) chats[key] = [];

  const msg = {
    from: f,
    text: text || '',
    type: type || 'text',
    url: url || '',
    forwarded: true,
    fwdFrom: originalFrom || '',
    read: false,
    time: Date.now()
  };
  chats[key].push(msg);
  save(CHATS, chats);
  io.emit('new-message', { id: to, key, ...msg });
  res.json({ ok: true, message: msg });
});



// ===== ТЕЛЕФОННАЯ РЕГИСТРАЦИЯ (в стиле Ronigram) =====
const phoneCodes = new Map();

app.get('/start', (req, res) => res.sendFile(path.join(__dirname, 'public', 'start.html')));
app.get('/phone', (req, res) => res.sendFile(path.join(__dirname, 'public', 'phone.html')));
app.get('/verify', (req, res) => res.sendFile(path.join(__dirname, 'public', 'verify.html')));

app.post('/api/phone/send-code', (req, res) => {
  const { phone } = req.body || {};
  const p = String(phone || '').replace(/[^\d+]/g, '');
  if (p.length < 10) return res.status(400).json({ ok: false, error: 'Введите номер телефона' });
  const code = String(Math.floor(100000 + Math.random() * 900000));
  phoneCodes.set(p, { code, time: Date.now() });
  for (const [login, u] of Object.entries(users)) {
    if (u.phone && String(u.phone).replace(/[^\d+]/g, '') === p) {
      try { sendLoginCode(login, 'входа по номеру телефона'); } catch (e) {}
    }
  }
  res.json({ ok: true, code, message: 'Код отправлен' });
});

app.post('/api/phone/verify', (req, res) => {
  const { phone, code } = req.body || {};
  const p = String(phone || '').replace(/[^\d+]/g, '');
  const rec = phoneCodes.get(p);
  if (!rec) return res.status(400).json({ ok: false, error: 'Сначала запросите код' });
  if (Date.now() - rec.time > 15 * 60 * 1000) return res.status(400).json({ ok: false, error: 'Код истёк' });
  if (String(rec.code) !== String(code || '').trim()) return res.status(400).json({ ok: false, error: 'Неверный код' });
  phoneCodes.delete(p);
  let found = null;
  for (const [login, u] of Object.entries(users)) {
    if (u.deleted) continue;
    if (u.phone && String(u.phone).replace(/[^\d+]/g, '') === p) { found = { login, u }; break; }
  }
  if (found) {
    const sid = typeof createSession === 'function' ? createSession(found.login, req) : '';
    return res.json({ ok: true, existing: true, login: found.login, name: found.u.name, username: found.u.username, role: found.u.role || 'user', verified: !!found.u.verified, avatar: found.u.avatar || '', stars: found.u.stars || 0, sid });
  }
  res.json({ ok: true, existing: false, phone: p });
});


app.post('/api/messages/read', (req, res) => {
  const { id, reader } = req.body || {};
  const me = String(reader || '').toLowerCase();
  if (!id || !me) return res.status(400).json({ ok: false });
  const u = users[me];
  if (!u) return res.status(404).json({ ok: false });
  if (!u.lastRead) u.lastRead = {};
  let key = id;
  if (id === 'ronigram' || id === 'dm:ronigram') key = dmKey(me, 'ronigram');
  else if (id.startsWith('dm:')) key = dmKey(me, id.slice(3));
  else if (id.startsWith('group:')) key = id;
  const arr = chats[key] || [];
  let maxTime = Date.now();
  for (const m of arr) if ((m.time || 0) > maxTime) maxTime = m.time;
  u.lastRead[key] = maxTime + 1000;
  save(USERS, users);
  let changed = 0;
  arr.forEach(m => { if (m.from !== me && !m.read) { m.read = true; changed++; } });
  if (changed) {
    save(CHATS, chats);
    io.emit('messages:read', { id, key, by: me });
    if (id.startsWith('dm:')) {
      const other = id.slice(3).toLowerCase();
      emitToUser(other, 'messages:read', { id: 'dm:' + me });
    }
  }
  res.json({ ok: true, changed });
});

app.post('/api/chats/clear', (req, res) => {
  const { login, id } = req.body || {};
  const me = String(login || '').toLowerCase();
  if (!me || !id) return res.status(400).json({ ok: false });
  if (id === 'ronigram' || id === 'dm:ronigram') return res.status(400).json({ ok: false, error: 'Служебный чат очистить нельзя' });
  let key = id;
  if (id.startsWith('dm:')) key = dmKey(me, id.slice(3));
  if (chats[key]) { chats[key] = []; save(CHATS, chats); }
  res.json({ ok: true });
});


// ===== ГРУППЫ, КАНАЛЫ, ЗАКРЕПЫ, ПОИСК =====
let groups = load(GROUPS, { list: {}, nextId: 1 });
if (!groups.list) groups.list = {};
if (!groups.nextId) groups.nextId = 1;
let chatPins = load(PINS, {});

function saveGroups() { save(GROUPS, groups); }
function savePins() { save(PINS, chatPins); }
function chatKeyFor(id, me) {
  if (id.startsWith('group:')) return id;
  if (id.startsWith('dm:')) return dmKey(me, id.slice(3));
  return id;
}
function publicGroup(id, g) {
  return { id, type: g.type, name: g.name, description: g.description || '', avatar: g.avatar || '', owner: g.owner, admins: g.admins || [], members: g.members || [], membersCount: (g.members || []).length, createdAt: g.createdAt };
}

app.get('/groups', (req, res) => res.sendFile(path.join(__dirname, 'public', 'groups.html')));

app.get('/api/groups', (req, res) => {
  const login = String(req.query.login || '').toLowerCase();
  const out = [];
  for (const [id, g] of Object.entries(groups.list)) {
    if (!login || (g.members || []).includes(login)) out.push(publicGroup(id, g));
  }
  res.json({ ok: true, groups: out });
});

app.post('/api/groups/create', (req, res) => {
  const { owner, name, type, description } = req.body || {};
  const o = String(owner || '').toLowerCase();
  if (!users[o] || users[o].deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  if (!name || !String(name).trim()) return res.status(400).json({ ok: false, error: 'Введите название' });
  const premiumLimit = users[o].premium ? 1000 : 20;
  let owned = 0;
  for (const g of Object.values(groups.list)) if (g.owner === o) owned++;
  if (owned >= premiumLimit) return res.status(403).json({ ok: false, error: 'Лимит групп/каналов: ' + premiumLimit + (users[o].premium ? '' : '. Купите Premium для 1000.') });
  const id = 'g' + (groups.nextId++);
  groups.list[id] = { type: type === 'channel' ? 'channel' : 'group', name: String(name).trim(), description: description || '', avatar: '', owner: o, admins: [o], members: [o], createdAt: Date.now() };
  saveGroups();
  res.json({ ok: true, id, group: publicGroup(id, groups.list[id]) });
});

app.get('/api/group/:id', (req, res) => {
  const g = groups.list[req.params.id];
  if (!g) return res.status(404).json({ ok: false, error: 'Не найдено' });
  res.json({ ok: true, group: publicGroup(req.params.id, g) });
});

app.post('/api/group/join', (req, res) => {
  const { login, id } = req.body || {};
  const l = String(login || '').toLowerCase();
  const g = groups.list[id];
  if (!g) return res.status(404).json({ ok: false, error: 'Не найдено' });
  if (!g.members.includes(l)) g.members.push(l);
  saveGroups();
  res.json({ ok: true });
});

app.post('/api/group/leave', (req, res) => {
  const { login, id } = req.body || {};
  const l = String(login || '').toLowerCase();
  const g = groups.list[id];
  if (!g) return res.status(404).json({ ok: false });
  g.members = g.members.filter(x => x !== l);
  saveGroups();
  res.json({ ok: true });
});

app.post('/api/group/add-member', (req, res) => {
  const { by, id, member } = req.body || {};
  const g = groups.list[id];
  if (!g) return res.status(404).json({ ok: false });
  const byL = String(by || '').toLowerCase();
  if (!(g.admins || []).includes(byL)) return res.status(403).json({ ok: false, error: 'Только админ' });
  const m = String(member || '').toLowerCase();
  if (!users[m] || users[m].deleted) return res.status(404).json({ ok: false, error: 'Пользователь не найден' });
  if (!g.members.includes(m)) g.members.push(m);
  saveGroups();
  res.json({ ok: true });
});

app.post('/api/group/promote', (req, res) => {
  const { by, id, member } = req.body || {};
  const g = groups.list[id];
  if (!g) return res.status(404).json({ ok: false });
  const byL = String(by || '').toLowerCase();
  if (g.owner !== byL) return res.status(403).json({ ok: false, error: 'Только владелец' });
  const m = String(member || '').toLowerCase();
  if (!(g.members || []).includes(m)) return res.status(404).json({ ok: false });
  if (!g.admins.includes(m)) g.admins.push(m);
  saveGroups();
  res.json({ ok: true });
});

app.get('/api/group/messages', (req, res) => {
  const id = req.query.id;
  if (!id) return res.status(400).json({ ok: false });
  res.json({ ok: true, messages: chats['group:' + id] || [] });
});

app.post('/api/group/messages', (req, res) => {
  const { id, from, text, type, attachment } = req.body || {};
  const g = groups.list[id];
  if (!g) return res.status(404).json({ ok: false, error: 'Не найдено' });
  const f = String(from || '').toLowerCase();
  if (!(g.members || []).includes(f)) return res.status(403).json({ ok: false, error: 'Вы не участник' });
  if (users[f] && (users[f].frozen || users[f].spamFrozen)) return res.status(403).json({ ok: false, frozen: true, error: 'Аккаунт заморожен' });
  if (users[f] && (users[f].frozen || users[f].spamFrozen)) return res.status(403).json({ ok: false, frozen: true, error: 'Аккаунт заморожен' });
  if (g.type === 'channel' && !(g.admins || []).includes(f)) return res.status(403).json({ ok: false, error: 'Только админ может публиковать' });
  if (!text && !attachment) return res.status(400).json({ ok: false });
  const key = 'group:' + id;
  if (!chats[key]) chats[key] = [];
  const msg = { from: f, text: text || '', time: Date.now(), read: false, type: type || 'text', reactions: {}, edited: false };
  if (attachment) msg.attachment = attachment;
  chats[key].push(msg);
  save(CHATS, chats);
  io.emit('group-message', { id, groupId: id, key, ...msg });
  res.json({ ok: true, message: msg });
});

app.post('/api/group/voice', (req, res) => {
  const { id, from, audio } = req.body || {};
  const g = groups.list[id];
  if (!g) return res.status(404).json({ ok: false });
  const f = String(from || '').toLowerCase();
  if (!(g.members || []).includes(f)) return res.status(403).json({ ok: false });
  if (g.type === 'channel' && !(g.admins || []).includes(f)) return res.status(403).json({ ok: false });
  if (!audio) return res.status(400).json({ ok: false });
  const b64 = String(audio).split(',').pop();
  const fn = 'voice-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.webm';
  fs.writeFileSync(path.join(UPLOADS, fn), Buffer.from(b64, 'base64'));
  const key = 'group:' + id;
  if (!chats[key]) chats[key] = [];
  const msg = { from: f, type: 'voice', url: '/uploads/' + fn, time: Date.now(), read: false };
  chats[key].push(msg);
  save(CHATS, chats);
  io.emit('group-message', { id, groupId: id, key, ...msg });
  res.json({ ok: true, message: msg });
});

app.post('/api/chats/pin', (req, res) => {
  const { login, id, pin } = req.body || {};
  const l = String(login || '').toLowerCase();
  const u = users[l];
  if (!u) return res.status(404).json({ ok: false });
  if (!Array.isArray(u.pinnedChats)) u.pinnedChats = [];
  u.pinnedChats = u.pinnedChats.filter(x => x !== id);
  if (pin) u.pinnedChats.push(id);
  save(USERS, users);
  res.json({ ok: true, pinnedChats: u.pinnedChats });
});

app.post('/api/messages/pin', (req, res) => {
  const { id, login, time } = req.body || {};
  const l = String(login || '').toLowerCase();
  const key = chatKeyFor(id, l);
  const arr = chats[key] || [];
  const msg = arr.find(m => m.time === time);
  if (!msg) return res.status(404).json({ ok: false, error: 'Сообщение не найдено' });
  chatPins[key] = { text: msg.text || '', from: msg.from, time: msg.time, pinnedBy: l, pinnedAt: Date.now() };
  savePins();
  io.emit('message:pinned', { id, key, pinned: chatPins[key] });
  res.json({ ok: true, pinned: chatPins[key] });
});

app.post('/api/messages/unpin', (req, res) => {
  const { id, login } = req.body || {};
  const l = String(login || '').toLowerCase();
  const key = chatKeyFor(id, l);
  delete chatPins[key];
  savePins();
  io.emit('message:pinned', { id, key, pinned: null });
  res.json({ ok: true });
});

app.get('/api/messages/pin', (req, res) => {
  const id = req.query.id;
  const l = String(req.query.login || '').toLowerCase();
  const key = chatKeyFor(id, l);
  res.json({ ok: true, pinned: chatPins[key] || null });
});

app.get('/api/messages/search', (req, res) => {
  const login = String(req.query.login || '').toLowerCase();
  const q = String(req.query.q || '').toLowerCase().trim();
  const chatFilter = req.query.chat || '';
  if (!login) return res.status(400).json({ ok: false });
  if (!q) return res.json({ ok: true, results: [] });
  const results = [];
  for (const [k, arr] of Object.entries(chats)) {
    if (k === 'saved' || k === 'ronigram') continue;
    let chatId = null;
    if (k.includes('|')) {
      const parts = k.split('|');
      if (!parts.includes(login)) continue;
      const other = parts.find(x => x !== login);
      chatId = 'dm:' + other;
    } else if (k.startsWith('group:')) {
      const gid = k.slice(6);
      const g = groups.list[gid];
      if (!g || !(g.members || []).includes(login)) continue;
      chatId = k;
    }
    if (!chatId) continue;
    if (chatFilter && chatFilter !== chatId) continue;
    (arr || []).forEach(m => {
      if (m.text && m.text.toLowerCase().includes(q)) results.push({ chatId, from: m.from, text: m.text, time: m.time });
    });
  }
  results.sort((a, b) => b.time - a.time);
  res.json({ ok: true, results: results.slice(0, 200) });
});


app.get('/api/apk-status', (req, res) => {
  const apk = path.join(__dirname, 'public', 'Ronigram.apk');
  if (fs.existsSync(apk)) {
    const st = fs.statSync(apk);
    return res.json({ ok: true, exists: true, size: st.size, url: '/Ronigram.apk' });
  }
  res.json({ ok: true, exists: false });
});


app.post('/api/admin/appeal-action', (req, res) => {
  const { admin, appealFrom, action } = req.body || {};
  if (!isAdmin(admin)) return res.status(403).json({ ok: false, error: 'Нет доступа' });
  const key = String(appealFrom || '').toLowerCase();
  const u = users[key];
  if (!u) return res.status(404).json({ ok: false, error: 'Пользователь не найден' });
  const userKey = dmKey(key, 'spamroni');
  if (!chats[userKey]) chats[userKey] = [];
  if (action === 'unblock') {
    u.spamFrozen = false;
    u.frozen = false;
    u.appealPending = false;
    u.dmRecipients = [];
    save(USERS, users);
    const notif = { from: 'spamroni', service: true, text: '✅ Ограничения сняты. Вы снова можете писать сообщения.', time: Date.now() };
    chats[userKey].push(notif);
    save(CHATS, chats);
    io.emit('new-message', { id: 'dm:spamroni', key: userKey, ...notif });
  } else if (action === 'keep') {
    u.appealPending = false;
    save(USERS, users);
    const notif = { from: 'spamroni', service: true, text: '❌ Заявка отклонена. Ограничения остаются.', time: Date.now() };
    chats[userKey].push(notif);
    save(CHATS, chats);
    io.emit('new-message', { id: 'dm:spamroni', key: userKey, ...notif });
  }
  const supportKey = dmKey('support', 'spamroni');
  const arr = chats[supportKey] || [];
  arr.forEach(m => { if (m.appealFrom === key && m.appealPending) m.appealPending = false; });
  save(CHATS, chats);
  res.json({ ok: true, action });
});


app.post('/api/messages/delete', (req, res) => {
  const { id, login, time } = req.body || {};
  const l = String(login || '').toLowerCase();
  if (!id || !l || time === undefined) return res.status(400).json({ ok: false, error: 'Нет данных' });
  let key = id;
  if (id === 'ronigram' || id === 'dm:ronigram') key = dmKey(l, 'ronigram');
  else if (id.startsWith('dm:')) key = dmKey(l, id.slice(3));
  else if (id.startsWith('group:')) key = id;
  const arr = chats[key] || [];
  const idx = arr.findIndex(m => m.time === time);
  if (idx === -1) return res.status(404).json({ ok: false, error: 'Сообщение не найдено' });
  const msg = arr[idx];
  const isAdminUser = isAdmin(l);
  if (msg.from !== l && !isAdminUser) return res.status(403).json({ ok: false, error: 'Можно удалять только свои сообщения' });
  arr.splice(idx, 1);
  chats[key] = arr;
  save(CHATS, chats);
  io.emit('message:deleted', { id, key, time });
  res.json({ ok: true });
});


app.post('/api/upload', (req, res) => {
  const { login, data, name, mime, kind } = req.body || {};
  const key = String(login || '').toLowerCase();
  const u = users[key];
  if (!u || u.deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  if (u.frozen || u.spamFrozen) return res.status(403).json({ ok: false, frozen: true, error: 'Аккаунт заморожен' });
  if (!data) return res.status(400).json({ ok: false, error: 'Нет файла' });
  const b64 = String(data).split(',').pop();
  let buf;
  try { buf = Buffer.from(b64, 'base64'); } catch(e) { return res.status(400).json({ ok: false, error: 'Неверный файл' }); }
  if (buf.length > 25 * 1024 * 1024) return res.status(413).json({ ok: false, error: 'Файл больше 25 МБ' });
  console.log('Upload:', key, name, buf.length);
  const extRaw = (name || '').split('.').pop();
  const ext = (extRaw && extRaw.length <= 8 ? extRaw : 'bin').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin';
  const fn = 'file-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
  fs.writeFileSync(path.join(UPLOADS, fn), buf);
  res.json({ ok: true, url: '/uploads/' + fn, name: name || fn, size: buf.length, mime: mime || 'application/octet-stream', kind: kind || 'file' });
});


app.post('/api/messages/react', (req, res) => {
  const { id, login, time, emoji } = req.body || {};
  const l = String(login || '').toLowerCase();
  const u = users[l];
  if (!u || u.deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  if (u.frozen || u.spamFrozen) return res.status(403).json({ ok: false, frozen: true });
  if (!emoji || time === undefined) return res.status(400).json({ ok: false });
  let key = id;
  if (id === 'ronigram' || id === 'dm:ronigram') key = dmKey(l, 'ronigram');
  else if (id.startsWith('dm:')) key = dmKey(l, id.slice(3));
  else if (id.startsWith('group:')) key = id;
  const arr = chats[key] || [];
  const msg = arr.find(m => m.time === time);
  if (!msg) return res.status(404).json({ ok: false, error: 'Сообщение не найдено' });
  if (!msg.reactions) msg.reactions = {};
  if (!msg.reactions[emoji]) msg.reactions[emoji] = [];
  const idx = msg.reactions[emoji].indexOf(l);
  if (idx >= 0) msg.reactions[emoji].splice(idx, 1);
  else msg.reactions[emoji].push(l);
  if (!msg.reactions[emoji].length) delete msg.reactions[emoji];
  save(CHATS, chats);
  io.emit('message:reaction', { id, key, time, reactions: msg.reactions });
  res.json({ ok: true, reactions: msg.reactions });
});


app.post('/api/messages/edit', (req, res) => {
  const { id, login, time, text } = req.body || {};
  const l = String(login || '').toLowerCase();
  if (!id || !l || time === undefined || !text) return res.status(400).json({ ok: false });
  const u = users[l];
  if (!u || u.deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  if (u.frozen || u.spamFrozen) return res.status(403).json({ ok: false, frozen: true });
  let key = id;
  if (id === 'ronigram' || id === 'dm:ronigram') key = dmKey(l, 'ronigram');
  else if (id.startsWith('dm:')) key = dmKey(l, id.slice(3));
  else if (id.startsWith('group:')) key = id;
  const arr = chats[key] || [];
  const msg = arr.find(m => m.time === time);
  if (!msg) return res.status(404).json({ ok: false, error: 'Сообщение не найдено' });
  if (msg.from !== l) return res.status(403).json({ ok: false, error: 'Можно редактировать только свои сообщения' });
  if (msg.type === 'voice' || msg.type === 'sticker' || msg.type === 'gift') return res.status(400).json({ ok: false, error: 'Это нельзя редактировать' });
  msg.text = text;
  msg.edited = true;
  msg.editedAt = Date.now();
  save(CHATS, chats);
  io.emit('message:edited', { id, key, time, text, edited: true, editedAt: msg.editedAt });
  res.json({ ok: true });
});


app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ ok: false, error: 'Файл слишком большой (макс 8 МБ)' });
  }
  console.error('Server error:', err);
  res.status(500).json({ ok: false, error: 'Ошибка сервера' });
});


app.post('/api/login/verify', (req, res) => {
  const { login, code } = req.body || {};
  const key = String(login || '').toLowerCase().trim();
  const u = users[key];
  if (!u || u.deleted) return res.status(404).json({ ok: false, error: 'Аккаунт не найден' });
  if (!u.loginCode || String(u.loginCode) !== String(code || '').trim()) return res.status(400).json({ ok: false, error: 'Неверный код' });
  if (Date.now() - (u.loginCodeTime || 0) > 10 * 60 * 1000) return res.status(400).json({ ok: false, error: 'Код истёк, запросите новый' });
  u.loginCode = null;
  u.loginCodeTime = 0;
  save(USERS, users);
  const sid = createSession(key, req);
  res.json({ ok: true, login: key, name: u.name, username: u.username, role: u.role || 'user', verified: !!u.verified, avatar: u.avatar || '', stars: u.stars || 0, sid });
});

app.post('/api/change-password', (req, res) => {
  const { login, oldPassword, newPassword } = req.body || {};
  const key = String(login || '').toLowerCase().trim();
  const u = users[key];
  if (!u || u.deleted) return res.status(404).json({ ok: false, error: 'Аккаунт не найден' });
  if (u.password !== oldPassword) return res.status(400).json({ ok: false, error: 'Неверный текущий пароль' });
  if (!newPassword || newPassword.length < 4) return res.status(400).json({ ok: false, error: 'Пароль слишком короткий (мин. 4)' });
  u.password = newPassword;
  u.sessions = [];
  save(USERS, users);
  res.json({ ok: true });
});


app.post('/api/send-code-email', async (req, res) => {
  const { login } = req.body || {};
  const key = String(login || '').toLowerCase().trim();
  const u = users[key];
  if (!u || u.deleted) return res.status(404).json({ ok: false, error: 'Аккаунт не найден' });
  if (!u.email) return res.status(400).json({ ok: false, error: 'Укажите email в профиле' });
  const code = String(Math.floor(100000 + Math.random() * 900000));
  u.loginCode = code;
  u.loginCodeTime = Date.now();
  save(USERS, users);
  try {
    await sendEmail(u.email, 'Ronigram — код входа', 'Ваш код входа: ' + code + '\n\nНикому не сообщайте этот код.');
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Не удалось отправить письмо: ' + e.message });
  }
  res.json({ ok: true, sent: true, to: u.email });
});


const PROMO_CODES = { 'ronigram': { stars: 100000, note: 'Промокод Ronigram — 100 000 звёзд' } };
const PREMIUM_COST = 100000;
const PAID_MAX = 10000;

app.post('/api/promo/redeem', (req, res) => {
  const { login, code } = req.body || {};
  const key = String(login || '').toLowerCase();
  const u = users[key];
  if (!u || u.deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  const c = String(code || '').trim().toLowerCase();
  const promo = PROMO_CODES[c];
  if (!promo) return res.status(404).json({ ok: false, error: 'Промокод не найден' });
  if (!u.usedPromos) u.usedPromos = [];
  if (u.usedPromos.includes(c)) return res.status(409).json({ ok: false, error: 'Промокод уже использован' });
  u.stars = (u.stars || 0) + promo.stars;
  u.usedPromos.push(c);
  save(USERS, users);
  res.json({ ok: true, stars: u.stars, added: promo.stars, note: promo.note });
});

app.post('/api/premium/buy', (req, res) => {
  const { login } = req.body || {};
  const key = String(login || '').toLowerCase();
  const u = users[key];
  if (!u || u.deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  if (u.premium) return res.status(409).json({ ok: false, error: 'Premium уже активен' });
  if ((u.stars || 0) < PREMIUM_COST) return res.status(400).json({ ok: false, error: 'Недостаточно звёзд (' + PREMIUM_COST + ' нужно)' });
  u.stars -= PREMIUM_COST;
  u.premium = true;
  u.premiumUntil = Date.now() + 365 * 24 * 60 * 60 * 1000;
  save(USERS, users);
  res.json({ ok: true, stars: u.stars, premium: true, premiumUntil: u.premiumUntil });
});

app.post('/api/premium/gift', (req, res) => {
  const { login, to } = req.body || {};
  const key = String(login || '').toLowerCase();
  const u = users[key];
  if (!u || u.deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  if (!u.premium) return res.status(403).json({ ok: false, error: 'Нужен Premium' });
  const targetKey = String(to || '').toLowerCase();
  const t = users[targetKey];
  if (!t || t.deleted) return res.status(404).json({ ok: false, error: 'Получатель не найден' });
  t.premium = true;
  t.premiumUntil = Date.now() + 365 * 24 * 60 * 60 * 1000;
  save(USERS, users);
  res.json({ ok: true, giftedTo: targetKey });
});


// ===== ЖАЛОБЫ (только support) =====
const REPORTS_FILE = path.join(__dirname, 'reports.json');

function loadReports() {
  try { return JSON.parse(fs.readFileSync(REPORTS_FILE, 'utf8')); }
  catch { return []; }
}
function saveReports(arr) {
  fs.writeFileSync(REPORTS_FILE, JSON.stringify(arr, null, 2), 'utf8');
}

app.post('/api/report', (req, res) => {
  const { from, target, reason, comment } = req.body || {};
  const f = String(from || '').toLowerCase().trim();
  const t = String(target || '').toLowerCase().trim();
  if (!f || !t) return res.status(400).json({ ok: false, error: 'Нет данных' });
  if (!users[f] || users[f].deleted) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });
  if (!users[t] || users[t].deleted) return res.status(404).json({ ok: false, error: 'Пользователь не найден' });
  if (f === t) return res.status(400).json({ ok: false, error: 'Нельзя пожаловаться на себя' });

  const list = loadReports();
  const r = {
    id: 'r' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    from: f,
    target: t,
    reason: String(reason || 'Спам'),
    comment: String(comment || ''),
    time: Date.now()
  };
  list.push(r);
  saveReports(list);

  // Сообщение в чат Ronigram только для support (админа)
  const supportChatKey = dmKey('support', 'ronigram');
  if (!chats[supportChatKey]) chats[supportChatKey] = [];
  const msg = {
    from: 'ronigram',
    service: true,
    report: true,
    reportId: r.id,
    reportFrom: f,
    reportTarget: t,
    reportReason: r.reason,
    reportComment: r.comment,
    time: Date.now(),
    text: '🚨 Жалоба от @' + f + ' на @' + t + '\nПричина: ' + r.reason + (r.comment ? '\nКомментарий: ' + r.comment : '')
  };
  chats[supportChatKey].push(msg);
  save(CHATS, chats);
  io.emit('new-message', { id: 'ronigram', key: supportChatKey, ...msg });
  emitToUser('support', 'report:new', msg);

  res.json({ ok: true, id: r.id });
});

app.get('/api/reports', (req, res) => {
  const admin = String(req.query.login || '').toLowerCase();
  if (!isAdmin(admin)) return res.status(403).json({ ok: false, error: 'Нет доступа' });
  res.json({ ok: true, reports: loadReports().slice().reverse() });
});

app.post('/api/reports/delete', (req, res) => {
  const { admin, id } = req.body || {};
  if (!isAdmin(admin)) return res.status(403).json({ ok: false, error: 'Нет доступа' });
  let list = loadReports();
  list = list.filter(r => r.id !== id);
  saveReports(list);
  res.json({ ok: true });
});


// ===== ИМПЕРСОНАЦИЯ (админ заходит в любой аккаунт) =====
app.post('/api/admin/impersonate', (req, res) => {
  const { admin, target } = req.body || {};
  if (!isAdmin(admin)) return res.status(403).json({ ok: false, error: 'Нет доступа' });
  const key = String(target || '').toLowerCase().trim();
  const u = users[key];
  if (!u || u.deleted) return res.status(404).json({ ok: false, error: 'Аккаунт не найден' });
  const sid = createSession(key, req);
  res.json({
    ok: true,
    login: key,
    name: u.name || key,
    username: u.username || ('@' + key),
    role: u.role || 'user',
    verified: !!u.verified,
    avatar: u.avatar || '',
    stars: u.stars || 0,
    sid,
    impersonatedBy: String(admin || '').toLowerCase()
  });
});


app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.get('/register', (req, res) => res.sendFile(path.join(__dirname, 'public', 'register.html')));
app.get('/forgot', (req, res) => res.sendFile(path.join(__dirname, 'public', 'forgot.html')));
app.get('/verify-login', (req, res) => res.sendFile(path.join(__dirname, 'public', 'verify-login.html')));
app.get('/change-password', (req, res) => res.sendFile(path.join(__dirname, 'public', 'change-password.html')));
app.get('/chats', (req, res) => res.sendFile(path.join(__dirname, 'public', 'chats.html')));
app.get('/chat', (req, res) => res.sendFile(path.join(__dirname, 'public', 'chat.html')));
app.get('/search', (req, res) => res.sendFile(path.join(__dirname, 'public', 'search.html')));
app.get('/volunteers', (req, res) => res.sendFile(path.join(__dirname, 'public', 'volunteers.html')));
app.get('/calls', (req, res) => res.sendFile(path.join(__dirname, 'public', 'calls.html')));
app.get('/contacts', (req, res) => res.sendFile(path.join(__dirname, 'public', 'contacts.html')));
app.get('/profile', (req, res) => res.sendFile(path.join(__dirname, 'public', 'profile.html')));
app.get('/settings', (req, res) => res.sendFile(path.join(__dirname, 'public', 'settings.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/constructor', (req, res) => res.sendFile(path.join(__dirname, 'public', 'constructor.html')));
app.get('/download', (req, res) => res.sendFile(path.join(__dirname, 'public', 'download.html')));
app.get('/market', (req, res) => res.sendFile(path.join(__dirname, 'public', 'market.html')));
app.get('/groups', (req, res) => res.sendFile(path.join(__dirname, 'public', 'groups.html')));

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log('RONIGRAM READY: http://0.0.0.0:' + PORT));
