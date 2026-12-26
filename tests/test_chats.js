// chats.js: what it sends to the inbox, and what it leaves out. It runs the
// real file with a fake database and a small inbox on this machine.
'use strict';
const assert = require('assert');
const http = require('http');
const path = require('path');

const PORT = 19650;
process.env.INBOX_URL = 'http://127.0.0.1:' + PORT;
const chats = require(path.join(__dirname, '..', 'charts', 'kevin', 'files', 'chats.js'));

const ALEX = 'a'.repeat(24);
const NOW = Date.parse('2027-01-08T12:00:00Z');
const minutesAgo = (minutes) => new Date(NOW - minutes * 60 * 1000);

const conversations = [
  { conversationId: 'kevin', user: ALEX, spec: 'assistant' },
  { conversationId: 'mail', user: ALEX, spec: 'mail-helper' },
  { conversationId: 'locked', user: ALEX, spec: 'locked-phone' },
  { conversationId: 'just-unlocked', user: ALEX, spec: 'assistant' },
  { conversationId: 'temporary', user: ALEX, spec: 'assistant', expiredAt: new Date(NOW) },
];
const users = [{ _id: ALEX, email: 'alex@example.com' }];

function message(messageId, conversationId, minutes, text, isCreatedByUser = true) {
  return { messageId, conversationId, user: ALEX, isCreatedByUser, text, createdAt: minutesAgo(minutes) };
}

const messages = [
  message('old', 'kevin', 90, 'From before the last hour'),
  message('spoken', 'kevin', 30, 'Sam likes trains\n\n(Spoken conversation: answer in one to three short sentences.)'),
  message('answer', 'kevin', 29, 'I will remember that', false),
  message('mail', 'mail', 28, 'A letter from somebody'),
  message('locked', 'locked', 27, 'Said on a locked phone'),
  message('before-unlock', 'just-unlocked', 27, 'Said while the phone was still locked'),
  { ...message('locked-answer', 'just-unlocked', 27, 'Hello', false), sender: 'Kevin, phone locked' },
  { ...message('locked-answer-2', 'locked', 26, 'Hello', false), sender: 'Kevin, phone locked' },
  message('after-unlock', 'just-unlocked', 25, 'More, after the unlock'),
  message('temporary', 'temporary', 26, 'Keep this off the record'),
  message('nobody', 'gone', 25, 'A chat that is not there'),
  message('pasted', 'kevin', 24, 'x'.repeat(2000)),
  message('fresh', 'kevin', 1, 'Not settled yet'),
];

function found(wanted) {
  const { $gt: after, $lte: until } = wanted.createdAt;
  const list = messages.filter((one) => one.isCreatedByUser && one.createdAt > after && one.createdAt <= until);
  list.sort = () => list;
  list.limit = () => list;
  return list;
}

async function answerFrom({ conversationId, sender }) {
  return messages.find((one) => one.conversationId === conversationId && one.sender === sender);
}

const db = {
  collection: (name) => {
    if (name === 'messages') return { find: found, findOne: answerFrom };
    if (name === 'users') return { findOne: async (wanted) => users.find((one) => one._id === wanted._id.id) };
    return {
      findOne: async (wanted) => conversations.find((one) => one.conversationId === wanted.conversationId),
    };
  },
};

class ObjectId {
  constructor(id) { this.id = id; }
}

const received = [];
let status = 200;

function inbox(request, response) {
  let body = '';
  request.on('data', (part) => { body += part; });
  request.on('end', () => {
    if (status === 200) received.push({ headers: request.headers, item: JSON.parse(body) });
    response.writeHead(status).end('{}');
  });
}

async function main() {
  const server = http.createServer(inbox);
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  const pass = (now) => chats.pass(db, ObjectId, 's3cret', () => {}, now);

  status = 503;
  await assert.rejects(pass(NOW), /503/);
  status = 200;
  await pass(NOW);
  assert.deepStrictEqual(received.map((one) => one.item.source_id), ['spoken', 'pasted']);
  const { headers, item } = received[0];
  assert.strictEqual(headers['x-mcp-secret'], 's3cret');
  assert.strictEqual(headers['x-user-email'], 'alex@example.com');
  assert.deepStrictEqual(item, {
    source: 'chat',
    source_id: 'spoken',
    change: 'new',
    written_by: 'person',
    text: 'Sam likes trains',
    sent_at: '2027-01-08T11:30:00.000Z',
  });
  assert.strictEqual(received[1].item.written_by, 'others');

  // The next pass sends only what is new. A chat that began on a locked
  // phone stays out after the unlock.
  conversations[2].spec = 'assistant';
  messages.push(message('unlocked', 'locked', 0, 'More, now unlocked'));
  await pass(NOW + 10 * 60 * 1000);
  assert.deepStrictEqual(received.map((one) => one.item.source_id), ['spoken', 'pasted', 'fresh']);
  console.log('chats.js sends only what a person wrote to Kevin.');
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
