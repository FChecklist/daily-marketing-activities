import { describe, expect, test } from 'bun:test';
import { canSend, validateMail, normalizeEmail, addMonths, lockUntil } from '../functions/_lib/rules.js';

const T0 = '2026-12-01T10:00:00.000Z';
const sentContact = (o = {}) => ({ status: 'sent', sender: 'lisa', last_sent_at: T0, reply_count: 0, last_reply_at: null, ...o });
const GOOD = { sender: 'lisa', product: 'townhall', subject: 'A warm hello', body: 'Dear friend,\nA gentle note for your community.\nhttps://townhall-records.com/', mode: 'first' };

describe('6-month lock', () => {
  test('never mailed -> allowed', () => expect(canSend({ status: 'new', last_sent_at: null }, 'lisa', T0).ok).toBe(true));
  test('refused 1 day after a send', () => {
    const r = canSend(sentContact(), 'lisa', '2026-12-02T10:00:00.000Z');
    expect(r.ok).toBe(false); expect(r.reason).toBe('locked');
  });
  test('refused the moment before 6 months, allowed at 6 months', () => {
    const until = lockUntil(T0);
    expect(until).toBe('2027-06-01T10:00:00.000Z');
    expect(canSend(sentContact(), 'lisa', '2027-06-01T09:59:59.999Z').ok).toBe(false);
    expect(canSend(sentContact(), 'lisa', until).ok).toBe(true);
  });
  test('month-end clamps (31 Aug + 6 months = 28 Feb)', () => expect(addMonths('2026-08-31T00:00:00.000Z', 6)).toBe('2027-02-28T00:00:00.000Z'));
});

describe('reply unlock, same sender only', () => {
  const replied = (o) => sentContact({ status: 'replied', reply_count: 1, last_reply_at: '2026-12-03T10:00:00.000Z', ...o });
  test('human reply after the send: same sender may follow up', () => {
    const r = canSend(replied(), 'lisa', '2026-12-04T10:00:00.000Z');
    expect(r.ok).toBe(true); expect(r.mode).toBe('followup');
  });
  test('human reply: a DIFFERENT sender is refused', () => {
    const r = canSend(replied(), 'jia', '2026-12-04T10:00:00.000Z');
    expect(r.ok).toBe(false); expect(r.reason).toBe('followup_other_sender');
  });
  test('after the follow-up is sent the lock closes again (one follow-up per reply)', () => {
    const c = replied({ last_sent_at: '2026-12-04T10:00:00.000Z' });
    expect(canSend(c, 'lisa', '2026-12-05T10:00:00.000Z').reason).toBe('locked');
  });
  test('a reply BEFORE the last send does not unlock', () => {
    const c = sentContact({ reply_count: 1, last_reply_at: '2026-11-30T10:00:00.000Z' });
    expect(canSend(c, 'lisa', '2026-12-05T10:00:00.000Z').ok).toBe(false);
  });
});

describe('terminal states are forever', () => {
  for (const s of ['stopped', 'bounced', 'invalid']) {
    test(`${s}: refused now and after 10 years`, () => {
      expect(canSend({ status: s, last_sent_at: null }, 'lisa', T0).ok).toBe(false);
      expect(canSend({ status: s, last_sent_at: T0 }, 'lisa', '2036-12-01T10:00:00.000Z').reason).toBe(s);
    });
  }
  test('stopped even with a later human reply', () =>
    expect(canSend(sentContact({ status: 'stopped', reply_count: 1, last_reply_at: '2026-12-03T10:00:00.000Z' }), 'lisa', '2026-12-04T10:00:00.000Z').ok).toBe(false));
  test('unknown sender / unknown contact refused', () => {
    expect(canSend(null, 'lisa', T0).reason).toBe('not_in_db');
    expect(canSend({ status: 'new' }, 'nobody', T0).reason).toBe('bad_sender');
  });
});

describe('mail text rules', () => {
  test('a good mail passes', () => expect(validateMail(GOOD)).toEqual({ ok: true, problems: [] }));
  test('NO unsubscribe line, in any form', () => {
    for (const line of ['To unsubscribe reply here', 'Opt-out any time', 'Reply STOP to end', 'Stop receiving these', 'Manage your preferences'])
      expect(validateMail({ ...GOOD, body: `${GOOD.body}\n${line}` }).problems).toContain('unsubscribe_line_forbidden');
  });
  test('lucifertech.com only for the tina sender', () => {
    const body = 'Dear friend,\nA note from lucifertech.com\nhttps://lucifertech.com/';
    expect(validateMail({ ...GOOD, body }).problems).toContain('lucifertech_only_for_tina');
    expect(validateMail({ ...GOOD, sender: 'tia', body }).problems).toContain('lucifertech_only_for_tina');
    expect(validateMail({ ...GOOD, sender: 'tina', product: 'games', body }).ok).toBe(true);
  });
  test('tina@ address is not used by other senders', () =>
    expect(validateMail({ ...GOOD, body: `${GOOD.body}\nWrite to tina@example.invalid` }).problems).toContain('tina_address_only_for_tina'));
  test('owner name never appears for other products; "Rajat Sir" only for the rajatsir product', () => {
    expect(validateMail({ ...GOOD, body: `${GOOD.body}\nWarmly, Rajat Agarwal` }).problems).toContain('owner_name_forbidden');
    expect(validateMail({ ...GOOD, sender: 'tina', product: 'games', body: `${GOOD.body}\nFrom Raajat` }).problems).toContain('owner_name_forbidden');
    expect(validateMail({ ...GOOD, product: 'townhall', body: `${GOOD.body}\nRajat Sir says hi` }).problems).toContain('owner_name_forbidden');
    expect(validateMail({ ...GOOD, product: 'rajatsir', body: `${GOOD.body}\nRajat Sir says hi` }).ok).toBe(true);
    expect(validateMail({ ...GOOD, product: 'rajatsir', body: `${GOOD.body}\nRajat Agarwal` }).ok).toBe(false);
  });
  test('plain text, exactly one plain url, max 10 lines, no my/we claims', () => {
    expect(validateMail({ ...GOOD, body: '<b>Hi</b>\nhttps://a.invalid/' }).problems).toContain('not_plain_text');
    expect(validateMail({ ...GOOD, body: 'Hi\nhttps://a.invalid/ and https://b.invalid/' }).problems).toContain('more_than_one_url');
    expect(validateMail({ ...GOOD, body: 'Hi there, no link' }).problems).toContain('need_exactly_one_url');
    expect(validateMail({ ...GOOD, body: `${'line\n'.repeat(10)}https://a.invalid/` }).problems).toContain('over_10_lines');
    expect(validateMail({ ...GOOD, body: 'We build things\nhttps://a.invalid/' }).problems).toContain('my_we_claim_forbidden');
    expect(validateMail({ ...GOOD, body: 'My service\nhttps://a.invalid/' }).problems).toContain('my_we_claim_forbidden');
  });
  test('a follow-up may omit the url', () => expect(validateMail({ ...GOOD, mode: 'followup', body: 'Delighted to help further.' }).ok).toBe(true));
});

describe('email normalisation', () => {
  test('lowercases, trims, strips mailto', () => expect(normalizeEmail('  MailTo:Info@Example.INVALID ')).toBe('info@example.invalid'));
  test('rejects garbage', () => { for (const x of ['', 'a', 'a@b', 'a b@c.invalid', '.a@c.invalid', 'a..b@c.invalid', null, 5]) expect(normalizeEmail(x)).toBeNull(); });
});
