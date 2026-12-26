// Small in-memory stand-in for the parts of the `mongodb` driver server/db.js
// uses, so the real server can be tested without a database. Unsupported
// operators throw instead of silently matching.
const Module = require('module');
const { Readable, Writable } = require('stream');

const databases = new Map();

const OPS = {
  $ne: (v, x) => (v ?? null) !== x,
  $in: (v, x) => x.includes(v),
  $gt: (v, x) => v > x,
  $lte: (v, x) => v <= x,
  $exists: (v, x) => (v !== undefined) === x,
};

function matches(doc, query) {
  return Object.entries(query).every(([key, cond]) => {
    if (key === '$or') return cond.some((q) => matches(doc, q));
    const value = key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), doc);
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      return Object.entries(cond).every(([op, x]) => {
        if (!OPS[op]) throw new Error(`fakeMongo: operador ${op} não suportado`);
        return OPS[op](value, x);
      });
    }
    return Array.isArray(value) ? value.includes(cond) : value === cond;
  });
}

function strip(doc, { projection = {} } = {}) {
  if (!doc) return null;
  const { _id, ...rest } = structuredClone(doc);
  return projection._id === 0 ? rest : { _id, ...rest };
}

class Collection {
  constructor() { this.docs = []; }
  async createIndex() {}
  async insertOne(doc) { this.docs.push(structuredClone(doc)); }
  async findOne(query, options) { return strip(this.docs.find((d) => matches(d, query)), options); }
  async updateOne(query, update, { upsert = false } = {}) {
    const unknown = Object.keys(update).find((op) => !['$set', '$setOnInsert', '$max'].includes(op));
    if (unknown) throw new Error(`fakeMongo: ${unknown} não suportado`);
    let doc = this.docs.find((d) => matches(d, query));
    if (!doc && !upsert) return;
    if (!doc) {
      doc = { ...query, ...structuredClone(update.$setOnInsert) };
      this.docs.push(doc);
    }
    Object.assign(doc, structuredClone(update.$set));
    Object.entries(update.$max || {}).forEach(([key, value]) => {
      if (doc[key] === undefined || value > doc[key]) doc[key] = value;
    });
  }
  async updateMany(query, { $set, ...rest }) {
    if (Object.keys(rest).length) throw new Error('fakeMongo: updateMany só entende $set');
    this.docs.filter((d) => matches(d, query)).forEach((d) => Object.assign(d, structuredClone($set)));
  }
  async countDocuments(query) { return this.docs.filter((d) => matches(d, query)).length; }
  async deleteOne(query) {
    const i = this.docs.findIndex((d) => matches(d, query));
    if (i >= 0) this.docs.splice(i, 1);
  }
  async deleteMany(query) { this.docs = this.docs.filter((d) => !matches(d, query)); }
  find(query, options) {
    let rows = this.docs.filter((d) => matches(d, query)).map((d) => strip(d, options));
    return {
      sort(spec) {
        const [key, dir] = Object.entries(spec)[0];
        rows.sort((a, b) => (a[key] - b[key]) * dir);
        return this;
      },
      limit(n) {
        rows = rows.slice(0, n);
        return this;
      },
      toArray: async () => rows,
    };
  }
}

class MongoClient {
  constructor(uri) { this.uri = uri; }
  async connect() {}
  db() {
    if (!databases.has(this.uri)) databases.set(this.uri, new Map());
    const collections = databases.get(this.uri);
    return {
      collection(name) {
        if (!collections.has(name)) collections.set(name, new Collection());
        return collections.get(name);
      },
    };
  }
}

class GridFSBucket {
  constructor(db, { bucketName }) {
    this.files = db.collection(`${bucketName}.files`);
    this.contents = new Map();
  }
  openUploadStream(filename, { metadata }) {
    const chunks = [];
    const bucket = this;
    return new Writable({
      write(chunk, _encoding, done) { chunks.push(chunk); done(); },
      final(done) {
        const data = Buffer.concat(chunks);
        const _id = `f${bucket.contents.size + 1}`;
        bucket.contents.set(_id, data);
        bucket.files.docs.push({ _id, filename, length: data.length, metadata });
        done();
      },
    });
  }
  openDownloadStream(_id) { return Readable.from([this.contents.get(_id)]); }
  async delete(_id) { await this.files.deleteOne({ _id }); }
}

const originalLoad = Module._load;
Module._load = function load(request, ...rest) {
  if (request === 'mongodb') return { MongoClient, GridFSBucket };
  return originalLoad.call(this, request, ...rest);
};

module.exports = { collection: (uri, name) => databases.get(uri).get(name) };
