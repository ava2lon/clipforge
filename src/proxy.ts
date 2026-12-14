import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const CORRELATION_RE = /^[A-Za-z0-9._-]{1,64}$/;

// FIXED: Exporting 'proxy' instead of 'middleware' to match Next.js 16 requirements
export async function proxy(request: NextRequest) {
  // Phase 11: propagate a correlation id so frontend, API proxies, and the
  // backend worker can be joined when investigating an issue.
  const incomingCorrelation = request.headers.get('x-correlation-id') ?? '';
  const correlationId = CORRELATION_RE.test(incomingCorrelation)
    ? incomingCorrelation
    : Math.random().toString(16).slice(2, 18);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-correlation-id', correlationId);

  let response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({
            request: {
              headers: requestHeaders,
            },
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Critical: This refreshes the browser auth token if it's expired
  await supabase.auth.getUser();

  response.headers.set('x-correlation-id', correlationId);
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
