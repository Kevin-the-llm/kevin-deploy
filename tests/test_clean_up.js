// pictures.js: the daily clean-up. It runs the real file with a fake database
// and real files, and looks at which ones are left.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const FILE = path.join(__dirname, '..', 'charts', 'kevin', 'files', 'pictures.js');
const ALEX = 'a'.repeat(24);
const DAY = 24 * 60 * 60 * 1000;
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'clean-up-'));

function sent(id, address, type, days) {
  return { file_id: id, filepath: address, type, user: ALEX, context: 'message_attachment', createdAt: new Date(Date.now() - days * DAY) };
}

const files = [
  sent('old-picture', `/images/${ALEX}/old.png`, 'image/png', 31),
  sent('old-pdf', `/uploads/${ALEX}/old.pdf`, 'application/pdf', 31),
  sent('new-pdf', `/uploads/${ALEX}/new.pdf`, 'application/pdf', 1),
  sent('climbing', `/uploads/${ALEX}/../outside.txt`, 'text/plain', 31),
];
const forgotten = [];

const collections = {
  files: {
    find: (wanted) => files.filter((file) => file.createdAt < wanted.createdAt.$lt),
    deleteMany: async (wanted) => forgotten.push(...wanted.file_id.$in),
  },
  messages: { distinct: async () => [], find: () => [], updateMany: async () => {} },
};

class MongoClient {
  async connect() {}
  db() { return { collection: (name) => collections[name] }; }
}

function write(name) {
  const file = path.join(folder, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'x');
  return file;
}

async function main() {
  const oldPicture = write(`public/images/${ALEX}/old.png`);
  const oldPdf = write(`uploads/${ALEX}/old.pdf`);
  const newPdf = write(`uploads/${ALEX}/new.pdf`);
  const outside = write('uploads/outside.txt');

  const fakeRequire = (name) => (name.endsWith('/mongodb') ? { MongoClient } : require(name));
  const env = { PICTURES_PORT: '19801', PICTURES_ROOT: path.join(folder, 'public'), UPLOADS_ROOT: path.join(folder, 'uploads') };
  const context = vm.createContext({
    require: fakeRequire, process: { env, exit: process.exit }, console, Buffer, URL, setTimeout, setInterval,
  });
  vm.runInContext(fs.readFileSync(FILE, 'utf8'), context);
  await new Promise((resolve) => setTimeout(resolve, 200));
  await context.clean();

  assert.ok(!fs.existsSync(oldPicture));
  assert.ok(!fs.existsSync(oldPdf));
  assert.ok(fs.existsSync(newPdf));
  assert.ok(fs.existsSync(outside));
  assert.ok(forgotten.includes('old-pdf') && !forgotten.includes('new-pdf'));
  fs.rmSync(folder, { recursive: true });
  console.log('pictures.js deletes old pictures and files, and only those.');
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
