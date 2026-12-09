const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/*
 * Image uploads (room backgrounds, chat images), stored on local disk under
 * UPLOAD_DIR and served at /api/uploads/<name>. Only PNG, JPEG, GIF and WebP
 * are accepted, recognised by their leading bytes rather than the declared
 * type, so nothing a browser could run as a page is ever stored.
 */

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'));
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const MIME = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const NAME_RE = /^[a-f0-9]{32}\.(png|jpg|gif|webp)$/;

/** The image format of `buf` from its signature, or null. */
const sniffImage = (buf) => {
    if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
    const head = buf.subarray(0, 6).toString('latin1');
    if (head === 'GIF87a' || head === 'GIF89a') return 'gif';
    if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
    return null;
};

/** Store an image; returns its public path, or throws { status, message }. */
const saveImage = async (buf) => {
    if (!Buffer.isBuffer(buf) || !buf.length) throw Object.assign(new Error('No image received'), { status: 400 });
    if (buf.length > MAX_UPLOAD_BYTES) throw Object.assign(new Error('Images can be up to 5 MB'), { status: 413 });
    const ext = sniffImage(buf);
    if (!ext) throw Object.assign(new Error('Only PNG, JPEG, GIF and WebP images are supported'), { status: 415 });

    const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
    await fs.promises.mkdir(UPLOAD_DIR, { recursive: true });
    await fs.promises.writeFile(path.join(UPLOAD_DIR, name), buf, { flag: 'wx' });
    return `/api/uploads/${name}`;
};

/** Express handler body for GET /api/uploads/:name. */
const serveImage = (req, res) => {
    const { name } = req.params;
    if (!NAME_RE.test(name)) return res.status(404).type('text').send('not found');
    res.set({
        'Content-Type': MIME[name.split('.').pop()],
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
    });
    const stream = fs.createReadStream(path.join(UPLOAD_DIR, name));
    stream.on('error', () => {
        if (!res.headersSent) res.status(404).type('text').send('not found');
        else res.destroy();
    });
    stream.pipe(res);
};

module.exports = { UPLOAD_DIR, MAX_UPLOAD_BYTES, sniffImage, saveImage, serveImage };
