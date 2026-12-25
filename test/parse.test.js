import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { jpegSize, parseWords } from '../src/parse.js';
import { deflateSync } from 'node:zlib';
import { isPdf, findActiveContent } from '../src/scan.js';
import { pickLanguage, translate } from '../src/i18n.js';

test('reads the size of a JPEG', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 11, 8, 0x01, 0x90, 0x01, 0x2c, 1, 1, 0x11, 0, 0, 0]);
  assert.deepEqual(jpegSize(jpeg), [300, 400]);
});

test('parses words, decodes entities and drops text outside the crop box', () => {
  const html = `<page width="200.0" height="100.0">
    <word xMin="20.0" yMin="10.0" xMax="60.0" yMax="20.0">R&amp;D</word>
    <word xMin="-30.0" yMin="10.0" xMax="-5.0" yMax="20.0">crop</word></page>`;
  assert.deepEqual(parseWords(html), [[[1000, 1000, 2000, 1000, 'R&D']]]);
  assert.deepEqual(parseWords(html, [{ w: 100, h: 200 }]), [[[2000, 500, 4000, 500, 'R&D']]]);
});

test('every language has the same keys and placeholders', () => {
  const dir = new URL('../lang/', import.meta.url), read = (f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
  const en = read('en.json'), holes = (s) => (s.match(/\{\w+\}/g) || []).sort();
  for (const f of readdirSync(dir)) {
    const words = read(f);
    assert.deepEqual(Object.keys(words).sort(), Object.keys(en).sort(), f);
    for (const k of Object.keys(en)) assert.deepEqual(holes(words[k]), holes(en[k]), `${f}: ${k}`);
  }
});

test('every key used by the code exists', () => {
  const en = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url), 'utf8'));
  for (const f of ['public/library.html', 'public/reader.html', 'public/error.html', 'public/library.js', 'public/reader.js', 'public/i18n.js', 'public/share.html', 'public/share.js', 'server.js', 'src/convert.js']) {
    const code = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    for (const [, a, b, c] of code.matchAll(/\{\{t\.([\w.]+)\}\}|\bt\('([\w.]+)'|'((?:error|fail)\.\w+)'/g)) {
      const key = a || b || c;
      if (/\.(html)?$/.test(key)) continue;
      assert.ok(en[key] || en[key + '_other'], `${f}: ${key}`);
    }
  }
});

test('picks the language and plural form', () => {
  assert.equal(pickLanguage({ headers: { 'accept-language': 'de,tr;q=0.8' } }), 'tr');
  assert.equal(pickLanguage({ headers: { cookie: 'flip_lang=en', 'accept-language': 'tr' } }), 'en');
  assert.equal(pickLanguage({ headers: { cookie: 'flip_lang=en' } }, new URLSearchParams('lang=tr')), 'tr');
  assert.equal(translate('en', 'book.pages', { n: 1 }), '1 page');
  assert.equal(translate('en', 'book.pages', { n: 1200 }), '1,200 pages');
});

test('recognises PDFs by content', () => {
  assert.ok(isPdf(Buffer.from('%PDF-1.7\n')));
  assert.ok(!isPdf(Buffer.from('MZ\x90 %PDF-1.7')));
  assert.ok(!isPdf(Buffer.from('<html>%PDF-1.7')));
});

test('finds active content, also when obfuscated or compressed', () => {
  const scan = (s) => findActiveContent(Buffer.from(s, 'latin1'));
  const objStm = (s) => `5 0 obj <</Type/ObjStm/Filter/FlateDecode>>stream\r\n${deflateSync(s).toString('latin1')}\nendstream endobj`;
  assert.equal(scan('1 0 obj <</S/JavaScript/JS(app.alert)>> endobj'), 'JavaScript');
  assert.equal(scan('1 0 obj <</S/J#61vaScript>> endobj'), 'JavaScript');
  assert.equal(scan('1 0 obj <</S /Launch /F(cmd.exe)>> endobj'), 'Launch');
  assert.equal(scan(objStm('1 0 <</Type/Catalog/Names<</EmbeddedFiles 3 0 R>>>>')), 'EmbeddedFiles');
  assert.equal(scan(objStm('1 0 <</Type/Page/Annots[<</S/URI/URI(https://example.com)>>]>>')), null);
  assert.equal(scan('1 0 obj <</Length 9>>stream\n/JS /Launch\nendstream endobj'), null);
  assert.equal(scan('1 0 obj <</JSON 1/LaunchPad 2>> endobj'), null);
});
