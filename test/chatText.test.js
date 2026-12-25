const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let text;
before(async () => { text = await import('../shared/client/chatText.js'); });

const ana = { id: '1', username: 'Ana', tag: '0001' };
const anaMaria = { id: '2', username: 'Ana Maria', tag: '0002' };
const me = { id: '3', username: 'bia (c++)', tag: '0003' };
const people = [me, ana, anaMaria];
const inGroup = { isGroup: true, myId: '3' };
const inDm = { isGroup: false, myId: '3' };

test('mentions match whole names, longest first, and @todos only in groups', () => {
  assert.deepEqual(text.extractMentions('oi @ana, tudo?', people, inDm), { mentions: ['1'], mentionAll: false });
  assert.deepEqual(text.extractMentions('oi @anabela', people, inDm).mentions, []);
  assert.deepEqual(text.extractMentions('a@ana', people, inDm).mentions, []);
  assert.deepEqual(text.extractMentions('@todos', people, inGroup), { mentions: [], mentionAll: true });
  assert.equal(text.extractMentions('@todos', people, inDm).mentionAll, false);
  assert.deepEqual(text.splitRichText('oi @Ana Maria!', people, inDm), [
    { kind: 'text', text: 'oi ' }, { kind: 'mention', text: '@Ana Maria', me: false }, { kind: 'text', text: '!' },
  ]);
  assert.deepEqual(text.splitRichText('@todos', people, inGroup), [{ kind: 'mention', text: '@todos', me: true }]);
  assert.deepEqual(text.splitRichText('@todos', people, inDm), [{ kind: 'text', text: '@todos' }]);
  assert.equal(text.splitRichText('@bia (c++)', people, inDm)[0].me, true);
});

test('a link ends before spaces and quotes and keeps its text', () => {
  assert.deepEqual(text.splitRichText('veja https://a.com/x?y=1&z=@Ana "já"', people, inDm), [
    { kind: 'text', text: 'veja ' }, { kind: 'link', text: 'https://a.com/x?y=1&z=@Ana' }, { kind: 'text', text: ' "já"' },
  ]);
  assert.deepEqual(text.splitRichText('javascript:alert(1)', people, inDm), [{ kind: 'text', text: 'javascript:alert(1)' }]);
  assert.deepEqual(text.splitRichText('', people, inDm), []);
});

test('typing @ suggests who starts with it first, never myself', () => {
  assert.deepEqual(text.suggestMentions('oi @', people, inGroup).items.map((i) => i.label), ['todos', 'Ana', 'Ana Maria']);
  assert.deepEqual(text.suggestMentions('oi @mar', people, inDm), { start: 3, items: [{ label: 'Ana Maria', user: anaMaria, sub: '#0002' }] });
  assert.equal(text.suggestMentions('a@ana', people, inDm), null);
  assert.equal(text.suggestMentions('oi @zzz', people, inDm), null);
  assert.equal(text.suggestMentions('oi', people, inDm), null);
});

test('a preview names the file or counts the images', () => {
  const image = { type: 'image/png', name: 'a.png' };
  const pdf = { type: 'application/pdf', name: 'a.pdf' };
  assert.equal(text.previewText({ text: 'oi', attachments: [image] }), 'oi');
  assert.equal(text.previewText({ text: '', attachments: [image] }), 'Imagem');
  assert.equal(text.previewText({ text: '', attachments: [image, image, image] }), '3 imagens');
  assert.equal(text.previewText({ text: '', attachments: [pdf] }), 'Arquivo: a.pdf');
  assert.equal(text.previewText({ text: '', attachments: [pdf, image] }), '2 arquivos');
});

test('a friend tag is padded and bad ones are refused', () => {
  assert.deepEqual(text.parseFriendTag(' ana maria#7 '), { username: 'ana maria', tag: '0007' });
  for (const bad of ['ana', 'ana#', '#0001', 'ana#12345', 'ana#ab']) assert.equal(text.parseFriendTag(bad), null, bad);
});

test('messages of the same person close in time go together, except replies and new days', () => {
  const at = (h, m) => new Date(2026, 0, 10, h, m).getTime();
  const first = { from: '1', createdAt: at(10, 0) };
  assert.equal(text.continues(null, first), false);
  assert.equal(text.continues(first, { from: '1', createdAt: at(10, 4) }), true);
  assert.equal(text.continues(first, { from: '1', createdAt: at(10, 5) }), false);
  assert.equal(text.continues(first, { from: '2', createdAt: at(10, 1) }), false);
  assert.equal(text.continues(first, { from: '1', createdAt: at(10, 1), replyTo: {} }), false);
  assert.equal(text.continues({ from: '1', createdAt: at(23, 59) }, { from: '1', createdAt: at(24, 1) }), false);
});

test('days and sizes read the way people say them', () => {
  const DAY = 24 * 60 * 60 * 1000;
  assert.equal(text.dayLabel(Date.now()), 'Hoje');
  assert.equal(text.dayLabel(Date.now() - DAY), 'Ontem');
  assert.equal(text.dayLabel(new Date(2020, 2, 5).getTime()), '5 de março de 2020');
  assert.deepEqual([500, 2048, 1.5 * 1024 * 1024].map(text.formatBytes), ['500 B', '2 KB', '1,5 MB']);
});

test('only what other people wrote mentions me', () => {
  assert.equal(text.mentionsMe({ from: '1', mentions: ['3'] }, '3'), true);
  assert.equal(text.mentionsMe({ from: '1', mentionAll: true }, '3'), true);
  assert.equal(text.mentionsMe({ from: '3', mentionAll: true }, '3'), false);
  assert.equal(text.mentionsMe({ from: '1' }, '3'), false);
});
