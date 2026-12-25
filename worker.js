const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const os = require('os');
const path = require('path');

const execFileAsync = promisify(execFile);

const CONVEX_URL = (process.env.CONVEX_URL || '').replace(/\/+$/, '');
const CONVEX_SECRET = process.env.CONVEX_API_SECRET || '';
if (!CONVEX_URL || !CONVEX_SECRET) {
  throw new Error('Set CONVEX_URL and CONVEX_API_SECRET before starting worker.js.');
}

async function callConvex(kind, fnPath, args = {}) {
  const res = await fetch(`${CONVEX_URL}/api/${kind}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      path: fnPath,
      args: { ...args, secret: CONVEX_SECRET },
      format: 'json',
    }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.status === 'error') {
    throw new Error(payload.errorMessage || `Convex HTTP ${res.status}`);
  }
  return payload.value;
}

async function patchJob(id, status, message) {
  await callConvex('mutation', 'storyJobs:update', { id, status, message });
}

async function processJob(job) {
  await patchJob(job.id, 'processing', 'Downloading video...');
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-worker-'));

  try {
    const localYtDlp = path.join(os.homedir(), '.local/bin/yt-dlp');
    const ytBin = fs.existsSync(localYtDlp) ? localYtDlp : 'yt-dlp';
    await execFileAsync(ytBin, [
      '-f', 'mp4/best[ext=mp4]/best',
      '--no-warnings',
      '--max-filesize', '50M',
      '-o', path.join(workDir, 'raw.%(ext)s'),
      job.video_url,
    ]);

    const rawFile = fs.readdirSync(workDir).find((f) => f.startsWith('raw.'));
    if (!rawFile) throw new Error('Download produced no video file.');
    const rawPath = path.join(workDir, rawFile);
    const storyMp4 = path.join(workDir, 'story.mp4');
    const thumbJpg = path.join(workDir, 'thumb.jpg');

    await patchJob(job.id, 'processing', 'Encoding 9:16 MP4...');
    await execFileAsync('ffmpeg', [
      '-y', '-i', rawPath, '-t', '59',
      '-vf', 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-movflags', '+faststart',
      storyMp4,
    ]);

    await execFileAsync('ffmpeg', [
      '-y', '-i', storyMp4, '-frames:v', '1',
      '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920',
      thumbJpg,
    ]);

    await patchJob(job.id, 'processing', 'Uploading Story...');
    const pyBin = path.join(__dirname, '.venv', 'bin', 'python');
    await execFileAsync(pyBin, [
      path.join(__dirname, 'upload_story.py'),
      job.account_id,
      storyMp4,
      thumbJpg,
    ]);

    await patchJob(job.id, 'posted', 'Story posted.');
  } catch (err) {
    const msg = (err.stderr || err.message || 'Upload failed.').trim().split('\n').pop();
    await patchJob(job.id, 'failed', msg.slice(0, 200));
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

async function poll() {
  try {
    const job = await callConvex('query', 'storyJobs:nextPending');
    if (job) await processJob(job);
  } catch (err) {
    console.error('Poll error:', err.message);
  }
  setTimeout(poll, 5000);
}

poll();
