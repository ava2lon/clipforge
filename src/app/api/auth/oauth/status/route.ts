/**
 * OAuth Status Handler
 * Gets the status of OAuth integrations for the current user
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function GET(request: NextRequest) {
  try {
    // Get user session
    const sessionResponse = await supabase.auth.getSession();
    const session = sessionResponse.data.session;

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Get OAuth integrations for user
    const { data: integrations, error } = await supabase
      .from('oauth_integrations')
      .select('*')
      .eq('user_id', session.user.id)
      .eq('is_active', true);

    if (error) {
      console.error('Failed to fetch OAuth integrations:', error);
      return NextResponse.json(
        { error: 'Failed to fetch integrations' },
        { status: 500 }
      );
    }

    // Format response
    const status = integrations?.reduce(
      (acc, integration) => {
        acc[integration.provider] = {
          isConnected: true,
          connectedSince: integration.connected_at,
          username: integration.provider_username,
          expiresIn: integration.token_expires_at
            ? Math.floor(
                (new Date(integration.token_expires_at).getTime() - Date.now()) / 1000
              )
            : null,
        };
        return acc;
      },
      {} as Record<string, any>
    );

    return NextResponse.json({ integrations: status });
  } catch (error) {
    console.error('OAuth status error:', error);

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Failed to fetch status',
      },
      { status: 500 }
    );
  }
}
