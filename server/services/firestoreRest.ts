import { getFirebaseRuntimeIds } from '../middleware/auth.ts';

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

interface FirestoreDocumentResponse {
  name: string;
  fields?: Record<string, FirestoreValue>;
}

export class ServerTimestampSentinel {
  readonly __isServerTimestamp = true;
}

export const SERVER_TIMESTAMP = new ServerTimestampSentinel();

export class DeleteFieldSentinel {
  readonly __isDeleteField = true;
}

export const DELETE_FIELD = new DeleteFieldSentinel();

function decodeValue(val: FirestoreValue): unknown {
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) return (val.arrayValue.values ?? []).map(decodeValue);
  if ('mapValue' in val) {
    const obj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      obj[k] = decodeValue(v);
    }
    return obj;
  }
  return null;
}

export function encodeValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { doubleValue: 0 };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => encodeValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    return {
      mapValue: {
        fields: encodeFields(val as Record<string, unknown>),
      },
    };
  }
  return { stringValue: String(val) };
}

export function encodeFields(data: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, val] of Object.entries(data)) {
    if (
      val === undefined ||
      val instanceof ServerTimestampSentinel ||
      val instanceof DeleteFieldSentinel
    ) {
      continue;
    }
    fields[key] = encodeValue(val);
  }
  return fields;
}

export function decodeDocument(doc: FirestoreDocumentResponse): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const id = doc.name.split('/').pop() ?? '';
  result._id = id;
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    result[k] = decodeValue(v);
  }
  return result;
}

function baseDbPath(): string {
  const { projectId, databaseId } = getFirebaseRuntimeIds();
  return `projects/${projectId}/databases/${databaseId}`;
}

function baseDocumentsUrl(): string {
  const { projectId, databaseId } = getFirebaseRuntimeIds();
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
}

export async function firestoreGetDoc(
  docPath: string,
  idToken: string
): Promise<Record<string, unknown> | null> {
  const cleanPath = docPath.replace(/^\/+/, '');
  const url = `${baseDocumentsUrl()}/${cleanPath}`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${idToken}`,
      Accept: 'application/json',
    },
  });

  if (response.status === 404 || response.status === 403) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`Firestore REST get failed (${response.status})`);
  }
  const json = (await response.json()) as FirestoreDocumentResponse;
  return decodeDocument(json);
}

export async function firestoreRunQuery(
  structuredQuery: Record<string, unknown>,
  idToken: string,
  parentSubPath = ''
): Promise<Array<Record<string, unknown>>> {
  const parent = parentSubPath
    ? `${baseDocumentsUrl()}/${parentSubPath.replace(/^\/+/, '')}`
    : baseDocumentsUrl();
  const url = `${parent}:runQuery`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Firestore REST query failed (${response.status}): ${errText}`);
  }

  const rows = (await response.json()) as Array<{ document?: FirestoreDocumentResponse }>;
  return rows
    .filter((row): row is { document: FirestoreDocumentResponse } => Boolean(row.document))
    .map((row) => decodeDocument(row.document));
}

export interface FirestoreBatchOp {
  type: 'set' | 'update' | 'delete';
  docPath: string;
  data?: Record<string, unknown>;
  arrayUnion?: Record<string, unknown[]>;
  arrayRemove?: Record<string, unknown[]>;
}

export async function firestoreCommitWrites(
  operations: FirestoreBatchOp[],
  idToken: string
): Promise<void> {
  if (operations.length === 0) return;
  const dbPath = baseDbPath();
  const url = `${baseDocumentsUrl()}:commit`;

  // Firestore commit accepts up to 500 writes per request; chunk at 400 safely.
  for (let i = 0; i < operations.length; i += 400) {
    const chunk = operations.slice(i, i + 400);
    const writes = chunk.map((op) => {
      const cleanPath = op.docPath.replace(/^\/+/, '');
      const fullName = `${dbPath}/documents/${cleanPath}`;

      if (op.type === 'delete') {
        return { delete: fullName };
      }

      const rawData = op.data ?? {};
      const updateTransforms: Array<Record<string, unknown>> = [];
      const fieldPaths: string[] = [];

      for (const [key, val] of Object.entries(rawData)) {
        if (val === undefined) continue;
        if (val instanceof DeleteFieldSentinel) {
          if (op.type === 'update') {
            fieldPaths.push(key);
          }
          continue;
        }
        fieldPaths.push(key);
        if (val instanceof ServerTimestampSentinel) {
          updateTransforms.push({
            fieldPath: key,
            setToServerValue: 'REQUEST_TIME',
          });
        }
      }

      for (const [key, items] of Object.entries(op.arrayUnion ?? {})) {
        if (!Array.isArray(items) || items.length === 0) continue;
        updateTransforms.push({
          fieldPath: key,
          appendMissingElements: {
            values: items.map((item) => encodeValue(item)),
          },
        });
      }

      for (const [key, items] of Object.entries(op.arrayRemove ?? {})) {
        if (!Array.isArray(items) || items.length === 0) continue;
        updateTransforms.push({
          fieldPath: key,
          removeAllFromArray: {
            values: items.map((item) => encodeValue(item)),
          },
        });
      }

      const writeObj: Record<string, unknown> = {
        update: {
          name: fullName,
          fields: encodeFields(rawData),
        },
      };

      if (op.type === 'update') {
        writeObj.updateMask = { fieldPaths };
        writeObj.currentDocument = { exists: true };
      }

      if (updateTransforms.length > 0) {
        writeObj.updateTransforms = updateTransforms;
      }

      return writeObj;
    });

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ writes }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Firestore REST commit failed (${response.status}): ${errText}`);
    }
  }
}
