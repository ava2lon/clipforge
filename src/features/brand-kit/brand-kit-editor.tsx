"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createStorageTimeoutFetch } from "@/lib/supabase/storage-timeout-fetch";

type CaptionStyle = "Karaoke" | "Bold" | "Minimal";
type CaptionPosition = "Top" | "Center" | "Bottom";
type BrandFont = "Arial" | "Inter" | "Georgia" | "Verdana" | "Impact";
const BRAND_FONTS: readonly BrandFont[] = ["Arial", "Inter", "Georgia", "Verdana", "Impact"];
const BRAND_ASSET_BUCKET = "brand-assets";
const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const MAX_LOGO_DIMENSION = 4096;
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

type BrandKit = {
  brandName: string;
  logoPath: string | null;
  primaryColor: string;
  accentColor: string;
  fontFamily: BrandFont;
  captionStyle: CaptionStyle;
  captionPosition: CaptionPosition;
};

const DEFAULT_BRAND_KIT: BrandKit = {
  brandName: "",
  logoPath: null,
  primaryColor: "#111827",
  accentColor: "#34d399",
  fontFamily: "Inter",
  captionStyle: "Karaoke",
  captionPosition: "Bottom",
};

function normalizeBrandKit(value: unknown): BrandKit {
  if (!value || typeof value !== "object") return DEFAULT_BRAND_KIT;
  const source = value as Partial<BrandKit>;
  return {
    brandName: typeof source.brandName === "string" ? source.brandName.slice(0, 80) : "",
    // Legacy remote logoUrl values are deliberately ignored. Only private Storage paths are accepted.
    logoPath: typeof source.logoPath === "string" && /^[0-9a-f-]{36}[/]brand-kit[/][0-9a-f-]{36}[.](png|jpg|webp)$/i.test(source.logoPath)
      ? source.logoPath : null,
    primaryColor: typeof source.primaryColor === "string" && /^#[0-9a-fA-F]{6}$/.test(source.primaryColor) ? source.primaryColor : DEFAULT_BRAND_KIT.primaryColor,
    accentColor: typeof source.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(source.accentColor) ? source.accentColor : DEFAULT_BRAND_KIT.accentColor,
    fontFamily: BRAND_FONTS.includes(source.fontFamily as BrandFont) ? source.fontFamily as BrandFont : DEFAULT_BRAND_KIT.fontFamily,
    captionStyle: source.captionStyle === "Bold" || source.captionStyle === "Minimal" ? source.captionStyle : "Karaoke",
    captionPosition: source.captionPosition === "Top" || source.captionPosition === "Center" ? source.captionPosition : "Bottom",
  };
}

async function validateLogoFile(file: File) {
  if (!LOGO_TYPES.includes(file.type as (typeof LOGO_TYPES)[number])) {
    throw new Error("Choose a PNG, JPEG, or WebP image. SVG and other formats are not supported.");
  }
  if (file.size <= 0 || file.size > MAX_LOGO_BYTES) {
    throw new Error("Logo files must be between 1 byte and 5 MB.");
  }
  if (typeof createImageBitmap !== "function") {
    throw new Error("This browser cannot validate image dimensions. Try a current browser.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width < 1 || bitmap.height < 1 || bitmap.width > MAX_LOGO_DIMENSION || bitmap.height > MAX_LOGO_DIMENSION) {
      throw new Error("Logo dimensions must not exceed 4096 × 4096 pixels.");
    }
  } finally {
    bitmap.close();
  }
}

export function BrandKitEditor() {
  const supabase = useMemo(
    () => createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { global: { fetch: createStorageTimeoutFetch() } },
    ),
    [],
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const originalLogoPathRef = useRef<string | null>(null);
  const uploadedLogoPathsRef = useRef<string[]>([]);
  const [brandKit, setBrandKit] = useState<BrandKit>(DEFAULT_BRAND_KIT);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (!active) return;
      if (authError || !user) {
        setError("Your session is unavailable. Sign in again to load your Brand Kit.");
      } else {
        const saved = normalizeBrandKit(user.user_metadata?.clipforge_brand_kit);
        originalLogoPathRef.current = saved.logoPath;
        setBrandKit(saved);
        if (saved.logoPath) {
          const { data, error: signedUrlError } = await supabase.storage
            .from(BRAND_ASSET_BUCKET)
            .createSignedUrl(saved.logoPath, 3600);
          if (active && !signedUrlError && data?.signedUrl) setLogoPreviewUrl(data.signedUrl);
          if (active && signedUrlError) setError("Your saved logo could not be previewed. You can upload it again.");
        }
      }
      if (active) setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [supabase]);

  function update<K extends keyof BrandKit>(key: K, value: BrandKit[K]) {
    setBrandKit((current) => ({ ...current, [key]: value }));
    setNotice(null);
    setError(null);
  }

  async function uploadLogo(file: File) {
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      await validateLogoFile(file);
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) throw new Error("Your session has expired. Sign in again.");
      const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
      const path = `${user.id}/brand-kit/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from(BRAND_ASSET_BUCKET).upload(path, file, {
        cacheControl: "3600",
        contentType: file.type,
        upsert: false,
      });
      if (uploadError) throw uploadError;
      const { data, error: signedUrlError } = await supabase.storage
        .from(BRAND_ASSET_BUCKET)
        .createSignedUrl(path, 3600);
      if (signedUrlError || !data?.signedUrl) {
        await supabase.storage.from(BRAND_ASSET_BUCKET).remove([path]);
        throw signedUrlError ?? new Error("Could not create a private logo preview.");
      }
      uploadedLogoPathsRef.current.push(path);
      setBrandKit((current) => ({ ...current, logoPath: path }));
      setLogoPreviewUrl(data.signedUrl);
      setNotice("Logo uploaded privately. Save your Brand Kit to keep this asset linked to your account.");
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Could not upload your logo.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function save() {
    if (brandKit.brandName.trim().length > 80) return setError("Brand name must be 80 characters or fewer.");
    if (!/^#[0-9a-fA-F]{6}$/.test(brandKit.primaryColor) || !/^#[0-9a-fA-F]{6}$/.test(brandKit.accentColor)) {
      return setError("Brand colors must be valid six-digit HEX values.");
    }
    if (!BRAND_FONTS.includes(brandKit.fontFamily)) return setError("Choose a supported font family.");

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) throw new Error("Your session has expired. Sign in again.");
      const { error: updateError } = await supabase.auth.updateUser({
        data: {
          ...(user.user_metadata ?? {}),
          clipforge_brand_kit: {
            brandName: brandKit.brandName.trim(),
            logoPath: brandKit.logoPath,
            primaryColor: brandKit.primaryColor,
            accentColor: brandKit.accentColor,
            fontFamily: brandKit.fontFamily,
            captionStyle: brandKit.captionStyle,
            captionPosition: brandKit.captionPosition,
          },
        },
      });
      if (updateError) throw updateError;

      const previousPath = originalLogoPathRef.current;
      originalLogoPathRef.current = brandKit.logoPath;
      const stalePaths = [...new Set([
        ...uploadedLogoPathsRef.current.filter((path) => path !== brandKit.logoPath),
        ...(previousPath && previousPath !== brandKit.logoPath ? [previousPath] : []),
      ])];
      uploadedLogoPathsRef.current = [];
      if (stalePaths.length > 0) {
        const { error: removeError } = await supabase.storage.from(BRAND_ASSET_BUCKET).remove(stalePaths);
        if (removeError) {
          uploadedLogoPathsRef.current = stalePaths;
          setNotice("Brand Kit saved. Some superseded logo files could not be removed and may need cleanup.");
        } else {
          setNotice("Brand Kit saved to your account profile.");
        }
      } else {
        setNotice("Brand Kit saved to your account profile.");
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save your Brand Kit.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
      <Card className="border-neutral-800 bg-neutral-950/40">
        <CardHeader>
          <CardTitle className="text-sm font-mono uppercase text-neutral-100">Brand identity</CardTitle>
          <CardDescription className="text-xs text-neutral-500">Save reusable brand defaults for captions and future export templates.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? <p className="text-xs text-neutral-400">Loading your Brand Kit…</p> : (
            <div className="grid gap-5">
              <div className="grid gap-2">
                <Label htmlFor="brand-name">Brand name</Label>
                <Input id="brand-name" maxLength={80} value={brandKit.brandName} onChange={(event) => update("brandName", event.target.value)} placeholder="Your brand or channel name" />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="brand-logo">Logo asset</Label>
                <input
                  ref={fileInputRef}
                  id="brand-logo"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={uploading || saving}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadLogo(file);
                  }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()} disabled={uploading || saving}>
                    {uploading ? "Uploading…" : brandKit.logoPath ? "Replace logo" : "Upload logo"}
                  </Button>
                  {brandKit.logoPath && (
                    <Button type="button" variant="ghost" onClick={() => { update("logoPath", null); setLogoPreviewUrl(null); }} disabled={uploading || saving}>
                      Remove logo
                    </Button>
                  )}
                </div>
                <p className="text-[11px] text-neutral-500">
                  Private account storage. PNG, JPEG or WebP only; maximum 5 MB and 4096 × 4096 pixels. SVG and remote URLs are not accepted.
                </p>
                {logoPreviewUrl && (
                  <div className="flex h-24 w-40 items-center justify-center overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900 p-2">
                    <div role="img" aria-label="Uploaded brand logo preview" className="h-full w-full bg-contain bg-center bg-no-repeat" style={{ backgroundImage: `url("${logoPreviewUrl}")` }} />
                  </div>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="primary-color">Primary color (HEX)</Label>
                  <div className="flex gap-2">
                    <input id="primary-color" aria-label="Primary color" type="color" value={brandKit.primaryColor} onChange={(event) => update("primaryColor", event.target.value)} className="h-10 w-12 cursor-pointer rounded border border-neutral-700 bg-transparent p-1" />
                    <Input value={brandKit.primaryColor} onChange={(event) => update("primaryColor", event.target.value)} maxLength={7} />
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="accent-color">Accent color (HEX)</Label>
                  <div className="flex gap-2">
                    <input id="accent-color" aria-label="Accent color" type="color" value={brandKit.accentColor} onChange={(event) => update("accentColor", event.target.value)} className="h-10 w-12 cursor-pointer rounded border border-neutral-700 bg-transparent p-1" />
                    <Input value={brandKit.accentColor} onChange={(event) => update("accentColor", event.target.value)} maxLength={7} />
                  </div>
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="font-family">Renderer-supported font</Label>
                <select id="font-family" value={brandKit.fontFamily} onChange={(event) => update("fontFamily", event.target.value as BrandFont)} className="h-10 rounded-md border border-neutral-800 bg-neutral-950 px-3 text-sm text-neutral-200">
                  {BRAND_FONTS.map((font) => <option key={font} value={font}>{font}</option>)}
                </select>
                <p className="text-[11px] text-neutral-500">Only fonts supported by the current renderer are selectable. Custom font uploads are not available.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="caption-style">Caption style</Label>
                  <select id="caption-style" value={brandKit.captionStyle} onChange={(event) => update("captionStyle", event.target.value as CaptionStyle)} className="h-10 rounded-md border border-neutral-800 bg-neutral-950 px-3 text-sm text-neutral-200">
                    <option value="Karaoke">Karaoke</option><option value="Bold">Bold</option><option value="Minimal">Minimal</option>
                  </select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="caption-position">Caption position</Label>
                  <select id="caption-position" value={brandKit.captionPosition} onChange={(event) => update("captionPosition", event.target.value as CaptionPosition)} className="h-10 rounded-md border border-neutral-800 bg-neutral-950 px-3 text-sm text-neutral-200">
                    <option value="Top">Top</option><option value="Center">Center</option><option value="Bottom">Bottom</option>
                  </select>
                </div>
              </div>
              {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
              {notice && <p role="status" className="text-xs text-emerald-400">{notice}</p>}
              <div><Button onClick={save} disabled={saving || loading || uploading}>{saving ? "Saving…" : "Save Brand Kit"}</Button></div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-neutral-800 bg-neutral-950/40">
        <CardHeader>
          <CardTitle className="text-sm font-mono uppercase text-neutral-100">Caption preview</CardTitle>
          <CardDescription className="text-xs text-neutral-500">Preview of the saved style values. Final rendering is applied by the editor.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="relative flex aspect-[9/16] max-h-[560px] items-center justify-center overflow-hidden rounded-xl border border-neutral-800" style={{ backgroundColor: brandKit.primaryColor }}>
            <div className="absolute left-4 top-4 flex h-12 max-w-[45%] items-center justify-center gap-2 rounded border border-white/20 bg-black/20 px-3 text-xs font-bold text-white/80">
              {logoPreviewUrl && <div role="img" aria-label="Brand logo" className="h-8 w-8 shrink-0 bg-contain bg-center bg-no-repeat" style={{ backgroundImage: `url("${logoPreviewUrl}")` }} />}
              {brandKit.brandName.trim() ? brandKit.brandName.trim().slice(0, 18) : "BRAND"}
            </div>
            <div
              className={"absolute left-4 right-4 text-center font-bold " + (brandKit.captionPosition === "Top" ? "top-1/4" : brandKit.captionPosition === "Center" ? "top-1/2 -translate-y-1/2" : "bottom-1/4")}
              style={{ color: brandKit.accentColor, fontFamily: brandKit.fontFamily }}
            >
              <span className={brandKit.captionStyle === "Minimal" ? "text-lg font-medium" : "text-2xl font-black uppercase"} style={{ textShadow: "0 2px 12px rgba(0,0,0,.8)" }}>
                Your next big moment
              </span>
            </div>
            <div className="absolute bottom-3 left-0 right-0 text-center text-[10px] uppercase tracking-[0.25em] text-white/50">{brandKit.brandName || "Your brand"}</div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
