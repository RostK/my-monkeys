import { test } from 'node:test';
import assert from 'node:assert/strict';
import { greetingMessage } from './greeting.js';

test('greetingMessage is the default greeting', () => {
  assert.equal(greetingMessage(), 'Hello there');
});
