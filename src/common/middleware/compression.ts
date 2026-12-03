import { Request, Response, NextFunction } from 'express';
import zlib from 'zlib';

const MIN_COMPRESS_BYTES = 1024;

/**
 * Lightweight gzip compression middleware for JSON/text API responses >= 1 KB.
 * Uses Node's built-in zlib without adding external dependencies.
 */
export function compressionMiddleware(req: Request, res: Response, next: NextFunction): void {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);

  res.json = ((body: unknown) => {
    if (res.headersSent) {
      return originalJson(body);
    }

    const serialized = JSON.stringify(body);
    if (!serialized || Buffer.byteLength(serialized, 'utf8') < MIN_COMPRESS_BYTES) {
      return originalJson(body);
    }

    const compressed = zlib.gzipSync(Buffer.from(serialized, 'utf8'), { level: 6 });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Length', String(compressed.length));
    return res.send(compressed);
  }) as any;

  next();
}
