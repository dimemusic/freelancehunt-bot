'use strict';

const fs = require('fs');
const path = require('path');
const config = require('./config');

const SEEN_FILE = path.join(__dirname, 'seen.json');
const API_URL = 'https://api.freelancehunt.com/v2/projects';

const { FH_TOKEN, TG_BOT_TOKEN, TG_CHAT_ID } = process.env;
const DRY_RUN = process.argv.includes('--dry-run');

function requireEnv() {
  const missing = [];
  if (!FH_TOKEN) missing.push('FH_TOKEN');
  if (!DRY_RUN && !TG_BOT_TOKEN) missing.push('TG_BOT_TOKEN');
  if (!DRY_RUN && !TG_CHAT_ID) missing.push('TG_CHAT_ID');
  if (missing.length) {
    console.error(`Не задані змінні середовища: ${missing.join(', ')}`);
    process.exit(1);
  }
}

function loadSeen() {
  try {
    const data = JSON.parse(fs.readFileSync(SEEN_FILE, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function saveSeen(ids) {
  const trimmed = ids.slice(-config.SEEN_LIMIT);
  fs.writeFileSync(SEEN_FILE, JSON.stringify(trimmed, null, 2) + '\n');
}

async function fetchProjects() {
  const projects = [];
  let url = API_URL;
  for (let page = 0; page < config.MAX_PAGES && url; page++) {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${FH_TOKEN}`,
        Accept: 'application/json',
        'Accept-Language': 'uk',
      },
    });
    if (!res.ok) {
      throw new Error(`Freelancehunt API ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = await res.json();
    projects.push(...(json.data || []));
    url = json.links && json.links.next;
  }
  return projects;
}

const skillSet = new Set(config.SKILL_IDS);
const keywords = config.KEYWORDS.map((k) => k.toLowerCase());

function isOpen(p) {
  const status = p.attributes.status;
  return !status || config.OPEN_STATUS_IDS.includes(status.id);
}

function matches(p) {
  const a = p.attributes;
  if ((a.skills || []).some((s) => skillSet.has(s.id))) return true;
  const text = `${a.name || ''}\n${a.description || ''}`.toLowerCase();
  return keywords.some((k) => text.includes(k));
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function truncate(s, limit) {
  const clean = String(s || '').replace(/\s+/g, ' ').trim();
  return clean.length > limit ? clean.slice(0, limit - 1).trimEnd() + '…' : clean;
}

function formatMessage(p) {
  const a = p.attributes;
  const budget = a.budget && a.budget.amount
    ? `${a.budget.amount} ${a.budget.currency}`
    : 'договірний';
  const link = (p.links && p.links.self && p.links.self.web) || `https://freelancehunt.com/project/${p.id}.html`;
  const desc = truncate(a.description, config.DESCRIPTION_LIMIT);

  return [
    `<b>${escapeHtml(a.name)}</b>`,
    `💰 Бюджет: ${escapeHtml(budget)}`,
    `📝 Ставок: ${a.bid_count ?? 0}`,
    desc ? `\n${escapeHtml(desc)}` : '',
    `\n<a href="${escapeHtml(link)}">Відкрити проєкт</a>`,
  ].filter(Boolean).join('\n');
}

async function sendTelegram(text) {
  const res = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: TG_CHAT_ID,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  });
  if (res.status === 429) {
    const body = await res.json().catch(() => ({}));
    const wait = ((body.parameters && body.parameters.retry_after) || 5) * 1000;
    await new Promise((r) => setTimeout(r, wait));
    return sendTelegram(text);
  }
  if (!res.ok) {
    throw new Error(`Telegram ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

async function main() {
  requireEnv();
  const seen = loadSeen();
  const seenSet = new Set(seen);
  const firstRun = seen.length === 0;

  const projects = await fetchProjects();
  // Від старіших до новіших, щоб повідомлення йшли в хронологічному порядку.
  const fresh = projects.filter((p) => !seenSet.has(p.id)).reverse();
  const relevant = fresh.filter((p) => isOpen(p) && matches(p));

  console.log(`Отримано: ${projects.length}, нових: ${fresh.length}, підходять: ${relevant.length}`);

  if (firstRun && config.SILENT_FIRST_RUN && !DRY_RUN) {
    console.log('Перший запуск: запам\'ятовую поточні проєкти без розсилки.');
  } else {
    for (const p of relevant) {
      const text = formatMessage(p);
      if (DRY_RUN) {
        console.log('---\n' + text);
      } else {
        await sendTelegram(text);
        await new Promise((r) => setTimeout(r, 1100)); // ліміт Telegram ~1 повідомлення/с у чат
      }
    }
  }

  // Запам'ятовуємо всі нові ID (і нерелевантні теж — щоб не перевіряти їх повторно).
  for (const p of fresh) seen.push(p.id);
  if (!DRY_RUN) saveSeen(seen);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
