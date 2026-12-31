import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_5nov7U2W5WelFQnB_c8vJQ_4D8gI4Sh'

const USE_D1 = String(import.meta.env.VITE_USE_D1 || '').toLowerCase() === 'true'
const D1_SESSION_KEY = 'magalog_d1_session_v1'

type D1Filter = { col: string; op: string; val: any; innerOp?: string }
type D1Order = { col: string; ascending: boolean }

class D1QueryBuilder {
  private table: string
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select'
  private selectCols = '*'
  private wantCount = false
  private headOnly = false
  private filters: D1Filter[] = []
  private orders: D1Order[] = []
  private limitVal?: number
  private offsetVal?: number
  private rangeVal?: [number, number]
  private singleMode = false
  private maybeSingleMode = false
  private valuesPayload: any = undefined
  private onConflictCol?: string

  constructor(table: string) {
    this.table = table
  }

  select(cols = '*', opts?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.op === 'select') {
      this.selectCols = cols
      this.wantCount = Boolean(opts?.count)
      this.headOnly = Boolean(opts?.head)
    }
    return this
  }

  insert(values: any) {
    this.op = 'insert'
    this.valuesPayload = values
    return this
  }

  upsert(values: any, opts?: { onConflict?: string }) {
    this.op = 'upsert'
    this.valuesPayload = values
    this.onConflictCol = opts?.onConflict
    return this
  }

  update(values: any) {
    this.op = 'update'
    this.valuesPayload = values
    return this
  }

  delete() {
    this.op = 'delete'
    return this
  }

  eq(col: string, val: any) {
    this.filters.push({ col, op: 'eq', val })
    return this
  }
  neq(col: string, val: any) {
    this.filters.push({ col, op: 'neq', val })
    return this
  }
  gt(col: string, val: any) {
    this.filters.push({ col, op: 'gt', val })
    return this
  }
  gte(col: string, val: any) {
    this.filters.push({ col, op: 'gte', val })
    return this
  }
  lt(col: string, val: any) {
    this.filters.push({ col, op: 'lt', val })
    return this
  }
  lte(col: string, val: any) {
    this.filters.push({ col, op: 'lte', val })
    return this
  }
  like(col: string, val: any) {
    this.filters.push({ col, op: 'like', val })
    return this
  }
  ilike(col: string, val: any) {
    this.filters.push({ col, op: 'ilike', val })
    return this
  }
  in(col: string, vals: any[]) {
    this.filters.push({ col, op: 'in', val: vals })
    return this
  }
  or(expr: string) {
    this.filters.push({ col: '__or__', op: 'or', val: expr })
    return this
  }
  is(col: string, val: any) {
    this.filters.push({ col, op: 'is', val })
    return this
  }
  not(col: string, innerOp: string, val: any) {
    this.filters.push({ col, op: 'not', innerOp, val })
    return this
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending !== false })
    return this
  }
  limit(n: number) {
    this.limitVal = n
    return this
  }
  offset(n: number) {
    this.offsetVal = n
    return this
  }
  range(from: number, to: number) {
    this.rangeVal = [from, to]
    return this
  }
  single() {
    this.singleMode = true
    return this
  }
  maybeSingle() {
    this.maybeSingleMode = true
    return this
  }

  private async execute(): Promise<{ data: any; error: any; count: number | null }> {
    try {
      const res = await fetch('/api/db/rest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          op: this.op,
          table: this.table,
          select: this.selectCols,
          count: this.wantCount,
          head: this.headOnly,
          filters: this.filters,
          orders: this.orders,
          limit: this.limitVal,
          offset: this.offsetVal,
          range: this.rangeVal,
          single: this.singleMode,
          maybeSingle: this.maybeSingleMode,
          values: this.valuesPayload,
          onConflict: this.onConflictCol,
        }),
      })
      const json = await res.json().catch(() => ({ data: null, error: { message: `HTTP ${res.status}` } }))
      return {
        data: json?.data ?? null,
        error: json?.error ?? null,
        count: json?.count ?? null,
      }
    } catch (err: any) {
      return { data: null, error: { message: err?.message || 'Erro de rede D1' }, count: null }
    }
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: any; count: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected)
  }
}

function createD1Client() {
  const listeners = new Set<(event: string, session: any) => void>()

  const getStoredSession = () => {
    try {
      const raw = localStorage.getItem(D1_SESSION_KEY)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }

  const setStoredSession = (session: any | null) => {
    try {
      if (session) localStorage.setItem(D1_SESSION_KEY, JSON.stringify(session))
      else localStorage.removeItem(D1_SESSION_KEY)
    } catch {}
  }

  const makeNoopChannel = () => {
    const ch: any = {
      on: () => ch,
      subscribe: (cb?: any) => {
        if (typeof cb === 'function') cb('SUBSCRIBED')
        return ch
      },
      track: async () => 'ok',
      presenceState: () => ({}),
      unsubscribe: async () => 'ok',
    }
    return ch
  }

  return {
    from: (table: string) => new D1QueryBuilder(table),
    rpc: async (fn: string, args: Record<string, any> = {}) => {
      try {
        const res = await fetch('/api/db/rest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'rpc', fn, args }),
        })
        const json = await res.json()
        return { data: json?.data ?? null, error: json?.error ?? null }
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'Erro RPC D1' } }
      }
    },
    channel: () => makeNoopChannel(),
    removeChannel: async () => 'ok',
    storage: {
      from: () => ({
        upload: async () => ({ data: null, error: { message: 'Storage migrado para R2' } }),
        getPublicUrl: () => ({ data: { publicUrl: '' } }),
      }),
    },
    auth: {
      getSession: async () => ({ data: { session: getStoredSession() }, error: null }),
      onAuthStateChange: (cb: (event: string, session: any) => void) => {
        listeners.add(cb)
        return {
          data: {
            subscription: {
              unsubscribe: () => listeners.delete(cb),
            },
          },
        }
      },
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        try {
          const res = await fetch('/api/db/auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'signin', email, password }),
          })
          const json = await res.json()
          if (!res.ok || json.error) {
            return { data: { user: null, session: null }, error: { message: json.error || 'Falha no login' } }
          }
          setStoredSession(json.session)
          listeners.forEach(fn => fn('SIGNED_IN', json.session))
          return { data: { user: json.user, session: json.session }, error: null }
        } catch (err: any) {
          return { data: { user: null, session: null }, error: { message: err?.message || 'Erro de login D1' } }
        }
      },
      signUp: async ({ email, password }: { email: string; password: string }) => {
        return { data: { user: { email }, session: null }, error: null }
      },
      signOut: async () => {
        setStoredSession(null)
        listeners.forEach(fn => fn('SIGNED_OUT', null))
        return { error: null }
      },
      updateUser: async ({ password }: { password?: string }) => {
        const s = getStoredSession()
        if (s?.user?.email && password) {
          await fetch('/api/db/auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'update_password', email: s.user.email, password }),
          })
        }
        return { data: { user: s?.user || null }, error: null }
      },
    },
  }
}

export const supabase: any = USE_D1
  ? createD1Client()
  : createClient(supabaseUrl, supabaseAnonKey)

export const isUsingD1 = USE_D1
