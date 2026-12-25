// Small in-memory stand-in for the parts of the `mongodb` driver server/db.js
// uses, so the real server can be tested without a database. Unsupported
// operators throw instead of silently matching.
const Module = require('module');

const databases = new Map();

const OPS = {
  $ne: (v, x) => (v ?? null) !== x,
  $in: (v, x) => x.includes(v),
  $gt: (v, x) => v > x,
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

function strip(doc) {
  if (!doc) return null;
  const { _id, ...rest } = structuredClone(doc);
  return rest;
}

class Collection {
  constructor() { this.docs = []; }
  async createIndex() {}
  async insertOne(doc) { this.docs.push(structuredClone(doc)); }
  async findOne(query) { return strip(this.docs.find((d) => matches(d, query))); }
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
  async countDocuments(query) { return this.docs.filter((d) => matches(d, query)).length; }
  async deleteOne(query) {
    const i = this.docs.findIndex((d) => matches(d, query));
    if (i >= 0) this.docs.splice(i, 1);
  }
  async deleteMany(query) { this.docs = this.docs.filter((d) => !matches(d, query)); }
  find(query) {
    let rows = this.docs.filter((d) => matches(d, query)).map(strip);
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

const originalLoad = Module._load;
Module._load = function load(request, ...rest) {
  if (request === 'mongodb') return { MongoClient, GridFSBucket: class {} };
  return originalLoad.call(this, request, ...rest);
};

module.exports = { collection: (uri, name) => databases.get(uri).get(name) };
