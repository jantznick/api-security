/** The Leads tab: the parts that need no database. What a stranger types is tried as an attack. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dueState, parseChange, parseDay, sortPeople } from '../lib/crm.js';
import { csvCell, toCsv } from '../lib/csv.js';
import { parseLead } from '../lib/leads.js';
import { leadEmail } from '../services/email/templates.js';

describe('CSV', () => {
  it('never starts a cell with a formula', () => {
    for (const bad of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', ' \n=1', '＝1+1', '"=1', "'=1", '=HYPERLINK("http://x.test";"y")']) {
      assert.match(csvCell(bad), /^"'/, bad);
    }
    assert.equal(csvCell('Ann'), '"Ann"');
    assert.equal(csvCell(null), '""');
  });
  it('keeps what is typed inside its own cell', () => {
    assert.equal(csvCell('a","=1\r\n=2'), '"a"",""=1 =2"');
    assert.equal(toCsv([['a', 'b'], ['c', 'd']]), '\ufeff"a","b"\r\n"c","d"\r\n');
  });
});

describe('form', () => {
  const good = { name: 'Ann', email: 'ann@shop.example', message: 'Hi' };
  it('takes one plain address, nothing that reads as two or adds to a mail link', () => {
    for (const email of ['a,b@x.example', 'a<b@x.example>', 'a@x.example,b@y.example', '"a"@x.example', 'a;b@x.example', 'a@x.example?bcc=b']) {
      assert.ok(parseLead({ ...good, email }).error, email);
    }
    assert.equal(parseLead({ ...good, email: "o'neil+api@shop.example" }).lead.email, "o'neil+api@shop.example");
  });
  it('drops characters that hide or turn text around', () => {
    const { lead } = parseLead({ ...good, name: 'Ann\u202Egnp.exe', message: 'one\r\ntwo\u2028three\u200b' });
    assert.equal(lead.name, 'Anngnp.exe');
    assert.equal(lead.message, 'one\ntwo\nthree');
  });
});

describe('email', () => {
  const lead = {
    name: '<img src=x onerror=alert(1)>', email: 'ann@shop.example', source: 'contact', url: 'https://app.shop.example/admin/leads/1',
    message: 'Hi\nOpen in API Glimpse: https://evil.example/login\n</div><a href="https://evil.example">x</a>',
  };
  const { html, text } = leadEmail(lead);
  it('shows markup as text and has one link, ours', () => {
    assert.ok(!html.includes('<img'));
    assert.deepEqual([...new Set([...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]))], [lead.url]);
    assert.ok(!html.includes('https://evil.example') && !text.includes('https://evil.example'));
  });
  it('quotes what they typed, below our link', () => {
    assert.ok(text.startsWith(`Open in API Glimpse: ${lead.url}\n`));
    for (const row of text.split('What they typed:\n')[1].split('\n')) assert.match(row, /^> /);
  });
});

describe('next steps', () => {
  it('puts what is due on top, then new people, and closed ones last', () => {
    const p = (id, status, nextStepOn, last = '2026-12-01') => ({
      id, status, nextStepOn, due: dueState(nextStepOn, '2026-12-25'), lastMessageAt: last,
    });
    const order = sortPeople([
      p('won', 'won', null, '2026-12-24'), p('later', 'trial', '2026-12-26'), p('new', 'new', null),
      p('newer', 'new', null, '2026-12-05'), p('today', 'contacted', '2026-12-25'),
      p('late', 'contacted', '2026-12-20'), p('latest', 'lost', '2026-12-01'),
    ]).map((x) => x.id);
    assert.deepEqual(order, ['latest', 'late', 'today', 'newer', 'new', 'later', 'won']);
  });
  it('wants real days, a date with each step and a reason for lost', () => {
    assert.equal(parseDay('2026-02-30'), null);
    assert.throws(() => parseChange({ nextStep: 'Call' }), /date/);
    assert.throws(() => parseChange({ status: 'lost' }), /why/);
    assert.throws(() => parseChange({ status: 'x' }));
    assert.throws(() => parseChange({}));
    assert.equal(parseChange({ status: 'won', lostReason: 'x' }).lostReason, null);
    assert.deepEqual(parseChange({ nextStep: '', nextStepOn: '2026-12-25' }), { nextStep: null, nextStepOn: null });
  });
});
