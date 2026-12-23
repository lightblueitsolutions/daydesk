import "server-only";

import sharp from "sharp";

/** How wide the small picture is that the Windows program sends too. */
const SMALL = 360;

/**
 * A copy in which nothing can be read, and its small one. The picture is made 40 times smaller and then stretched again,
 * so what was on it is gone, not hidden.
 */
export async function blurredCopy(picture: Buffer) {
  const { width, height } = await sharp(picture).metadata();
  const crumbs = await sharp(picture)
    .resize(Math.max(4, Math.round(width / 40)), Math.max(4, Math.round(height / 40)), { fit: "fill" })
    .png()
    .toBuffer();
  const sized = (wide: number) =>
    sharp(crumbs)
      .resize(wide, Math.max(1, Math.round((height * wide) / width)), { fit: "fill", kernel: "cubic" })
      .jpeg({ quality: 70 })
      .toBuffer();
  const [whole, small] = await Promise.all([sized(width), sized(Math.min(SMALL, width))]);
  return { whole, small };
}
