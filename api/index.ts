import type { IncomingMessage, ServerResponse } from 'node:http';
import { app } from '../backend/src/app';

interface VercelApiRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

const ROUTED_PATH_PARAM = '__vercel_api_path';

/**
 * Vercel rewrites /api/v1/* to this fixed /api function. Restore the original
 * API path before handing the request to Express so its existing routers match.
 */
export default function handler(req: VercelApiRequest, res: ServerResponse) {
  const incoming = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const apiPath = incoming.searchParams.get(ROUTED_PATH_PARAM);

  if (!apiPath || !apiPath.startsWith('/api/v1/')) {
    res.statusCode = 404;
    res.end('Not found');
    return;
  }

  incoming.searchParams.delete(ROUTED_PATH_PARAM);
  const query = incoming.searchParams.toString();
  req.url = `${apiPath}${query ? `?${query}` : ''}`;

  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
