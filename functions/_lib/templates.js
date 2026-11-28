// Plain-text mail templates, ONE per sender (owner rules: gentle, flowery, favour-the-user tone; ONE url; NO unsubscribe
// line; no agree/accept buttons; max 10 lines and 200 words; no my/we/our; no owner name). Every rendered mail is also
// checked by validateMail before it is reserved. Sender -> pitch: tina = custom software for HR/Admin, tia = games,
// lisa = Townhall for HOA USA, jia = DPDP for CA firms India.
const FIRST = {
  tina: {
    subject: 'Small workflows, handled gracefully by custom software',
    body: (n, u) => `Dear ${n},\n\nHR and Admin teams carry a hundred small workflows, and each one deserves to feel effortless.\nLucifertech builds customized software for exactly these everyday tasks, shaped around your team and never the other way round.\nA quiet look at how it can ease your week, whenever it suits you: ${u}\n\nWith warm regards`,
  },
  tia: {
    subject: 'A joyful break your team will remember',
    body: (n, u) => `Dear ${n},\n\nA good team day is remembered long after the agenda is forgotten.\nCorporate Tambola creates online engagement activities for employees and associates, shaped with HR teams so everyone feels included and the laughter comes easily.\nA gentle look, whenever it suits you: ${u}\n\nWith warm regards`,
  },
  lisa: {
    subject: 'A calmer way for your community to meet, vote and decide',
    body: (n, u) => `Dear ${n},\n\nServing a community is a labour of love, and the meetings, votes and records can take the joy out of it.\nTownhall keeps notices, polls and minutes in one gentle place, so neighbours stay informed and every decision stays on record.\nA short look, whenever it suits you: ${u}\n\nWith warm regards`,
  },
  jia: {
    subject: 'Making DPDP readiness simple for your clients',
    body: (n, u) => `Dear ${n},\n\nYour clients are asking about the Digital Personal Data Protection Act, and you are the one they trust to answer.\nThis workspace turns the Act into clear steps, drafts and records you can hand over with confidence and a little more free time.\nA short look, whenever it suits you: ${u}\n\nWith warm regards`,
  },
};

const FOLLOWUP = {
  subject: 'Thank you for your reply',
  body: (n, s) => `Dear ${n},\n\nThank you for taking the time to write back, it is truly appreciated.\nPlease tell ${s} what would help most, and the next note will follow your lead.\n\nWith warm regards`,
};

const SIGN = { tina: 'Tina', tia: 'Tia', lisa: 'Lisa', jia: 'Jia', rina: 'Rina' };

export function renderMail({ sender, mode, name, url }) {
  const who = (name || '').trim().split(/\s+/)[0] || 'there';
  let t;
  if (mode === 'followup') t = { subject: FOLLOWUP.subject, body: FOLLOWUP.body(who, SIGN[sender] || 'the team') };
  else {
    const f = FIRST[sender];
    if (!f || !url) return null;
    t = { subject: f.subject, body: f.body(who, url) };
  }
  return { subject: t.subject, body: `${t.body}\n${SIGN[sender] || ''}`.trimEnd() };
}
export const ALL_TEMPLATES = { FIRST, FOLLOWUP };
