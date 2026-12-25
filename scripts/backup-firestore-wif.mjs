import fs from 'node:fs/promises';
import path from 'node:path';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { FieldPath, getFirestore, GeoPoint, Timestamp } from 'firebase-admin/firestore';

const project = process.env.KOIBAKO_BACKUP_PROJECT;
const output = path.resolve(process.env.KOIBAKO_BACKUP_DIR || './backup');
const maxDocs = Number(process.env.KOIBAKO_BACKUP_MAX_DOCS || 45000);
const pageSize = Math.min(Number(process.env.KOIBAKO_BACKUP_PAGE_SIZE || 500), 500);
const orphanGroups = (process.env.KOIBAKO_ORPHAN_COLLECTION_GROUPS || 'chats,views').split(',').map(v => v.trim()).filter(Boolean);

if (project !== 'koibako-production') throw new Error('KOIBAKO_BACKUP_PROJECT must be koibako-production');
if (process.env.KOIBAKO_FIRESTORE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  throw new Error('Service-account credentials are forbidden in the Cloud Shell ADC path.');
}
if (!Number.isInteger(maxDocs) || maxDocs < 1 || maxDocs > 50000) throw new Error('KOIBAKO_BACKUP_MAX_DOCS must be 1..50000');
if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Emulator variables detected; refusing production backup.');

const appName = `koibako-cloudshell-adc-${project}`;
const app = getApps().find(item => item.name === appName) || initializeApp({ projectId: project, credential: applicationDefault() }, appName);
const db = getFirestore(app);
await fs.mkdir(output, { recursive: true });
const paths = new Set();
const documents = [];
let reads = 0;

function encode(value) {
  if (value === undefined) return { __type: 'undefined' };
  if (value instanceof Timestamp) return { __type: 'timestamp', value: value.toDate().toISOString() };
  if (value instanceof GeoPoint) return { __type: 'geopoint', latitude: value.latitude, longitude: value.longitude };
  if (value?.constructor?.name === 'DocumentReference' && typeof value.path === 'string') return { __type: 'reference', value: value.path };
  if (Buffer.isBuffer(value)) return { __type: 'bytes', value: value.toString('base64') };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]));
  return value;
}

function addDocument(doc) {
  if (paths.has(doc.ref.path)) return;
  paths.add(doc.ref.path);
  documents.push({ path: doc.ref.path, data: encode(doc.data()) });
}

async function readPaged(query, label) {
  let cursor = null;
  const docs = [];
  while (true) {
    if (reads >= maxDocs) throw new Error(`READ_LIMIT_REACHED before ${label}; read limit=${maxDocs}`);
    let page = query.orderBy(FieldPath.documentId()).limit(Math.min(pageSize, maxDocs - reads));
    if (cursor) page = page.startAfter(cursor);
    const snapshot = await page.get();
    reads += snapshot.size;
    for (const doc of snapshot.docs) { addDocument(doc); docs.push(doc); }
    if (snapshot.empty || snapshot.size < pageSize) break;
    cursor = snapshot.docs[snapshot.docs.length - 1];
  }
  return docs;
}

async function walkCollection(collectionRef) {
  const docs = await readPaged(collectionRef, collectionRef.path);
  for (const doc of docs) for (const child of await doc.ref.listCollections()) await walkCollection(child);
}

for (const collection of await db.listCollections()) await walkCollection(collection);
for (const collectionId of orphanGroups) await readPaged(db.collectionGroup(collectionId), `collectionGroup:${collectionId}`);

const ndjson = documents.map(row => JSON.stringify(row)).join('\n') + (documents.length ? '\n' : '');
await fs.writeFile(path.join(output, 'firestore.ndjson'), ndjson, { mode: 0o600 });
await fs.writeFile(path.join(output, 'manifest.json'), JSON.stringify({
  project, createdAt: new Date().toISOString(), documentCount: documents.length, firestoreReads: reads,
  maxDocs, includesOrphanSubcollections: true, orphanCollectionGroups: orphanGroups,
  authExportRequired: true, format: 'koibako-firestore-ndjson-v1'
}, null, 2) + '\n', { mode: 0o600 });
console.log(`Firestore backup written: ${documents.length} unique documents; reads=${reads}; limit=${maxDocs}`);
