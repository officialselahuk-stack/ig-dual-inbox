const { app, BaseWindow, WebContentsView, ipcMain, Menu, nativeTheme } = require('electron');
const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const os = require('os');
const path = require('path');

const execFileAsync = promisify(execFile);

nativeTheme.themeSource = 'dark';
Menu.setApplicationMenu(null);

const ACCOUNTS = [
  { id: 'ig-1', label: 'Account 1', handle: 'Primary', initials: 'A1', partition: 'persist:ig-1' },
  { id: 'ig-2', label: 'Account 2', handle: 'Secondary', initials: 'A2', partition: 'persist:ig-2' },
];

const SIDEBAR_WIDTH = 248;
const IG_ORIGIN = 'https://instagram.com';
const INBOX_URL = IG_ORIGIN + '/direct/inbox/?theme=dark';
const STORY_URL = IG_ORIGIN + '/';
const MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

let win;
let sidebar;
let defaultUA = '';
let activeId = ACCOUNTS[0].id;
const views = new Map();
const unreadCounts = { 'ig-1': 0, 'ig-2': 0 };
const modes = { 'ig-1': 'inbox', 'ig-2': 'inbox' };

function getStorySize() {
  const [, height] = win.getContentSize();
  const storyH = Math.max(760, Math.min(860, height));
  const storyW = Math.max(460, Math.round((storyH * 9) / 16));
  return { storyW, storyH };
}

function layoutViews() {
  const [width, height] = win.getContentSize();
  const availW = Math.max(0, width - SIDEBAR_WIDTH);
  const { storyW, storyH } = getStorySize();
  for (const [id, view] of views.entries()) {
    view.setVisible(id === activeId);
    if (false) {
      view.setBounds({
        x: SIDEBAR_WIDTH + Math.floor((availW - storyW) / 2),
        y: Math.max(0, Math.floor((height - storyH) / 2)),
        width: storyW,
        height: storyH,
      });
    } else {
      view.setBounds({ x: SIDEBAR_WIDTH, y: 0, width: availW, height });
    }
  }
}

function updateBadge() {
  const total = Object.values(unreadCounts).reduce((sum, n) => sum + n, 0);
  if (process.platform === 'darwin' && app.dock) {
    app.dock.setBadge(total > 0 ? String(total) : '');
  }
  win.setTitle(total > 0 ? `(${total}) IG Dual Inbox` : 'IG Dual Inbox');
}

function pushState() {
  if (!sidebar) return;
  sidebar.webContents.send('state', {
    activeId,
    unreadCounts,
    activeMode: modes[activeId],
    accounts: ACCOUNTS,
  });
}

function sendStoryStatus(text, isError = false) {
  if (!sidebar) return;
  sidebar.webContents.send('story-status', { text, isError });
}

async function writeSessionCookies(session, outFile) {
  const cookies = await session.cookies.get({ domain: 'instagram.com' });
  const out = ['# Netscape HTTP Cookie File'];
  for (const c of cookies) {
    const domain = c.domain.startsWith('.') ? c.domain : '.' + c.domain;
    const expiry = c.expirationDate ? Math.floor(c.expirationDate) : 0;
    out.push([domain, 'TRUE', c.path || '/', c.secure ? 'TRUE' : 'FALSE', expiry, c.name, c.value].join('\t'));
  }
  fs.writeFileSync(outFile, out.join('\n') + '\n');
}

async function downloadVideo(rawUrl, session) {
  const parsed = new URL(rawUrl.trim());
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Use an http:// or https:// video URL.');
  }
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-story-'));
  const isDirect = /\.(mp4|mov|webm|m4v)(\?|$)/i.test(parsed.pathname + parsed.search);
  if (isDirect) {
    const res = await fetch(parsed.toString());
    if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
    const outPath = path.join(workDir, 'story' + (path.extname(parsed.pathname) || '.mp4'));
    fs.writeFileSync(outPath, Buffer.from(await res.arrayBuffer()));
    return outPath;
  }
  const cookieFile = path.join(workDir, 'cookies.txt');
  if (session) await writeSessionCookies(session, cookieFile);
  const localYtDlp = path.join(os.homedir(), '.local/bin/yt-dlp');
  const ytBin = fs.existsSync(localYtDlp) ? localYtDlp : 'yt-dlp';
  await execFileAsync(ytBin, [
    '-f', 'bv*[vcodec^=avc1][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b',
    '--cookies', cookieFile,
    '--no-warnings',
    '--max-filesize', '50M',
    '-o', path.join(workDir, 'story.%(ext)s'),
    parsed.toString(),
  ]);
  const file = fs.readdirSync(workDir).find((f) => f.startsWith('story.'));
  if (!file) throw new Error('No video file was downloaded.');
  return path.join(workDir, file);
}

async function extractPosterFrame(videoPath) {
  const jpgPath = videoPath.replace(/\.[^.]+$/, '') + '-frame.jpg';
  await execFileAsync('ffmpeg', [
    '-y', '-i', videoPath, '-frames:v', '1',
    '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920',
    jpgPath,
  ]);
  return jpgPath;
}

async function setMobileMetrics(wc, enabled) {
  const dbg = wc.debugger;
  if (!dbg.isAttached()) dbg.attach('1.3');
  if (enabled) {
    const { storyW, storyH } = getStorySize();
    await dbg.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: storyW,
      height: storyH,
      deviceScaleFactor: 1,
      mobile: true,
      screenWidth: storyW,
      screenHeight: storyH,
      screenOrientation: { type: 'portraitPrimary', angle: 0 },
    });
    await dbg.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true });
  } else {
    await dbg.sendCommand('Emulation.clearDeviceMetricsOverride').catch(() => {});
    await dbg.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
  }
}

async function clickYourStoryTrigger(wc) {
  await new Promise((r) => setTimeout(r, 1200));
  await wc.executeJavaScript(`(() => {
    const candidates = Array.from(document.querySelectorAll('a, button, [role=button], svg'));
    for (const el of candidates) {
      const label = (
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.innerText ||
        ''
      ).trim().toLowerCase();
      if (label === 'new post' || label === 'create') {
        const clickable = el.closest('a, button, [role=button]') || el;
        clickable.click();
        return true;
      }
    }
    return false;
  })();`).catch(() => {});
  await new Promise((r) => setTimeout(r, 800));
  await wc.executeJavaScript(`(() => {
    const items = Array.from(document.querySelectorAll('a, button, [role=menuitem], [role=button], span, div'));
    const postItem = items.find((el) => {
      if (el.childElementCount > 1) return false;
      const t = (el.innerText || el.textContent || '').trim().toLowerCase();
      return t === 'post' || t === 'reel';
    });
    if (postItem) (postItem.closest('a, button, [role=menuitem], [role=button]') || postItem).click();
  })();`).catch(() => {});
}

async function attachFileToStoryInput(wc, filePath) {
  await wc.executeJavaScript(`(() => {
    if (!window.__igFileClickPatched) {
      window.__igFileClickPatched = true;
      const origClick = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        if (this.type === 'file') {
          window.__igLastFileInput = this;
          if (!this.isConnected) {
            this.style.display = 'none';
            document.body.appendChild(this);
          }
          return;
        }
        return origClick.apply(this, arguments);
      };
    }
    window.__igLastFileInput = null;
  })();`).catch(() => {});

  await clickYourStoryTrigger(wc);

  let found = false;
  for (let i = 0; i < 20; i++) {
    found = await wc.executeJavaScript(`(() => {
      const dialog = document.querySelector('[role=dialog]');
      const el = (dialog && dialog.querySelector('input[type=file]')) || window.__igLastFileInput || Array.from(document.querySelectorAll('input[type=file]')).pop();
      if (!el) return false;
      window.__igLastFileInput = el;
      el.setAttribute('accept', 'video/mp4,video/*');
      el.setAttribute('data-ig-story-target', '1');
      return true;
    })();`).catch(() => false);
    if (found) break;
    await new Promise((r) => setTimeout(r, 400));
  }
  if (!found) return false;

  let uploadPath = filePath;
  if (!/\.mp4$/i.test(filePath)) {
    const mp4Path = filePath.replace(/\.[^.]+$/, '') + '-ig.mp4';
    await execFileAsync('ffmpeg', [
      '-y', '-i', filePath,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-movflags', '+faststart',
      mp4Path,
    ]);
    uploadPath = mp4Path;
  }

  const dbg = wc.debugger;
  if (!dbg.isAttached()) dbg.attach('1.3');
  const { root } = await dbg.sendCommand('DOM.getDocument', { depth: -1 });
  const { nodeId } = await dbg.sendCommand('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: '[role=dialog] input[type="file"], input[data-ig-story-target="1"]',
  });
  if (!nodeId) return false;

  await dbg.sendCommand('DOM.setFileInputFiles', { nodeId, files: [uploadPath] });
  await wc.executeJavaScript(`(() => {
    const el = window.__igLastFileInput || document.querySelector('input[data-ig-story-target="1"]');
    if (el) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })();`).catch(() => {});
  return true;
}

async function clickAddToStory(wc) {
  await new Promise((r) => setTimeout(r, 1500));
  for (let step = 0; step < 3; step++) {
    for (let i = 0; i < 20; i++) {
      const label = await wc.executeJavaScript(`(() => {
        const targets = ['ok', 'next', 'share'];
        const els = Array.from(document.querySelectorAll('button, [role=button]'));
        for (const t of targets) {
          const btn = els.find((el) => {
            const r = el.getBoundingClientRect();
            if (r.width < 24 || r.height < 20) return false;
            const txt = (el.innerText || el.getAttribute('aria-label') || '').trim().toLowerCase();
            return txt === t;
          });
          if (btn) {
            btn.click();
            return t;
          }
        }
        return null;
      })();`).catch(() => null);
      if (label === 'share') return 'share';
      if (label) break;
      await new Promise((r) => setTimeout(r, 700));
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  return null;
}

function createWindow() {
  win = new BaseWindow({
    width: 1320,
    height: 840,
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    title: 'IG Dual Inbox',
  });

  sidebar = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'sidebar-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  defaultUA = sidebar.webContents.getUserAgent();

  win.contentView.addChildView(sidebar);
  sidebar.setBounds({ x: 0, y: 0, width: SIDEBAR_WIDTH, height: 840 });
  sidebar.webContents.loadFile(path.join(__dirname, 'sidebar.html'));
  sidebar.webContents.once('did-finish-load', pushState);

  for (const acc of ACCOUNTS) {
    const view = new WebContentsView({
      webPreferences: {

partition: acc.partition,
preload: path.join(__dirname, 'ig-preload.js'),
contextIsolation: true,
nodeIntegration: false,
additionalArguments: ['--account-id=' + acc.id],
},
});
win.contentView.addChildView(view);
view.webContents.loadURL(INBOX_URL);
view.webContents.on('before-input-event', (_e, input) => {
if (input.type === 'keyDown' && (input.control || input.meta)) {
if (input.key === '1' || input.key === '2') {
activeId = ACCOUNTS[Number(input.key) - 1].id;
layoutViews();
pushState();
}
}
});
view.webContents.on("did-finish-load", () => { view.webContents.session.cookies.flushStore().catch(() => {}); });
    views.set(acc.id, view);
}
ipcMain.on('switch-account', (_event, id) => {
if (!views.has(id)) return;
activeId = id;
layoutViews();
pushState();
});
ipcMain.on("open-story", async (_event, videoUrl) => {
    const view = views.get(activeId);
    if (!view) return;
    if (!videoUrl || !videoUrl.trim()) {
      sendStoryStatus("Paste a video link first.", true);
      return;
    }

    try {
      sendStoryStatus("Downloading video...");
      const rawPath = await downloadVideo(videoUrl, view.webContents.session);

      sendStoryStatus("Encoding 9:16 MP4 Story...");
      const storyMp4 = rawPath.replace(/\.[^.]+$/, "") + "-story.mp4";
      await execFileAsync("ffmpeg", [
        "-y", "-i", rawPath, "-t", "59",
        "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2",
        "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-movflags", "+faststart",
        storyMp4,
      ]);
      const thumbJpg = await extractPosterFrame(storyMp4);

      sendStoryStatus("Uploading video Story...");
      const pyBin = path.join(__dirname, ".venv", "bin", "python");
      const igCookies = await view.webContents.session.cookies.get({ domain: "instagram.com", name: "sessionid" });
      const sessionid = igCookies[0] ? igCookies[0].value : "";
      await execFileAsync(
        pyBin,
        [path.join(__dirname, "upload_story.py"), activeId, storyMp4, thumbJpg],
        { env: { ...process.env, IG_SESSIONID: sessionid } }
      );

      sendStoryStatus("Video Story posted!");
    } catch (err) {
      const msg = (err.stderr || err.message || "Story upload failed.").trim().split("\n").pop();
      sendStoryStatus(msg.slice(0, 140), true);
    }
  });

  ipcMain.on('open-inbox', () => {
const view = views.get(activeId);
if (!view) return;
modes[activeId] = 'inbox';
setMobileMetrics(view.webContents, false).catch(() => {});
view.webContents.setUserAgent(defaultUA);
view.webContents.loadURL(INBOX_URL);
layoutViews();
sendStoryStatus('');
pushState();
});
ipcMain.on('unread-update', (_event, { id, count }) => {
unreadCounts[id] = count;
updateBadge();
pushState();
});
win.on('resize', () => {
const [, height] = win.getContentSize();
sidebar.setBounds({ x: 0, y: 0, width: SIDEBAR_WIDTH, height });
layoutViews();
});
layoutViews();
}
app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
if (process.platform !== 'darwin') app.quit();
});
