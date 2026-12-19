/**
 * 商品图清理：去掉图片右上角的系列 logo 与底部的版权小字/店铺 logo，
 * 再把商品本体居中输出成 480×480 白底 WebP，与站内现有图片规格一致。
 *
 * 版式依据 shop.anique.jp 商品图（1024×1024）：
 *   - 底部约 10% 是「※画像はイメージです…」与 ANIQUE logo
 *   - 右上角 0.72w × 0.15h 是系列 logo
 */
const sharp = require('sharp');

const IMAGE_SIZE = 480;
const PAD_RATIO = 0.03;
const WHITE = { r: 255, g: 255, b: 255 };

async function cleanProductImage(buf) {
  const meta = await sharp(buf).metadata();
  const w = meta.width;
  const h = meta.height;

  const bottomTop = Math.round(h * 0.9);
  const trLeft = Math.round(w * 0.7);
  const trHeight = Math.round(h * 0.2);
  const masks = [
    { left: 0, top: bottomTop, width: w, height: h - bottomTop },
    { left: trLeft, top: 0, width: w - trLeft, height: trHeight },
  ];

  const masked = await sharp(buf)
    .composite(masks.map((m) => ({
      input: { create: { width: m.width, height: m.height, channels: 3, background: WHITE } },
      left: m.left,
      top: m.top,
    })))
    .png()
    .toBuffer();

  // 裁掉四周空白，只留商品本体
  let trimmed = masked;
  try {
    trimmed = await sharp(masked).trim({ threshold: 12 }).png().toBuffer();
  } catch {
    // 整张接近纯白时保持原样
  }

  const inner = Math.round(IMAGE_SIZE * (1 - 2 * PAD_RATIO));
  const body = await sharp(trimmed).resize({ width: inner, height: inner, fit: 'inside' }).png().toBuffer();
  const bm = await sharp(body).metadata();

  return sharp({ create: { width: IMAGE_SIZE, height: IMAGE_SIZE, channels: 3, background: WHITE } })
    .composite([{
      input: body,
      left: Math.round((IMAGE_SIZE - bm.width) / 2),
      top: Math.round((IMAGE_SIZE - bm.height) / 2),
    }])
    .webp({ quality: 75 })
    .toBuffer();
}

module.exports = { cleanProductImage, IMAGE_SIZE };
