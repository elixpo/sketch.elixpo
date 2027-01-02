import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)

function loadEsbuild() {
  try {
    return require('esbuild')
  } catch {
    return require(path.resolve(process.cwd(), '../sketch.elixpo/node_modules/esbuild'))
  }
}

async function loadWorker() {
  const esbuild = loadEsbuild()
  const entry = path.resolve(process.cwd(), 'worker/src/index.ts')
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
  })
  const dir = mkdtempSync(path.join(tmpdir(), 'lixsketch-worker-test-'))
  const outFile = path.join(dir, 'worker.mjs')
  writeFileSync(outFile, result.outputFiles[0].text, 'utf8')
  const mod = await import(pathToFileURL(outFile).href)
  return {
    worker: mod.default,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

function createD1(sqlite) {
  function makeStatement(sql, params = []) {
    return {
      bind(...args) {
        return makeStatement(sql, args)
      },
      async first() {
        const stmt = sqlite.prepare(sql)
        const row = stmt.get(...params)
        return row === undefined ? null : row
      },
      async run() {
        const stmt = sqlite.prepare(sql)
        const info = stmt.run(...params)
        return { success: true, meta: { changes: Number(info.changes || 0) } }
      },
      async all() {
        const stmt = sqlite.prepare(sql)
        return { results: stmt.all(...params) }
      },
    }
  }
  return {
    prepare(sql) {
      return makeStatement(sql)
    },
    async batch(statements) {
      const results = []
      for (const s of statements) results.push(await s.run())
      return results
    },
  }
}

function createSchema(sqlite) {
  sqlite.exec(`
    CREATE TABLE scenes (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      workspace_name TEXT DEFAULT 'Untitled',
      encrypted_data TEXT NOT NULL,
      permission TEXT DEFAULT 'view',
      created_by TEXT,
      size_bytes INTEGER DEFAULT 0,
      owner_type TEXT DEFAULT 'guest',
      guest_secret_hash TEXT,
      layout_mode TEXT DEFAULT 'canvas',
      agent_revision INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      last_accessed_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE canvas_docs (
      session_id TEXT PRIMARY KEY,
      encrypted_data TEXT NOT NULL,
      created_by TEXT,
      client_id TEXT,
      size_bytes INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `)
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

function createTestEnv(sqlite, tokens = {}) {
  const kvStore = new Map(
    Object.entries(tokens).map(([token, userId]) => [`session:${token}`, JSON.stringify({ userId })]),
  )
  return {
    DB: createD1(sqlite),
    KV: {
      async get(key, type) {
        const raw = kvStore.get(key) ?? null
        if (raw === null) return null
        return type === 'json' ? JSON.parse(raw) : raw
      },
      async put(key, val) {
        kvStore.set(key, val)
      },
      async delete(key) {
        kvStore.delete(key)
      },
    },
    ELIXPO_AUTH_URL: 'https://auth.example.test',
    APP_ORIGIN: 'https://sketch.example.test',
  }
}

const OWNER_GUEST_SECRET = 'g'.repeat(64)
const WRONG_GUEST_SECRET = 'w'.repeat(64)

test('canvas-docs and layout endpoints enforce verified workspace ownership', async (t) => {
  const { worker, cleanup } = await loadWorker()
  t.after(cleanup)

  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })
  t.after(() => {
    globalThis.fetch = originalFetch
  })

  const sqlite = new DatabaseSync(':memory:')
  t.after(() => sqlite.close())
  createSchema(sqlite)

  const ownerGuestHash = await sha256Hex(OWNER_GUEST_SECRET)
  sqlite.prepare(
    `INSERT INTO scenes (id, session_id, encrypted_data, created_by, owner_type, guest_secret_hash, layout_mode)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('scene-user', 'sess-user', 'enc-scene', 'user-owner', 'user', null, 'canvas')

  sqlite.prepare(
    `INSERT INTO scenes (id, session_id, encrypted_data, created_by, owner_type, guest_secret_hash, layout_mode)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('scene-guest', 'sess-guest', 'enc-scene', 'guest-owner-1', 'guest', ownerGuestHash, 'canvas')

  sqlite.prepare(
    `INSERT INTO scenes (id, session_id, encrypted_data, created_by, owner_type, guest_secret_hash, layout_mode)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('scene-legacy', 'sess-legacy', 'enc-scene', 'guest-legacy-1', 'guest', null, 'canvas')

  sqlite.prepare(
    `INSERT INTO scenes (id, session_id, encrypted_data, created_by, owner_type, guest_secret_hash, layout_mode)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('scene-snap', 'snap-readonly', 'enc-scene', null, 'guest', null, 'canvas')

  sqlite.prepare(
    `INSERT INTO canvas_docs (session_id, encrypted_data, created_by, client_id, size_bytes)
     VALUES (?, ?, ?, ?, ?)`,
  ).run('sess-user', 'owner-secret-doc', 'user-owner', 'tab-1', 16)

  sqlite.prepare(
    `INSERT INTO canvas_docs (session_id, encrypted_data, created_by, client_id, size_bytes)
     VALUES (?, ?, ?, ?, ?)`,
  ).run('snap-readonly', 'snapshot-doc', null, 'tab-snap', 12)

  const env = createTestEnv(sqlite, {
    'tok-owner': 'user-owner',
    'tok-viewer': 'user-viewer',
  })

  const call = (pathWithQuery, { method = 'GET', headers = {}, body } = {}) =>
    worker.fetch(
      new Request(`https://worker.example.test${pathWithQuery}`, {
        method,
        headers: {
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
      env,
    )

  await t.test('unauthenticated requests with spoofed owner IDs are rejected without DB mutation', async () => {
    const saveRes = await call('/api/canvas-docs/save', {
      method: 'POST',
      body: { sessionId: 'sess-user', encryptedData: 'hijacked', createdBy: 'user-owner' },
    })
    assert.equal(saveRes.status, 401)
    const doc = sqlite.prepare(`SELECT encrypted_data FROM canvas_docs WHERE session_id = ?`).get('sess-user')
    assert.equal(doc.encrypted_data, 'owner-secret-doc')

    const loadRes = await call('/api/canvas-docs/load?sessionId=sess-user&callerId=user-owner')
    assert.equal(loadRes.status, 401)

    const layoutRes = await call('/api/canvas-docs/layout', {
      method: 'POST',
      body: { sessionId: 'sess-user', layoutMode: 'docs', createdBy: 'user-owner' },
    })
    assert.equal(layoutRes.status, 401)
    const scene = sqlite.prepare(`SELECT layout_mode FROM scenes WHERE session_id = ?`).get('sess-user')
    assert.equal(scene.layout_mode, 'canvas')
  })

  await t.test('authenticated non-owners and room viewers cannot read, write, or change layout', async () => {
    const headers = { Authorization: 'Bearer tok-viewer' }

    const saveRes = await call('/api/canvas-docs/save', {
      method: 'POST',
      headers,
      body: { sessionId: 'sess-user', encryptedData: 'viewer-overwrite', createdBy: 'user-owner' },
    })
    assert.equal(saveRes.status, 403)
    const doc = sqlite.prepare(`SELECT encrypted_data FROM canvas_docs WHERE session_id = ?`).get('sess-user')
    assert.equal(doc.encrypted_data, 'owner-secret-doc')

    const loadRes = await call('/api/canvas-docs/load?sessionId=sess-user&callerId=user-owner', { headers })
    assert.equal(loadRes.status, 403)

    const layoutRes = await call('/api/canvas-docs/layout', {
      method: 'POST',
      headers,
      body: { sessionId: 'sess-user', layoutMode: 'split', createdBy: 'user-owner' },
    })
    assert.equal(layoutRes.status, 403)
    const scene = sqlite.prepare(`SELECT layout_mode FROM scenes WHERE session_id = ?`).get('sess-user')
    assert.equal(scene.layout_mode, 'canvas')
  })

  await t.test('valid authenticated owner can load, save, and update layout', async () => {
    const headers = { Authorization: 'Bearer tok-owner' }

    const loadRes = await call('/api/canvas-docs/load?sessionId=sess-user', { headers })
    assert.equal(loadRes.status, 200)
    const loaded = await loadRes.json()
    assert.equal(loaded.encryptedData, 'owner-secret-doc')

    const saveRes = await call('/api/canvas-docs/save', {
      method: 'POST',
      headers,
      body: { sessionId: 'sess-user', encryptedData: 'owner-updated-doc', clientId: 'tab-2' },
    })
    assert.equal(saveRes.status, 200)
    const doc = sqlite.prepare(`SELECT encrypted_data, created_by FROM canvas_docs WHERE session_id = ?`).get('sess-user')
    assert.equal(doc.encrypted_data, 'owner-updated-doc')
    assert.equal(doc.created_by, 'user-owner')

    const layoutRes = await call('/api/canvas-docs/layout', {
      method: 'POST',
      headers,
      body: { sessionId: 'sess-user', layoutMode: 'split' },
    })
    assert.equal(layoutRes.status, 200)
    const scene = sqlite.prepare(`SELECT layout_mode FROM scenes WHERE session_id = ?`).get('sess-user')
    assert.equal(scene.layout_mode, 'split')
  })

  await t.test('guests without secrets or with invalid secrets are rejected', async () => {
    const noSecret = await call('/api/canvas-docs/save', {
      method: 'POST',
      body: { sessionId: 'sess-guest', encryptedData: 'no-secret', createdBy: 'guest-owner-1' },
    })
    assert.equal(noSecret.status, 401)

    const shortSecret = await call('/api/canvas-docs/save', {
      method: 'POST',
      headers: { 'X-Lixsketch-Guest-Secret': 'too-short' },
      body: { sessionId: 'sess-guest', encryptedData: 'short-secret', createdBy: 'guest-owner-1' },
    })
    assert.equal(shortSecret.status, 401)

    const wrongSecret = await call('/api/canvas-docs/save', {
      method: 'POST',
      headers: { 'X-Lixsketch-Guest-Secret': WRONG_GUEST_SECRET },
      body: { sessionId: 'sess-guest', encryptedData: 'wrong-secret', createdBy: 'guest-owner-1' },
    })
    assert.equal(wrongSecret.status, 403)
    const doc = sqlite.prepare(`SELECT encrypted_data FROM canvas_docs WHERE session_id = ?`).get('sess-guest')
    assert.equal(doc, undefined)

    const wrongLoad = await call('/api/canvas-docs/load?sessionId=sess-guest&callerId=guest-owner-1', {
      headers: { 'X-Lixsketch-Guest-Secret': WRONG_GUEST_SECRET },
    })
    assert.equal(wrongLoad.status, 403)
  })

  await t.test('valid guest owner with X-Lixsketch-Guest-Secret can save, load, and update layout', async () => {
    const headers = { 'X-Lixsketch-Guest-Secret': OWNER_GUEST_SECRET }

    const saveRes = await call('/api/canvas-docs/save', {
      method: 'POST',
      headers,
      body: { sessionId: 'sess-guest', encryptedData: 'guest-doc-v1', createdBy: 'guest-owner-1' },
    })
    assert.equal(saveRes.status, 200)
    const doc = sqlite.prepare(`SELECT encrypted_data, created_by FROM canvas_docs WHERE session_id = ?`).get('sess-guest')
    assert.equal(doc.encrypted_data, 'guest-doc-v1')
    assert.equal(doc.created_by, 'guest-owner-1')

    const loadRes = await call('/api/canvas-docs/load?sessionId=sess-guest&callerId=guest-owner-1', { headers })
    assert.equal(loadRes.status, 200)
    assert.equal((await loadRes.json()).encryptedData, 'guest-doc-v1')

    const layoutRes = await call('/api/canvas-docs/layout', {
      method: 'POST',
      headers,
      body: { sessionId: 'sess-guest', layoutMode: 'docs', createdBy: 'guest-owner-1' },
    })
    assert.equal(layoutRes.status, 200)
    const scene = sqlite.prepare(`SELECT layout_mode FROM scenes WHERE session_id = ?`).get('sess-guest')
    assert.equal(scene.layout_mode, 'docs')
  })

  await t.test('legacy guest scene without guest_secret_hash is claimed once by matching guest id', async () => {
    const claimHeaders = { 'X-Lixsketch-Guest-Secret': OWNER_GUEST_SECRET }
    const res = await call('/api/canvas-docs/save', {
      method: 'POST',
      headers: claimHeaders,
      body: { sessionId: 'sess-legacy', encryptedData: 'legacy-claimed', createdBy: 'guest-legacy-1' },
    })
    assert.equal(res.status, 200)

    const scene = sqlite.prepare(`SELECT guest_secret_hash FROM scenes WHERE session_id = ?`).get('sess-legacy')
    assert.equal(scene.guest_secret_hash, ownerGuestHash)

    const hijackRes = await call('/api/canvas-docs/save', {
      method: 'POST',
      headers: { 'X-Lixsketch-Guest-Secret': WRONG_GUEST_SECRET },
      body: { sessionId: 'sess-legacy', encryptedData: 'hijacked', createdBy: 'guest-legacy-1' },
    })
    assert.equal(hijackRes.status, 403)
  })

  await t.test('scenes with NULL created_by reject all callers', async () => {
    const userRes = await call('/api/canvas-docs/save', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-owner' },
      body: { sessionId: 'snap-readonly', encryptedData: 'tampered' },
    })
    assert.equal(userRes.status, 403)

    const guestRes = await call('/api/canvas-docs/layout', {
      method: 'POST',
      headers: { 'X-Lixsketch-Guest-Secret': OWNER_GUEST_SECRET },
      body: { sessionId: 'snap-readonly', layoutMode: 'docs', createdBy: 'guest-owner-1' },
    })
    assert.equal(guestRes.status, 403)

    const loadRes = await call('/api/canvas-docs/load?sessionId=snap-readonly', {
      headers: { Authorization: 'Bearer tok-owner' },
    })
    assert.equal(loadRes.status, 403)

    const doc = sqlite.prepare(`SELECT encrypted_data FROM canvas_docs WHERE session_id = ?`).get('snap-readonly')
    assert.equal(doc.encrypted_data, 'snapshot-doc')
  })

  await t.test('save, load, and layout before scene creation are rejected', async () => {
    const anonSave = await call('/api/canvas-docs/save', {
      method: 'POST',
      body: { sessionId: 'sess-uncreated', encryptedData: 'anon-doc', createdBy: 'user-owner' },
    })
    assert.equal(anonSave.status, 401)

    const userSave = await call('/api/canvas-docs/save', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-owner' },
      body: { sessionId: 'sess-uncreated', encryptedData: 'premature-doc' },
    })
    assert.equal(userSave.status, 404)

    const guestSave = await call('/api/canvas-docs/save', {
      method: 'POST',
      headers: { 'X-Lixsketch-Guest-Secret': OWNER_GUEST_SECRET },
      body: { sessionId: 'sess-uncreated', encryptedData: 'premature-guest-doc', createdBy: 'guest-owner-1' },
    })
    assert.equal(guestSave.status, 404)

    const layoutRes = await call('/api/canvas-docs/layout', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-owner' },
      body: { sessionId: 'sess-uncreated', layoutMode: 'docs' },
    })
    assert.equal(layoutRes.status, 404)

    const loadRes = await call('/api/canvas-docs/load?sessionId=sess-uncreated', {
      headers: { Authorization: 'Bearer tok-owner' },
    })
    assert.equal(loadRes.status, 404)

    assert.equal(sqlite.prepare(`SELECT * FROM canvas_docs WHERE session_id = ?`).get('sess-uncreated'), undefined)
  })

  await t.test('atomic SQL upsert refuses to overwrite a document owned by another actor', async () => {
    // Seed a scene owned by user-owner whose canvas_docs row already belongs to user-viewer
    // (simulating a pre-existing or raced row). SQL ON CONFLICT ... WHERE must reject overwrite.
    sqlite.prepare(
      `INSERT INTO scenes (id, session_id, encrypted_data, created_by, owner_type, guest_secret_hash, layout_mode)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('scene-race', 'sess-race', 'enc-scene', 'user-owner', 'user', null, 'canvas')

    sqlite.prepare(
      `INSERT INTO canvas_docs (session_id, encrypted_data, created_by, client_id, size_bytes)
       VALUES (?, ?, ?, ?, ?)`,
    ).run('sess-race', 'first-owner-doc', 'user-viewer', 'tab-1', 15)

    const overwriteRes = await call('/api/canvas-docs/save', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-owner' },
      body: { sessionId: 'sess-race', encryptedData: 'second-owner-overwrite', clientId: 'tab-2' },
    })
    assert.equal(overwriteRes.status, 403)

    const doc = sqlite.prepare(`SELECT created_by, encrypted_data FROM canvas_docs WHERE session_id = ?`).get('sess-race')
    assert.equal(doc.created_by, 'user-viewer')
    assert.equal(doc.encrypted_data, 'first-owner-doc')

    // Also test a concurrent race where scene ownership flips/competes between authorize and upsert:
    sqlite.prepare(
      `INSERT INTO scenes (id, session_id, encrypted_data, created_by, owner_type, guest_secret_hash, layout_mode)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('scene-concurrent', 'sess-concurrent', 'enc-scene', 'user-owner', 'user', null, 'canvas')

    const baseDb = env.DB
    let injectedRace = false
    const racingEnv = {
      ...env,
      DB: {
        ...baseDb,
        prepare(sql) {
          const stmt = baseDb.prepare(sql)
          if (!injectedRace && sql.includes('INSERT INTO canvas_docs')) {
            injectedRace = true
            return {
              bind(...args) {
                const bound = stmt.bind(...args)
                return {
                  ...bound,
                  async run() {
                    // Simulate another owner inserting first right before this upsert runs
                    sqlite.prepare(
                      `INSERT INTO canvas_docs (session_id, encrypted_data, created_by, client_id, size_bytes)
                       VALUES (?, ?, ?, ?, ?)`,
                    ).run('sess-concurrent', 'winner-doc', 'user-viewer', 'tab-w', 10)
                    return bound.run()
                  },
                }
              },
            }
          }
          return stmt
        },
      },
    }

    const loserRes = await worker.fetch(
      new Request('https://worker.example.test/api/canvas-docs/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok-owner',
        },
        body: JSON.stringify({ sessionId: 'sess-concurrent', encryptedData: 'loser-overwrite' }),
      }),
      racingEnv,
    )
    assert.equal(loserRes.status, 403)
    const racedDoc = sqlite.prepare(`SELECT created_by, encrypted_data FROM canvas_docs WHERE session_id = ?`).get('sess-concurrent')
    assert.equal(racedDoc.created_by, 'user-viewer')
    assert.equal(racedDoc.encrypted_data, 'winner-doc')
  })
})
