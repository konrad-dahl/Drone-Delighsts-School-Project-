// Small helpers over node:http: JSON answers, cookies and a size-limited JSON body.

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message ?? code);
    this.status = status;
    this.code = code;
  }
}

const BASE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

/** Answers with JSON. Nothing but the products is cacheable. */
export function sendJson(res, status, body, headers = {}) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, {
    ...BASE_HEADERS,
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    ...headers,
  });
  res.end(payload);
}

/** One cookie by name from the Cookie header, or null. */
export function cookie(req, name) {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) {
      const raw = part.slice(at + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Reads the request body up to `limit` bytes and parses it as a JSON object. */
export function readJson(req, limit) {
  const type = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return Promise.reject(new HttpError(415, "unsupported_media_type", "Send application/json."));
  const declared = Number(req.headers["content-length"] ?? 0);
  if (declared > limit) return Promise.reject(new HttpError(413, "payload_too_large", "The request is too large."));

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let failed = false;
    req.on("data", (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > limit) {
        failed = true;
        reject(new HttpError(413, "payload_too_large", "The request is too large."));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (failed) return;
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(value);
      } catch {
        reject(new HttpError(400, "invalid_json", "The body is not valid JSON."));
      }
    });
    req.on("error", () => {
      if (!failed) reject(new HttpError(400, "invalid_request", "The request could not be read."));
    });
  });
}
