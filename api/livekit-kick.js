import { RoomServiceClient } from 'livekit-server-sdk';

const DEFAULT_ROOM_NAME = 'abyss-live-lobby1-9x7k';

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function normalizeRole(rawRole) {
  const role = String(rawRole || 'user').trim().toLowerCase();
  if (role === 'admin' || role === 'mod') return role;
  return 'user';
}

export default async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const livekitUrl = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;

  if (!livekitUrl || !apiKey || !apiSecret) {
    return res.status(500).json({ error: 'LiveKit environment variables are not configured.' });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const supabaseAnonKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    '';
  const authApiKey = supabaseAnonKey || supabaseServiceKey;

  if (!supabaseUrl || !authApiKey) {
    return res.status(500).json({ error: 'Supabase environment variables are not configured.' });
  }

  const authHeader = String(req.headers.authorization || req.headers.Authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const jwt = match ? match[1].trim() : '';

  if (!jwt) {
    return res.status(401).json({ error: 'Missing Authorization Bearer token.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const targetUserId = String(body.targetUserId || '').trim().replace(/^abyss-/, '');
    const roomName = String(body.roomName || '').trim() || DEFAULT_ROOM_NAME;

    if (!targetUserId || !/^[a-zA-Z0-9_-]+$/.test(targetUserId)) {
      return res.status(400).json({ error: 'Missing or invalid required field: targetUserId.' });
    }

    // 1) Valida JWT no Supabase Auth
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${jwt}`,
        apikey: authApiKey
      }
    });

    if (!userRes.ok) {
      return res.status(401).json({ error: 'Invalid or expired auth token.' });
    }

    const userData = await userRes.json();
    const callerId = String(userData?.id || '').trim();
    if (!callerId) {
      return res.status(401).json({ error: 'Unable to resolve authenticated user.' });
    }

    if (callerId === targetUserId) {
      return res.status(400).json({ error: 'Cannot kick yourself.' });
    }

    // 2) Consulta roles em public.profiles e aplica hierarquia
    const dbApiKey = supabaseServiceKey || authApiKey;
    const dbAuthToken = supabaseServiceKey || jwt;
    const profilesRes = await fetch(
      `${supabaseUrl}/rest/v1/profiles?id=in.(${encodeURIComponent(callerId)},${encodeURIComponent(targetUserId)})&select=id,role`,
      {
        headers: {
          apikey: dbApiKey,
          Authorization: `Bearer ${dbAuthToken}`
        }
      }
    );

    if (!profilesRes.ok) {
      console.error('Failed to query profiles:', profilesRes.status);
      return res.status(500).json({ error: 'Failed to verify moderation permissions.' });
    }

    const rows = await profilesRes.json();
    const list = Array.isArray(rows) ? rows : [];
    const callerProf = list.find((r) => String(r?.id) === callerId);
    const callerRole = normalizeRole(callerProf?.role);

    if (callerRole !== 'admin' && callerRole !== 'mod') {
      return res.status(403).json({ error: 'Forbidden: admin or mod role required.' });
    }

    const targetProf = list.find((r) => String(r?.id) === targetUserId);
    const targetRole = normalizeRole(targetProf?.role);
    const canKick = callerRole === 'admin' ? targetRole !== 'admin' : targetRole === 'user';

    if (!canKick) {
      return res.status(403).json({ error: 'Forbidden: insufficient role hierarchy to kick this user.' });
    }

    // 3) Remove participante da sala LiveKit
    const livekitHttpUrl = livekitUrl.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://');
    const roomService = new RoomServiceClient(livekitHttpUrl, apiKey, apiSecret);
    const identity = `abyss-${targetUserId}`;

    try {
      await roomService.removeParticipant(roomName, identity);
      return res.status(200).json({ ok: true, removed: true });
    } catch (lkErr) {
      const msg = String(lkErr?.message || lkErr || '');
      const status = lkErr?.status ?? lkErr?.statusCode;
      if (status === 404 || /participant does not exist|not found/i.test(msg)) {
        return res.status(200).json({ ok: true, removed: false });
      }
      throw lkErr;
    }
  } catch (err) {
    console.error('Failed to kick LiveKit participant:', err);
    return res.status(500).json({ error: 'Failed to kick participant from LiveKit.' });
  }
}
