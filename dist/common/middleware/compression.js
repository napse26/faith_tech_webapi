"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.compressionMiddleware = compressionMiddleware;
const zlib_1 = __importDefault(require("zlib"));
const MIN_COMPRESS_BYTES = 1024;
/**
 * Lightweight gzip compression middleware for JSON/text API responses >= 1 KB.
 * Uses Node's built-in zlib without adding external dependencies.
 */
function compressionMiddleware(req, res, next) {
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (!acceptEncoding.includes('gzip')) {
        next();
        return;
    }
    const originalJson = res.json.bind(res);
    res.json = ((body) => {
        if (res.headersSent) {
            return originalJson(body);
        }
        const serialized = JSON.stringify(body);
        if (!serialized || Buffer.byteLength(serialized, 'utf8') < MIN_COMPRESS_BYTES) {
            return originalJson(body);
        }
        const compressed = zlib_1.default.gzipSync(Buffer.from(serialized, 'utf8'), { level: 6 });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.length));
        return res.send(compressed);
    });
    next();
}
