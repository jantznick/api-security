/** Contact form, visit counts and the company API: the parts that need no database. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseLead } from '../lib/leads.js';
import { funnelKey } from '../lib/funnel.js';
import { companyTokenOk } from '../routes/company.js';
import { FALLBACK_PLANS, resolveContactSalesUrl } from '../lib/plans.js';

const good = { name: 'Ann Lee', email: 'Ann@Shop.dev', company: 'Shop', message: 'Hi\nthere', source: 'contact', elapsedMs: 9000 };

describe('contact form', () => {
  it('keeps a real request', () => {
    const { lead } = parseLead(good);
    assert.equal(lead.email, 'ann@shop.dev');
    assert.equal(lead.message, 'Hi\nthere');
    assert.equal(lead.source, 'contact');
  });
  it('drops bots and asks people to fix mistakes', () => {
    assert.ok(parseLead({ ...good, website: 'x' }).spam);
    assert.ok(parseLead({ ...good, elapsedMs: 100 }).error);
    assert.ok(parseLead({ ...good, elapsedMs: 'NaN' }).error);
    assert.ok(parseLead({ ...good, name: 'Win http://x.test' }).error);
    assert.ok(parseLead({ ...good, message: 'http://a http://b http://c http://d' }).error);
    assert.ok(parseLead({ ...good, email: 'nope' }).error);
    assert.ok(parseLead(undefined).error);
  });
  it('strips control characters', () => {
    assert.equal(parseLead({ ...good, name: 'Ann\r\nBcc: x' }).lead.name, 'Ann Bcc: x');
  });
});

describe('visit counts', () => {
  it('cleans what the browser sends', () => {
    const k = funnelKey({ event: 'view', page: '/api-inventory', source: 'Google', campaign: 'Shadow_API-1' });
    assert.deepEqual([k.page, k.source, k.campaign], ['/api-inventory', 'google', 'shadow_api-1']);
    const odd = funnelKey({ event: 'view', page: '/<x>', source: 'a@b.test', campaign: 'x'.repeat(200) });
    assert.deepEqual([odd.page, odd.source, odd.campaign], ['other', 'other', 'other']);
    assert.equal(funnelKey({ event: 'anything' }), null);
  });
});

describe('company API token', () => {
  const token = 't'.repeat(40);
  it('needs the exact token and a long one', () => {
    assert.ok(companyTokenOk(`Bearer ${token}`, token));
    assert.ok(!companyTokenOk(`Bearer ${token}x`, token));
    assert.ok(!companyTokenOk(undefined, token));
    assert.ok(!companyTokenOk('Bearer ', ''));
    assert.ok(!companyTokenOk('Bearer short', 'short'));
  });
});

describe('Enterprise plan', () => {
  it('is contact-sales and never shows the admin address', () => {
    process.env.ADMIN_EMAIL = 'owner@company.dev';
    assert.equal(FALLBACK_PLANS.enterprise.contactSales, true);
    assert.equal(resolveContactSalesUrl(FALLBACK_PLANS.enterprise), null);
  });
});
