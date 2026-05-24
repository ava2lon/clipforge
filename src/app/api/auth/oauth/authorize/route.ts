/**
 * OAuth Authorization Initiator
 * Starts the OAuth flow by redirecting to the provider's authorization URL
 */

import { NextRequest, NextResponse } from 'next/server';
import { OAuthService } from '@/lib/oauth/service';
import crypto from 'crypto';

export async function POST(request: NextRequest) {
  try {
    const { provider } = await request.json();

    if (!provider) {
      return NextResponse.json(
        { error: 'Provider is required' },
        { status: 400 }
      );
    }

    // Generate random state for CSRF protection
    const state = crypto.randomBytes(32).toString('hex');

    // TODO: Store state in Redis/database with expiration (5-10 minutes)
    // await setOAuthState(state, { provider, userId }, 600);

    // Generate authorization URL
    const authUrl = OAuthService.generateAuthorizationUrl(provider, state);

    return NextResponse.json({
      url: authUrl,
      state, // Return state for client-side storage if needed
    });
  } catch (error) {
    console.error('OAuth authorization error:', error);

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Failed to initiate OAuth flow',
      },
      { status: 500 }
    );
  }
}
