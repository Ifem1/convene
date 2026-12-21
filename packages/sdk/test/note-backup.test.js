import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptBackup, decryptBackup } from '../src/note-backup.js';
const password = 'correct horse lantern meadow';
const data = new TextEncoder().encode('synthetic backup, not a real note');
const flip = value => (value[0] === '0' ? '1' : '0') + value.slice(1);

test('encrypted export imports across JSON serialization without plaintext', async () => {
  const backup = await encryptBackup(data, password);
  const serialized = JSON.stringify(backup);
  assert.equal(serialized.includes('synthetic backup'), false);
  assert.deepEqual(await decryptBackup(JSON.parse(serialized), password), data);
});

test('fresh exports use independent salt and IV', async () => {
  const a = await encryptBackup(data, password);
  const b = await encryptBackup(data, password);
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ciphertext, b.ciphertext);
});

test('wrong password and mutations of ciphertext, salt and IV fail authentication', async () => {
  const backup = await encryptBackup(data, password);
  await assert.rejects(decryptBackup(backup, 'incorrect horse lantern meadow'), /authenticated/);
  for (const field of ['ciphertext', 'salt', 'iv']) {
    await assert.rejects(decryptBackup({ ...backup, [field]: flip(backup[field]) }, password), /authenticated/);
  }
});

test('rejects unsupported parameters, malformed envelope and out-of-bounds inputs', async () => {
  const backup = await encryptBackup(data, password);
  for (const change of [{version:2}, {iterations:1}, {cipher:'other'}, {kdf:'other'}, {iv:'00'}, {salt:'A'.repeat(32)}, {ciphertext:'00'}, {extra:'x'}]) {
    await assert.rejects(decryptBackup({ ...backup, ...change }, password));
  }
  await assert.rejects(encryptBackup(data, 'short'));
  await assert.rejects(encryptBackup(new Uint8Array(), password));
  await assert.rejects(encryptBackup(new Uint8Array(65537), password));
});
