import { NextRequest, NextResponse } from "next/server";
import { OAuthService } from "@/lib/oauth/service";
// Assuming redis client instance or utility is exported from your cache config lib
import { redis } from "@/lib/redis"; 
import crypto from "crypto";

// Type contract defining valid incoming ingestion payloads
interface AuthorizeRequestBody {
  provider: "tiktok" | "youtube" | "instagram" | "facebook";
  userId: string; // Tightly couples the integration token to a localized identity profile
}

/**
 * Helper to generate an unguessable high-entropy PKCE string sequence
 */
function generateCodeVerifier(): string {
  return crypto.randomBytes(32).toString("base64url");
}

/**
 * Helper to generate a SHA-256 code challenge matrix from an active verifier sequence
 */
function generateCodeChallenge(verifier: string): string {
  return crypto
    .createHash("sha256")
    .update(verifier)
    .digest("base64url");
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as AuthorizeRequestBody;
    const { provider, userId } = body;

    // Strict parameter boundary assertions
    if (!provider || !userId) {
      return NextResponse.json(
        { 
          error: "Bad Request", 
          message: "Both 'provider' and 'userId' fields are strictly required parameters." 
        },
        { status: 400 }
      );
    }

    const normalizedProvider = provider.toLowerCase();

    // Verify system support vectors before executing transactional logic
    const supportedProviders = ["tiktok", "youtube", "instagram", "facebook"];
    if (!supportedProviders.includes(normalizedProvider)) {
      return NextResponse.json(
        { 
          error: "Unprocessable Entity", 
          message: `The specified target provider '${provider}' is not natively mapped to active system drivers.` 
        },
        { status: 422 }
      );
    }

    // Cryptographic token generations for state track matching and PKCE mitigation
    const state = crypto.randomBytes(32).toString("hex");
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = generateCodeChallenge(codeVerifier);

    // Save contextual operational states down into Redis cache block with a 10-minute TTL expiry profile
    const cacheKey = `oauth:state:${state}`;
    const cachePayload = {
      provider: normalizedProvider,
      userId,
      codeVerifier, // Retrieved later inside the dynamic callback route to finalize the exchange handshake
    };

    // Commit payload transactional save block
    await redis.setex(cacheKey, 600, JSON.stringify(cachePayload));

    // Generate fully configured authorization redirect URL string with active query params
    const authUrl = OAuthService.generateAuthorizationUrl({
      provider: normalizedProvider,
      state,
      codeChallenge,
      codeChallengeMethod: "S256"
    });

    // Return production response frame back to client container
    // FIX: Encapsulated response configuration parameters within a unified options dictionary object block
    return NextResponse.json(
      {
        success: true,
        url: authUrl,
        state, // Returned for localized reference verification matches if client runs supplementary hooks
      },
      { 
        status: 200,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
          "Pragma": "no-cache",
        }
      }
    );

  } catch (error) {
    console.error("Critical OAuth Authorization Initiation Error:", error);

    return NextResponse.json(
      {
        error: "Internal Server Error",
        message: error instanceof Error ? error.message : "Failed to safely initiate external provider handshake pipeline.",
      },
      { status: 500 }
    );
  }
}
