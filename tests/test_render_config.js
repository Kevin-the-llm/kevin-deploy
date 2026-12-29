// render-config.js: which prompts get today's date. It runs the real file with
// a fake file system.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILE = path.join(__dirname, '..', 'charts', 'kevin', 'files', 'render-config.js');
const TODAY = 'Today is {{current_date}}.';
const TEMPLATE = [
  'assistant: __KEVIN_PROMPT__',
  'quick: __KEVIN_PROMPT__',
  'texts: __KEVIN_PROMPT__',
  'locked: __LOCKED_PHONE_PROMPT__',
  'locked-quick: __LOCKED_PHONE_PROMPT__',
  'mail: __MAIL_PROMPT__',
  'calendar: __CALENDAR_PROMPT__',
].join('\n');

const files = {
  '/template/librechat.yaml': TEMPLATE,
  '/template/locked-phone-prompt.txt': 'The phone is locked.\n',
  '/template/today-line.txt': `${TODAY}\n`,
  '/template/calendar-prompt.txt': 'You help in the calendar.\n',
  '/prompts/assistant': 'You are Kevin.\n',
  '/prompts/mail-helper': 'You help with mail.\n',
};
const fakeFileSystem = {
  existsSync: (name) => name in files,
  readFileSync: (name) => files[name],
  writeFileSync: (name, text) => { files[name] = text; },
};

/** The prompt that the written config has in one field. */
function promptOf(field) {
  const line = files['/config/librechat.yaml'].split('\n').find((text) => text.startsWith(`${field}: `));
  return JSON.parse(line.slice(field.length + 2));
}

vm.runInNewContext(fs.readFileSync(FILE, 'utf8'), { require: () => fakeFileSystem, JSON });

for (const field of ['assistant', 'quick', 'texts']) {
  assert.strictEqual(promptOf(field), `You are Kevin.\n\n${TODAY}`);
}
for (const field of ['locked', 'locked-quick']) {
  assert.strictEqual(promptOf(field), `You are Kevin.\n\nThe phone is locked.\n\n${TODAY}`);
}
assert.strictEqual(promptOf('mail'), 'You help with mail.');
assert.strictEqual(promptOf('calendar'), 'You help in the calendar.');
console.log("Kevin's prompts have today's date.");
