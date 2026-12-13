import express from 'express';
import multer from 'multer';
import JSZip from 'jszip';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildResume } from './lib/engine.js';
import { toPdf, toDocx } from './lib/render.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public');
const app = express();
// Memory storage: nothing touches disk (Vercel's filesystem is read-only outside /tmp).
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1 } });
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const wrap = fn => (req, res, next) => fn(req, res).catch(next);

const READERS = {
  '.txt': async buf => buf.toString('utf8'),
  '.pdf': async buf => {
    await import('pdfjs-dist/legacy/build/pdf.worker.mjs'); // explicit so serverless bundles it
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await getDocument({ data: new Uint8Array(buf), isEvalSupported: false, useSystemFonts: true }).promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const { items } = await (await doc.getPage(i)).getTextContent();
      pages.push(items.map(item => item.str + (item.hasEOL ? '\n' : '')).join(''));
    }
    return pages.join('\n');
  },
  '.docx': async buf => {
    const xml = await (await JSZip.loadAsync(buf)).file('word/document.xml').async('string');
    return xml
      .replace(/<w:numPr>/g, '• ')
      .replace(/<w:tab\/>/g, ' ')
      .replace(/<w:br\/>|<\/w:p>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  },
};

app.use(express.json({ limit: '200kb' }));
app.use(express.static(publicDir));

app.post('/api/upload', upload.single('resume'), wrap(async (req, res) => {
  if (!req.file) throw fail('No file uploaded.');
  const read = READERS[path.extname(req.file.originalname).toLowerCase()];
  if (!read) throw fail('Upload a PDF, DOCX or TXT file.');
  const text = (await read(req.file.buffer).catch(err => {
    console.error(err);
    throw fail('Could not read this file. Paste the text instead.', 422);
  })).trim();
  if (text.length < 30) throw fail('No readable text found (scanned PDF?). Paste the text instead.', 422);
  res.json({ text, filename: req.file.originalname });
}));

app.post('/api/generate', wrap(async (req, res) => {
  const keys = ['jobRole', 'jobDescription', 'responsibilities', 'existingResume', 'candidateName', 'docType', 'outputFormat'];
  const input = Object.fromEntries(keys.map(k => [k, typeof req.body?.[k] === 'string' ? req.body[k].trim() : '']));
  if (!input.jobRole || !input.jobDescription) throw fail('Target role and job description are required.');
  if (input.existingResume.length < 30) throw fail('Please provide your resume text.');

  const resume = buildResume(input);
  const docx = input.outputFormat === 'docx';
  const file = await (docx ? toDocx : toPdf)(resume.blocks);
  const safeName = resume.name.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'resume';
  res.json({
    resume,
    file: {
      data: Buffer.from(file).toString('base64'),
      mimeType: docx ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf',
      filename: `${safeName}_${input.docType === 'cv' ? 'CV' : 'Resume'}.${docx ? 'docx' : 'pdf'}`,
    },
  });
}));

app.use((err, _req, res, _next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Something went wrong.' : err.message });
});
app.get('*', (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));

if (!process.env.VERCEL) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`ATS Resume Generator: http://localhost:${port}`));
}
export default app;
