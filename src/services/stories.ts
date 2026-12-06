// A student's stories, read and changed through /api/documents as the
// signed-in member (server/essays/stories.ts). Nothing is kept here: every
// screen shows what the server answers. The preview puts its own answers in
// this file's place.

import type { EssayDoc, Story } from '../../shared/essayWorkspace'
import { callDocuments } from './files'

export interface StoryEdit {
  title?: string
  body?: string
  bodyRich?: EssayDoc
  /** When the copy being saved was read: a story changed since is not laid over. */
  updatedAt?: string
}

export interface StoriesBackend {
  list(studentId: string): Promise<Story[]>
  get(storyId: string): Promise<Story>
  add(studentId: string, story: { title: string; body?: string; bodyRich?: EssayDoc; studentCanSee?: boolean }): Promise<Story>
  edit(storyId: string, edit: StoryEdit): Promise<Story>
  /** Keeps a story the assistant suggested. */
  keep(storyId: string): Promise<Story>
  /** Drops a suggestion, or removes a counselor's story. */
  drop(storyId: string): Promise<void>
  /** Whether the student can see it. */
  show(storyId: string, studentCanSee: boolean): Promise<Story>
}

const server: StoriesBackend = {
  list: (studentId) => callDocuments<Story[]>('stories_list', { studentId }),
  get: (storyId) => callDocuments<Story>('story_get', { storyId }),
  add: (studentId, story) => callDocuments<Story>('story_add', { studentId, ...story }),
  edit: (storyId, edit) => callDocuments<Story>('story_edit', { storyId, ...edit }),
  keep: (storyId) => callDocuments<Story>('story_keep', { storyId }),
  drop: async (storyId) => void (await callDocuments('story_drop', { storyId })),
  show: (storyId, studentCanSee) => callDocuments<Story>('story_show', { storyId, studentCanSee }),
}

let backend: StoriesBackend = server
export const storiesBackend = (): StoriesBackend => backend
export function setStoriesBackend(next: StoriesBackend): void {
  backend = next
}

/** A student's stories, or none when they cannot be read (before the migration, or offline). Never throws. */
export async function readStories(studentId: string): Promise<Story[]> {
  try {
    return await backend.list(studentId)
  } catch {
    return []
  }
}
