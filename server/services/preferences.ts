/**
 * The signed-in member's display preferences (ADR 0013): for now, how their
 * Book detail page is laid out. Every member, child or parent, changes only
 * their own; the preferences are kept on the member and travel in backups.
 */
import type { Preferences } from '../../shared/index.ts';
import { nowIso, type AppContext } from '../context.ts';
import { notFound } from '../http/errors.ts';
import { findMember, setMemberBookLayout, type MemberRow } from '../repositories/members.ts';

export function preferencesOf(member: MemberRow): Preferences {
  return { bookLayout: member.bookLayout };
}

/** Saves the member's preferences and returns them as stored. */
export function savePreferences(
  ctx: AppContext,
  member: MemberRow,
  input: Preferences,
): Preferences {
  setMemberBookLayout(ctx.db, member.id, input.bookLayout, nowIso(ctx));
  const saved = findMember(ctx.db, member.id);
  if (!saved) throw notFound('Member');
  return preferencesOf(saved);
}
