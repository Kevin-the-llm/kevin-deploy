// chats: sends what a person writes to Kevin to the inbox, so that he can
// remember it and think ahead. pictures.js starts it, only when the chart's
// inbox is on.
//
// It sends the person's own words and nothing else: never Kevin's answers,
// never web pages. Only chats with Kevin himself count. The other entries hold
// other people's mail or texts, or come from a locked phone.
'use strict';

const INBOX_URL = process.env.INBOX_URL || '';
const KEVIN_ENTRIES = ['assistant', 'assistant-quick'];
// The modelLabel of the locked phone's entries in librechat-config.yaml. LibreChat keeps it as
// the sender of each answer, and an unlock does not change it.
const LOCKED_SENDER = 'Kevin, phone locked';
const MINUTE = 60 * 1000;
// By then LibreChat has saved the whole chat, and Kevin what he was told to
// remember in it.
const SETTLE = 2 * MINUTE;
// After a restart. The inbox knows what it already has.
const LOOK_BACK = 60 * MINUTE;
const MOST_PER_PASS = 100;
const MAX_TEXT = 20000;
// Nobody types this much to Kevin. It is pasted, so somebody else may have
// written it, and a fact in it must wait for the person's yes.
const PASTED_LENGTH = 1000;

// The Kevin app adds this to what a person says out loud.
const SPOKEN_HINT = /\s*\(Spoken conversation:[^)]*\)\s*$/;

let sentUntil = null;

function ownWords(message) {
  const text = String(message.text || '').replace(SPOKEN_HINT, '');
  return text.trim().slice(0, MAX_TEXT);
}

// True for a chat with Kevin himself that is kept. One that was ever on a locked
// phone stays out, also after the unlock: anyone may have written in it.
async function isKevinChat(db, chat) {
  if (!chat || chat.expiredAt) return false;
  if (!KEVIN_ENTRIES.includes(chat.spec)) return false;
  const lockedAnswer = await db.collection('messages')
    .findOne({ conversationId: chat.conversationId, sender: LOCKED_SENDER });
  return !lockedAnswer;
}

async function emailOf(db, ObjectId, user) {
  if (!/^[0-9a-f]{24}$/.test(String(user))) return '';
  const person = await db.collection('users').findOne({ _id: new ObjectId(String(user)) });
  const email = String((person && person.email) || '');
  // A header takes plain characters only.
  if (!/^[\x21-\x7e]+$/.test(email)) return '';
  return email;
}

// Sends one message. Throws when the inbox is away or full, so that the
// message is sent again later.
async function send(message, text, email, secret, log) {
  let writtenBy = 'person';
  if (text.length > PASTED_LENGTH) writtenBy = 'others';
  const answer = await fetch(INBOX_URL + '/api/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-MCP-Secret': secret, 'X-User-Email': email },
    body: JSON.stringify({
      source: 'chat',
      source_id: message.messageId,
      change: 'new',
      written_by: writtenBy,
      text,
      sent_at: message.createdAt.toISOString(),
    }),
    signal: AbortSignal.timeout(20 * 1000),
  });
  if (answer.status === 400) {
    log('chats: the inbox does not take one message');
    return;
  }
  if (!answer.ok) throw new Error('the inbox answered ' + answer.status);
}

// Sends the messages since the last pass, oldest first.
async function pass(db, ObjectId, secret, log, now = Date.now()) {
  if (!sentUntil) sentUntil = new Date(now - LOOK_BACK);
  const written = db.collection('messages')
    .find({ isCreatedByUser: true, createdAt: { $gt: sentUntil, $lte: new Date(now - SETTLE) } })
    .sort({ createdAt: 1 }).limit(MOST_PER_PASS);
  for await (const message of written) {
    const chat = await db.collection('conversations')
      .findOne({ conversationId: message.conversationId, user: message.user });
    const text = ownWords(message);
    if (text && await isKevinChat(db, chat)) {
      const email = await emailOf(db, ObjectId, message.user);
      if (email) await send(message, text, email, secret, log);
    }
    sentUntil = message.createdAt;
  }
}

// Runs for ever: one pass a minute.
async function start(db, ObjectId, secret, log) {
  for (;;) {
    try {
      await pass(db, ObjectId, secret, log);
    } catch (e) {
      log('chats: waits, ' + e.message);
    }
    await new Promise((resolve) => setTimeout(resolve, MINUTE));
  }
}

module.exports = { start, pass };
