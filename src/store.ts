import { openDB, type IDBPDatabase } from 'idb';
import type { EditorPreferences, Project } from './types';
import { DEFAULT_PREFERENCES } from './types';

const DB_NAME = 'scripta-local-v1';
let dbPromise: Promise<IDBPDatabase> | undefined;

function database() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('preferences')) db.createObjectStore('preferences');
      },
    });
  }
  return dbPromise;
}

export async function saveProject(project: Project) {
  const db = await database();
  await db.put('projects', project);
}

export async function getProject(id: string): Promise<Project | undefined> {
  const db = await database();
  return db.get('projects', id);
}

export async function listProjects(): Promise<Project[]> {
  const db = await database();
  const records = (await db.getAll('projects')) as Project[];
  return records.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProject(id: string) {
  const db = await database();
  await db.delete('projects', id);
}

export async function readPreferences(): Promise<EditorPreferences> {
  const db = await database();
  return { ...DEFAULT_PREFERENCES, ...((await db.get('preferences', 'app5')) as Partial<EditorPreferences> | undefined) };
}

export async function savePreferences(value: EditorPreferences) {
  const db = await database();
  await db.put('preferences', value, 'app5');
}
