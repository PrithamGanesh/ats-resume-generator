'use strict';
const $ = id => document.getElementById(id);
const state = { docType: 'resume', format: 'pdf', result: null };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const show = (id, on, display = '') => { $(id).style.display = on ? display : 'none'; };
const showError = message => { $('errorBox').textContent = message; show('errorBox', !!message); };

async function api(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function updateCounts() {
  for (const [field, hint] of [['jobDesc', 'jdCount'], ['existingResume', 'resumeCount']])
    $(hint).textContent = `${$(field).value.length.toLocaleString()} characters`;
}

async function handleFile(file) {
  if (!file) return;
  showError('');
  if (file.size > 4 * 1024 * 1024) return showError('File too large. Maximum size is 4 MB.');
  const body = new FormData();
  body.append('resume', file);
  try {
    const { text, filename } = await api('/api/upload', { method: 'POST', body });
    $('existingResume').value = text; // always show what was extracted, so it can be checked
    $('uploadFileName').textContent = filename;
    show('uploadSuccess', true, 'flex');
    show('uploadContent', false);
    updateCounts();
  } catch (err) {
    showError(err.message);
  }
  $('fileInput').value = '';
}

function removeFile() {
  $('existingResume').value = '';
  show('uploadSuccess', false);
  show('uploadContent', true);
  updateCounts();
}

function setToggle(key, value, button) {
  state[key] = value;
  button.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === button));
}

async function generate() {
  showError('');
  const value = id => $(id).value.trim();
  const body = {
    jobRole: value('jobRole'), jobDescription: value('jobDesc'), responsibilities: value('jobResp'),
    existingResume: value('existingResume'), candidateName: value('candidateName'),
    docType: state.docType, outputFormat: state.format,
  };
  if (!body.jobRole || !body.jobDescription || !body.existingResume) return showError('Fill in the target role, job description and resume.');
  $('generateBtn').disabled = true;
  try {
    state.result = await api('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    render(state.result.resume);
  } catch (err) {
    showError(err.message);
  }
  $('generateBtn').disabled = false;
}

const PREVIEW = {
  name: b => `<div class="rp-name">${esc(b.text)}</div>`,
  contact: b => `<div class="rp-contact">${esc(b.text)}</div>`,
  h: b => `<div class="rp-section">${esc(b.text)}</div>`,
  job: b => `<div class="rp-exp-header"><span class="rp-company">${esc(b.text)}</span><span class="rp-dates">${esc(b.right)}</span></div>`,
  sub: b => `<div class="rp-title">${esc(b.text)}</div>`,
  p: b => `<p class="rp-body">${esc(b.text)}</p>`,
  li: b => `<ul class="rp-bullets"><li>${esc(b.text)}</li></ul>`,
};

function render(r) {
  $('atsScoreBadge').textContent = `Keyword match: ${r.atsScore === null ? 'n/a' : `${r.atsScore}%`}`;
  $('resultTitleText').textContent = state.docType === 'cv' ? 'Tailored CV' : 'Tailored Resume';
  $('keywordsStrip').innerHTML = r.keywordsMatched.map(k => `<span class="keyword-tag">${esc(k)}</span>`).join('');
  $('improvementsStrip').innerHTML = r.improvements.map(t => `<div class="improvement-item">${esc(t)}</div>`).join('');
  $('resumePreview').innerHTML = r.blocks.map(b => PREVIEW[b.type](b)).join('');
  show('outputPlaceholder', false);
  show('resultView', true);
  if (window.innerWidth <= 960) $('outputPanel').scrollIntoView({ behavior: 'smooth' });
}

function downloadFile() {
  if (!state.result) return;
  const { data, mimeType, filename } = state.result.file;
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: mimeType }));
  Object.assign(document.createElement('a'), { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText() {
  if (!state.result) return;
  const text = state.result.resume.blocks.map(b =>
    b.type === 'h' ? `\n${b.text.toUpperCase()}` : b.type === 'li' ? `• ${b.text}` : [b.text, b.right].filter(Boolean).join(' | ')).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    const button = document.querySelector('.action-btn:not(.primary)');
    const original = button.innerHTML;
    button.textContent = 'Copied!';
    setTimeout(() => { button.innerHTML = original; }, 1500);
  } catch {
    showError('Copy failed. Select the preview text and copy it manually.');
  }
}

$('jobDesc').addEventListener('input', updateCounts);
$('existingResume').addEventListener('input', updateCounts);
$('fileInput').addEventListener('change', e => handleFile(e.target.files[0]));
$('uploadZone').addEventListener('dragover', e => { e.preventDefault(); $('uploadZone').classList.add('drag-over'); });
$('uploadZone').addEventListener('dragleave', () => $('uploadZone').classList.remove('drag-over'));
$('uploadZone').addEventListener('drop', e => {
  e.preventDefault();
  $('uploadZone').classList.remove('drag-over');
  handleFile(e.dataTransfer.files[0]);
});
