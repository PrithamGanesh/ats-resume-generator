// Rule-based tailoring: reorders and trims YOUR content. It never adds skills, titles or employers.
const SKILLS = `python|java|javascript|typescript|c++|c#|golang|sql|bash|html|css|react|angular|node.js|express.js|django|flask|spring boot|selenium|playwright|cypress|appium|jmeter|postman|pytest|junit|testng|rest|graphql|api testing|test automation|automation|performance testing|regression testing|microservices|docker|kubernetes|terraform|ansible|jenkins|github actions|ci/cd|git|linux|aws|azure|gcp|prometheus|grafana|splunk|datadog|kafka|mysql|postgresql|mongodb|redis|agile|scrum|jira|devops|sre|observability|incident management|machine learning|data analysis|tableau|power bi|microsoft excel|figma|product management|stakeholder management|project management|leadership|communication`.split('|');

const SECTIONS = [ // output order
  ['summary', 'Professional Summary', /^((professional |career )?summary|profile|objective|about me)$/],
  ['skills', 'Skills', /^((technical |key )?skills|core competencies)$/],
  ['experience', 'Professional Experience', /^((professional |work |relevant )?experience|employment( history)?|work history)$/],
  ['projects', 'Projects', /^((personal |key |academic )?projects)$/],
  ['education', 'Education', /^(education|academic background|qualifications)$/],
  ['certifications', 'Certifications', /^(certifications?|licen[cs]es (and|&) certifications)$/],
  ['other', null, /^(achievements|awards|languages|publications|volunteer(ing)?|interests)$/],
];
const BULLET = /^[-•*▪◦●➢‣]\s*/;
const MONTH = '(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\s*|\\d{1,2}/)?';
const DATES = new RegExp(`\\(?${MONTH}(?:19|20)\\d\\d\\s*(?:-|–|—|to)\\s*(?:present|current|now|${MONTH}(?:19|20)\\d\\d)\\)?`, 'i');

const norm = s => s.toLowerCase().replace(/\bk8s\b/g, 'kubernetes').replace(/\brestful\b/g, 'rest').replace(/\bnodejs\b/g, 'node.js');
const has = (text, term) => new RegExp(`(?<![a-z0-9+#])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?(?![a-z0-9+#])`).test(text);
const trimSep = s => s.replace(/^[\s|,–—-]+|[\s|,–—-]+$/g, '');
const short = l => !!l && !BULLET.test(l) && l.split(/\s+/).length <= 8 && !/\.$/.test(l);
const dateOnly = l => !!l && DATES.test(l) && !trimSep(l.replace(DATES, ''));

function toJobs(lines) {
  const jobs = [];
  let pending = [];
  lines.forEach((line, i) => {
    let job = jobs.at(-1);
    const date = !BULLET.test(line) && line.split(/\s+/).length <= 16 && line.match(DATES);
    if (date) {
      const head = trimSep(line.replace(DATES, '')) || pending.shift() || '';
      jobs.push({ head, dates: date[0].replace(/[()]/g, ''), sub: pending.join(' | '), bullets: [] });
      pending = [];
    } else if (short(line) && (dateOnly(lines[i + 1]) || (short(lines[i + 1]) && dateOnly(lines[i + 2])))) {
      pending.push(line);
    } else {
      if (!job) jobs.push(job = { head: '', dates: '', sub: '', bullets: [] });
      const last = job.bullets.at(-1);
      if (!BULLET.test(line) && last && /^[a-z0-9]/.test(line) && !/[.!?]$/.test(last)) job.bullets[job.bullets.length - 1] += ` ${line}`;
      else if (!BULLET.test(line) && !last && !job.sub && short(line)) job.sub = line;
      else job.bullets.push(line.replace(BULLET, ''));
    }
  });
  return jobs;
}

export function buildResume({ jobRole, jobDescription, responsibilities, existingResume, candidateName, docType }) {
  const header = [], found = [];
  for (const line of existingResume.split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
    const heading = line.replace(/[:\s]+$/, '').toLowerCase().replace(/\s+/g, ' ');
    const section = SECTIONS.find(s => s[2].test(heading));
    if (section) found.push({ key: section[0], title: section[1] || line.replace(/:$/, ''), lines: [] });
    else (found.at(-1)?.lines ?? header).push(line);
  }
  if (!found.length) throw Object.assign(new Error('No section headings found. Put Summary, Skills, Experience and Education on their own lines.'), { status: 422 });

  const jd = norm(`${jobRole} ${jobDescription} ${responsibilities}`), cv = norm(existingResume);
  const wanted = SKILLS.filter(s => has(jd, s));
  const matched = wanted.filter(s => has(cv, s));
  const missing = wanted.filter(s => !matched.includes(s));
  const rank = text => matched.filter(s => has(norm(text), s)).length * 2 + (/\d/.test(text) ? 1 : 0);
  const byRank = list => [...list].sort((a, b) => rank(b) - rank(a));

  const isContact = l => /[@\d|,]|linkedin|github|http/i.test(l);
  const nameLine = header.find(l => !isContact(l) && l.split(/\s+/).length <= 5);
  const name = candidateName || nameLine || 'Your Name';
  const rest = header.filter(l => l !== nameLine);
  const blocks = [{ type: 'name', text: name }];
  const contact = rest.filter(isContact).join(' | ');
  if (contact) blocks.push({ type: 'contact', text: contact });
  rest.filter(l => !isContact(l)).forEach(text => blocks.push({ type: 'p', text }));

  let trimmed = 0;
  const order = key => SECTIONS.findIndex(s => s[0] === key);
  for (const { key, title, lines } of found.sort((a, b) => order(a.key) - order(b.key))) {
    if (!lines.length) continue;
    blocks.push({ type: 'h', text: title });
    const line = l => ({ type: BULLET.test(l) ? 'li' : 'p', text: l.replace(BULLET, '') });
    if (key === 'summary') blocks.push({ type: 'p', text: lines.join(' ') });
    else if (key === 'skills') blocks.push(...byRank(lines).map(line));
    else if (key === 'experience') {
      for (const job of toJobs(lines)) {
        if (job.head) blocks.push({ type: 'job', text: job.head, right: job.dates });
        if (job.sub) blocks.push({ type: 'sub', text: job.sub });
        const keep = docType === 'cv' ? job.bullets : byRank(job.bullets).slice(0, 5);
        trimmed += job.bullets.length - keep.length;
        keep.forEach(text => blocks.push({ type: 'li', text }));
      }
    } else blocks.push(...lines.map(line));
  }

  const improvements = [];
  if (!wanted.length) improvements.push('No known skills found in the job description. Add your domain terms to SKILLS in engine.js.');
  if (missing.length) improvements.push(`In the job description but not your resume: ${missing.join(', ')}. Add only what you have really done.`);
  if (!found.some(s => s.key === 'summary')) improvements.push('Add a 2-3 line Summary aimed at this role.');
  const noNumber = blocks.filter(b => b.type === 'li' && !/\d/.test(b.text)).length;
  if (noNumber) improvements.push(`${noNumber} bullet(s) have no number. Add a measurable result where you can.`);
  if (trimmed) improvements.push(`${trimmed} less relevant bullet(s) left out. Choose Full CV to keep all.`);

  return {
    name, blocks, improvements, keywordsMatched: matched,
    atsScore: wanted.length ? Math.round((matched.length / wanted.length) * 100) : null,
  };
}
