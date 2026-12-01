"use client";

import { useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type CaptionStyle = "Karaoke" | "Bold" | "Minimal";
type CaptionPosition = "Top" | "Center" | "Bottom";
type BrandFont = "Arial" | "Inter" | "Georgia" | "Verdana" | "Impact";
const BRAND_FONTS: readonly BrandFont[] = ["Arial", "Inter", "Georgia", "Verdana", "Impact"];
type BrandKit = {
  brandName: string;
  logoUrl: string;
  primaryColor: string;
  accentColor: string;
  fontFamily: BrandFont;
  captionStyle: CaptionStyle;
  captionPosition: CaptionPosition;
};

const DEFAULT_BRAND_KIT: BrandKit = {
  brandName: "",
  logoUrl: "",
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
    logoUrl: typeof source.logoUrl === "string" ? source.logoUrl.slice(0, 2048) : "",
    primaryColor: typeof source.primaryColor === "string" && /^#[0-9a-fA-F]{6}$/.test(source.primaryColor) ? source.primaryColor : DEFAULT_BRAND_KIT.primaryColor,
    accentColor: typeof source.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(source.accentColor) ? source.accentColor : DEFAULT_BRAND_KIT.accentColor,
    fontFamily: BRAND_FONTS.includes(source.fontFamily as BrandFont) ? source.fontFamily as BrandFont : DEFAULT_BRAND_KIT.fontFamily,
    captionStyle: source.captionStyle === "Bold" || source.captionStyle === "Minimal" ? source.captionStyle : "Karaoke",
    captionPosition: source.captionPosition === "Top" || source.captionPosition === "Center" ? source.captionPosition : "Bottom",
  };
}

export function BrandKitEditor() {
  const supabase = useMemo(
    () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!),
    [],
  );
  const [brandKit, setBrandKit] = useState<BrandKit>(DEFAULT_BRAND_KIT);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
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
        setBrandKit(normalizeBrandKit(user.user_metadata?.clipforge_brand_kit));
      }
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [supabase]);

  function update<K extends keyof BrandKit>(key: K, value: BrandKit[K]) {
    setBrandKit((current) => ({ ...current, [key]: value }));
    setNotice(null);
    setError(null);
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
            ...brandKit,
            brandName: brandKit.brandName.trim(),
            fontFamily: brandKit.fontFamily.trim(),
          },
        },
      });
      if (updateError) throw updateError;
      setNotice("Brand Kit saved to your account profile.");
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
                <Input id="brand-logo" value="Logo uploads unavailable" disabled aria-describedby="brand-logo-help" />
                <p id="brand-logo-help" className="text-[11px] text-neutral-500">
                  Logo upload and rendering will be enabled after private, account-scoped asset storage is provisioned. Existing remote logo URLs are retained as legacy metadata but are not fetched or rendered.
                </p>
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
              <div><Button onClick={save} disabled={saving || loading}>{saving ? "Saving…" : "Save Brand Kit"}</Button></div>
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
            <div className="absolute left-4 top-4 flex h-12 max-w-[45%] items-center justify-center rounded border border-white/20 bg-black/20 px-3 text-xs font-bold text-white/80">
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
