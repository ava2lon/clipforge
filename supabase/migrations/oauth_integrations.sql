-- Create OAuth integrations table
CREATE TABLE IF NOT EXISTS oauth_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('tiktok', 'youtube', 'instagram', 'facebook')),
  provider_user_id TEXT NOT NULL,
  provider_username TEXT,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  token_expires_at TIMESTAMP,
  scopes TEXT[] DEFAULT ARRAY[]::TEXT[],
  is_active BOOLEAN DEFAULT true,
  connected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_used_at TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  metadata JSONB,
  
  -- Unique constraint: one integration per user per provider
  UNIQUE(user_id, provider)
);

-- Create indexes
CREATE INDEX idx_oauth_integrations_user_id ON oauth_integrations(user_id);
CREATE INDEX idx_oauth_integrations_provider ON oauth_integrations(provider);
CREATE INDEX idx_oauth_integrations_is_active ON oauth_integrations(is_active);

-- Enable RLS
ALTER TABLE oauth_integrations ENABLE ROW LEVEL SECURITY;

-- RLS Policies
CREATE POLICY "Users can view their own OAuth integrations"
  ON oauth_integrations
  FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own OAuth integrations"
  ON oauth_integrations
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own OAuth integrations"
  ON oauth_integrations
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own OAuth integrations"
  ON oauth_integrations
  FOR DELETE
  USING (auth.uid() = user_id);

-- Create trigger for updated_at
CREATE OR REPLACE FUNCTION update_oauth_integrations_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER oauth_integrations_updated_at
  BEFORE UPDATE ON oauth_integrations
  FOR EACH ROW
  EXECUTE FUNCTION update_oauth_integrations_updated_at();
