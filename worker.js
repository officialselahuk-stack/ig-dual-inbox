const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const os = require('os');
const path = require('path');

const execFileAsync = promisify(execFile);

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!SUPABASE_URL || !SERVICE_KEY) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before starting worker.js.');
}

const headers = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  'Content-Type': 'application/json',
};

async function patchJob(id, fields) {
  await fetch(`${SUPABASE_URL}/rest/v1/story_jobs?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ ...fields, updated_at: new Date().toISOString() }),
  });
}

async function processJob(job) {
  await patchJob(job.id, { status: 'processing', message: 'Downloading video...' });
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

    await patchJob(job.id, { status: 'processing', message: 'Encoding 9:16 MP4...' });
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

    await patchJob(job.id, { status: 'processing', message: 'Uploading Story...' });
    const pyBin = path.join(__dirname, '.venv', 'bin', 'python');
    await execFileAsync(pyBin, [
      path.join(__dirname, 'upload_story.py'),
      job.account_id,
      storyMp4,
      thumbJpg,
    ]);

    await patchJob(job.id, { status: 'posted', message: 'Story posted.' });
  } catch (err) {
    const msg = (err.stderr || err.message || 'Upload failed.').trim().split('\n').pop();
    await patchJob(job.id, { status: 'failed', message: msg.slice(0, 200) });
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

async function poll() {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/story_jobs?status=eq.pending&order=created_at.asc&limit=1`,
      { headers }
    );
    if (res.ok) {
      const [job] = await res.json();
      if (job) await processJob(job);
    }
  } catch (err) {
    console.error('Poll error:', err.message);
  }
  setTimeout(poll, 5000);
}

poll();
