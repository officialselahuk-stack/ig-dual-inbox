export default async function handler(req, res) {
  const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const adminToken = process.env.DASHBOARD_TOKEN || '';

  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({ error: 'Missing Supabase environment variables.' });
  }

  if (adminToken && req.headers.authorization !== `Bearer ${adminToken}`) {
    return res.status(401).json({ error: 'Unauthorized: check your Dashboard token.' });
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };

  if (req.method === 'GET') {
    const accountFilter = req.query && req.query.account;
    const filterClause = ['ig-1', 'ig-2'].includes(accountFilter)
      ? `&account_id=eq.${accountFilter}`
      : '';
    const r = await fetch(
      `${supabaseUrl}/rest/v1/story_jobs?select=id,account_id,video_url,status,message,created_at,updated_at${filterClause}&order=created_at.desc&limit=30`,
      { headers }
    );
    const data = await r.json();
    return res.status(r.status).json(data);
  }

  if (req.method === 'POST') {
    const { accountId, videoUrl } = req.body || {};
    if (!['ig-1', 'ig-2'].includes(accountId)) {
      return res.status(400).json({ error: 'Pick Account 1 (ig-1) or Account 2 (ig-2).' });
    }
    const cleanUrl = String(videoUrl || '').trim();
    try {
      const parsed = new URL(cleanUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Invalid protocol');
      }
    } catch {
      return res.status(400).json({ error: 'Enter a valid http:// or https:// video URL.' });
    }

    const r = await fetch(`${supabaseUrl}/rest/v1/story_jobs`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'return=representation' },
      body: JSON.stringify({
        account_id: accountId,
        video_url: cleanUrl,
        status: 'pending',
        message: 'Waiting for worker...',
      }),
    });
    const data = await r.json();
    return res.status(r.status).json(Array.isArray(data) ? data[0] : data);
  }

  if (req.method === 'PATCH') {
    const { id } = req.body || {};
    if (!id || typeof id !== 'string') {
      return res.status(400).json({ error: 'Missing job id.' });
    }
    const r = await fetch(
      `${supabaseUrl}/rest/v1/story_jobs?id=eq.${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=representation' },
        body: JSON.stringify({
          status: 'pending',
          message: 'Re-queued for retry...',
          updated_at: new Date().toISOString(),
        }),
      }
    );
    const data = await r.json();
    return res.status(r.status).json(Array.isArray(data) ? data[0] : data);
  }

  if (req.method === 'DELETE') {
    const id = (req.query && req.query.id) || (req.body && req.body.id);
    if (!id || typeof id !== 'string') {
      return res.status(400).json({ error: 'Missing job id.' });
    }
    const r = await fetch(
      `${supabaseUrl}/rest/v1/story_jobs?id=eq.${encodeURIComponent(id)}`,
      { method: 'DELETE', headers }
    );
    return res.status(r.ok ? 200 : r.status).json({ deleted: r.ok });
  }

  return res.status(405).json({ error: 'Method not allowed.' });
}
