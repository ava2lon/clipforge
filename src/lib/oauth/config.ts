/**
 * OAuth Configuration for Social Platforms
 */

export interface OAuthProvider {
  id: string;
  name: string;
  clientId: string;
  clientSecret: string;
  authorizationUrl: string;
  tokenUrl: string;
  userInfoUrl: string;
  scopes: string[];
  redirectUri: string;
}

export const oauthProviders: Record<string, Partial<OAuthProvider>> = {
  tiktok: {
    id: 'tiktok',
    name: 'TikTok',
    authorizationUrl: 'https://www.tiktok.com/v1/oauth/authorize',
    tokenUrl: 'https://open.tiktokapis.com/v1/oauth/token',
    userInfoUrl: 'https://open.tiktokapis.com/v1/user/info',
    scopes: [
      'user.info.basic',
      'video.list',
      'video.create',
      'video.publish'
    ],
  },
  youtube: {
    id: 'youtube',
    name: 'YouTube',
    authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    userInfoUrl: 'https://www.googleapis.com/oauth2/v2/userinfo',
    scopes: [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/userinfo.profile',
    ],
  },
  instagram: {
    id: 'instagram',
    name: 'Instagram',
    authorizationUrl: 'https://api.instagram.com/oauth/authorize',
    tokenUrl: 'https://graph.instagram.com/v18.0/oauth/access_token',
    userInfoUrl: 'https://graph.instagram.com/v18.0/me',
    scopes: [
      'instagram_basic',
      'instagram_content_publish',
      'pages_read_engagement',
      'pages_manage_metadata',
    ],
  },
  facebook: {
    id: 'facebook',
    name: 'Facebook',
    authorizationUrl: 'https://www.facebook.com/v18.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v18.0/oauth/access_token',
    userInfoUrl: 'https://graph.facebook.com/v18.0/me',
    scopes: [
      'pages_read_engagement',
      'pages_manage_metadata',
      'pages_read_user_content',
      'pages_manage_posts',
      'pages_manage_engagement',
    ],
  },
};

export const getOAuthProvider = (providerId: string): OAuthProvider | null => {
  const config = oauthProviders[providerId];
  if (!config) return null;

  const clientId = process.env[`NEXT_PUBLIC_${providerId.toUpperCase()}_CLIENT_ID`];
  const clientSecret = process.env[`${providerId.toUpperCase()}_CLIENT_SECRET`];
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/callback/${providerId}`;

  return {
    clientId: clientId || '',
    clientSecret: clientSecret || '',
    redirectUri,
    ...config,
  } as OAuthProvider;
};
