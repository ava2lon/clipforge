/**
 * OAuth Callback Handler
 * Handles the OAuth callback from social platforms
 */

import { NextRequest, NextResponse } from 'next/server';
import { OAuthService } from '@/lib/oauth/service';
import { createClient } from '@supabase/supabase-js';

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
