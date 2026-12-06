import { supabase } from './supabase'
import type { User, Build, Post, Comment, Part } from '@/types'

// ─── Build type normaliser ────────────────────────────────────────────────────
// Legacy seed data used short-form types ('moto'). Normalise to canonical ids.
const BUILD_TYPE_ALIASES: Record<string, string> = {
  moto: 'motorcycles',
  motorcycle: 'motorcycles',
  car: 'cars',
  bike: 'bicycles',
  bicycle: 'bicycles',
  drone: 'drones',
  gaming: 'pc_gaming',
  pc: 'pc_gaming',
  audio: 'audio_hifi',
  hifi: 'audio_hifi',
  keyboard: 'cameras',
  camera: 'cameras',
  guitar: 'guitars',
  printing: '3d_printing',
  outdoor: 'camping',
}
function normBuildType(raw: string | undefined | null): string {
  if (!raw) return ''
  const lower = raw.toLowerCase()
  return BUILD_TYPE_ALIASES[lower] ?? lower
}

// ─── Mappers ─────────────────────────────────────────────────────────────────

function mapProfile(row: any): User {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url ?? '',
    bio: row.bio ?? undefined,
    location: row.location ?? undefined,
    instagramHandle: row.instagram_handle ?? undefined,
    youtubeHandle: row.youtube_handle ?? undefined,
    websiteUrl: row.website_url ?? undefined,
    websiteTitle: row.website_title ?? undefined,
    proTier: row.is_pro ? '1' : '0',
    affiliateDisclosureDismissed: '0',
    createdAt: row.created_at,
    topBuildIds: Array.isArray(row.top_build_ids) ? row.top_build_ids : [],
  }
}

function mapBuild(row: any): Build {
  return {
    id: row.id,
    userId: row.user_id,
    year: row.year ?? 0,
    make: row.make,
    model: row.model,
    nickname: row.nickname ?? '',
    slug: row.slug ?? `${row.make}-${row.model}`.toLowerCase().replace(/\s+/g, '-'),
    coverPhotoUrl: row.cover_photo_url ?? '',
    tags: '[]',
    followerCount: row.follower_count ?? 0,
    tagVisibility: '{}',
    status: row.status ?? 'active',
    archivedPublic: '0',
    buildType: normBuildType(row.build_type),
    createdAt: row.created_at,
    username: row.profiles?.username,
    displayName: row.profiles?.display_name,
    avatarUrl: row.profiles?.avatar_url ?? '',
    ownerIsPro: row.profiles?.is_pro ?? false,
    partCount: row.parts?.[0]?.count ?? 0,
    postCount: row.posts?.[0]?.count ?? 0,
  }
}

function mapPost(row: any): Post {
  return {
    id: row.id,
    buildId: row.build_id ?? '',
    userId: row.user_id,
    photos: JSON.stringify(row.photos ?? []),
    caption: row.caption ?? '',
    taggedPartIds: JSON.stringify(row.tagged_part_ids ?? []),
    linkedProducts: JSON.stringify(row.linked_products ?? []),
    likeCount: row.like_count ?? 0,
    commentCount: row.comment_count ?? 0,
    isPinned: !!(row.is_pinned),
    createdAt: row.created_at,
    username: row.profiles?.username,
    displayName: row.profiles?.display_name,
    avatarUrl: row.profiles?.avatar_url ?? '',
    buildNickname: row.builds?.nickname,
    buildSlug: row.builds?.slug,
    buildYear: row.builds?.year,
    buildMake: row.builds?.make,
    buildModel: row.builds?.model,
    buildCoverPhotoUrl: row.builds?.cover_photo_url,
    buildType: normBuildType(row.builds?.build_type),
    isPro: !!(row.profiles?.is_pro),
  }
}

// ─── Profile queries ─────────────────────────────────────────────────────────

export async function fetchProfile(userId: string): Promise<User | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single()
  if (error || !data) return null
  return mapProfile(data)
}

export async function fetchProfileByUsername(username: string): Promise<User | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('username', username)
    .single()
  if (error || !data) return null
  return mapProfile(data)
}

export async function updateProfile(userId: string, updates: {
  display_name?: string
  bio?: string
  avatar_url?: string
  location?: string
  instagram_handle?: string
  youtube_handle?: string
  website_url?: string | null
  website_title?: string | null
  build_style?: string
}): Promise<User | null> {
  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', userId)
    .select()
    .single()
  if (error) throw error
  if (!data) return null
  return mapProfile(data)
}

// ─── Build queries ────────────────────────────────────────────────────────────

export async function fetchUserBuilds(userId: string): Promise<Build[]> {
  const { data, error } = await supabase
    .from('builds')
    .select('*, profiles!builds_user_id_fkey(username, display_name, avatar_url, is_pro), posts(count), parts(count)')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
  if (error || !data) return []
  return data.map(mapBuild)
}

export async function fetchBuild(username: string, slug: string): Promise<Build | null> {
  const { data, error } = await supabase
    .from('builds')
    .select('*, profiles!inner(username, display_name, avatar_url, is_pro)')
    .eq('profiles.username', username)
    .eq('slug', slug)
    .single()
  if (error || !data) return null
  return mapBuild(data)
}

export async function createBuild(build: {
  user_id: string
  year?: number | null
  make: string
  model: string
  nickname?: string | null
  slug?: string | null
  build_type?: string | null
  cover_photo_url?: string | null
}): Promise<Build | null> {
  const { data, error } = await supabase
    .from('builds')
    .insert(build)
    .select()
    .single()
  if (error || !data) return null
  return mapBuild(data)
}

export async function updateBuild(buildId: string, updates: {
  nickname?: string
  status?: string
  cover_photo_url?: string
}): Promise<void> {
  const patch: Record<string, unknown> = {}
  if (updates.nickname !== undefined) patch.nickname = updates.nickname
  if (updates.status !== undefined) patch.status = updates.status
  if (updates.cover_photo_url !== undefined) patch.cover_photo_url = updates.cover_photo_url
  // Guard: nothing to update
  if (Object.keys(patch).length === 0) return
  // Use .select('id') so we can detect when RLS silently blocks the write
  // (without .select(), Supabase v2 returns { data: null, error: null } on 0 rows updated)
  const { data, error } = await supabase
    .from('builds')
    .update(patch)
    .eq('id', buildId)
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error('Update failed: build not found or permission denied. Please refresh and try again.')
  }
}

// ─── Post queries ─────────────────────────────────────────────────────────────

export async function fetchPost(postId: string): Promise<Post | null> {
  const { data, error } = await supabase
    .from('posts')
    .select('*, profiles!posts_user_id_fkey(username, display_name, avatar_url, is_pro), builds(nickname, slug, year, make, model, cover_photo_url, build_type)')
    .eq('id', postId)
    .single()
  if (error || !data) return null
  return mapPost(data)
}

export async function fetchFeed(limit = 20, offset = 0, excludeUserId?: string): Promise<Post[]> {
  let query = supabase
    .from('posts')
    .select('*, profiles!posts_user_id_fkey(username, display_name, avatar_url, is_pro), builds(nickname, slug, year, make, model, cover_photo_url, build_type)')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)
  if (excludeUserId) query = query.neq('user_id', excludeUserId)
  const { data, error } = await query
  if (error || !data) return []
  return data.map(mapPost)
}

/** Returns true if any followed build has a post newer than sinceIso. */
export async function fetchHasNewFeedPosts(userId: string, sinceIso: string): Promise<boolean> {
  const { data: follows } = await supabase
    .from('build_follows')
    .select('build_id')
    .eq('follower_id', userId)
  const buildIds = (follows ?? []).map((r: any) => r.build_id)
  if (buildIds.length === 0) return false
  const { data } = await supabase
    .from('posts')
    .select('id')
    .in('build_id', buildIds)
    .neq('user_id', userId)
    .gt('created_at', sinceIso)
    .limit(1)
  return (data ?? []).length > 0
}

export async function fetchFollowedFeed(userId: string, limit = 20, excludeUserId?: string): Promise<Post[]> {
  const { data: follows } = await supabase
    .from('build_follows')
    .select('build_id')
    .eq('follower_id', userId)
  const buildIds = (follows ?? []).map((r: any) => r.build_id)
  if (buildIds.length === 0) return []
  let query = supabase
    .from('posts')
    .select('*, profiles!posts_user_id_fkey(username, display_name, avatar_url, is_pro), builds(nickname, slug, year, make, model, cover_photo_url, build_type)')
    .in('build_id', buildIds)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (excludeUserId) query = query.neq('user_id', excludeUserId)
  const { data, error } = await query
  if (error || !data) return []
  return data.map(mapPost)
}

/**
 * Fetch the "For You" feed using the server-side scoring function.
 *
 * The Postgres function `get_for_you_feed` ranks posts by a composite score:
 *   engagement (log-scale) × recency decay
 *   + social signal (mutual followers in network)
 *   + content affinity (build-type interaction history)
 *   + trending spike (recent likes / 24 h)
 *   × follow boost (1.3× for already-followed builds)
 *
 * Each post includes `userFollowsBuild` and `mutualFollowers` so the UI
 * can show a Follow button and social-proof copy on discovery posts.
 */
export async function fetchForYouFeed(userId: string, limit = 40): Promise<Post[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('get_for_you_feed', {
    p_user_id: userId,
    p_limit:   limit,
  })
  if (error || !data) return []
  return (data as any[]).map(row => ({
    id:               row.id,
    buildId:          row.build_id ?? '',
    userId:           row.user_id,
    photos:           JSON.stringify(row.photos ?? []),
    caption:          row.caption ?? '',
    taggedPartIds:    JSON.stringify(row.tagged_part_ids ?? []),
    linkedProducts:   JSON.stringify(row.linked_products ?? []),
    likeCount:        row.like_count ?? 0,
    commentCount:     row.comment_count ?? 0,
    isPinned:         false,   // column not present in live posts table
    createdAt:        row.created_at,
    username:         row.username,
    displayName:      row.display_name,
    avatarUrl:        row.avatar_url ?? '',
    buildNickname:    row.build_nickname,
    buildSlug:        row.build_slug,
    buildYear:        row.build_year,
    buildMake:        row.build_make,
    buildModel:       row.build_model,
    buildCoverPhotoUrl: row.build_cover_photo_url,
    buildType:        normBuildType(row.build_type),
    isPro:            !!(row.is_pro),
    userFollowsBuild: !!(row.user_follows_build),
    mutualFollowers:  row.mutual_followers ?? 0,
  }))
}

export async function fetchUserPosts(userId: string): Promise<Post[]> {
  const { data, error } = await supabase
    .from('posts')
    .select('*, profiles!posts_user_id_fkey(username, display_name, avatar_url, is_pro), builds(nickname, slug, year, make, model, cover_photo_url, build_type)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error || !data) return []
  return data.map(mapPost)
}

export async function createPost(post: {
  user_id: string
  build_id?: string | null
  photos: string[]
  caption?: string | null
  linked_products?: object[]
}): Promise<Post | null> {
  const { data, error } = await supabase
    .from('posts')
    .insert(post)
    .select()
    .single()
  if (error) throw new Error(error.message)
  if (!data) return null
  return mapPost(data)
}

// ─── Like queries ─────────────────────────────────────────────────────────────

export async function toggleLike(userId: string, postId: string, currentlyLiked: boolean) {
  // posts.like_count is maintained by the trg_like_insert / trg_like_delete
  // triggers (see beta-hardening.sql). Never write like_count from the client.
  if (currentlyLiked) {
    const { error } = await supabase.from('likes').delete().eq('user_id', userId).eq('post_id', postId)
    if (error) throw error
  } else {
    const { error } = await supabase.from('likes').insert({ user_id: userId, post_id: postId })
    // Ignore duplicate-key (already liked) so a double-tap is a no-op, not a throw.
    if (error && error.code !== '23505') throw error
  }
}

export async function fetchLikedPostIds(userId: string): Promise<Set<string>> {
  const { data } = await supabase.from('likes').select('post_id').eq('user_id', userId)
  return new Set((data ?? []).map((r: any) => r.post_id))
}

// ─── Follow queries ───────────────────────────────────────────────────────────

export async function fetchFollowingCount(userId: string): Promise<number> {
  const { count } = await supabase
    .from('build_follows')
    .select('*', { count: 'exact', head: true })
    .eq('follower_id', userId)
  return count ?? 0
}

/**
 * Count unique users who follow at least one of a creator's builds.
 * A person who follows 3 builds from the same creator still counts as 1 follower.
 */
export async function fetchCreatorFollowerCount(creatorId: string): Promise<number> {
  // 1. Get all active build IDs for this creator
  const { data: buildRows } = await supabase
    .from('builds')
    .select('id')
    .eq('user_id', creatorId)
    .eq('status', 'active')

  if (!buildRows || buildRows.length === 0) return 0

  const buildIds = buildRows.map((b: any) => b.id)

  // 2. Fetch all follower_ids across those builds
  const { data: follows } = await supabase
    .from('build_follows')
    .select('follower_id')
    .in('build_id', buildIds)

  if (!follows) return 0

  // 3. Deduplicate — one person following multiple builds = 1 creator follower
  return new Set(follows.map((f: any) => f.follower_id)).size
}

export async function fetchCreatorFollowers(creatorId: string): Promise<User[]> {
  // 1. Get all active build IDs for this creator
  const { data: buildRows } = await supabase
    .from('builds')
    .select('id')
    .eq('user_id', creatorId)
    .eq('status', 'active')

  if (!buildRows || buildRows.length === 0) return []

  const buildIds = buildRows.map((b: any) => b.id)

  // 2. Fetch all follower_ids across those builds (deduplicate client-side)
  const { data: follows } = await supabase
    .from('build_follows')
    .select('follower_id')
    .in('build_id', buildIds)

  if (!follows || follows.length === 0) return []

  const uniqueIds = [...new Set(follows.map((f: any) => f.follower_id))]

  // 3. Fetch profiles for those unique follower IDs
  const { data: profiles } = await supabase
    .from('profiles')
    .select('*')
    .in('id', uniqueIds)

  if (!profiles) return []
  return profiles.map(mapProfile)
}

export async function fetchFollowerCount(userId: string): Promise<number> {
  const { count } = await supabase
    .from('follows')
    .select('*', { count: 'exact', head: true })
    .eq('following_id', userId)
  return count ?? 0
}

export async function isFollowing(followerId: string, followingId: string): Promise<boolean> {
  const { data } = await supabase
    .from('follows')
    .select('follower_id')
    .eq('follower_id', followerId)
    .eq('following_id', followingId)
    .single()
  return !!data
}

export async function toggleFollow(followerId: string, followingId: string, currentlyFollowing: boolean) {
  if (currentlyFollowing) {
    const { error } = await supabase.from('follows').delete().eq('follower_id', followerId).eq('following_id', followingId)
    if (error) throw error
  } else {
    const { error } = await supabase.from('follows').insert({ follower_id: followerId, following_id: followingId })
    if (error && error.code !== '23505') throw error
  }
}

// ─── Build follow queries ─────────────────────────────────────────────────────

export async function fetchFollowedBuildIds(userId: string): Promise<Set<string>> {
  const { data } = await supabase.from('build_follows').select('build_id').eq('follower_id', userId)
  return new Set((data ?? []).map((r: any) => r.build_id))
}

export async function fetchFollowedBuilds(userId: string): Promise<Build[]> {
  const { data: follows } = await supabase
    .from('build_follows')
    .select('build_id')
    .eq('follower_id', userId)
  const buildIds = (follows ?? []).map((r: any) => r.build_id)
  if (buildIds.length === 0) return []
  const { data, error } = await supabase
    .from('builds')
    .select('*, profiles!builds_user_id_fkey(username, display_name, avatar_url, is_pro)')
    .in('id', buildIds)
    .eq('status', 'active')
  if (error || !data) return []
  return data.map(mapBuild)
}

export async function toggleBuildFollow(userId: string, buildId: string, currentlyFollowing: boolean): Promise<void> {
  if (currentlyFollowing) {
    const { error } = await supabase.from('build_follows').delete().eq('follower_id', userId).eq('build_id', buildId)
    if (error) throw error
    await supabase.rpc('decrement_build_follower', { bid: buildId })
  } else {
    const { error } = await supabase.from('build_follows').insert({ follower_id: userId, build_id: buildId })
    if (error) throw error
    await supabase.rpc('increment_build_follower', { bid: buildId })
  }
}

// ─── Discover queries ─────────────────────────────────────────────────────────

export async function fetchAllBuilds(limit = 20): Promise<Build[]> {
  const { data, error } = await supabase
    .from('builds')
    .select('*, profiles(username, display_name, avatar_url, is_pro), parts(count)')
    .eq('status', 'active')
    .order('follower_count', { ascending: false })
    .limit(limit)
  if (error || !data) return []
  return data.map(mapBuild)
}

export async function fetchBuildsByIds(ids: string[]): Promise<Build[]> {
  if (!ids.length) return []
  const { data, error } = await supabase
    .from('builds')
    .select('*, profiles(username, display_name, avatar_url, is_pro), parts(count)')
    .in('id', ids)
    .eq('status', 'active')
  if (error || !data) return []
  // Preserve the caller's order
  const map = Object.fromEntries(data.map((r: any) => [r.id, mapBuild(r)]))
  return ids.map(id => map[id]).filter(Boolean) as Build[]
}

export async function updateTopBuildIds(userId: string, ids: string[]): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ top_build_ids: ids })
    .eq('id', userId)
  if (error) throw error
}

export async function fetchAllProfiles(limit = 10, excludeUserId?: string): Promise<User[]> {
  let query = supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (excludeUserId) {
    query = query.neq('id', excludeUserId)
  }
  const { data, error } = await query
  if (error || !data) return []
  return data.map(mapProfile)
}

/**
 * Fetch users ranked by 14-day weighted interaction score:
 *   tag clicks ×10, comments ×5, follows ×3, likes ×2, views ×1
 */
export async function fetchDiscoverUsers(limit = 20, excludeUserId?: string): Promise<User[]> {
  const { data, error } = await (supabase as any).rpc('get_discover_users', {
    p_limit:           limit,
    p_exclude_user_id: excludeUserId ?? null,
  })
  if (error || !data) return []
  return (data as any[]).map(row => mapProfile(row))
}

// ─── Comment queries ──────────────────────────────────────────────────────────

function mapCommentRow(row: any, targetType: 'post' | 'build' = 'post'): Comment {
  return {
    id: row.id,
    body: row.body,
    authorUserId: row.user_id,
    parentId: row.parent_id ?? undefined,
    likes: row.like_count ?? row.likes ?? 0,
    targetType,
    targetId: targetType === 'post' ? row.post_id : row.build_id,
    isPinned: row.is_pinned ? '1' : '0',
    createdAt: row.created_at,
    username: row.profiles?.username,
    displayName: row.profiles?.display_name,
    avatarUrl: row.profiles?.avatar_url ?? '',
    isPro: !!(row.profiles?.is_pro),
  }
}

/** Fetch all comments for a post, including nested replies. */
export async function fetchComments(postId: string): Promise<Comment[]> {
  const { data, error } = await supabase
    .from('comments')
    .select('*, profiles!comments_user_id_fkey(username, display_name, avatar_url, is_pro)')
    .eq('post_id', postId)
    // Note: no build_id filter needed — .eq('post_id') already excludes
    // build-scoped comments (those have post_id = null).
    .order('created_at', { ascending: true })
  if (error || !data) return []
  return data.map((row: any) => mapCommentRow(row, 'post'))
}

/** Fetch all comments scoped to a build (not to any specific post). */
export async function fetchBuildComments(buildId: string): Promise<Comment[]> {
  const { data, error } = await supabase
    .from('comments')
    .select('*, profiles!comments_user_id_fkey(username, display_name, avatar_url, is_pro)')
    .eq('build_id', buildId)
    // No post_id filter needed — .eq('build_id') already scopes to build comments.
    // Filtering on post_id IS NULL can fail if PostgREST schema cache hasn't refreshed.
    .order('created_at', { ascending: true })
  if (error || !data) return []
  return data.map((row: any) => mapCommentRow(row, 'build'))
}

export async function addComment(userId: string, postId: string, body: string, parentId?: string): Promise<Comment> {
  const { data, error } = await supabase
    .from('comments')
    .insert({ user_id: userId, post_id: postId, body, parent_id: parentId ?? null })
    .select('*, profiles!comments_user_id_fkey(username, display_name, avatar_url, is_pro)')
    .single()
  if (error || !data) throw error
  // comment_count is maintained by trg_comment_insert trigger — no manual update needed
  return mapCommentRow(data, 'post')
}

/** Add a comment scoped to a build (not attached to any specific post). */
export async function addBuildComment(userId: string, buildId: string, body: string, parentId?: string): Promise<Comment> {
  const { data, error } = await supabase
    .from('comments')
    .insert({ user_id: userId, build_id: buildId, body, parent_id: parentId ?? null })
    .select('*, profiles!comments_user_id_fkey(username, display_name, avatar_url, is_pro)')
    .single()
  if (error || !data) throw error
  return mapCommentRow(data, 'build')
}

export async function deleteComment(commentId: string, postId?: string): Promise<void> {
  // comment_count is decremented by trg_comment_delete trigger — no manual update needed
  const { error } = await supabase.from('comments').delete().eq('id', commentId)
  if (error) throw error
}

/** Toggle a like on a comment. Returns the new liked state. */
export async function toggleCommentLike(userId: string, commentId: string, currentlyLiked: boolean): Promise<void> {
  if (currentlyLiked) {
    const { error } = await supabase.from('comment_likes').delete().eq('user_id', userId).eq('comment_id', commentId)
    if (error) throw error
  } else {
    const { error } = await supabase.from('comment_likes').insert({ user_id: userId, comment_id: commentId })
    if (error && error.code !== '23505') throw error
  }
}

/** Fetch the comment IDs the user has liked (for a given set of comment IDs). */
export async function fetchLikedCommentIds(userId: string, commentIds: string[]): Promise<Set<string>> {
  if (!commentIds.length) return new Set()
  const { data } = await supabase
    .from('comment_likes')
    .select('comment_id')
    .eq('user_id', userId)
    .in('comment_id', commentIds)
  return new Set((data ?? []).map((r: any) => r.comment_id))
}

// ─── Post mutations ───────────────────────────────────────────────────────────

export async function updatePost(postId: string, updates: {
  caption?: string
  taggedPartIds?: string[]
  isPinned?: boolean
  linked_products?: object[]
  photos?: string[]
}): Promise<void> {
  const patch: Record<string, unknown> = {}
  if (updates.caption !== undefined) patch.caption = updates.caption
  if (updates.taggedPartIds !== undefined) patch.tagged_part_ids = updates.taggedPartIds
  if (updates.isPinned !== undefined) patch.is_pinned = updates.isPinned
  if (updates.linked_products !== undefined) patch.linked_products = updates.linked_products
  if (updates.photos !== undefined) patch.photos = updates.photos
  if (Object.keys(patch).length === 0) return
  const { data, error } = await supabase.from('posts').update(patch).eq('id', postId).select('id')
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error('Update failed: post not found or permission denied.')
  }
}

export async function deletePost(postId: string): Promise<void> {
  const { data, error } = await supabase.from('posts').delete().eq('id', postId).select('id')
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error('Delete failed: post not found or permission denied.')
  }
}

// ─── Notifications ────────────────────────────────────────────────────────────

export type Notification = {
  id: string
  type: 'like' | 'comment' | 'follow' | 'unfollow'
  actorUsername: string
  actorDisplayName: string
  actorAvatarUrl: string
  actorIsPro?: boolean
  content: string
  postId?: string
  buildId?: string
  thumbUrl?: string
  navPath?: string
  createdAt: string
  read: boolean
}

export type NotificationPrefs = {
  notifyLikes: boolean
  notifyComments: boolean
  notifyFollows: boolean
}

function firstPhoto(photosJson: any): string {
  try {
    const arr = typeof photosJson === 'string' ? JSON.parse(photosJson) : photosJson
    return Array.isArray(arr) && arr[0] ? arr[0] : ''
  } catch { return '' }
}

/**
 * Fetch notifications from the `notifications` table (created by supabase/notifications.sql).
 * Falls back gracefully — if the table doesn't exist yet the function returns [].
 */
export async function fetchNotifications(userId: string): Promise<Notification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select(`
      id, type, target_type, target_id, read_at, created_at,
      actor:profiles!notifications_actor_id_fkey(username, display_name, avatar_url, is_pro)
    `)
    .eq('recipient_id', userId)
    .order('created_at', { ascending: false })
    .limit(50)

  // Table not yet created → return empty (alerts screen shows the set-up prompt)
  if (error) return []

  // Batch-fetch thumbnails for targets
  const postIds = (data ?? []).filter((n: any) => n.target_type === 'post').map((n: any) => n.target_id)
  const buildIds = (data ?? []).filter((n: any) => n.target_type === 'build').map((n: any) => n.target_id)

  const [{ data: postRows }, { data: buildRows }] = await Promise.all([
    postIds.length > 0
      ? supabase.from('posts').select('id, photos, builds(nickname, slug, profiles!builds_user_id_fkey(username))').in('id', postIds)
      : Promise.resolve({ data: [] }),
    buildIds.length > 0
      ? supabase.from('builds').select('id, nickname, slug, cover_photo_url, profiles!builds_user_id_fkey(username)').in('id', buildIds)
      : Promise.resolve({ data: [] }),
  ])

  const postMap = new Map((postRows ?? []).map((p: any) => [p.id, p]))
  const buildMap = new Map((buildRows ?? []).map((b: any) => [b.id, b]))

  return (data ?? []).map((n: any) => {
    const actor = n.actor ?? {}
    const post = n.target_type === 'post' ? postMap.get(n.target_id) : null
    const build = n.target_type === 'build' ? buildMap.get(n.target_id) : null

    let content = ''
    let thumbUrl = ''
    let navPath: string | undefined

    if (n.type === 'like') {
      content = 'liked your post'
      thumbUrl = post ? firstPhoto(post.photos) : ''
      navPath = n.target_id ? `/post/${n.target_id}` : undefined
    } else if (n.type === 'comment') {
      content = 'commented on your post'
      thumbUrl = post ? firstPhoto(post.photos) : ''
      navPath = n.target_id ? `/post/${n.target_id}` : undefined
    } else if (n.type === 'follow') {
      content = `started following ${build?.nickname ?? 'your build'}`
      thumbUrl = build?.cover_photo_url ?? ''
      const ownerUsername = build?.profiles?.username ?? ''
      navPath = ownerUsername && build?.slug ? `/build/${ownerUsername}/${build.slug}` : undefined
    }

    return {
      id: n.id,
      type: n.type as Notification['type'],
      actorUsername: actor.username ?? '',
      actorDisplayName: actor.display_name ?? '',
      actorAvatarUrl: actor.avatar_url ?? '',
      actorIsPro: actor.is_pro ?? false,
      content,
      postId: n.target_type === 'post' ? n.target_id : undefined,
      buildId: n.target_type === 'build' ? n.target_id : undefined,
      thumbUrl,
      navPath,
      createdAt: n.created_at,
      read: !!n.read_at,
    }
  })
}

/** Mark all unread notifications as read for the current user. */
export async function markNotificationsRead(userId: string): Promise<void> {
  await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('recipient_id', userId)
    .is('read_at', null)
}

/** Count unread notifications (for the bell badge). */
export async function fetchUnreadNotificationCount(userId: string): Promise<number> {
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('recipient_id', userId)
    .is('read_at', null)
  if (error) return 0
  return count ?? 0
}

export async function fetchNotificationPrefs(userId: string): Promise<NotificationPrefs> {
  const { data } = await supabase
    .from('profiles')
    .select('notify_likes, notify_comments, notify_follows')
    .eq('id', userId)
    .single()
  return {
    notifyLikes: data?.notify_likes ?? true,
    notifyComments: data?.notify_comments ?? true,
    notifyFollows: data?.notify_follows ?? true,
  }
}

export async function updateNotificationPrefs(userId: string, prefs: NotificationPrefs): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({
      notify_likes: prefs.notifyLikes,
      notify_comments: prefs.notifyComments,
      notify_follows: prefs.notifyFollows,
    })
    .eq('id', userId)
  if (error) throw error
}

// ─── Search ───────────────────────────────────────────────────────────────────

/**
 * Strip characters that have meaning inside a PostgREST `.or()` filter string
 * (commas and parens delimit predicates; `.` separates operators) plus the
 * ILIKE wildcards `%` and `_`. Prevents both filter-grammar breakage on names
 * like "Smith, Jr." and injection of extra OR predicates.
 */
function sanitizeSearchTerm(raw: string): string {
  return raw.replace(/[,().%_*\\]/g, ' ').trim().slice(0, 60)
}

export async function searchProfiles(query: string, excludeUserId?: string): Promise<User[]> {
  const term = sanitizeSearchTerm(query)
  if (!term) return []
  let q = supabase
    .from('profiles')
    .select('*')
    .or(`username.ilike.%${term}%,display_name.ilike.%${term}%`)
    .limit(20)
  if (excludeUserId) q = q.neq('id', excludeUserId)
  const { data, error } = await q
  if (error || !data) return []
  return data.map(mapProfile)
}

// ─── Direct Messages ──────────────────────────────────────────────────────────

export type DMConversation = {
  otherUserId: string
  otherUsername: string
  otherDisplayName: string
  otherAvatarUrl: string
  lastMessage: string
  lastMessageAt: string
  unreadCount: number
  isFromMe: boolean
}

export type DirectMessage = {
  id: string
  senderId: string
  recipientId: string
  body: string
  isRead: boolean
  createdAt: string
}

export async function fetchConversations(userId: string): Promise<DMConversation[]> {
  // Server-side: one row per partner with a grouped unread count, blocked
  // partners excluded (see get_conversations in beta-hardening.sql). Replaces
  // the old full-history download + O(n^2) client-side unread loop.
  const { data, error } = await supabase.rpc('get_conversations', { me: userId })
  if (error || !data) return []
  return (data as any[]).map(row => ({
    otherUserId: row.other_user_id,
    otherUsername: row.username,
    otherDisplayName: row.display_name,
    otherAvatarUrl: row.avatar_url ?? '',
    lastMessage: row.last_message,
    lastMessageAt: row.last_message_at,
    unreadCount: Number(row.unread_count) || 0,
    isFromMe: !!row.is_from_me,
  }))
}

/** Total unread DM count across all conversations — used for the tab-bar badge. */
export async function fetchTotalUnreadMessageCount(userId: string): Promise<number> {
  const { count, error } = await supabase
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('recipient_id', userId)
    .eq('is_read', false)
  if (error) return 0
  return count ?? 0
}

export async function fetchDirectMessages(userId: string, otherUserId: string, limit = 100): Promise<DirectMessage[]> {
  // Fetch the most recent `limit` messages (desc), then present oldest-first.
  // Caps an otherwise-unbounded query on long threads.
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .or(
      `and(sender_id.eq.${userId},recipient_id.eq.${otherUserId}),and(sender_id.eq.${otherUserId},recipient_id.eq.${userId})`
    )
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error || !data) return []
  return data.reverse().map(row => ({
    id: row.id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    body: row.body,
    isRead: row.is_read,
    createdAt: row.created_at,
  }))
}

export async function sendDirectMessage(
  senderId: string,
  recipientId: string,
  body: string
): Promise<DirectMessage | null> {
  const { data, error } = await supabase
    .from('messages')
    .insert({ sender_id: senderId, recipient_id: recipientId, body, is_read: false })
    .select()
    .single()
  if (error || !data) return null
  return {
    id: data.id,
    senderId: data.sender_id,
    recipientId: data.recipient_id,
    body: data.body,
    isRead: data.is_read,
    createdAt: data.created_at,
  }
}

export async function markMessagesRead(userId: string, otherUserId: string): Promise<void> {
  const { error } = await supabase
    .from('messages')
    .update({ is_read: true })
    .eq('recipient_id', userId)
    .eq('sender_id', otherUserId)
    .eq('is_read', false)
  if (error) {
    // Likely cause: missing RLS UPDATE policy on messages table.
    // Run supabase/messages-rls.sql to fix.
    console.error('[markMessagesRead] failed:', error)
  }
}

// ─── Build-specific queries ───────────────────────────────────────────────────

export async function fetchBuildPosts(buildId: string): Promise<Post[]> {
  const { data, error } = await supabase
    .from('posts')
    .select('*, profiles!posts_user_id_fkey(username, display_name, avatar_url, is_pro), builds(nickname, slug, year, make, model, cover_photo_url, build_type)')
    .eq('build_id', buildId)
    .order('created_at', { ascending: false })
  if (error || !data) return []
  return data.map(mapPost)
}

export async function fetchBuildParts(buildId: string): Promise<Part[]> {
  const { data, error } = await supabase
    .from('parts')
    .select('*')
    .eq('build_id', buildId)
    .order('created_at', { ascending: true })
  if (error || !data) return []
  return data.map((row: any) => ({
    id: row.id,
    buildId: row.build_id,
    name: row.name,
    category: row.category ?? '',
    type: row.type ?? 'reference',
    sourceUrl: row.source_url ?? undefined,
    notes: row.notes ?? undefined,
    isCurrent: row.is_current,
    replacedByPartId: row.replaced_by_part_id ?? undefined,
    createdAt: row.created_at,
  }))
}

// ─── Product tag analytics ────────────────────────────────────────────────────

/**
 * Persist a tagged product to the product_tags analytics table.
 * Fire-and-forget — call with .catch() so failures never block the UI.
 *
 * The linked_products JSONB on the post row remains the source of truth
 * for the app UI; this table powers future payout / attribution reporting.
 */
export async function saveProductTag(tag: {
  userId: string
  buildId?: string
  postId?: string
  trackingId: string
  productUrl: string
  affiliateUrl: string
  productTitle: string
  productImageUrl?: string
  sourceDomain?: string
  category?: string
}): Promise<void> {
  const { error } = await supabase.from('product_tags').insert({
    user_id:           tag.userId,
    build_id:          tag.buildId ?? null,
    post_id:           tag.postId ?? null,
    tracking_id:       tag.trackingId,
    product_url:       tag.productUrl,
    affiliate_url:     tag.affiliateUrl,
    product_title:     tag.productTitle,
    product_image_url: tag.productImageUrl ?? null,
    source_domain:     tag.sourceDomain ?? null,
    category:          tag.category ?? null,
  })
  if (error) throw error
}

export async function fetchBuildFollowers(buildId: string): Promise<User[]> {
  // Two-step: avoid PostgREST JOIN ambiguity on build_follows → profiles
  const { data: follows, error: followsErr } = await supabase
    .from('build_follows')
    .select('follower_id')
    .eq('build_id', buildId)
  if (followsErr || !follows || follows.length === 0) return []

  const ids = follows.map((f: any) => f.follower_id)
  const { data: profiles, error: profilesErr } = await supabase
    .from('profiles')
    .select('*')
    .in('id', ids)
  if (profilesErr || !profiles) return []
  return profiles.map(mapProfile)
}

/**
 * For the followers page: returns each unique follower of the creator together
 * with an array of the creator's build cover photos they follow (for avatars).
 */
export type FollowerWithBuilds = User & {
  followedBuildCovers: string[]   // cover photo URLs of the creator's builds this user follows
  followsFuture: boolean          // true if they follow the creator directly (future builds)
}

export async function fetchCreatorFollowersWithBuilds(creatorId: string): Promise<FollowerWithBuilds[]> {
  // 1. Creator's active builds
  const { data: buildRows } = await supabase
    .from('builds')
    .select('id, cover_photo_url')
    .eq('user_id', creatorId)
    .eq('status', 'active')

  const buildIds = (buildRows ?? []).map((b: any) => b.id)
  const buildCoverMap = new Map<string, string>((buildRows ?? []).map((b: any) => [b.id, b.cover_photo_url ?? '']))

  // 2. Build-level followers
  const byFollower = new Map<string, string[]>()
  if (buildIds.length > 0) {
    const { data: buildFollows } = await supabase
      .from('build_follows')
      .select('follower_id, build_id')
      .in('build_id', buildIds)
    for (const f of buildFollows ?? []) {
      const arr = byFollower.get(f.follower_id) ?? []
      arr.push(f.build_id)
      byFollower.set(f.follower_id, arr)
    }
  }

  // 3. User-level followers (follow the creator directly = follows future builds)
  const futureFollowerIds = new Set<string>()
  const { data: userFollows } = await supabase
    .from('follows')
    .select('follower_id')
    .eq('following_id', creatorId)
  for (const f of userFollows ?? []) {
    futureFollowerIds.add(f.follower_id)
    // Ensure they appear in the follower list even if not following any current build
    if (!byFollower.has(f.follower_id)) byFollower.set(f.follower_id, [])
  }

  const uniqueIds = [...byFollower.keys()]
  if (uniqueIds.length === 0) return []

  const { data: profiles } = await supabase
    .from('profiles')
    .select('*')
    .in('id', uniqueIds)
  if (!profiles) return []

  return profiles.map(p => ({
    ...mapProfile(p),
    followedBuildCovers: (byFollower.get(p.id) ?? [])
      .map(bid => buildCoverMap.get(bid) ?? '')
      .filter(Boolean),
    followsFuture: futureFollowerIds.has(p.id),
  }))
}

// ─── Reporting (App Store Guideline 1.2) ───────────────────────────────────────

export type ReportTargetType = 'post' | 'comment' | 'profile' | 'message' | 'build'

/** File a content/user report. Backed by the `reports` table; triage in dashboard. */
export async function reportContent(
  reporterId: string,
  targetType: ReportTargetType,
  targetId: string,
  reason?: string,
): Promise<void> {
  const { error } = await supabase.from('reports').insert({
    reporter_id: reporterId,
    target_type: targetType,
    target_id: targetId,
    reason: reason ?? null,
  })
  if (error) throw error
}

// ─── Blocking (App Store Guideline 1.2) ────────────────────────────────────────

/** IDs of users the given user has blocked — used to filter feed/comments/DMs. */
export async function fetchBlockedIds(userId: string): Promise<Set<string>> {
  const { data } = await supabase.from('blocks').select('blocked_id').eq('blocker_id', userId)
  return new Set((data ?? []).map((r: any) => r.blocked_id))
}

export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  const { error } = await supabase.from('blocks').insert({ blocker_id: blockerId, blocked_id: blockedId })
  if (error && error.code !== '23505') throw error
}

export async function unblockUser(blockerId: string, blockedId: string): Promise<void> {
  const { error } = await supabase.from('blocks').delete().eq('blocker_id', blockerId).eq('blocked_id', blockedId)
  if (error) throw error
}

// ─── Account deletion (App Store Guideline 5.1.1(v)) ───────────────────────────

/**
 * Permanently delete the signed-in user's account via the `delete-account`
 * Edge Function (which uses the service role to remove the auth user; DB
 * cascades handle profile/posts/etc.). The caller should sign out afterward.
 */
export async function deleteAccount(): Promise<void> {
  const { error } = await supabase.functions.invoke('delete-account')
  if (error) throw error
}

// ─── Data export / content deletion (privacy rights) ───────────────────────────

/** Everything the user has created, as one JSON document. */
export async function exportMyData(userId: string): Promise<string> {
  const [profile, builds, posts, comments, messages] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase.from('builds').select('*').eq('user_id', userId),
    supabase.from('posts').select('*').eq('user_id', userId),
    supabase.from('comments').select('*').eq('user_id', userId),
    supabase.from('messages').select('*').or(`sender_id.eq.${userId},recipient_id.eq.${userId}`),
  ])
  const firstError = [profile, builds, posts, comments, messages].find(r => r.error)?.error
  if (firstError) throw firstError
  return JSON.stringify({
    exported_at: new Date().toISOString(),
    profile: profile.data,
    builds: builds.data,
    posts: posts.data,
    comments: comments.data,
    messages: messages.data,
  }, null, 2)
}

/** Delete the user's posts, builds and comments; the account itself stays. */
export async function deleteMyContent(userId: string): Promise<void> {
  for (const table of ['comments', 'posts', 'builds'] as const) {
    const { error } = await (supabase.from(table) as any).delete().eq('user_id', userId)
    if (error) throw error
  }
}
