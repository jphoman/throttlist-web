import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Image,
  Platform,
  Modal,
  FlatList,
  TextInput,
  RefreshControl,
  KeyboardAvoidingView,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { openAffiliateLink } from '@/lib/affiliateUtils'
import { AffiliateDisclosure } from '@/components/AffiliateDisclosure'
import { useLocalSearchParams, router } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Users,
  Palette,
  ShoppingCart,
  Wrench,
  ExternalLink,
  MessageCircle,
  Edit2,
  MoreHorizontal,
  Pin,
  Send,
  ProBadge,
} from '@/components/Icons'
import {
  fetchBuild,
  fetchProfileByUsername,
  fetchBuildPosts,
  fetchBuildParts,
  fetchBuildFollowers,
  fetchFollowedBuildIds,
  toggleBuildFollow,
  addBuildComment,
  fetchBuildComments,
  updatePost,
  updateBuild,
  deletePost,
} from '@/lib/supabaseQueries'
import { useAuth } from '@/lib/auth'
import { colors, formatFollowers } from '@/constants/throttlist'
import { BUILD_CATEGORIES } from '@/constants/buildTypes'
import InitialsAvatar from '@/components/InitialsAvatar'
import BuildEditSheet from '@/components/BuildEditSheet'
import PostEditSheet from '@/components/PostEditSheet'
import { X } from '@/components/Icons'
import type { Build, Part, Post, Comment, User, LinkedProduct } from '@/types'

type BuildTab = 'posts' | 'tags' | 'comments'

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

async function fetchBuildProfile(username: string, slug: string) {
  const [build, profile] = await Promise.all([
    fetchBuild(username, slug),
    fetchProfileByUsername(username),
  ])
  if (!build || !profile) return null
  const [posts, parts] = await Promise.all([
    fetchBuildPosts(build.id),
    fetchBuildParts(build.id),
  ])
  return { user: profile, build, posts, parts, comments: [] as Comment[] }
}

export default function BuildProfileScreen() {
  const { username, slug } = useLocalSearchParams<{ username: string; slug: string }>()
  const { user: authUser } = useAuth()
  const queryClient = useQueryClient()
  const [isFollowing, setIsFollowing] = useState(false)
  const [activeTab, setActiveTab] = useState<BuildTab>('posts')
  const [buildEditOpen, setBuildEditOpen] = useState(false)
  const [editingPost, setEditingPost] = useState<Post | null>(null)
  const [pinnedPostId, setPinnedPostId] = useState<string | null>(null)
  const [localBuildOverrides, setLocalBuildOverrides] = useState<{ nickname?: string; tags?: string[]; isPrivate?: boolean; coverPhotoUrl?: string } | null>(null)
  const [followersSheetOpen, setFollowersSheetOpen] = useState(false)
  const [localPostEdits, setLocalPostEdits] = useState<Record<string, { caption?: string; taggedPartIds?: string[] }>>({})
  const [deletedPostIds, setDeletedPostIds] = useState<string[]>([])
  const [commentText, setCommentText] = useState('')
  const [localComments, setLocalComments] = useState<Comment[]>([])
  const [replyingTo, setReplyingTo] = useState<{ commentId: string; username: string } | null>(null)
  const [commentError, setCommentError] = useState<string | null>(null)
  const commentInputRef = useRef<any>(null)
  const scrollViewRef = useRef<any>(null)
  const [refreshing, setRefreshing] = useState(false)
  const insets = useSafeAreaInsets()

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['build-profile', username, slug],
    queryFn: () => fetchBuildProfile(username!, slug!),
    enabled: !!username && !!slug,
  })

  // Build-scoped comments from DB
  const { data: dbComments = [], refetch: refetchComments } = useQuery({
    queryKey: ['build-comments', data?.build?.id],
    queryFn: () => fetchBuildComments(data!.build!.id),
    enabled: !!data?.build?.id,
  })

  async function handleRefresh() {
    setRefreshing(true)
    await Promise.all([refetch(), refetchComments()])
    setRefreshing(false)
  }

  const { data: followedIds } = useQuery({
    queryKey: ['followed-build-ids', authUser?.id],
    queryFn: () => fetchFollowedBuildIds(authUser!.id),
    enabled: !!authUser?.id,
  })

  const { data: buildFollowers = [] } = useQuery({
    queryKey: ['build-followers', data?.build?.id],
    queryFn: () => fetchBuildFollowers(data!.build.id),
    enabled: !!data?.build?.id,
  })

  useEffect(() => {
    if (data?.build?.id && followedIds) {
      setIsFollowing(followedIds.has(data.build.id))
    }
  }, [data?.build?.id, followedIds])

  // Seed pinnedPostId from DB when build data loads.
  // Dependency is data?.build?.id (a stable string) — not the posts array —
  // so this runs once per build navigation, not on every render.
  useEffect(() => {
    if (data?.posts) {
      const pinned = data.posts.find(p => p.isPinned)
      setPinnedPostId(pinned?.id ?? null)
    }
  }, [data?.build?.id])

  // Collect + group all linked products across every post — must be before early returns (Rules of Hooks)
  const allLinkedProducts = useMemo((): LinkedProduct[] => {
    if (!data) return []
    const seen = new Set<string>()
    const result: LinkedProduct[] = []
    data.posts.forEach(p => {
      try {
        const products: LinkedProduct[] = JSON.parse(p.linkedProducts ?? '[]')
        products.forEach(product => {
          const key = product.rawUrl || product.title
          if (key && !seen.has(key)) {
            seen.add(key)
            result.push(product)
          }
        })
      } catch {}
    })
    return result
  }, [data])

  const productsByCategory = useMemo(() => {
    const map: Record<string, LinkedProduct[]> = {}
    allLinkedProducts.forEach(p => {
      const cat = p.category || 'Other'
      if (!map[cat]) map[cat] = []
      map[cat].push(p)
    })
    return map
  }, [allLinkedProducts])

  if (isLoading) {
    return (
      <View style={styles.container}>
        <View style={styles.skeleton} />
        <View style={styles.skeletonNav}>
          <Pressable onPress={() => router.back()} style={styles.backBtn}>
            <ArrowLeft size={20} color="rgba(255,255,255,0.5)" />
          </Pressable>
        </View>
      </View>
    )
  }

  if (!data) {
    return (
      <View style={[styles.container, styles.centered]}>
        <Pressable onPress={() => router.back()} style={styles.backBtnAbs}>
          <ArrowLeft size={20} color={colors.textSecondary} />
        </Pressable>
        <Text style={styles.notFound}>Build not found</Text>
      </View>
    )
  }

  const { user, build, parts } = data
  const isOwner = build.userId === authUser?.id
  const isPro = user.proTier === '1' || user.proTier === 1

  // Merge DB build comments with optimistic local ones
  const allComments = [...dbComments, ...localComments]

  async function handleFollowToggle() {
    if (!authUser?.id) return
    const prev = isFollowing
    setIsFollowing(!prev)
    try {
      await toggleBuildFollow(authUser.id, build.id, prev)
    } catch {
      setIsFollowing(prev)
    }
  }

  function handleReply(commentId: string, username: string) {
    setReplyingTo({ commentId, username })
    setTimeout(() => commentInputRef.current?.focus(), 50)
  }

  // Apply local edits and filter deleted posts, pin first
  const rawPosts = data.posts
    .filter(p => !deletedPostIds.includes(p.id))
    .map(p => localPostEdits[p.id] ? { ...p, ...localPostEdits[p.id] } : p)
  const posts = [...rawPosts].sort((a, b) => {
    if (a.id === pinnedPostId) return -1
    if (b.id === pinnedPostId) return 1
    return 0
  })

  // Apply local build overrides
  const effectiveTags: string[] = localBuildOverrides?.tags
    ?? (() => { try { return JSON.parse(build.tags) } catch { return [] } })()
  const effectiveNickname = localBuildOverrides?.nickname ?? build.nickname
  const effectiveCoverPhotoUrl = localBuildOverrides?.coverPhotoUrl ?? build.coverPhotoUrl

  const tags = effectiveTags

  const buildMeta = [build.year || null, build.make, build.model].filter(Boolean).join(' ')

  const TABS: { key: BuildTab; label: string; count: number }[] = [
    { key: 'posts', label: 'Posts', count: posts.length },
    { key: 'tags', label: 'Tags', count: allLinkedProducts.length },
    { key: 'comments', label: 'Comments', count: allComments.length },
  ]

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={insets.top}
    >
      {/* Floating nav: back left, edit right (owner only) */}
      <View style={styles.navBar}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color="rgba(255,255,255,0.5)" />
        </Pressable>
        {isOwner && (
          <Pressable onPress={() => setBuildEditOpen(true)} style={styles.backBtn}>
            <Edit2 size={18} color="rgba(255,255,255,0.5)" />
          </Pressable>
        )}
      </View>

      <ScrollView
        ref={scrollViewRef}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.accent} />}
      >
        {/* Cover photo */}
        {effectiveCoverPhotoUrl ? (
          <Image source={{ uri: effectiveCoverPhotoUrl }} style={styles.cover} resizeMode="cover" />
        ) : (
          <View style={[styles.cover, styles.coverFallback]} />
        )}

        {/* Build info */}
        <View style={styles.buildInfo}>
          <View style={styles.titleRow}>
            <View style={styles.titleLeft}>
              <Text style={styles.nickname}>
                {effectiveNickname || buildMeta}
              </Text>
              <Text style={styles.meta}>{buildMeta}</Text>
            </View>
            {!isOwner && (
              <Pressable
                style={[styles.followBtn, isFollowing && styles.followBtnActive]}
                onPress={handleFollowToggle}
              >
                <Text style={[styles.followBtnText, isFollowing && styles.followBtnTextActive]}>
                  {isFollowing ? 'Following' : 'Follow'}
                </Text>
              </Pressable>
            )}
          </View>

          <Pressable
            style={styles.userRow}
            onPress={() => router.push(`/user/${user.username}`)}
          >
            <InitialsAvatar name={user.displayName} photoUrl={user.avatarUrl} size={26} />
            <Text style={styles.handle}>@{user.username}</Text>
            {isPro && <ProBadge size={12} />}
          </Pressable>

          <Pressable style={styles.statsRow} onPress={() => setFollowersSheetOpen(true)}>
            <Users size={13} color={colors.textTertiary} />
            <Text style={[styles.statText, styles.statTextLink]}>
              {formatFollowers(build.followerCount + (isFollowing ? 1 : 0))} followers
            </Text>
          </Pressable>

          {tags.length > 0 && (
            <View style={styles.tagsRow}>
              {tags.map(tag => (
                <Pressable
                  key={tag}
                  style={styles.tagPill}
                  onPress={() => router.push(`/tag/${tag}`)}
                >
                  <Text style={styles.tagText}>#{tag}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        {/* Posts / Tags / Comments tabs */}
        <View style={styles.tabStrip}>
          {TABS.map(tab => (
            <Pressable
              key={tab.key}
              style={[styles.tab, activeTab === tab.key && styles.tabActive]}
              onPress={() => setActiveTab(tab.key)}
            >
              <Text style={[styles.tabText, activeTab === tab.key && styles.tabTextActive]}>
                {tab.label}
              </Text>
              <Text style={[styles.tabCount, activeTab === tab.key && styles.tabCountActive]}>
                {tab.count}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Tab content */}
        <View style={styles.tabContent}>
          {activeTab === 'posts' && (
            posts.length === 0 ? (
              <Text style={styles.emptyText}>No posts yet</Text>
            ) : (
              posts.map(post => {
                const photos: string[] = (() => { try { return JSON.parse(post.photos) } catch { return [] } })()
                const linkedProducts: any[] = (() => { try { return JSON.parse(post.linkedProducts ?? '[]') } catch { return [] } })()
                const thumb = photos[0]
                const isPinned = pinnedPostId === post.id
                return (
                  <Pressable
                    key={post.id}
                    style={[styles.postRow, isPinned && styles.postRowPinned]}
                    onPress={() => router.push(`/post/${post.id}`)}
                  >
                    <View style={styles.thumbWrap}>
                      {thumb ? (
                        <Image source={{ uri: thumb }} style={styles.postThumb} resizeMode="cover" />
                      ) : (
                        <View style={[styles.postThumb, styles.postThumbEmpty]} />
                      )}
                      {isPinned && (
                        <View style={styles.pinOverlay}>
                          <Pin size={9} color="#fff" />
                        </View>
                      )}
                    </View>
                    <View style={styles.postRowInfo}>
                      {isPinned && (
                        <View style={styles.pinnedBadge}>
                          <Pin size={10} color={colors.accent} />
                          <Text style={styles.pinnedBadgeText}>Pinned</Text>
                        </View>
                      )}
                      <Text style={styles.postCaption} numberOfLines={2}>{post.caption || 'No caption'}</Text>
                      <Text style={styles.postMeta}>
                        {linkedProducts.length} tag{linkedProducts.length !== 1 ? 's' : ''} · {post.likeCount} likes · {post.commentCount} comments
                      </Text>
                    </View>
                    {isOwner && (
                      <Pressable
                        style={styles.postMenuBtn}
                        onPress={(e) => { e.stopPropagation(); setEditingPost(post) }}
                        hitSlop={8}
                      >
                        <MoreHorizontal size={18} color={colors.textTertiary} />
                      </Pressable>
                    )}
                  </Pressable>
                )
              })
            )
          )}

          {activeTab === 'tags' && (
            allLinkedProducts.length === 0 ? (
              <Text style={styles.emptyText}>No products tagged yet</Text>
            ) : (
              <>
                <AffiliateDisclosure />
                {Object.entries(productsByCategory).map(([category, products]) => (
                  <View key={category} style={styles.section}>
                    <View style={styles.sectionHeader}>
                      <ShoppingCart size={15} color={colors.textTertiary} />
                      <Text style={styles.sectionTitle}>{category}</Text>
                    </View>
                    {products.map(product => (
                      <LinkedProductRow key={product.id} product={product} buildId={data?.build.id} />
                    ))}
                  </View>
                ))}
              </>
            )
          )}

          {activeTab === 'comments' && (() => {
            const topLevel = allComments.filter(c => !c.parentId)
            const repliesByParent: Record<string, Comment[]> = {}
            allComments.filter(c => !!c.parentId).forEach(r => {
              if (!repliesByParent[r.parentId!]) repliesByParent[r.parentId!] = []
              repliesByParent[r.parentId!].push(r)
            })
            return topLevel.length === 0 ? (
              <Text style={styles.emptyText}>No comments yet. Be the first!</Text>
            ) : (
              topLevel.map(comment => (
                <React.Fragment key={comment.id}>
                  <View style={styles.commentRow}>
                    <InitialsAvatar
                      name={comment.displayName ?? comment.username ?? '?'}
                      photoUrl={comment.avatarUrl}
                      size={34}
                    />
                    <View style={styles.commentInfo}>
                      <View style={styles.commentHeader}>
                        <Text style={styles.commentUsername}>@{comment.username}</Text>
                        <Text style={styles.commentTime}>{relativeTime(comment.createdAt)}</Text>
                      </View>
                      <Text style={styles.commentBody}>{comment.body}</Text>
                      <Pressable onPress={() => handleReply(comment.id, comment.username ?? '')} style={styles.replyBtn}>
                        <Text style={styles.replyBtnText}>Reply</Text>
                      </Pressable>
                    </View>
                  </View>
                  {(repliesByParent[comment.id] ?? []).map(reply => (
                    <View key={reply.id} style={styles.replyRow}>
                      <InitialsAvatar
                        name={reply.displayName ?? reply.username ?? '?'}
                        photoUrl={reply.avatarUrl}
                        size={28}
                      />
                      <View style={styles.commentInfo}>
                        <View style={styles.commentHeader}>
                          <Text style={styles.commentUsername}>@{reply.username}</Text>
                          <Text style={styles.commentTime}>{relativeTime(reply.createdAt)}</Text>
                        </View>
                        <Text style={styles.commentBody}>{reply.body}</Text>
                        <Pressable onPress={() => handleReply(comment.id, comment.username ?? '')} style={styles.replyBtn}>
                          <Text style={styles.replyBtnText}>Reply</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </React.Fragment>
              ))
            )
          })()}
        </View>

        <View style={{ height: activeTab === 'comments' ? (replyingTo ? 104 : 80) : 48 }} />
      </ScrollView>

      {activeTab === 'comments' && (
        <View style={[styles.commentInputBar, { paddingBottom: 10 + insets.bottom }]}>
          {commentError && (
            <View style={styles.commentError}>
              <Text style={styles.commentErrorText}>⚠ {commentError}</Text>
            </View>
          )}
          {replyingTo && (
            <View style={styles.replyingBanner}>
              <Text style={styles.replyingText}>Replying to @{replyingTo.username}</Text>
              <Pressable onPress={() => { setReplyingTo(null); setCommentText('') }}>
                <X size={14} color={colors.textTertiary} />
              </Pressable>
            </View>
          )}
          <View style={styles.commentInputWrap}>
            <TextInput
              ref={commentInputRef}
              style={styles.commentInput}
              placeholder={replyingTo ? `Reply to @${replyingTo.username}…` : 'Add a comment…'}
              placeholderTextColor={colors.textTertiary}
              value={commentText}
              onChangeText={setCommentText}
              multiline={false}
              returnKeyType="send"
              onSubmitEditing={async () => {
                const body = commentText.trim()
                if (!body || !authUser || !data?.build?.id) return
                setCommentText('')
                setReplyingTo(null)
                setCommentError(null)
                const tempId = `local_${Date.now()}`
                const optimistic: Comment = {
                  id: tempId, body, authorUserId: authUser.id,
                  parentId: replyingTo?.commentId,
                  targetType: 'build', targetId: data.build.id,
                  likes: 0, isPinned: '0', createdAt: new Date().toISOString(),
                  username: authUser.email?.split('@')[0],
                  displayName: authUser.email?.split('@')[0], avatarUrl: '',
                }
                setLocalComments(prev => [...prev, optimistic])
                setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 50)
                try {
                  await addBuildComment(authUser.id, data.build.id, body, replyingTo?.commentId)
                  setLocalComments(prev => prev.filter(c => c.id !== tempId))
                  refetchComments()
                } catch (e: any) {
                  const msg = e?.message ?? JSON.stringify(e) ?? 'Failed to save comment'
                  setCommentError(msg)
                  console.error('[BuildPage] addBuildComment failed:', e)
                }
              }}
            />
            {!!commentText.trim() && authUser && (
              <Pressable
                style={styles.commentSendPill}
                onPress={async () => {
                  const body = commentText.trim()
                  if (!body || !authUser || !data?.build?.id) return
                  setCommentText('')
                  setReplyingTo(null)
                  setCommentError(null)
                  const tempId = `local_${Date.now()}`
                  const optimistic: Comment = {
                    id: tempId, body, authorUserId: authUser.id,
                    parentId: replyingTo?.commentId,
                    targetType: 'build', targetId: data.build.id,
                    likes: 0, isPinned: '0', createdAt: new Date().toISOString(),
                    username: authUser.email?.split('@')[0],
                    displayName: authUser.email?.split('@')[0], avatarUrl: '',
                  }
                  setLocalComments(prev => [...prev, optimistic])
                  setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 50)
                  try {
                    await addBuildComment(authUser.id, data.build.id, body, replyingTo?.commentId)
                    setLocalComments(prev => prev.filter(c => c.id !== tempId))
                    refetchComments()
                  } catch (e: any) {
                    const msg = e?.message ?? JSON.stringify(e) ?? 'Failed to save comment'
                    setCommentError(msg)
                    console.error('[BuildPage] addBuildComment failed:', e)
                  }
                }}
              >
                <Send size={15} color="#fff" />
              </Pressable>
            )}
          </View>
        </View>
      )}

      {/* Build edit sheet (owner only) */}
      <BuildEditSheet
        visible={buildEditOpen}
        build={build}
        posts={data.posts}
        userId={authUser?.id ?? ''}
        onClose={() => setBuildEditOpen(false)}
        onSave={async (updates) => {
          // Optimistic local update
          setLocalBuildOverrides(prev => ({
            ...prev,
            ...(updates.nickname !== undefined ? { nickname: updates.nickname } : {}),
            ...(updates.isPrivate !== undefined ? { isPrivate: updates.isPrivate } : {}),
            ...(updates.coverPhotoUrl ? { coverPhotoUrl: updates.coverPhotoUrl } : {}),
          }))
          // Persist to DB — do NOT send tags (column type mismatch; tags not yet read from DB)
          await updateBuild(build.id, {
            ...(updates.nickname !== undefined ? { nickname: updates.nickname } : {}),
            ...(updates.isPrivate !== undefined ? { status: updates.isPrivate ? 'private' : 'active' } : {}),
            ...(updates.coverPhotoUrl ? { cover_photo_url: updates.coverPhotoUrl } : {}),
          })
          queryClient.invalidateQueries({ queryKey: ['build-profile', username, slug] })
        }}
      />

      {/* Followers sheet */}
      <Modal
        visible={followersSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFollowersSheetOpen(false)}
      >
        <View style={styles.sheetContainer}>
          <Pressable style={StyleSheet.absoluteFillObject} onPress={() => setFollowersSheetOpen(false)} />
        <View style={styles.followersSheet}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>
              Followers ({formatFollowers(build.followerCount + (isFollowing ? 1 : 0))})
            </Text>
            <Pressable onPress={() => setFollowersSheetOpen(false)} style={styles.sheetClose}>
              <X size={20} color={colors.textSecondary} />
            </Pressable>
          </View>
          <FlatList
            data={buildFollowers}
            keyExtractor={u => u.id}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <View style={styles.sheetEmpty}>
                <Text style={styles.sheetEmptyText}>No followers yet.</Text>
              </View>
            }
            renderItem={({ item }) => (
              <Pressable
                style={styles.followerRow}
                onPress={() => { setFollowersSheetOpen(false); router.push(`/user/${item.username}`) }}
              >
                <InitialsAvatar name={item.displayName ?? item.username} photoUrl={item.avatarUrl} size={40} />
                <View style={styles.followerInfo}>
                  <Text style={styles.followerName}>{item.displayName}</Text>
                  <Text style={styles.followerHandle}>@{item.username}</Text>
                </View>
              </Pressable>
            )}
          />
          <View style={{ height: Platform.OS === 'ios' ? 28 : 12 }} />
        </View>
        </View>
      </Modal>

      {/* Post edit sheet */}
      {editingPost && (
        <PostEditSheet
          visible={!!editingPost}
          post={editingPost}
          userId={authUser?.id ?? ''}
          isPro={isPro}
          partCategories={BUILD_CATEGORIES.find(c => c.id === build.buildType)?.partCategories ?? []}
          isPinned={pinnedPostId === editingPost.id}
          onClose={() => setEditingPost(null)}
          onSave={async (updates) => {
            setLocalPostEdits(prev => ({
              ...prev,
              [editingPost.id]: {
                ...(prev[editingPost.id] ?? {}),
                caption: updates.caption,
              },
            }))
            setEditingPost(null)
            await updatePost(editingPost.id, {
              caption: updates.caption,
              linked_products: updates.linkedProducts,
              photos: updates.photos,
            })
            queryClient.invalidateQueries({ queryKey: ['build-profile', username, slug] })
          }}
          onTogglePin={async () => {
            const becomingPinned = pinnedPostId !== editingPost.id
            // Unpin the previously pinned post in DB first (only one pin allowed)
            if (becomingPinned && pinnedPostId && pinnedPostId !== editingPost.id) {
              await updatePost(pinnedPostId, { isPinned: false })
            }
            setPinnedPostId(becomingPinned ? editingPost.id : null)
            await updatePost(editingPost.id, { isPinned: becomingPinned })
          }}
          onDelete={async () => {
            setDeletedPostIds(prev => [...prev, editingPost.id])
            setEditingPost(null)
            await deletePost(editingPost.id)
            queryClient.invalidateQueries({ queryKey: ['build-profile', username, slug] })
          }}
        />
      )}
    </KeyboardAvoidingView>
  )
}

function LinkedProductRow({ product, buildId }: { product: LinkedProduct; buildId?: string }) {
  const url = product.rawUrl || product.trackingUrl
  const hasLink = !!url
  return (
    <Pressable
      style={partStyles.row}
      onPress={() => hasLink ? openAffiliateLink({ url, buildId }) : undefined}
      disabled={!hasLink}
    >
      <View style={partStyles.left}>
        <View style={[
          partStyles.sourceBadge,
          product.source === 'amazon' && partStyles.sourceBadgeAmazon,
          product.source === 'manual' && partStyles.sourceBadgeManual,
        ]}>
          <Text style={[
            partStyles.sourceBadgeText,
            product.source === 'amazon' && partStyles.sourceBadgeTextAmazon,
            product.source === 'manual' && partStyles.sourceBadgeTextManual,
          ]}>
            {product.source === 'amazon' ? 'AMZ' : product.source === 'manual' ? 'MAN' : 'WEB'}
          </Text>
        </View>
        <View style={partStyles.info}>
          <Text style={[partStyles.name, hasLink && { color: colors.accent }]} numberOfLines={2}>
            {product.title}
          </Text>
          {product.brand ? (
            <Text style={partStyles.notes} numberOfLines={1}>{product.brand}</Text>
          ) : null}
        </View>
      </View>
      {hasLink && <ExternalLink size={14} color={colors.accent} />}
    </Pressable>
  )
}

function PartRow({ part }: { part: Part }) {
  const isLinkable = part.type === 'linkable'
  const isService = part.type === 'service'
  const iconColor = isLinkable ? colors.accent : colors.textTertiary

  return (
    <View style={partStyles.row}>
      <View style={partStyles.left}>
        {isLinkable ? (
          <ShoppingCart size={14} color={iconColor} />
        ) : isService ? (
          <Wrench size={14} color={iconColor} />
        ) : (
          <Palette size={14} color={iconColor} />
        )}
        <View style={partStyles.info}>
          <Text style={[partStyles.name, isLinkable && { color: colors.accent }]}>
            {part.name}
          </Text>
          {part.notes ? (
            <Text style={partStyles.notes} numberOfLines={2}>{part.notes}</Text>
          ) : null}
        </View>
      </View>
      {isLinkable && part.sourceUrl ? (
        <Pressable onPress={() => part.sourceUrl && openAffiliateLink({ url: part.sourceUrl, buildId: part.buildId })}>
          <ExternalLink size={14} color={colors.accent} />
        </Pressable>
      ) : null}
    </View>
  )
}

const partStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 10,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    flex: 1,
  },
  info: {
    flex: 1,
  },
  name: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '500',
  },
  notes: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 3,
    lineHeight: 17,
  },
  sourceBadge: {
    backgroundColor: colors.surface3,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 2,
    flexShrink: 0,
    marginTop: 2,
  },
  sourceBadgeAmazon: { backgroundColor: '#FF990022', borderWidth: 1, borderColor: '#FF990055' },
  sourceBadgeManual: { backgroundColor: colors.accent + '22', borderWidth: 1, borderColor: colors.accent + '55' },
  sourceBadgeText: { color: colors.textTertiary, fontSize: 9, fontWeight: '700', letterSpacing: 0.5 },
  sourceBadgeTextAmazon: { color: '#FF9900' },
  sourceBadgeTextManual: { color: colors.accent },
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeleton: {
    width: '100%',
    height: 260,
    backgroundColor: colors.surface2,
  },
  skeletonNav: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 54 : 16,
    left: 16,
    zIndex: 10,
  },
  navBar: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 54 : 16,
    left: 16,
    right: 16,
    zIndex: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  backBtn: {
    padding: 8,
  },
  backBtnAbs: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 54 : 16,
    left: 16,
    backgroundColor: colors.surface1,
    borderRadius: 20,
    padding: 8,
  },
  cover: {
    width: '100%',
    height: 260,
    backgroundColor: colors.surface2,
  },
  coverFallback: {
    backgroundColor: '#1C1C1C',
  },
  buildInfo: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 10,
  },
  titleLeft: {
    flex: 1,
  },
  nickname: {
    color: colors.accent,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  meta: {
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: 3,
  },
  followBtn: {
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexShrink: 0,
  },
  followBtnActive: {
    backgroundColor: colors.accent,
  },
  followBtnText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  followBtnTextActive: {
    color: '#fff',
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
    alignSelf: 'flex-start',
  },
  handle: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 12,
  },
  statText: {
    color: colors.textTertiary,
    fontSize: 13,
  },
  statTextLink: {
    color: colors.textSecondary,
    textDecorationLine: 'underline',
  },
  // Followers sheet
  sheetContainer: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  followersSheet: {
    backgroundColor: colors.surface1,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    maxHeight: '70%',
    minHeight: 240,
    paddingBottom: 0,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surface3,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  sheetTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  sheetClose: { padding: 4 },
  followerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  followerInfo: { flex: 1 },
  followerName: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  followerHandle: {
    color: colors.textTertiary,
    fontSize: 12,
    marginTop: 1,
  },
  sheetEmpty: {
    padding: 40,
    alignItems: 'center',
  },
  sheetEmptyText: {
    color: colors.textTertiary,
    fontSize: 14,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tagPill: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.surface2,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: colors.surface1,
  },
  tagText: {
    color: colors.textTertiary,
    fontSize: 12,
  },
  tabStrip: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabActive: {
    borderBottomColor: colors.accent,
  },
  tabText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  tabTextActive: {
    color: colors.textPrimary,
  },
  tabCount: {
    color: colors.textTertiary,
    fontSize: 11,
    fontWeight: '500',
    backgroundColor: colors.surface2,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 8,
  },
  tabCountActive: {
    color: colors.accent,
    backgroundColor: colors.accent + '22',
  },
  tabContent: {
    paddingBottom: 8,
  },
  emptyText: {
    color: colors.textTertiary,
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 32,
  },
  postRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  postRowPinned: {
    backgroundColor: colors.accent + '0C',
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
    paddingLeft: 13,
  },
  thumbWrap: {
    position: 'relative',
  },
  pinOverlay: {
    position: 'absolute',
    top: 4,
    left: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.4,
    shadowRadius: 2,
  },
  pinnedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 3,
  },
  pinnedBadgeText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  postMenuBtn: {
    padding: 6,
  },
  postThumb: {
    width: 60,
    height: 60,
    borderRadius: 8,
    backgroundColor: colors.surface2,
  },
  postThumbEmpty: {
    backgroundColor: colors.surface2,
  },
  postRowInfo: {
    flex: 1,
  },
  postCaption: {
    color: colors.textPrimary,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 4,
  },
  postMeta: {
    color: colors.textTertiary,
    fontSize: 11,
  },
  section: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: 4,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  commentInfo: {
    flex: 1,
  },
  commentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  commentUsername: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  commentTime: {
    color: colors.textTertiary,
    fontSize: 11,
  },
  commentBody: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  commentInputBar: {
    flexDirection: 'column',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  commentError: {
    backgroundColor: '#7f1d1d',
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#ef4444',
  },
  commentErrorText: { color: '#fca5a5', fontSize: 12 },
  replyingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 6,
  },
  replyingText: {
    color: colors.textTertiary,
    fontSize: 12,
  },
  // Input field + send pill wrapper (send pill lives inside, only appears when text present)
  commentInputWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    flex: 1,
    backgroundColor: colors.surface1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
  },
  commentInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 9,
    color: colors.textPrimary,
    fontSize: 14,
  },
  commentSendPill: {
    margin: 4,
    backgroundColor: colors.accent,
    borderRadius: 17,
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingLeft: 54,
    paddingRight: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface1 + '55',
  },
  replyBtn: {
    marginTop: 5,
  },
  replyBtnText: {
    color: colors.textTertiary,
    fontSize: 12,
    fontWeight: '600',
  },
  notFound: {
    color: colors.textSecondary,
    fontSize: 16,
  },
})
