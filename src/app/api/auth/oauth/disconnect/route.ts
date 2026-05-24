/**
 * OAuth Disconnect Handler
 * Disconnects an OAuth integration
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(request: NextRequest) {
  try {
    const { provider } = await request.json();

    if (!provider) {
      return NextResponse.json(
        { error: 'Provider is required' },
        { status: 400 }
      );
    }

    // Get user session
    const sessionResponse = await supabase.auth.getSession();
    const session = sessionResponse.data.session;

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Delete OAuth integration
    const { error } = await supabase
      .from('oauth_integrations')
      .update({ is_active: false })
      .eq('user_id', session.user.id)
      .eq('provider', provider);

    if (error) {
      console.error('Failed to disconnect OAuth integration:', error);
      return NextResponse.json(
        { error: 'Failed to disconnect' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `${provider} integration disconnected`,
    });
  } catch (error) {
    console.error('OAuth disconnect error:', error);

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Failed to disconnect',
      },
      { status: 500 }
    );
  }
}
