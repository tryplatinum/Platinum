// A counselor's own profile, read on the server for the features that write
// in their voice. It is read as the caller (the client identify() returned), so
// row level security hands back that person's row and nobody else's; the query
// names their firm and user id as well.
//
// Never an error: no row, no table (the migration not pushed) or a failed read
// all answer with an empty profile, and the caller carries on without one.

import { readLearned, readStated, type LearnedShape, type StatedShape } from '../shared/profile.js'
import type { Caller } from './supabase.js'

export interface ServerProfile {
  stated: StatedShape
  learned: LearnedShape
}

export const emptyServerProfile = (): ServerProfile => ({ stated: readStated(undefined), learned: {} })

/** What this counselor told the assistant and what the app counted about how they work. */
export async function readProfile(caller: Pick<Extract<Caller, { ok: true }>, 'client' | 'firmId' | 'userId'>): Promise<ServerProfile> {
  try {
    const { data, error } = await caller.client.from('counselor_profiles').select('stated, learned').eq('firm_id', caller.firmId).eq('user_id', caller.userId).maybeSingle()
    if (error || !data) return emptyServerProfile()
    return { stated: readStated(data.stated), learned: readLearned(data.learned) }
  } catch {
    return emptyServerProfile()
  }
}
