// Permanently deletes the calling user's account (App Store Guideline 5.1.1(v)).
// Removes their uploaded photos from the `posts` bucket, then the auth user;
// profiles and everything keyed to them cascade in the database.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

  const url = Deno.env.get('SUPABASE_URL')!
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: { user }, error: authErr } = await caller.auth.getUser()
  if (authErr || !user) return json({ error: 'Not signed in' }, 401)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  // Storage objects don't cascade; remove the user's folder page by page.
  for (;;) {
    const { data: files, error } = await admin.storage.from('posts').list(user.id, { limit: 1000 })
    if (error) return json({ error: `storage list: ${error.message}` }, 500)
    if (!files?.length) break
    const { error: rmErr } = await admin.storage.from('posts').remove(files.map(f => `${user.id}/${f.name}`))
    if (rmErr) return json({ error: `storage remove: ${rmErr.message}` }, 500)
    if (files.length < 1000) break
  }

  const { error: delErr } = await admin.auth.admin.deleteUser(user.id)
  if (delErr) return json({ error: delErr.message }, 500)
  return json({ deleted: true })
})
