// Profile photos, covers and group icons. They are stored embedded in the
// person's or group's record; phones get an address to fetch and keep instead.
const crypto = require('crypto');

const IMAGE_PREFIX = /^data:(image\/(?:png|jpeg|gif|webp));base64,/;
const NOT_BASE64 = /[^A-Za-z0-9+/=]/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const SLOTS = { users: ['avatar', 'banner'], groups: ['icon'] };

function imageType(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const [prefix, type] = dataUrl.slice(0, 40).match(IMAGE_PREFIX) || [];
  return prefix && dataUrl.length > prefix.length && !NOT_BASE64.test(dataUrl.slice(prefix.length)) ? type : null;
}

function parseImage(dataUrl) {
  const type = imageType(dataUrl);
  return type && { type, data: Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64') };
}

/** Apps put this straight into their pages, so only known shapes pass. */
function cleanMedia(value) {
  if (!value || typeof value !== 'object') return null;
  if (value.type === 'image') return imageType(value.dataUrl) ? { type: 'image', dataUrl: value.dataUrl } : null;
  if (value.type !== 'initials' && value.type !== 'gradient') return null;
  if (value.color === undefined) return { type: value.type };
  const { color } = value;
  if (!Array.isArray(color) || color.length !== 2 || !color.every((c) => HEX_COLOR.test(c))) return null;
  return { type: value.type, color };
}

function hashOf(dataUrl) {
  return crypto.createHash('sha256').update(dataUrl).digest('hex').slice(0, 32);
}

/** A copy of anything sent to an app, with addresses instead of images. */
function toLight(value) {
  if (Array.isArray(value)) return value.map(toLight);
  if (!value || typeof value !== 'object' || Buffer.isBuffer(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (!item || item.type !== 'image' || !item.dataUrl) return [key, toLight(item)];
    const kind = SLOTS.groups.includes(key) ? 'groups' : 'users';
    return [key, { type: 'image', url: `/media/${kind}/${value.id}/${key}/${hashOf(item.dataUrl)}` }];
  }));
}

module.exports = { SLOTS, parseImage, cleanMedia, hashOf, toLight };
