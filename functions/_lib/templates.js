// Plain-text mail templates (owner rules: ONE url, NO unsubscribe line, <=10 lines, no my/we/our, no owner name).
// Every rendered mail is also checked by validateMail before it is reserved.
export const PRODUCT_URL_ENV = { games: 'URL_GAMES', townhall: 'URL_TOWNHALL', dpdp: 'URL_DPDP', rajatsir: 'URL_RAJATSIR' };

const FIRST = {
  townhall: {
    subject: 'A calmer way for your community to meet, vote and decide',
    body: (n, u) => `Dear ${n},\n\nRunning a community well is a labour of love, and the meetings, votes and records can take the joy out of it.\nTownhall keeps notices, polls and minutes in one gentle place, so neighbours stay informed and decisions stay on record.\nA short look, whenever it suits you: ${u}\n\nWith warm regards`,
  },
  dpdp: {
    subject: 'Making DPDP readiness simple for your clients',
    body: (n, u) => `Dear ${n},\n\nYour clients are asking about the Digital Personal Data Protection Act, and you are the one they trust to answer.\nThis workspace turns the Act into clear steps, drafts and records you can hand over with confidence.\nA short look, whenever it suits you: ${u}\n\nWith warm regards`,
  },
  games: {
    subject: 'A joyful break for your team, ready in minutes',
    body: (n, u) => `Dear ${n},\n\nA good team day is remembered long after the agenda is forgotten.\nTambola and friends bring everyone together with laughter, hosted for you from a single page.\nA short look, whenever it suits you: ${u}\n\nWith warm regards`,
  },
  rajatsir: {
    subject: 'Placement preparation your students will thank you for',
    body: (n, u) => `Dear ${n},\n\nStudents grow most when someone patient guides their preparation.\nRajat Sir offers friendly, structured placement coaching that fits neatly into a placement cell calendar.\nA short look, whenever it suits you: ${u}\n\nWith warm regards`,
  },
};

const FOLLOWUP = {
  subject: 'Thank you for your reply',
  body: (n) => `Dear ${n},\n\nThank you for taking the time to write back, it is truly appreciated.\nPlease tell Tina or Tia what would help most, and the next note will follow your lead.\n\nWith warm regards`,
};

const SIGN = { tina: 'Tina', tia: 'Tia', lisa: 'Lisa', jia: 'Jia', rina: 'Rina' };

export function renderMail({ sender, product, mode, name, url }) {
  const who = (name || '').trim().split(/\s+/)[0] || 'there';
  let t;
  if (mode === 'followup') t = { subject: FOLLOWUP.subject, body: FOLLOWUP.body(who).replace('Tina or Tia', SIGN[sender] || 'the team') };
  else {
    const f = FIRST[product];
    if (!f || !url) return null;
    t = { subject: f.subject, body: f.body(who, url) };
  }
  return { subject: t.subject, body: `${t.body}\n${SIGN[sender] || ''}`.trimEnd() };
}
export const ALL_TEMPLATES = { FIRST, FOLLOWUP };
