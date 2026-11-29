import { isSmallDevice } from "@/lib/journey/device";
import * as THREE from "three";
import type { Work } from "@/lib/journey/works";

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function cover(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const scale = Math.max(width / image.width, height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h);
  ctx.restore();
}

/** A 1600 by 1000 print sheet; on phones the same drawing at 0.64 of the size, to save memory. */
function printCanvas(canvas: HTMLCanvasElement, scaleOverride?: number) {
  const scale = scaleOverride ?? (isSmallDevice() ? 0.64 : 1);
  canvas.width = Math.round(1600 * scale);
  canvas.height = Math.round(1000 * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  return ctx;
}

/** The work's artwork, cover-fitted to the sheet's 16:10 print area. No printed text. */
export async function createArtworkTexture(work: Work) {
  const image = await loadImage(work.image);
  const small = isSmallDevice();
  // On desktop, pre-sized 16:10 artwork uploads directly as a Texture without
  // allocating an extra 1600x1000 intermediate 2D canvas buffer.
  if (
    image &&
    !small &&
    image.width === 1600 &&
    image.height === 1000
  ) {
    const texture = new THREE.Texture(image);
    texture.needsUpdate = true;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    texture.name = `work-${work.slug}`;
    return texture;
  }

  const canvas = document.createElement("canvas");
  const ctx = printCanvas(canvas);
  ctx.fillStyle = "#3c4540";
  ctx.fillRect(0, 0, 1600, 1000);
  if (image) cover(ctx, image, 0, 0, 1600, 1000);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = small ? 4 : 8;
  texture.name = `work-${work.slug}`;
  return texture;
}

const ACTION_ICON = { youtube: "play", x: "x", web: "globe" } as const;

const actionTextureCache = new Map<Work["kind"], Promise<THREE.Texture>>();

/**
 * Transparent printed ink, sampled in the same UV space and lighting as the artwork.
 * Shared across all panels of the same kind (only 3 textures total, at 512x320)
 * instead of allocating a full-res 1600x1000 texture per panel.
 */
export function createActionTexture(kind: Work["kind"]): Promise<THREE.Texture> {
  const cached = actionTextureCache.get(kind);
  if (cached) return cached;

  const promise = (async () => {
    const canvas = document.createElement("canvas");
    // 0.32 scale = 512x320: crisp icons/badges at ~1/10th the VRAM of 1600x1000.
    const ctx = printCanvas(canvas, 0.32);
    const [icon, arrow] = await Promise.all([
      kind === "youtube"
        ? Promise.resolve(null)
        : loadImage(`/journey/action-${ACTION_ICON[kind]}.svg`),
      loadImage("/journey/action-external.svg"),
    ]);
    if (kind === "youtube") {
      // Videos carry YouTube's own mark in the middle: a red tile, white play.
      ctx.fillStyle = "#ff0033";
      ctx.beginPath();
      ctx.roundRect(710, 437, 180, 126, 36);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.moveTo(778, 464);
      ctx.lineTo(778, 536);
      ctx.lineTo(840, 500);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "#08140fb3";
    ctx.strokeStyle = "#ffffffd9";
    ctx.lineWidth = 3;
    if (kind !== "youtube") {
      ctx.beginPath();
      ctx.arc(800, 500, 74, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (icon) ctx.drawImage(icon, 764, 464, 72, 72);
    }
    ctx.beginPath();
    ctx.arc(1494, 104, 40, 0, Math.PI * 2);
    ctx.fill();
    if (arrow) ctx.drawImage(arrow, 1468, 78, 52, 52);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = isSmallDevice() ? 4 : 8;
    texture.name = `action-${kind}`;
    return texture;
  })();

  actionTextureCache.set(kind, promise);
  return promise;
}

/**
 * Shown on the laptop only until the live desktop iframe reports ready.
 * Uses a single tiny pre-rendered WebP (~16 KB) instead of fetching Sonoma + 5 dock PNGs.
 */
export async function createScreenTexture(): Promise<THREE.Texture | null> {
  const image = await loadImage("/journey/screen-placeholder.webp");
  if (!image) return null;
  const texture = new THREE.Texture(image);
  texture.needsUpdate = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.name = "laptop-screen-placeholder";
  return texture;
}
