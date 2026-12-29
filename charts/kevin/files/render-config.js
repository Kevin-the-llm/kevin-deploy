// Puts the prompts from chat.promptSecret into LibreChat's config before it
// starts, so a private prompt never has to sit in a values file.
// JSON.stringify makes each prompt one quoted string, which is also valid
// YAML, so no prompt text can break out of its field.
const fs = require('fs');

const TEMPLATE_FILE = '/template/librechat.yaml';
const LOCKED_TEXT_FILE = '/template/locked-phone-prompt.txt';
const TODAY_LINE_FILE = '/template/today-line.txt';
const CALENDAR_PROMPT_FILE = '/template/calendar-prompt.txt';
const PROMPTS_DIRECTORY = '/prompts';
const OUTPUT_FILE = '/config/librechat.yaml';

/** Reads one prompt from the Secret, or '' when the key is missing. */
function readPrompt(key) {
  const promptFile = `${PROMPTS_DIRECTORY}/${key}`;
  if (!fs.existsSync(promptFile)) {
    return '';
  }
  return fs.readFileSync(promptFile, 'utf8').trim();
}

/** Replaces every copy of the marker, and stops if there are not exactly `count`. */
function fillMarker(template, marker, text, count) {
  const pieces = template.split(marker);
  const found = pieces.length - 1;
  if (found !== count) {
    throw new Error(`expected ${marker} ${count} times in the config, found ${found}`);
  }
  return pieces.join(JSON.stringify(text));
}

/** Builds the config from the template and the Secret's prompts. */
function main() {
  const kevinPrompt = readPrompt('assistant');
  if (!kevinPrompt) {
    throw new Error('the prompt Secret has no "assistant" key, or it is empty');
  }

  let mailPrompt = readPrompt('mail-helper');
  if (!mailPrompt) {
    mailPrompt = kevinPrompt;
  }

  let calendarPrompt = readPrompt('calendar-helper');
  if (!calendarPrompt) {
    calendarPrompt = fs.readFileSync(CALENDAR_PROMPT_FILE, 'utf8').trim();
  }

  const lockedText = fs.readFileSync(LOCKED_TEXT_FILE, 'utf8').trim();
  const lockedPrompt = `${kevinPrompt}\n\n${lockedText}`;
  const todayLine = fs.readFileSync(TODAY_LINE_FILE, 'utf8').trim();

  let config = fs.readFileSync(TEMPLATE_FILE, 'utf8');
  config = fillMarker(config, '__KEVIN_PROMPT__', `${kevinPrompt}\n\n${todayLine}`, 3);
  config = fillMarker(config, '__LOCKED_PHONE_PROMPT__', `${lockedPrompt}\n\n${todayLine}`, 2);
  config = fillMarker(config, '__MAIL_PROMPT__', mailPrompt, 1);
  config = fillMarker(config, '__CALENDAR_PROMPT__', calendarPrompt, 1);
  fs.writeFileSync(OUTPUT_FILE, config);
}

main();
