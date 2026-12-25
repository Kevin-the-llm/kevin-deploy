// pictures.js: the links it gives the web guard. It runs the real file with a
// fake database, and asks it over HTTP as the web guard does.
'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');

const FILE = path.join(__dirname, '..', 'charts', 'kevin', 'files', 'pictures.js');
const PORT = 19800;
const ALEX = 'a'.repeat(24);
const SAM = 'b'.repeat(24);

const messages = [
  { messageId: 'ask', user: ALEX, conversationId: 'c1', isCreatedByUser: true, text: 'Read https://blog.example/post.' },
  { messageId: 'reply', user: ALEX, conversationId: 'c1', isCreatedByUser: false, text: 'See https://made-up.example/' },
  { messageId: 'other-chat', user: ALEX, conversationId: 'c2', isCreatedByUser: true, text: 'https://other.example/' },
  { messageId: 'sam', user: SAM, conversationId: 'c1', isCreatedByUser: true, text: 'https://sam.example/' },
];

function matches(message, wanted) {
  return Object.keys(wanted).every((name) => message[name] === wanted[name]);
}

// Only what /links uses. The daily clean-up finds nothing.
const collection = {
  findOne: async (wanted) => messages.find((message) => matches(message, wanted)) || null,
  find: (wanted) => {
    const found = messages.filter((message) => matches(message, wanted));
    found.sort = () => found;
    found.limit = () => found;
    return found;
  },
  distinct: async () => [],
};

class MongoClient {
  async connect() {}
  db() { return { collection: () => collection }; }
}

function start() {
  const fakeRequire = (name) => (name.endsWith('/mongodb') ? { MongoClient } : require(name));
  const env = { PICTURES_PORT: String(PORT), MCP_SHARED_SECRET: 's3cret' };
  const context = vm.createContext({
    require: fakeRequire, process: { env, exit: process.exit, on: () => {} }, console, Buffer, URL, setTimeout, setInterval,
  });
  vm.runInContext(fs.readFileSync(FILE, 'utf8'), context);
  return context;
}

function ask(user, message, secret) {
  return new Promise((resolve, reject) => {
    const headers = { 'x-mcp-secret': secret, 'x-user-id': user };
    http.get({ port: PORT, path: '/links?message=' + message, headers }, (answer) => {
      let body = '';
      answer.on('data', (part) => { body += part; });
      answer.on('end', () => resolve({ status: answer.statusCode, body }));
    }).on('error', reject);
  });
}

function checkLinksIn(linksIn) {
  const opens = (text, link) => assert.ok(linksIn(text).includes(link), text + ' -> ' + link);
  opens('see bbc.com/news, please', 'https://bbc.com/news');
  opens('(https://en.wikipedia.org/wiki/A_(b))', 'https://en.wikipedia.org/wiki/A_(b)');
  opens('“https://a.example/x”', 'https://a.example/x');
  opens('`https://a.example/x`', 'https://a.example/x');
  opens('https://a.example/x…', 'https://a.example/x');
  assert.strictEqual(linksIn('mail bob@mail.example').length, 0);
  assert.ok(linksIn('https://a.example/' + '.'.repeat(5000)).length <= 11);
}

async function main() {
  const { linksIn } = start();
  checkLinksIn(linksIn);
  await new Promise((resolve) => setTimeout(resolve, 200));

  const links = async (user, message) => JSON.parse((await ask(user, message, 's3cret')).body).links;
  const expected = ['https://blog.example/post.', 'https://blog.example/post'];
  assert.deepStrictEqual(await links(ALEX, 'ask'), expected);
  // An edited reply asks with the reply's id: still only the person's links.
  assert.deepStrictEqual(await links(ALEX, 'reply'), expected);
  assert.deepStrictEqual(await links(SAM, 'ask'), []);
  assert.strictEqual((await ask(ALEX, 'ask', 'wrong')).status, 403);
  console.log('pictures.js gives only the links the person wrote.');
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
