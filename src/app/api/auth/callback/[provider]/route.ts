/**
 * OAuth Callback Handler
 * Handles the OAuth callback from social platforms
 */

import { NextRequest, NextResponse } from 'next/server';
import { OAuthService } from '@/lib/oauth/service';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getPublishingProvider } from '@/lib/publishing/providers';
import { verifyPublishingOAuthState } from '@/lib/publishing/oauth-state';
import { PUBLISHING_PROVIDERS } from '@/lib/publishing/types';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Define strict typing for Next.js 16 async route parameters
type RouteContext = {
  params: Promise<{
    provider: string;
  }>;
};

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  // Await the asynchronous params object before accessing values
  const { provider } = await context.params;

  // Phase 5 publishing branch: state-verified OAuth for social providers.
  // The google/github Supabase sign-in branch below is unchanged.
  if ((PUBLISHING_PROVIDERS as readonly string[]).includes(provider)) {
    return handlePublishingCallback(request, provider);
  }

  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');
  const errorDescription = searchParams.get('error_description');

  try {
    // Handle OAuth errors
    if (error) {
      console.error(`OAuth error from ${provider}:`, error, errorDescription);
      return NextResponse.redirect(
        new URL(
          `/settings?error=${encodeURIComponent(error)}&provider=${provider}`,
          request.url
        )
      );
    }

    // Validate required parameters
    if (!code) {
      return NextResponse.redirect(
        new URL(
          `/settings?error=missing_code&provider=${provider}`,
          request.url
        )
      );
    }

    if (!state) {
      return NextResponse.redirect(
        new URL(
          `/settings?error=missing_state&provider=${provider}`,
          request.url
        )
      );
    }

    // Verify state parameter (should be validated against stored state)
    // TODO: Implement state validation with Redis or similar
    // const storedState = await getStoredState(state);
    // if (storedState !== state) {
    //    throw new Error('Invalid state parameter');
    // }

    // Get user session
    const sessionResponse = await supabase.auth.getSession();
    const session = sessionResponse.data.session;

    if (!session?.user?.id) {
      return NextResponse.redirect(
        new URL('/auth/login', request.url)
      );
    }

    // Exchange code for token
    const token = await OAuthService.exchangeCodeForToken(provider, code);

    // Get user info from OAuth provider
    const userInfo = await OAuthService.getUserInfo(provider, token.accessToken);

    // Store OAuth integration in database
    const { error: insertError } = await supabase
      .from('oauth_integrations')
      .upsert(
        {
          user_id: session.user.id,
          provider,
          provider_user_id: userInfo.id,
          provider_username: userInfo.username,
          access_token: token.accessToken,
          refresh_token: token.refreshToken,
          token_expires_at: token.expiresAt ? new Date(token.expiresAt) : null,
          scopes: token.scope?.split(' ') || [],
          is_active: true,
          connected_at: new Date(),
          updated_at: new Date(),
        },
        {
          onConflict: 'user_id,provider',
        }
      );

    if (insertError) {
      console.error('Failed to store OAuth integration:', insertError);
      return NextResponse.redirect(
        new URL(
          `/settings?error=storage_failed&provider=${provider}`,
          request.url
        )
      );
    }

    // Redirect back to settings with success message
    return NextResponse.redirect(
      new URL(
        `/settings?success=true&provider=${provider}&username=${encodeURIComponent(userInfo.username || userInfo.name)}`,
        request.url
      )
    );
  } catch (err) {
    console.error(`OAuth callback error for ${provider}:`, err);

    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.redirect(
      new URL(
        `/settings?error=${encodeURIComponent(errorMessage)}&provider=${provider}`,
        request.url
      )
    );
  }
}

async function handlePublishingCallback(request: NextRequest, provider: string) {
  const fail = (code: string) =>
    NextResponse.redirect(new URL(`/dashboard/publishing?error=${encodeURIComponent(code)}&provider=${encodeURIComponent(provider)}`, request.url));
  const code = request.nextUrl.searchParams.get('code');
  const state = request.nextUrl.searchParams.get('state');
  const providerError = request.nextUrl.searchParams.get('error');
  if (providerError) return fail('provider_denied');
  if (!code || !state) return fail('missing_code_or_state');

  const supabase = await createServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.redirect(new URL('/auth/login', request.url));
  }
  if (!verifyPublishingOAuthState(state, { userId: user.id, provider })) {
    return fail('invalid_state');
  }

  try {
    const client = getPublishingProvider(provider as (typeof PUBLISHING_PROVIDERS)[number]);
    const callbackBase = (process.env.PUBLISHING_CALLBACK_BASE_URL || new URL(request.url).origin).replace(/\/$/, '');
    const redirectUri = `${callbackBase}/api/auth/callback/${provider}`;
    const tokens = await client.exchangeCode(code, redirectUri);
    const admin = createAdminClient();
    const { error: storeError } = await admin.from('oauth_integrations').upsert(
      {
        user_id: user.id,
        provider,
        provider_user_id: tokens.providerUserId,
        provider_username: tokens.username,
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
        token_expires_at: tokens.expiresAt,
        scopes: tokens.scopes,
        is_active: true,
        status: 'connected',
        connected_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,provider' },
    );
    if (storeError) return fail('storage_failed');
  } catch {
    return fail('provider_exchange_failed');
  }
  return NextResponse.redirect(
    new URL(`/dashboard/publishing?success=true&provider=${encodeURIComponent(provider)}`, request.url),
  );
}
