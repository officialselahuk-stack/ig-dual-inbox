async function callConvex(kind, path, args) {
  const baseUrl = (process.env.CONVEX_URL || '').replace(/\/+$/, '');
  const secret = process.env.CONVEX_API_SECRET || '';
  if (!baseUrl || !secret) {
    throw new Error('Missing CONVEX_URL or CONVEX_API_SECRET.');
  }
  const r = await fetch(`${baseUrl}/api/${kind}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      path,
      args: { ...args, secret },
      format: 'json',
    }),
  });
  const payload = await r.json().catch(() => ({}));
  if (!r.ok || payload.status === 'error') {
    throw new Error(payload.errorMessage || `Convex HTTP ${r.status}`);
  }
  return payload.value;
}

export default async function handler(req, res) {
  const adminToken = process.env.DASHBOARD_TOKEN || '';
  if (adminToken && req.headers.authorization !== `Bearer ${adminToken}`) {
    return res.status(401).json({ error: 'Unauthorized: check your Dashboard token.' });
  }

  try {
    if (req.method === 'GET') {
      const account = req.query && req.query.account;
      const rows = await callConvex('query', 'storyJobs:list', account ? { account } : {});
      return res.status(200).json(rows);
    }

    if (req.method === 'POST') {
      const { accountId, videoUrl } = req.body || {};
      if (!['ig-1', 'ig-2'].includes(accountId)) {
        return res.status(400).json({ error: 'Pick Account 1 (ig-1) or Account 2 (ig-2).' });
      }
      const cleanUrl = String(videoUrl || '').trim();
      const parsed = new URL(cleanUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        return res.status(400).json({ error: 'Enter a valid http:// or https:// video URL.' });
      }
      const created = await callConvex('mutation', 'storyJobs:enqueue', {
        accountId,
        videoUrl: cleanUrl,
      });
      return res.status(201).json(created);
    }

    if (req.method === 'PATCH') {
      const { id } = req.body || {};
      if (!id || typeof id !== 'string') {
        return res.status(400).json({ error: 'Missing job id.' });
      }
      const updated = await callConvex('mutation', 'storyJobs:update', {
        id,
        status: 'pending',
        message: 'Re-queued for retry...',
      });
      return res.status(200).json(updated);
    }

    if (req.method === 'DELETE') {
      const id = (req.query && req.query.id) || (req.body && req.body.id);
      if (!id || typeof id !== 'string') {
        return res.status(400).json({ error: 'Missing job id.' });
      }
      const removed = await callConvex('mutation', 'storyJobs:remove', { id });
      return res.status(200).json(removed);
    }

    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Convex request failed.' });
  }
}
