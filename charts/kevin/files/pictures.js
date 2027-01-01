// pictures: a small helper next to LibreChat, in the same pod.
//
// 1. It gives the picture tool (image-mcp) the picture a person sent in a
//    chat, so Kevin can change it. The tool cannot read LibreChat's disk or
//    database, and it should not: this helper gives out ONE picture, only to
//    a caller with the shared secret, and only from the caller's own chat.
// 2. It gives the web guard the links a person wrote in a chat, so Kevin can
//    open a pasted link but not one he made up. Only links, never messages.
// 3. Once a day it deletes the pictures and other files people sent, and every
//    picture in a chat that had one sent in it, when they are older than KEEP_DAYS.
// 4. With INBOX_URL set, it starts chats.js, which sends what people write to
//    Kevin to the inbox.
//
// No packages of its own: Node's http module and the Mongo driver that is
// already in the LibreChat image.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MongoClient, ObjectId } = require('/app/node_modules/mongodb');

const PORT = Number(process.env.PICTURES_PORT || 9800);
const ROOT = process.env.PICTURES_ROOT || '/app/client/public';
const UPLOADS = process.env.UPLOADS_ROOT || '/app/uploads';
const KEEP_DAYS = Number(process.env.KEEP_DAYS || 30);
const SECRET = process.env.MCP_SHARED_SECRET || '';
const MAX_BYTES = 20 * 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;

const mongo = new MongoClient(process.env.MONGO_URI);
let db;

function log(msg) {
  console.log(new Date().toISOString() + ' ' + msg);
}

function sameSecret(sent) {
  if (!SECRET || !sent) return false;
  const a = Buffer.from(String(sent));
  const b = Buffer.from(SECRET);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const isPicture = (f) => f && typeof f.type === 'string' && f.type.startsWith('image/')
  && typeof f.filepath === 'string';

// The files of a person in one folder: where LibreChat says they are, and where
// they are on disk.
const FOLDERS = [
  { address: '/images/', disk: path.join(ROOT, 'images') },
  { address: '/uploads/', disk: UPLOADS },
];

// A path on disk for a file record, or null. Only files under the person's
// own folder: /images/<their user id>/<name>, or the same under /uploads/.
function onDisk(filepath, user) {
  // A user id is a Mongo ObjectId: refuse anything else, so neither part of
  // the path below can climb out of the folder.
  if (!/^[0-9a-f]{24}$/.test(user)) return null;
  const folder = FOLDERS.find(({ address }) => filepath.startsWith(address + user + '/'));
  if (!folder) return null;
  const name = filepath.slice((folder.address + user + '/').length);
  if (!name || name.includes('/') || name.includes('..')) return null;
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal
  return path.join(folder.disk, user, name);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// This person's message. It is normally saved before a tool runs; a short
// wait covers a slow save.
async function savedMessage(user, messageId) {
  let msg = null;
  for (let i = 0; i < 6 && !msg; i++) {
    if (i) await sleep(500);
    msg = await db.collection('messages').findOne({ messageId, user });
  }
  return msg;
}

// The newest picture the person sent in the chat that `messageId` belongs to.
// Without the message, the person's newest picture of the last 30 minutes.
async function pictureFor(user, messageId) {
  const msg = await savedMessage(user, messageId);
  const where = { user, isCreatedByUser: true, 'files.0': { $exists: true } };
  if (msg && msg.conversationId) {
    where.conversationId = msg.conversationId;
  } else {
    where.createdAt = { $gt: new Date(Date.now() - 30 * 60 * 1000) };
  }
  const sent = db.collection('messages').find(where).sort({ createdAt: -1 }).limit(20);
  for await (const m of sent) {
    const f = [...m.files].reverse().find(isPicture);
    if (f) return { file: onDisk(f.filepath, user), type: f.type };
  }
  return null;
}

// "https://a.example/x" or just "a.example/x". Not the end of an email address.
const LINK = /(?<![\w@.\/-])(?:https?:\/\/[^\s<>"]+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[\/?][^\s<>"]*)?)/gi;

// Marks that can stand right after a link and are not part of it.
const END_MARKS = /[.,;:!?)\]}'*`"”’»…]$/;
const MOST_MARKS = 10;
const MOST_LINKS = 500;

// The links in one text. A sentence can end right after a link, so each link is
// also given with its last punctuation marks taken off, one by one.
function linksIn(text) {
  const links = [];
  for (const found of String(text || '').match(LINK) || []) {
    let link = /^https?:/i.test(found) ? found : 'https://' + found;
    links.push(link);
    for (let taken = 0; taken < MOST_MARKS && END_MARKS.test(link); taken++) {
      link = link.slice(0, -1);
      links.push(link);
    }
  }
  return links;
}

// The links the person wrote in the chat that `messageId` belongs to. Kevin's
// own messages never count: he could write any address there.
async function linksFor(user, messageId) {
  const message = await savedMessage(user, messageId);
  if (!message || !message.conversationId) return [];
  const written = db.collection('messages')
    .find({ user, isCreatedByUser: true, conversationId: message.conversationId })
    .sort({ createdAt: -1 }).limit(50);
  const links = new Set();
  for await (const m of written) {
    for (const link of linksIn(m.text)) links.add(link);
  }
  return [...links].slice(0, MOST_LINKS);
}

async function answer(req, res) {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200).end('ok');
    return;
  }
  if (req.method !== 'GET' || !['/picture', '/links'].includes(url.pathname)) {
    res.writeHead(404).end();
    return;
  }
  if (!sameSecret(req.headers['x-mcp-secret'])) {
    res.writeHead(403).end();
    return;
  }
  const user = String(req.headers['x-user-id'] || '');
  const messageId = String(url.searchParams.get('message') || '');
  if (!/^[a-f0-9]{24}$/.test(user) || !/^[A-Za-z0-9_-]{1,64}$/.test(messageId)) {
    res.writeHead(400).end();
    return;
  }
  if (url.pathname === '/links') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ links: await linksFor(user, messageId) }));
    return;
  }
  const found = await pictureFor(user, messageId);
  if (!found || !found.file) {
    res.writeHead(404).end();
    return;
  }
  let data;
  try {
    const st = fs.statSync(found.file);
    if (!st.isFile() || st.size > MAX_BYTES) throw new Error('size');
    data = fs.readFileSync(found.file);
  } catch (e) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': found.type, 'Content-Length': data.length });
  res.end(data);
}

// --- the daily clean-up ------------------------------------------------------

async function forget(files) {
  // files: [{file_id, filepath, user}]
  let gone = 0;
  for (const f of files) {
    const p = onDisk(f.filepath, String(f.user));
    if (p) {
      try { fs.unlinkSync(p); gone++; } catch (e) { /* already gone */ }
    }
  }
  const ids = files.map((f) => f.file_id);
  if (ids.length) {
    await db.collection('files').deleteMany({ file_id: { $in: ids } });
    await db.collection('messages').updateMany(
      { $or: [{ 'files.file_id': { $in: ids } }, { 'attachments.file_id': { $in: ids } }] },
      { $pull: { files: { file_id: { $in: ids } }, attachments: { file_id: { $in: ids } } } });
  }
  return gone;
}

async function clean() {
  const cutoff = new Date(Date.now() - KEEP_DAYS * DAY);
  const old = [];
  const add = (f, user) => {
    if (isPicture(f) && f.file_id) old.push({ file_id: f.file_id, filepath: f.filepath, user });
  };
  // Pictures and other files people sent. Also ones uploaded but never sent.
  for await (const f of db.collection('files').find(
    { context: 'message_attachment', createdAt: { $lt: cutoff } })) {
    if (typeof f.filepath === 'string') old.push({ file_id: f.file_id, filepath: f.filepath, user: f.user });
  }
  // Every picture, sent or made, in a chat where someone sent a picture.
  const chats = await db.collection('messages').distinct('conversationId',
    { isCreatedByUser: true, 'files.0': { $exists: true } });
  for await (const m of db.collection('messages').find(
    { conversationId: { $in: chats }, createdAt: { $lt: cutoff } })) {
    for (const f of m.files || []) add(f, m.user);
    for (const f of m.attachments || []) add(f, m.user);
  }
  const gone = await forget(old);
  log('clean-up: ' + old.length + ' old files, ' + gone + ' removed');
}

async function main() {
  await mongo.connect();
  db = mongo.db();
  // Plain HTTP on purpose: a ClusterIP Service that only the LibreChat pod
  // calls, inside the cluster.
  // nosemgrep: problem-based-packs.insecure-transport.js-node.using-http-server.using-http-server
  http.createServer((req, res) => {
    answer(req, res).catch((e) => {
      log('error: ' + e.message);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  }).listen(PORT, '0.0.0.0', () => log('pictures: listening on ' + PORT));
  const run = () => clean().catch((e) => log('clean-up failed: ' + e.message));
  setTimeout(run, 60 * 1000);
  setInterval(run, DAY);
  if (process.env.INBOX_URL) require('./chats.js').start(db, ObjectId, SECRET, log);
}

main().catch((e) => {
  log('start failed: ' + e.message);
  process.exit(1);
});
