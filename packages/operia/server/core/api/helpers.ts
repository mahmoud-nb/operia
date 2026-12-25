import { createError, defineEventHandler, getQuery, getRequestHeader, getRouterParam, isError, readBody, type H3Event, type Router } from 'h3'
import { db } from '../db'
import { t } from '../i18n'
import { canSee } from '../person'

export type { Router }

export interface Ctx {
  event: H3Event
  body: Record<string, any>
  query: Record<string, string>
  param: (name: string) => string
  /** Business courant (en-tête x-business). */
  business: () => Promise<{ id: string, code: string, name: string, language: string, status: string }>
}

/** Enveloppe commune : lecture du corps, business courant, erreurs lisibles. */
export function h(fn: (ctx: Ctx) => unknown) {
  return defineEventHandler(async (event) => {
    try {
      const body = ['POST', 'PUT', 'PATCH'].includes(event.method)
        ? ((await readBody(event).catch(() => null)) ?? {})
        : {}
      const ctx: Ctx = {
        event,
        body,
        query: Object.fromEntries(Object.entries(getQuery(event)).map(([k, v]) => [k, String(v ?? '')])),
        param: name => decodeURIComponent(getRouterParam(event, name) ?? ''),
        business: async () => {
          const id = getRequestHeader(event, 'x-business') ?? ''
          const business = id ? await db().business.findUnique({ where: { id } }) : null
          // Un business auquel cette personne n'a pas accès n'existe pas pour elle.
          if (!business || !canSee(business.id)) throw createError({ statusCode: 404, statusMessage: 'Not Found', message: t('errors.businessNotFound') })
          return business
        },
      }
      return (await fn(ctx)) ?? { ok: true }
    }
    catch (error: any) {
      if (isError(error)) throw error
      const notFound = error?.code === 'P2025'
      if (!notFound) console.error(`[api] ${event.method} ${event.path}`, error)
      throw createError({
        statusCode: notFound ? 404 : 400,
        statusMessage: notFound ? 'Not Found' : 'Bad Request',
        message: notFound ? t('errors.notFound') : (error?.message ?? t('errors.unexpected')),
      })
    }
  })
}
