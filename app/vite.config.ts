import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const buildTime =
  process.env.BUILD_TIME && process.env.BUILD_TIME.trim().length > 0
    ? process.env.BUILD_TIME.trim()
    : new Date().toISOString()

const loginFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'public/login.html')

function requestPath(url: string | undefined): string {
  const raw = url && url.length > 0 ? url : '/'
  return raw.split('?')[0] || '/'
}

/** Absolute login URL on the host and port the request arrived on. Port 443 and 80 stay implicit. */
function loginLocation(
  hostHeader: string | undefined,
  encrypted: boolean,
  forwardedProto: string | undefined,
  nextPath: string,
): string {
  const forwarded = forwardedProto?.split(',')[0]?.trim()
  const proto = forwarded || (encrypted ? 'https' : 'http')
  if (!hostHeader) return nextPath
  let authority = hostHeader.trim()
  if (
    (proto === 'https' && authority.endsWith(':443')) ||
    (proto === 'http' && authority.endsWith(':80'))
  ) {
    authority = authority.slice(0, authority.lastIndexOf(':'))
  }
  return `${proto}://${authority}${nextPath}`
}

async function sessionOk(cookie: string | undefined): Promise<boolean> {
  try {
    const res = await fetch('http://127.0.0.1:8090/api/session', {
      headers: cookie ? { cookie } : {},
      signal: AbortSignal.timeout(2000),
    })
    return res.ok
  } catch {
    return false
  }
}

/** Dev-server stand-in for the nginx auth_request gate. */
function authGate(): Plugin {
  return {
    name: 'bod-auth-gate',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const pathName = requestPath(req.url)
          if (
            pathName.startsWith('/api/') ||
            pathName === '/api' ||
            pathName === '/favicon.svg' ||
            pathName === '/icons.svg' ||
            pathName === '/login.html'
          ) {
            next()
            return
          }
          if (pathName === '/login') {
            res.statusCode = 200
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.setHeader('Cache-Control', 'no-store')
            res.end(fs.readFileSync(loginFile))
            return
          }
          const cookie = typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined
          if (await sessionOk(cookie)) {
            next()
            return
          }
          const accept = typeof req.headers.accept === 'string' ? req.headers.accept : ''
          const method = req.method ?? 'GET'
          if ((method === 'GET' || method === 'HEAD') && accept.includes('text/html')) {
            const nextPath = `/login?next=${encodeURIComponent(req.url && req.url.length > 0 ? req.url : '/')}`
            const host = typeof req.headers.host === 'string' ? req.headers.host : undefined
            const forwarded =
              typeof req.headers['x-forwarded-proto'] === 'string'
                ? req.headers['x-forwarded-proto']
                : undefined
            const encrypted = Boolean(
              req.socket && 'encrypted' in req.socket && req.socket.encrypted,
            )
            res.statusCode = 302
            res.setHeader('Location', loginLocation(host, encrypted, forwarded, nextPath))
            res.setHeader('Cache-Control', 'no-store')
            res.end()
            return
          }
          res.statusCode = 401
          res.setHeader('Cache-Control', 'no-store')
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end('unauthorized')
        })().catch(next)
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [authGate(), react()],
  define: {
    __BUILD_TIME__: JSON.stringify(buildTime),
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8090',
        changeOrigin: true,
      },
    },
  },
})
