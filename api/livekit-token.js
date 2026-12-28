import { AccessToken } from 'livekit-server-sdk';

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const roomName = String(body.roomName || '').trim();
    const identity = String(body.identity || '').trim();
    const name = String(body.name || identity || 'Jogador').trim();

    if (!roomName || !identity) {
      return res.status(400).json({ error: 'Missing required fields: roomName and identity.' });
    }

    const token = new AccessToken(apiKey, apiSecret, {
      identity,
      name,
      ttl: '6h'
    });

    token.addGrant({
      room: roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true
    });

    const jwt = await token.toJwt();
    return res.status(200).json({
      token: jwt,
      url: livekitUrl
    });
  } catch (err) {
    console.error('Failed to generate LiveKit token:', err);
    return res.status(500).json({ error: 'Failed to generate LiveKit token.' });
  }
}
