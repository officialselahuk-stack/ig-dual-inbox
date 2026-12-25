const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('inboxAPI', {
  switchAccount: (id) => ipcRenderer.send('switch-account', id),
  openStory: (videoUrl) => ipcRenderer.send('open-story', videoUrl),
  openInbox: () => ipcRenderer.send('open-inbox'),
  onState: (cb) => ipcRenderer.on('state', (_e, state) => cb(state)),
  onStoryStatus: (cb) => ipcRenderer.on('story-status', (_e, status) => cb(status)),
});
